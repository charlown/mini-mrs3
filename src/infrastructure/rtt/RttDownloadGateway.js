// -*- coding: utf-8 -*-
/* 基础设施：GD32 固件下载网关（OpenOCD 标准 CMSIS-DAP / GDLink_CLI 原厂脚本 / GD-Link GDB Server + GDB/MI） */
'use strict';

const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { IRttDownloadGateway, assertImplements } = require('../../domain/repository');
const { RttDownloadTask, slash } = require('../../domain/model/Gd32Rtt');
const { Gd32ToolchainSelector } = require('../../domain/service/Gd32ToolchainSelector');
const { GdbMiClient } = require('./GdbMiClient');

const MAX_LOG_CHARS = 120000;
// 含 Flash 读回逐字节校验，耗时约为纯写入的 1.4 倍
const DOWNLOAD_TIMEOUT_MS = 180000;
const SERVER_READY_TIMEOUT_MS = 12000;
const SERVER_MAX_ATTEMPTS = 2;
// GD-Link GDB Server 内置 GDB RSP 监听端口（该版本不随 -port 参数变化）
const GD_LINK_GDB_PORT = 5099;
// GD32EmbeddedBuilder 同样使用这两个纯 ASCII 文件名，避免中文/空格路径影响 GDLink_CLI 解析
const GD_LINK_CLI_SCRIPT = 'gdlinkscript.gdlink';
const GD_LINK_CLI_HEX = 'gdlink-firmware.hex';
// OpenOCD dump_image 读回 Flash 的临时文件名（ASCII，位于 BSP 目录，校验后删除）
const OPENOCD_READBACK = 'gd32vf103-readback.bin';
// GD32VF103 FMC 起始地址、4 KB 分块与 1 KB 页大小（分块写入以输出真实字节进度）
const OPENOCD_FLASH_BASE = 0x08000000;
const OPENOCD_FLASH_CHUNK = 0x1000;
const OPENOCD_FLASH_SECTOR = 0x400;
const OPENOCD_FLASH_SCRIPT = 'gd32vf103-flash.tcl';
// OpenOCD 下载速率覆盖用的临时目标配置（位于 BSP 目录，下载结束即删除）
const OPENOCD_SPEED_CFG = 'gd32-openocd-speed.cfg';
const OPENOCD_PROGRESS_WRITE = 'GS_PROGRESS';
const OPENOCD_PROGRESS_READ = 'GS_PROGRESS_READ';

const BACKEND_LABEL = {
  'gdlink-cli': 'GDLink_CLI（原厂脚本烧录）',
  'gdlink-gdb-server': 'GD-Link GDB Server',
  openocd: 'OpenOCD'
};

function exists(p) { try { return fs.existsSync(p); } catch { return false; } }
function removeQuiet(p) { try { if (exists(p)) fs.unlinkSync(p); } catch { /* ignore */ } }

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

function waitForPort(port, timeoutMs, isAlive) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeoutMs;
    const attempt = () => {
      if (isAlive && !isAlive()) return reject(new Error('GD-Link GDB Server 已提前退出'));
      const sock = net.connect(port, '127.0.0.1');
      sock.once('connect', () => { sock.destroy(); resolve(); });
      sock.once('error', () => {
        sock.destroy();
        if (Date.now() >= deadline) return reject(new Error('等待 GD-Link GDB Server 端口就绪超时'));
        setTimeout(attempt, 250);
      });
    };
    attempt();
  });
}

/**
 * 判定 OpenOCD 失败是否发生在连接/探测阶段（尚未开始擦写 Flash）。
 * 仅此类失败允许自动降速重试，避免写入中途失败后重复擦写 Flash。
 */
function isOpenocdLinkStageFailure(log) {
  const text = cleanLog(log);
  if (/Programming Started|Programming Finished|Flash 写入完成/i.test(text)) return false;
  return /Examination failed|failed read at 0x[0-9a-f]+|JTAG scan chain interrogation failed|IR capture error|all zeroes|tap\/device not found|unable to find a matching .*device|no .*(cmsis|dap).*(found|device)|Error: init|init mode failed/i.test(text);
}

