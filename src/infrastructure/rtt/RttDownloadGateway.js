// -*- coding: utf-8 -*-
/* 基础设施：GD32 OpenOCD 固件下载网关（program rtthread.elf verify reset exit） */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { IRttDownloadGateway, assertImplements } = require('../../domain/repository');
const { RttDownloadTask, slash } = require('../../domain/model/Gd32Rtt');

const MAX_LOG_CHARS = 120000;
const DOWNLOAD_TIMEOUT_MS = 120000;

function exists(p) { try { return fs.existsSync(p); } catch { return false; } }

function cleanLog(text) {
  return String(text || '')
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '');
}

function killTree(child) {
  if (!child || !child.pid) return;
  if (process.platform === 'win32') {
    const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
      windowsHide: true, stdio: 'ignore'
    });
    killer.unref();
  } else {
    try { child.kill('SIGTERM'); } catch { /* already gone */ }
  }
}

/** 从 OpenOCD 输出中提炼可读的失败原因（去掉冗长日志） */
function summarizeFailure(log, fallback) {
  const text = cleanLog(log);
  if (/Assertion failed: run_size > 0|flash size = 0kbytes|bank->size = 0|device id = 0x0+\b/i.test(text)) {
    return '目标芯片 Flash 未被识别（请确认所选 BSP 与目标芯片型号一致，并检查 SWD 连线）';
  }
  if (/no .*(cmsis|dap|jlink|stlink|ftdi).*(found|device)|unable to find.*(cmsis|dap|adapter|probe)|LIBUSB_ERROR|couldn't open.*(usb|device)|open failed/i.test(text)) {
    return '未检测到 GD-Link / CMSIS-DAP 调试探针（请检查 USB 连接与驱动）';
  }
  const lines = text.split('\n').map(s => s.trim()).filter(Boolean);
  const bad = lines.filter(l => /^(Error|FATAL|Assertion failed|.*OpenOCD.*failed|.*failed!|.*unable to)/i.test(l));
  const picked = (bad.length ? bad.slice(-2) : lines.slice(-2)).join(' | ');
  return (picked || fallback || 'OpenOCD 下载失败').slice(0, 240);
}

class RttDownloadGateway {
  constructor({ repo, onEvent = () => {} }) {
    this.repo = repo;
    this.onEvent = onEvent;
    this.current = null;
    this.child = null;
    this.timer = null;
    this.sequence = 0;
    this.scanTail = '';
    this._finish = null;
    assertImplements(this, IRttDownloadGateway, ['start', 'cancel', 'snapshot']);
  }

  get busy() { return !!(this.current && this.current.status === 'running'); }

  snapshot() {
    if (!this.current) return null;
    const t = this.current;
    return { ...t, log: cleanLog(t.log) };
  }

  /** 事件中携带的任务 DTO（不含日志正文，日志通过 output 事件流式输出） */
  publicTask() {
    if (!this.current) return null;
    const { log, ...rest } = this.current;
    return { ...rest };
  }

  emit(type, extra = {}) {
    this.onEvent('rtt:downloadEvent', { type, task: this.publicTask(), ...extra });
  }

  append(text) {
    const t = this.current;
    if (!t) return;
    t.log += String(text || '');
    if (t.log.length > MAX_LOG_CHARS) {
      t.log = `… (earlier output omitted) …\n${t.log.slice(-MAX_LOG_CHARS)}`;
    }
    this.onEvent('rtt:downloadEvent', { type: 'output', text: String(text || '') });
  }

  setStage(stage, progress) {
    const t = this.current;
    if (!t || t.status !== 'running') return;
    if (stage && (t.stage !== stage || (typeof progress === 'number' && t.progress !== progress))) {
      t.stage = stage;
      if (typeof progress === 'number') t.progress = progress;
      this.emit('stage', { stage: t.stage, progress: t.progress });
    }
  }

  /** 按 OpenOCD 输出推进阶段（program 的固定阶段标记） */
  observeOutput(text) {
    if (!this.busy) return;
    this.scanTail = (this.scanTail + String(text || '')).slice(-2000);
    if (/Programming Started/i.test(this.scanTail)) this.setStage('擦除并写入 Flash…', 45);
    if (/Programming Finished/i.test(this.scanTail)) this.setStage('校验固件…', 78);
    if (/Verified OK/i.test(this.scanTail)) this.setStage('校验通过，复位目标…', 92);
    if (/Resetting Target/i.test(this.scanTail)) this.setStage('复位目标…', 96);
    if (/shutdown command invoked/i.test(this.scanTail)) this.setStage('收尾…', 98);
  }