/** 从 OpenOCD 输出中提炼可读的失败原因（去掉冗长日志） */
function summarizeOpenocdFailure(log, fallback) {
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

/** 从 GD-Link GDB Server / GDB 输出中提炼可读的失败原因 */
function summarizeGdLinkFailure(log, fallback) {
  const text = cleanLog(log);
  if (/Wrong parameter|Failed to load|GDLink_Init failed|GDLink_Connect failed/i.test(text)) {
    return 'GD-Link GDB Server 参数或驱动加载失败（请检查 GDLink.dll 与芯片型号配置）';
  }
  if (/unable to find.*(gd-link|cmsis|dap)|no .*(probe|device).*found|connect failed|could not connect/i.test(text)) {
    return '未检测到 GD-Link 探针或目标芯片连接异常（请检查 USB 与 JTAG/SWD 连线）';
  }
  if (/等待 GD-Link GDB Server 端口就绪超时/i.test(text)) {
    return 'GD-Link GDB Server 未能连接目标芯片（请检查 GD-Link 探针与目标板连接，或重新插拔 USB）';
  }
  const lines = text.split('\n').map(s => s.trim()).filter(Boolean)
    .filter(l => !/^(Copyright|GNU gdb|License|This GDB|For bug|Find the GDB|Type |GD-Link GDB Server|we got a new connection|Info:)/i.test(l));
  const bad = lines.filter(l => /^(Error|Fail|Wrong parameter|.*failed|.*Timed out|.*timed out|\[提示\])/i.test(l));
  const picked = (bad.length ? bad.slice(-2) : lines.slice(-2)).join(' | ');
  return (picked || fallback || 'GD-Link GDB Server 下载失败').slice(0, 240);
}

/** 从 GDLink_CLI.exe（GD32EmbeddedBuilder 原厂烧录器）输出中提炼可读的失败原因 */
function summarizeGdLinkCliFailure(log, fallback) {
  const text = cleanLog(log);
  if (/The file is invalid/i.test(text)) {
    return 'GDLink_CLI 未能读取烧录脚本（请确认 GDLink_CLI.exe 与 GDLink.dll 位于同一目录且可写）';
  }
  if (/please set Part No|Init MCU Para failed/i.test(text)) {
    return 'GDLink_CLI 不支持所选芯片型号（请在设置中手动指定 GD-Link 芯片型号）';
  }
  if (/write protected/i.test(text)) {
    return '目标 Flash 写保护，无法烧录（请先解除读/写保护）';
  }
  if (/Auto connect failed|Fail to connect GD-Link|Connect failed|Fail to read MCU ID/i.test(text)) {
    return 'GD-Link 未能连接目标芯片（请检查 JTAG/SWD 连线、供电，或重新插拔 USB）';
  }
  if (/Erasing failed|Reset MCU failed|No data to be downloaded/i.test(text)) {
    return 'GDLink_CLI 擦除或写入 Flash 失败（请确认已编译生成固件且目标板状态正常）';
  }
  const lines = text.split('\n').map(s => s.trim()).filter(Boolean)
    .filter(l => !/^(GDLink_CLI|GD-Link>|Type '|Connected device number|    #\d|Current SN)/i.test(l));
  const bad = lines.filter(l => /^(ERROR|Fail|.*failed|.*invalid)/i.test(l));
  const picked = (bad.length ? bad.slice(-2) : lines.slice(-2)).join(' | ');
  return (picked || fallback || 'GDLink_CLI 下载失败').slice(0, 240);
}

class RttDownloadGateway {
  constructor({ repo, selector = new Gd32ToolchainSelector(), getConfig = () => ({}), onEvent = () => {} }) {
    this.repo = repo;
    this.selector = selector;
    this.getConfig = getConfig;
    this.onEvent = onEvent;
    this.current = null;
    this.child = null;
    this.gdbChild = null;
    this.timer = null;
    this.sequence = 0;
    this.scanTail = '';
    this.progressTail = '';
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

  /** 按 OpenOCD 输出推进阶段与真实字节百分比进度 */
  observeOutput(text) {
    if (!this.busy) return;
    const raw = cleanLog(text);
    this.scanTail = (this.scanTail + raw).slice(-2000);
    // 分块烧录逐块输出 GS_PROGRESS / GS_PROGRESS_READ，按真实已处理字节数映射百分比：
    // 启动 8% → 写入完成 70% → 读回完成 98% → 校验通过 100%
    this.progressTail = (this.progressTail + raw.replace(/\r\n?/g, '\n')).slice(-4096);
    const lines = this.progressTail.split('\n');
    this.progressTail = lines.pop() || '';
    for (const line of lines) {
      const m = line.match(/GS_PROGRESS(_READ)?\s+(\d+)\s+(\d+)/);
      if (!m) continue;
      const done = Number(m[2]);
      const total = Math.max(1, Number(m[3]));
      const ratio = Math.max(0, Math.min(1, done / total));
      if (m[1]) {
        this.setStage('Flash 读回校验中…', Math.min(99, 70 + Math.round(ratio * 28)));
        if (ratio >= 1) this.append(`# Flash 读回完成: ${done} B，正在逐字节比对…\n`);
      } else {
        this.setStage('擦除并写入 Flash…', Math.min(70, 8 + Math.round(ratio * 62)));
        if (ratio >= 1) this.append(`# Flash 写入完成: ${done} B\n`);
      }
    }
    if (/Programming Started/i.test(this.scanTail)) this.setStage('擦除并写入 Flash…', 45);
    if (/Programming Finished/i.test(this.scanTail)) this.setStage('校验固件…', 78);
    if (/Verified OK/i.test(this.scanTail)) this.setStage('校验通过，Flash 读回比对中…', 90);
    if (/Resetting Target/i.test(this.scanTail)) this.setStage('复位目标…', 96);
    if (/shutdown command invoked/i.test(this.scanTail)) this.setStage('收尾…', 98);
  }

  /** 按 GD-Link GDB Server 输出推进阶段 */
  observeGdLinkOutput(text) {
    if (!this.busy) return;
    this.scanTail = (this.scanTail + String(text || '')).slice(-2000);
    if (/Info:\s*Part No:/i.test(this.scanTail)) this.setStage('已识别目标芯片，正在写入…', 45);
    if (/Info:\s*Erase Successfully/i.test(this.scanTail)) this.setStage('擦除并写入 Flash…', 62);
    if (/Info:\s*Download Successfully/i.test(this.scanTail)) this.setStage('下载完成，启动目标…', 92);
  }

  /** 按 GDLink_CLI 输出推进阶段 */
  observeGdLinkCliOutput(text) {
    if (!this.busy) return;
    this.scanTail = (this.scanTail + String(text || '')).slice(-2000);
    if (/Target Device:/i.test(this.scanTail)) this.setStage('已识别目标芯片，正在烧录…', 45);
    if (/Connect successfully/i.test(this.scanTail)) this.setStage('已连接目标芯片…', 35);
    if (/Loading binary file|Flash Download:/i.test(this.scanTail)) this.setStage('擦除并写入 Flash…', 70);
    if (/reset|Reset operation completed/i.test(this.scanTail)) this.setStage('下载完成，复位目标…', 92);
  }

  /** 解析工具链目录内的 objcopy（生成 Intel HEX 给 GDLink_CLI 使用） */
  resolveObjcopy(bsp, environment) {
    const tcs = (environment && environment.toolchains) || [];
    const tc = typeof environment?.toolchain === 'function'
      ? environment.toolchain(bsp.toolchainKey)
      : tcs.find(t => t.key === bsp.toolchainKey);
    if (!tc) return null;
    const fromCompiler = String(tc.compiler || '').replace(/-gcc\.exe$/i, '-objcopy.exe');
    if (fromCompiler && exists(fromCompiler)) return fromCompiler;
    const candidates = ['riscv-none-embed-objcopy.exe', 'riscv-none-elf-objcopy.exe', 'riscv-nuclei-elf-objcopy.exe', 'arm-none-eabi-objcopy.exe'];
    for (const name of candidates) {
      const p = path.join(tc.binDir || '', name);
      if (exists(p)) return p;
    }
    return null;
  }

  /** 决定下载后端：优先 OpenOCD 标准 CMSIS-DAP，用户显式选择原厂后端时再按 CLI -> GDB Server -> OpenOCD 回退 */
  plan(bsp, environment, config) {
    const requested = this.selector.downloadBackend(bsp, config);
    const device = this.selector.gdLinkPartNo(bsp, config);
    const cli = this.repo.resolveGdLinkCli(environment);
    const gdlink = this.repo.resolveGdLinkGdbServer(environment);
    const objcopy = this.resolveObjcopy(bsp, environment);
    const tcs = (environment && environment.toolchains) || [];
    const tc = typeof environment?.toolchain === 'function'
      ? environment.toolchain(bsp.toolchainKey)
      : tcs.find(t => t.key === bsp.toolchainKey);
    const gdb = tc && tc.debugger;
    const cliReady = !!(cli && device && objcopy);
    const gdlinkReady = !!(gdlink && device && gdb && exists(gdb));
    const target = this.repo.resolveOpenocdTarget(bsp, environment);
    const ocdReady = !!target;

    if (requested === 'gdlink-cli') {
      if (cliReady) return { backend: 'gdlink-cli', cli, device, objcopy };
      if (ocdReady) return {
        backend: 'openocd', target,
        note: '# GDLink_CLI 或 objcopy 不可用，已自动回退 OpenOCD 标准 CMSIS-DAP\n'
      };
      if (gdlinkReady) return {
        backend: 'gdlink-gdb-server', server: gdlink, device, gdb,
        note: '# GDLink_CLI 或 objcopy 不可用，已自动回退 GD-Link GDB Server\n'
      };
      return { backend: 'gdlink-cli', error: '未找到可用的 GDLink_CLI.exe（含 GDLink.dll）、objcopy 或芯片型号' };
    }
    if (requested === 'gdlink-gdb-server') {
      if (gdlinkReady) return { backend: 'gdlink-gdb-server', server: gdlink, device, gdb };
      if (ocdReady) return {
        backend: 'openocd', target,
        note: '# GD-Link GDB Server 不可用，已自动回退 OpenOCD 标准 CMSIS-DAP\n'
      };
      if (cliReady) return {
        backend: 'gdlink-cli', cli, device, objcopy,
        note: '# GD-Link GDB Server 不可用，已自动回退 GDLink_CLI 原厂脚本烧录\n'
      };
      return { backend: 'gdlink-gdb-server', error: '未找到可用的 GD-Link GDB Server（含 GDLink.dll）、芯片型号或匹配 GDB' };
    }
    if (ocdReady) return { backend: 'openocd', target };
    if (gdlinkReady) return {
      backend: 'gdlink-gdb-server', server: gdlink, device, gdb,
      note: '# OpenOCD 目标配置缺失，已自动使用 GD-Link GDB Server\n'
    };
    if (cliReady) return {
      backend: 'gdlink-cli', cli, device, objcopy,
      note: '# OpenOCD 与 GDB Server 不可用，已自动使用 GDLink_CLI 原厂脚本烧录\n'
    };
    return { backend: 'openocd', error: `未找到 ${bsp.name} 对应的 OpenOCD CMSIS-DAP 配置或 GD-Link 下载工具` };
  }

  start(bsp, environment) {
    if (this.busy) return { ok: false, error: '已有下载任务正在进行', task: this.publicTask() };
    const bspPath = path.resolve(bsp.path);
    const elfPath = path.join(bspPath, 'rtthread.elf');
    const binPath = path.join(bspPath, 'rtthread.bin');
    if (!exists(elfPath)) {
      return { ok: false, error: '请先编译该 BSP 生成 rtthread.elf', task: this.publicTask() };
    }
    const plan = this.plan(bsp, environment, this.getConfig() || {});
    const task = new RttDownloadTask({
      id: ++this.sequence, bspId: bsp.id, bspName: bsp.name, bspPath: slash(bspPath),
      elf: { path: slash(elfPath), size: fs.statSync(elfPath).size },
      flashSize: exists(binPath) ? fs.statSync(binPath).size : null,
      status: 'running', startedAt: new Date().toISOString(),
      stage: plan.backend === 'gdlink-cli' ? '准备 GDLink_CLI 烧录脚本…'
        : (plan.backend === 'gdlink-gdb-server' ? '连接 GD-Link GDB Server…' : '连接 CMSIS-DAP 探针…'),
      progress: 8, backend: plan.backend
    });
    this.current = task;
    this.scanTail = '';
    this.progressTail = '';
    this.emit('start', { action: 'download', project: bsp.name, bspId: bsp.id, backend: plan.backend });

    let settled = false;
    const finish = (code, signal, spawnError) => {
      if (settled) return;
      settled = true;
      clearTimeout(this.timer);
      this.timer = null;
      this._finish = null;
      this.child = null;
      this.gdbChild = null;
      if (this.current !== task) return;
      task.exitCode = typeof code === 'number' ? code : null;
      task.finishedAt = new Date().toISOString();
      task.durationMs = Math.max(0, Date.parse(task.finishedAt) - Date.parse(task.startedAt));
      if (signal) task.signal = signal;
      if (spawnError) {
        task.status = 'failed';
        task.error = `无法启动下载进程: ${spawnError.message || String(spawnError)}`;
        task.stage = '下载失败';
      } else if (task.cancelRequested) {
        task.status = 'cancelled';
        task.error = '下载已取消';
        task.stage = '下载已取消';
      } else if (task.verifyError) {
        // Flash 读回校验或探针证据链不通过时，即使进程退出码为 0 也判定失败
        task.status = 'failed';
        task.error = task.verifyError;
        task.stage = '下载失败';
      } else if (code === 0) {
        // OpenOCD 个别配置会在未完成写入时正常退出：分块模式以 Flash 读回强校验为准，
        // 单次 program 模式需同时确认写入与校验标记
        const ocdIncomplete = plan.backend === 'openocd' && !task.verified
          && !(task.log.includes('Programming Finished') && task.log.includes('Verified OK'));
        if (ocdIncomplete) {
          task.status = 'failed';
          task.error = summarizeOpenocdFailure(task.log, 'OpenOCD 未报告 Flash 写入完成与校验通过');
          task.stage = '下载失败';
        } else {
          task.status = 'success';
          task.error = null;
          task.stage = task.verified ? '下载完成，Flash 读回校验通过' : '下载完成，目标已启动';
          task.progress = 100;
        }
      } else {
        task.status = 'failed';
        task.error = (task.timedOut && task.error)
          ? task.error
          : (plan.backend === 'gdlink-cli'
            ? summarizeGdLinkCliFailure(task.log, `GDLink_CLI 退出码 ${code === null ? '未知' : code}`)
            : (plan.backend === 'gdlink-gdb-server'
              ? summarizeGdLinkFailure(task.log, `GD-Link GDB Server 退出码 ${code === null ? '未知' : code}`)
              : summarizeOpenocdFailure(task.log, `OpenOCD 退出码 ${code === null ? '未知' : code}`)));
        task.stage = '下载失败';
      }
      this.onEvent('rtt:downloadEvent', {
        type: 'done',
        result: { ok: task.status === 'success', task: this.publicTask(), error: task.error || undefined }
      });
    };
    this._finish = finish;

    if (plan.error) {
      this.append(`# 下载后端: ${BACKEND_LABEL[plan.backend] || plan.backend}\n${plan.error}\n`);
      finish(1, null, null);
      return { ok: false, error: plan.error, task: this.publicTask() };
    }
    this.append(`# 指定 BSP: ${bsp.name} (${bsp.id})\n# 固件: ${slash(elfPath)}\n`);
    this.append(`# 下载后端: ${BACKEND_LABEL[plan.backend] || plan.backend}\n`);
    if (plan.note) this.append(plan.note);

    this.timer = setTimeout(() => {
      if (this.current !== task || task.status !== 'running') return;
      task.timedOut = true;
      task.error = `下载超时（${DOWNLOAD_TIMEOUT_MS / 1000} 秒），请检查 GD-Link / CMSIS-DAP 探针与目标板连接`;
      this.append(`\n[下载超时] 已等待 ${DOWNLOAD_TIMEOUT_MS / 1000} 秒，正在终止下载进程…\n`);
      killTree(this.child);
      killTree(this.gdbChild);
    }, DOWNLOAD_TIMEOUT_MS);

    if (plan.backend === 'gdlink-cli') {
      this.startGdLinkCli(bsp, bspPath, elfPath, plan, task, finish);
    } else if (plan.backend === 'gdlink-gdb-server') {
      this.startGdLink(bsp, bspPath, elfPath, plan, task, finish);
    } else {
      this.startOpenocd(bspPath, plan.target, task, finish);
    }
    return { ok: true, task: this.publicTask() };
  }

  /**
   * GD32EmbeddedBuilder 原厂 RISC-V 烧录方式：GDLink_CLI.exe -commandfile gdlinkscript.gdlink
   * 由 objcopy 将 rtthread.elf 转为 Intel HEX（携带 Flash 地址），脚本按 sd/connect/load/halt/reset/q 执行。
   */
  startGdLinkCli(bsp, bspPath, elfPath, plan, task, finish) {
    const cliDir = plan.cli.dir;
    const scriptPath = path.join(cliDir, GD_LINK_CLI_SCRIPT);
    const hexPath = path.join(cliDir, GD_LINK_CLI_HEX);
    const args = this.selector.gdLinkCliArgs(GD_LINK_CLI_SCRIPT);
    let settled = false;
    const cleanup = () => { removeQuiet(scriptPath); removeQuiet(hexPath); };
    const done = code => {
      if (settled) return;
      settled = true;
      cleanup();
      this.child = null;
      finish(code, null, null);
    };

    const run = async () => {
      this.append(`$ ${slash(plan.objcopy)} -O ihex ${slash(elfPath)} ${GD_LINK_CLI_HEX}\n# cwd: ${slash(cliDir)}\n`);
      const conv = spawnSync(plan.objcopy, ['-O', 'ihex', slash(elfPath), GD_LINK_CLI_HEX], {
        cwd: cliDir, windowsHide: true, encoding: 'utf8', timeout: 30000
      });
      if (conv.error || conv.status !== 0) {
        throw new Error(`objcopy 生成 Intel HEX 失败: ${cleanLog((conv.stderr || conv.stdout || conv.error && conv.error.message || '')).trim() || `exit ${conv.status}`}`);
      }
      const hexText = fs.readFileSync(hexPath, 'ascii');
      const hexBytes = [...hexText.matchAll(/^:([0-9A-Fa-f]{2})/gm)].reduce((n, m) => n + parseInt(m[1], 16), 0);
      if (hexBytes > 0) {
        task.loadSize = hexBytes;
        if (!task.flashSize) task.flashSize = hexBytes;
      }
      this.append(`# Intel HEX 镜像: ${hexBytes} B，芯片型号: ${plan.device}\n\n`);

      for (let attempt = 0; attempt < 2; attempt++) {
        const connectUnderReset = attempt > 0;
        const lines = this.selector.gdLinkCliScriptLines({
          device: plan.device, hexName: GD_LINK_CLI_HEX, connectUnderReset
        });
        fs.writeFileSync(scriptPath, lines.join('\r\n'), 'ascii');
        this.setStage(connectUnderReset ? '连接-under-reset 重试烧录…' : '运行 GDLink_CLI 烧录脚本…', 20);
        this.append(`$ GDLink_CLI.exe ${args.join(' ')}\n${lines.join('\n')}\n`);
        const result = await new Promise(resolve => {
          let child;
          try {
            child = spawn(plan.cli.exe, args, {
              cwd: cliDir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
            });
          } catch (err) { resolve({ code: 1, error: err }); return; }
          this.child = child;
          let log = '';
          const onData = chunk => {
            log += String(chunk || '');
            this.append(chunk);
            this.observeGdLinkCliOutput(chunk);
          };
          child.stdout.setEncoding('utf8');
          child.stderr.setEncoding('utf8');
          child.stdout.on('data', onData);
          child.stderr.on('data', onData);
          child.once('error', err => resolve({ code: 1, error: err, log }));
          child.once('close', (code, signal) => resolve({ code, signal, log }));
        });
        const text = cleanLog(result.log);
        const ok = result.code === 0
          && /Connect(ed)? successfully/i.test(text)
          && /Loading binary file/i.test(text)
          && !/(Fail to |failed|ERROR:|The file is invalid|No data to be downloaded|write protected)/i.test(text);
        if (ok) { done(0); return; }
        if (settled || task.cancelRequested || task.timedOut) { done(1); return; }
        if (attempt === 0) {
          this.append(`\n[提示] GDLink_CLI 首次烧录未成功，正在以 SetConnectUnderReset 1 重试…\n`);
          await new Promise(r => setTimeout(r, 700));
        } else {
          done(1);
          return;
        }
      }
    };
    run().catch(err => { if (!settled) { this.append(`\n${err.message || String(err)}\n`); done(1); } });
  }

  /** GD-Link 原厂 GDB Server + GDB/MI 下载（不依赖 OpenOCD 目标配置） */
  startGdLink(bsp, bspPath, elfPath, plan, task, finish) {
    let serverChild = null;
    let gdbChild = null;
    let mi = null;
    let settled = false;
    let finishing = false;
    const done = (code, error) => {
      if (settled) return;
      settled = true;
      killTree(gdbChild);
      killTree(serverChild);
      if (error) this.append(`\n${error}\n`);
      finish(code, null, null);
    };
    const fail = err => done(1, err && err.message ? err.message : String(err));

    const startServer = async attempt => {
      const args = this.selector.gdLinkServerArgs(bsp, plan.device,
        attempt > 0 ? { speedKhz: 100, connectUnderReset: true } : {});
      this.append(`$ GDLinkGDBServer.exe ${args.join(' ')}\n# cwd: ${slash(plan.server.dir)}\n# GDB RSP 端口: ${GD_LINK_GDB_PORT}\n\n`);
      const child = spawn(plan.server.exe, args, {
        cwd: plan.server.dir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
      });
      serverChild = child;
      this.child = child;
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      const onServerData = chunk => { this.append(chunk); this.observeGdLinkOutput(chunk); };
      child.stdout.on('data', onServerData);
      child.stderr.on('data', onServerData);
      let starting = true;
      let exited = false;
      child.once('error', err => { if (!settled && !starting) fail(err); });
      child.once('close', (code, signal) => {
        exited = true;
        if (!settled && !starting && !finishing && !task.cancelRequested && !task.timedOut) {
          fail(new Error(`GD-Link GDB Server 提前退出（${code === null ? signal || '未知' : code}）`));
        }
      });
      try {
        await waitForPort(GD_LINK_GDB_PORT, SERVER_READY_TIMEOUT_MS, () => !exited && child.exitCode === null);
      } catch (err) {
        starting = false;
        throw err;
      }
      starting = false;
      return child;
    };

    const launchGdb = async () => {
      let lastErr = null;
      for (let attempt = 0; attempt < SERVER_MAX_ATTEMPTS; attempt++) {
        try { await startServer(attempt); lastErr = null; break; }
        catch (err) {
          lastErr = err;
          if (settled || task.cancelRequested || task.timedOut) return;
          killTree(serverChild);
          serverChild = null;
          this.child = null;
          if (attempt + 1 < SERVER_MAX_ATTEMPTS) {
            this.append('\n[提示] 首次连接未就绪，正在尝试连接-under-reset / 100 kHz 重试…\n');
            await new Promise(r => setTimeout(r, 700));
          }
        }
      }
      if (lastErr) { fail(lastErr); return; }
      if (settled) return;
      this.setStage('连接 GDB 客户端…', 20);
      this.append(`\n$ ${slash(plan.gdb)} --interpreter=mi2 --nx --nh\n`);
      gdbChild = spawn(plan.gdb, ['--interpreter=mi2', '--nx', '--nh'], {
        cwd: bspPath, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, PYTHONIOENCODING: 'utf-8' }
      });
      this.gdbChild = gdbChild;
      // 连接建立时 GDB 会打印目标当前停机位置（尚未烧录，属于无关信息），
      // 且部分 GD-Link GDB Server 握手阶段会产生非致命的 packet error 提示。
      let connecting = true;
      const forwardGdbText = raw => {
        for (const line of cleanLog(raw).split('\n')) {
          if (!line.trim()) continue;
          if (/Ignoring packet error/i.test(line)) continue;
          if (connecting && /^(?:(?:0x[0-9a-fA-F]+\s+in\s+)?[A-Za-z_][A-Za-z0-9_]*\s*\(|\d+\s+)/.test(line)) continue;
          this.append(`${line}\n`);
        }
      };
      mi = new GdbMiClient(gdbChild, {
        onRecord: record => {
          if (record.type === 'console' || record.type === 'target' || record.type === 'log') {
            if (record.text) forwardGdbText(record.text);
          }
        },
        onStderr: chunk => forwardGdbText(chunk)
      });
      gdbChild.once('error', err => { if (!settled) fail(err); });
      gdbChild.once('close', (code, signal) => {
        if (!settled && !finishing && !task.cancelRequested && !task.timedOut) {
          fail(new Error(`GDB 客户端提前退出（${code === null ? signal || '未知' : code}）`));
        }
      });
      const step = async (cmd, ms) => {
        const res = await mi.send(cmd, { timeoutMs: ms });
        if (res.class === 'error') throw new Error(res.results.msg || `GDB 拒绝命令: ${cmd}`);
        return res;
      };
      await step('-gdb-set mi-async on', 8000);
      await step(`-file-exec-and-symbols "${slash(elfPath)}"`, 15000);
      this.setStage('连接目标芯片…', 28);
      // 使用 target remote（而非 extended-remote）：GD-Link GDB Server 1.7.x 在
      // extended-remote 握手时会返回非预期停止包，导致 GDB 打印 "Ignoring packet error"。
      await step(`-target-select remote 127.0.0.1:${GD_LINK_GDB_PORT}`, 25000);
      connecting = false;
      this.setStage('擦除并写入 Flash…', 50);
      const loaded = await step('-target-download', 90000);
      const loadSize = Number(loaded.results && loaded.results['load-size']);
      if (Number.isFinite(loadSize) && loadSize > 0) {
        task.loadSize = loadSize;
        if (!task.flashSize) task.flashSize = loadSize;
        this.append(`# 实际写入 Flash: ${loadSize} B\n`);
      }
      this.setStage('启动目标程序…', 95);
      try { await step('-exec-continue', 8000); }
      catch (err) { this.append(`\n[提示] 下载成功，但自动启动目标失败: ${err.message}\n`); }
      // 先 detach 让 GDB Server 释放 CMSIS-DAP / JTAG 链路，再结束进程，避免连续下载时探针忙
      finishing = true;
      if (mi && !mi.closed) {
        try { await mi.send('-target-detach', { timeoutMs: 1500 }); } catch { /* ignore */ }
      }
      done(0, null);
    };
    launchGdb().catch(err => { if (!settled) fail(err); });
  }

  /**
   * 生成 4 KB 分块镜像与 OpenOCD Tcl 烧录脚本：
   * 逐块 write_image / dump_image 并 echo 进度标记，供 UI 显示真实字节百分比与读回校验。
   */
  prepareChunkedFlash(bspPath, image) {
    const total = image.length;
    const count = Math.ceil(total / OPENOCD_FLASH_CHUNK);
    const files = [];
    const readbackFiles = [];
    const scriptPath = path.join(bspPath, OPENOCD_FLASH_SCRIPT);
    const lines = [
      'adapter speed 1000',
      'init',
      'halt',
      `flash erase_sector 0 0 ${Math.ceil(total / OPENOCD_FLASH_SECTOR) - 1}`
    ];
    const addrHex = addr => `0x${addr.toString(16).toUpperCase().padStart(8, '0')}`;
    let done = 0;
    for (let i = 0; i < count; i++) {
      const part = image.subarray(i * OPENOCD_FLASH_CHUNK, (i + 1) * OPENOCD_FLASH_CHUNK);
      const name = `gd32vf103-chunk-${String(i).padStart(2, '0')}.bin`;
      fs.writeFileSync(path.join(bspPath, name), part);
      files.push(path.join(bspPath, name));
      readbackFiles.push(path.join(bspPath, `gd32vf103-rb-${String(i).padStart(2, '0')}.bin`));
      lines.push(`flash write_image ${name} ${addrHex(OPENOCD_FLASH_BASE + i * OPENOCD_FLASH_CHUNK)} bin`);
      done += part.length;
      lines.push(`echo "${OPENOCD_PROGRESS_WRITE} ${done} ${total}"`);
    }
    done = 0;
    for (let i = 0; i < count; i++) {
      const len = Math.min(OPENOCD_FLASH_CHUNK, total - i * OPENOCD_FLASH_CHUNK);
      const rbName = `gd32vf103-rb-${String(i).padStart(2, '0')}.bin`;
      lines.push(`dump_image ${rbName} ${addrHex(OPENOCD_FLASH_BASE + i * OPENOCD_FLASH_CHUNK)} ${len}`);
      done += len;
      lines.push(`echo "${OPENOCD_PROGRESS_READ} ${done} ${total}"`);
    }
    lines.push('reset', 'exit');
    fs.writeFileSync(scriptPath, lines.join('\n') + '\n', 'ascii');
    return { scriptPath, files, readbackFiles, total };
  }

  /**
   * 按指定速率覆盖目标 cfg 中的 adapter speed 并写入临时 cfg（位于 BSP 目录），
   * 使定制 cfg 内置的 init 执行时即采用新速率。目标 cfg 无 adapter speed 行时返回 null。
   */
  writeOpenocdSpeedConfig(configPath, speedKhz, outPath) {
    let text = '';
    try { text = fs.readFileSync(configPath, 'utf8'); } catch { return null; }
    if (!/^\s*adapter\s+speed\s+\S+/m.test(text)) return null;
    const patched = text.replace(/^(\s*adapter\s+speed\s+)\S+/gm, `$1${Math.round(speedKhz)}`);
    fs.writeFileSync(outPath, patched, 'utf8');
    return outPath;
  }

  /**
   * OpenOCD 标准 CMSIS-DAP 烧录（GD32VF103 走 interface/cmsis-dap.cfg + target/gd32vf103.cfg）。
   * cwd 固定在 BSP 目录，使用相对文件名，避免中文/空格路径在 Tcl 中的转义问题。
   * 部分定制目标配置末尾自带 init，因此 gdb/tcl/telnet port 必须在 -f 之前设置。
   * GD32VF103 按 4 KB 分块写入/读回并输出真实字节进度；写后强制读回 Flash 逐字节比对，确认真实写入。
   * GD32VW55x 通过临时 cfg 覆盖 adapter speed（默认 12000 kHz），连接/探测阶段失败时按速度阶梯自动降速重试。
   */
  startOpenocd(bspPath, target, task, finish) {
    const binPath = path.join(bspPath, 'rtthread.bin');
    const readbackPath = path.join(bspPath, OPENOCD_READBACK);
    const speedCfgPath = path.join(bspPath, OPENOCD_SPEED_CFG);
    const commands = target.commands && target.commands.length
      ? target.commands : ['program {rtthread.elf} verify reset exit'];
    const chunked = commands.some(c => String(c).includes('{chunkedFlashVerify}'));
    const verifyReadback = chunked || commands.some(c => String(c).includes('{readback}'));
    let image = null;
    let prepared = null;
    if (verifyReadback) {
      if (!exists(binPath)) {
        task.verifyError = '未找到 rtthread.bin，无法执行 Flash 读回校验（请先编译该 BSP）';
        finish(1, null, null);
        return;
      }
      image = fs.readFileSync(binPath);
      removeQuiet(readbackPath);
      if (!image.length) {
        task.verifyError = 'rtthread.bin 为空，无法执行 Flash 读回校验';
        finish(1, null, null);
        return;
      }
      if (chunked) prepared = this.prepareChunkedFlash(bspPath, image);
    }
    // 分块脚本自带固定速率，不参与速度覆盖/重试；其余目标按 speedFallbackKhz 阶梯（null = cfg 默认）
    const speedPlan = chunked
      ? [null]
      : (Array.isArray(target.speedFallbackKhz) && target.speedFallbackKhz.length
        ? target.speedFallbackKhz
        : [target.speedKhz ?? null]);
    let attemptIndex = 0;
    let settled = false;
    const cleanup = () => {
      removeQuiet(readbackPath);
      removeQuiet(speedCfgPath);
      if (prepared) {
        for (const p of prepared.files) removeQuiet(p);
        for (const p of prepared.readbackFiles) removeQuiet(p);
        removeQuiet(prepared.scriptPath);
      }
    };
    const finishAll = (code, signal, spawnError) => {
      if (settled) return;
      settled = true;
      let verify = { ok: true, reason: '' };
      if (!spawnError && !task.cancelRequested && !task.timedOut && verifyReadback) {
        if (prepared) {
          const parts = [];
          for (const p of prepared.readbackFiles) {
            if (!exists(p)) break;
            parts.push(fs.readFileSync(p));
          }
          fs.writeFileSync(readbackPath, Buffer.concat(parts));
          verify = this.verifyOpenocdReadback(task.log, image, readbackPath, { chunked: true });
        } else {
          verify = this.verifyOpenocdReadback(task.log, image, readbackPath);
        }
      }
      if (verify.ok) {
        if (verifyReadback) {
          task.verified = true;
          task.verifiedBytes = image.length;
          task.loadSize = image.length;
          this.append(`# Flash 读回校验通过: ${image.length} B 与 rtthread.bin 完全一致（真实写入已确认）\n`);
        }
      } else {
        task.verifyError = verify.reason;
        this.append(`\n[Flash 读回校验失败] ${verify.reason}\n`);
      }
      cleanup();
      finish(verify.ok ? code : 1, signal, spawnError);
    };
    const runAttempt = () => {
      const speedKhz = speedPlan[attemptIndex];
      removeQuiet(speedCfgPath);
      const args = [
        '-s', slash(target.scripts),
        '-c', 'gdb port disabled',
        '-c', 'tcl port disabled',
        '-c', 'telnet port disabled'
      ];
      if (target.interface) args.push('-f', slash(target.interface));
      let configPath = slash(target.config);
      let speedApplied = false;
      if (speedKhz !== null && speedKhz !== undefined) {
        const patched = this.writeOpenocdSpeedConfig(target.config, speedKhz, speedCfgPath);
        if (patched) { configPath = slash(patched); speedApplied = true; }
      }
      args.push('-f', configPath);
      if (prepared) {
        args.push('-f', slash(prepared.scriptPath));
      } else {
        for (const cmd of commands) {
          args.push('-c', String(cmd)
            .replace(/\{readback\}/g, OPENOCD_READBACK)
            .replace(/\{imageSize\}/g, image ? String(image.length) : '0'));
        }
      }
      this.append(`$ openocd ${args.join(' ')}\n# cwd: ${slash(bspPath)}\n`);
      if (speedKhz !== null && speedKhz !== undefined) {
        this.append(speedApplied
          ? `# OpenOCD adapter speed: ${speedKhz} kHz（覆盖目标配置默认值）\n\n`
          : `# 目标配置无 adapter speed 行，请求的 ${speedKhz} kHz 未生效，沿用默认速度\n\n`);
      } else {
        this.append('\n');
      }
      let attemptSettled = false;
      const attemptDone = (code, signal, spawnError) => {
        if (attemptSettled || settled) return;
        attemptSettled = true;
        const canRetry = !spawnError && !task.cancelRequested && !task.timedOut
          && attemptIndex < speedPlan.length - 1
          && isOpenocdLinkStageFailure(task.log);
        if (canRetry) {
          attemptIndex += 1;
          const nextKhz = speedPlan[attemptIndex];
          this.append(`\n[自动降速重试] 连接/探测阶段失败，改用 ${nextKhz === null || nextKhz === undefined ? '目标配置默认速率' : `${nextKhz} kHz`} 重试…\n`);
          this.scanTail = '';
          this.progressTail = '';
          this.setStage('连接重试中（自动降速）…', 12);
          runAttempt();
          return;
        }
        finishAll(code, signal, spawnError);
      };
      let child = null;
      try {
        child = spawn(target.exe, args, {
          cwd: bspPath, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
        });
      } catch (err) { attemptDone(null, null, err); return; }
      this.child = child;
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      const onData = chunk => {
        this.append(chunk);
        this.observeOutput(chunk);
      };
      child.stdout.on('data', onData);
      child.stderr.on('data', onData);
      child.once('error', err => attemptDone(null, null, err));
      child.once('close', (code, signal) => attemptDone(code, signal, null));
    };
    runAttempt();
  }

  /**
   * 校验 OpenOCD 输出与 Flash 读回内容，确认 USB 探针通信与真实写入同时成立。
   * 仅凭文本标记不足以证明发生了真实 USB 事务，必须同时核对逐块进度标记与读回内容。
   */
  verifyOpenocdReadback(logText, image, readbackPath, opts = {}) {
    const text = cleanLog(logText);
    if (!/CMSIS-DAP:\s*Interface ready/i.test(text)) {
      return { ok: false, reason: 'CMSIS-DAP 探针未就绪（未检测到 USB 通信）：请检查 GD-Link 与 USB Packet Viewer 串接、USB 连接与驱动' };
    }
    if (!/JTAG tap:\s*gd32vf103\.cpu tap\/device found/i.test(text)) {
      return { ok: false, reason: '未识别 GD32VF103 RISC-V 调试目标（JTAG tap 未找到）：请检查 JTAG 连线与目标板供电' };
    }
    if (opts && opts.chunked) {
      const doneMark = `${image.length} ${image.length}`;
      if (!text.includes(`${OPENOCD_PROGRESS_WRITE} ${doneMark}`)) {
        return { ok: false, reason: 'OpenOCD 未报告全部分块写入完成：请检查目标芯片 Flash 状态与写保护' };
      }
      if (!text.includes(`${OPENOCD_PROGRESS_READ} ${doneMark}`)) {
        return { ok: false, reason: 'OpenOCD 未报告全部分块读回完成：无法确认真实写入' };
      }
    } else {
      if (!/Programming Started/i.test(text) || !/Programming Finished/i.test(text)) {
        return { ok: false, reason: 'OpenOCD 未报告 Flash 写入完成：请检查目标芯片 Flash 状态与写保护' };
      }
      if (!/Verified OK/i.test(text)) {
        return { ok: false, reason: 'OpenOCD 固件校验未通过：Flash 内容与镜像不一致' };
      }
    }
    if (!exists(readbackPath)) {
      return { ok: false, reason: `Flash 读回文件未生成（${OPENOCD_READBACK}），无法确认真实写入` };
    }
    let actual;
    try { actual = fs.readFileSync(readbackPath); }
    catch (err) { return { ok: false, reason: `无法读取 Flash 读回文件: ${err.message}` }; }
    if (actual.length !== image.length) {
      return { ok: false, reason: `Flash 读回长度不符：镜像 ${image.length} B，读回 ${actual.length} B，未完整写入` };
    }
    let diff = 0;
    let first = -1;
    for (let i = 0; i < image.length; i++) {
      if (image[i] !== actual[i]) {
        if (first < 0) first = i;
        diff++;
      }
    }
    if (diff) {
      return { ok: false, reason: `Flash 读回校验失败：${diff} 字节不一致（首处偏移 0x${first.toString(16)}），未真实写入` };
    }
    return { ok: true };
  }

  cancel() {
    const task = this.current;
    if (!task || task.status !== 'running') return { ok: true, task: this.publicTask() };
    task.cancelRequested = true;
    this.append('\n[下载] 已请求取消，正在终止下载进程…\n');
    this.setStage('正在取消下载…', task.progress);
    killTree(this.child);
    killTree(this.gdbChild);
    this.child = null;
    this.gdbChild = null;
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
    killTree(this.gdbChild);
    this.child = null;
    this.gdbChild = null;
    this._finish = null;
  }
}

module.exports = { RttDownloadGateway, isOpenocdLinkStageFailure };