  start(bsp, environment) {
    if (this.busy) return { ok: false, error: '已有下载任务正在进行', task: this.publicTask() };
    const bspPath = path.resolve(bsp.path);
    const elfPath = path.join(bspPath, 'rtthread.elf');
    if (!exists(elfPath)) {
      return { ok: false, error: '请先编译该 BSP 生成 rtthread.elf', task: this.publicTask() };
    }
    const target = this.repo.resolveOpenocdTarget(bsp, environment);
    if (!target) {
      return { ok: false, error: `未找到 ${bsp.name} 对应的 GD-Link OpenOCD 配置`, task: this.publicTask() };
    }

    const task = new RttDownloadTask({
      id: ++this.sequence, bspId: bsp.id, bspName: bsp.name,
      elf: { path: slash(elfPath), size: fs.statSync(elfPath).size },
      status: 'running', startedAt: new Date().toISOString(),
      stage: '连接 GD-Link 探针…', progress: 8
    });
    this.current = task;
    this.scanTail = '';
    this.emit('start', { action: 'download', project: bsp.name, bspId: bsp.id });

    // cwd 固定在 BSP 目录，使用相对文件名，避免中文/空格路径在 Tcl 中的转义问题。
    // RISC-V 目标配置（如 openocd_gdlink_gd32vf103.cfg）末尾自带 init，
    // 因此 gdb/tcl/telnet port 必须在 -f 之前设置，否则报 "must be used before 'init'"。
    const args = [
      '-s', slash(target.scripts),
      '-c', 'gdb port disabled',
      '-c', 'tcl port disabled',
      '-c', 'telnet port disabled',
      '-f', slash(target.config),
      '-c', 'program {rtthread.elf} verify reset exit'
    ];
    this.append(`$ openocd ${args.join(' ')}\n# cwd: ${slash(bspPath)}\n\n`);

    let child = null;
    let settled = false;
    const finish = (code, signal, spawnError) => {
      if (settled) return;
      settled = true;
      clearTimeout(this.timer);
      this.timer = null;
      this._finish = null;
      if (this.child === child) this.child = null;
      if (this.current !== task) return;
      task.exitCode = typeof code === 'number' ? code : null;
      task.finishedAt = new Date().toISOString();
      task.durationMs = Math.max(0, Date.parse(task.finishedAt) - Date.parse(task.startedAt));
      if (signal) task.signal = signal;
      if (spawnError) {
        task.status = 'failed';
        task.error = `无法启动 OpenOCD: ${spawnError.message || String(spawnError)}`;
        task.stage = '下载失败';
      } else if (task.cancelRequested) {
        task.status = 'cancelled';
        task.error = '下载已取消';
        task.stage = '下载已取消';
      } else if (code === 0) {
        task.status = 'success';
        task.error = null;
        task.stage = '下载完成，目标已复位';
        task.progress = 100;
      } else {
        task.status = 'failed';
        task.error = (task.timedOut && task.error)
          ? task.error
          : summarizeFailure(task.log, `OpenOCD 退出码 ${code === null ? '未知' : code}`);
        task.stage = '下载失败';
      }
      try {
        if (child && child.stdout) child.stdout.destroy();
        if (child && child.stderr) child.stderr.destroy();
      } catch { /* ignore */ }
      this.onEvent('rtt:downloadEvent', {
        type: 'done',
        result: { ok: task.status === 'success', task: this.publicTask(), error: task.error || undefined }
      });
    };

    try {
      child = spawn(target.exe, args, {
        cwd: bspPath, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
      });
    } catch (err) {
      finish(null, null, err);
      return { ok: task.status === 'success', task: this.publicTask(), error: task.error };
    }
    this.child = child;
    this._finish = finish;
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    const onData = chunk => {
      this.append(chunk);
      this.observeOutput(chunk);
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.once('error', err => finish(null, null, err));
    child.once('close', (code, signal) => finish(code, signal, null));
    this.timer = setTimeout(() => {
      if (this.current !== task || task.status !== 'running') return;
      task.timedOut = true;
      task.error = `下载超时（${DOWNLOAD_TIMEOUT_MS / 1000} 秒），请检查 GD-Link / CMSIS-DAP 探针与目标板连接`;
      this.append(`\n[下载超时] 已等待 ${DOWNLOAD_TIMEOUT_MS / 1000} 秒，正在终止 OpenOCD…\n`);
      killTree(child);
    }, DOWNLOAD_TIMEOUT_MS);
    return { ok: true, task: this.publicTask() };
  }

  cancel() {
    const task = this.current;
    if (!task || task.status !== 'running') return { ok: true, task: this.publicTask() };
    task.cancelRequested = true;
    this.append('\n[下载] 已请求取消，正在终止 OpenOCD…\n');
    this.setStage('正在取消下载…', task.progress);
    const child = this.child;
    this.child = null;
    killTree(child);
    // 极端情况下 close 未触发时的兜底收尾
    setTimeout(() => {
      if (this.current === task && task.status === 'running' && this._finish) {
        this._finish(null, 'SIGTERM', null);
      }
    }, 2500).unref?.();
    return { ok: true, task: this.publicTask() };
  }

  dispose() {
    clearTimeout(this.timer);
    this.timer = null;
    killTree(this.child);
    this.child = null;
    this._finish = null;
  }
}

module.exports = { RttDownloadGateway };
