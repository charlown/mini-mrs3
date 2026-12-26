// -*- coding: utf-8 -*-
/* 基础设施：GD32 工作区 OpenOCD + 工作区 toolchain 内 GDB 的 RT-Thread 调试网关 */
'use strict';

const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const { IRttDebugGateway, assertImplements } = require('../../domain/repository');
const { slash } = require('../../domain/model/Gd32Rtt');
const { GdbMiClient } = require('./GdbMiClient');
const tcEnv = require('../toolchain/ToolchainEnvironment');

const ACTIVE = new Set(['starting', 'running', 'paused']);
const MAX_LOG_CHARS = 90000;

function exists(p) { try { return fs.existsSync(p); } catch { return false; } }
function cleanLog(text) {
  return String(text || '').replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\r\n?/g, '\n').replace(/\u0000/g, '');
}
function freeTcpPort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const addr = probe.address();
      const port = addr && typeof addr === 'object' ? addr.port : null;
      probe.close(err => err ? reject(err) : resolve(port));
    });
  });
}
function killTree(child) {
  if (!child || !child.pid) return;
  if (process.platform === 'win32') {
    const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    killer.unref();
  } else {
    try { child.kill('SIGTERM'); } catch { /* already gone */ }
  }
}
function numberOrNull(v) { const n = Number(v); return Number.isFinite(n) ? n : null; }
function frameFromMi(frame) {
  return frame ? {
    function: frame.func || '??',
    file: frame.file || null,
    fullname: frame.fullname || frame.file || null,
    line: numberOrNull(frame.line),
    address: frame.addr || null
  } : null;
}
function breakpointFromMi(bkpt, fallback) {
  return {
    id: String(bkpt.number),
    spec: String(bkpt['original-location'] || fallback || ''),
    function: bkpt.func || null,
    file: bkpt.fullname || bkpt.file || null,
    line: numberOrNull(bkpt.line),
    address: bkpt.addr || null,
    enabled: bkpt.enabled !== 'n'
  };
}
function normalizeBreakpointSpec(location) {
  const v = typeof location === 'string' ? location.trim() : '';
  if (!v || v.length > 180) return null;
  if (/^\*0x[0-9a-fA-F]+$/.test(v)) return v;
  return /^[A-Za-z0-9_.\\/:*+-]+$/.test(v) && v[0] !== '-' ? v : null;
}

class RttDebugGateway {
  constructor({ repo, selector, onEvent = () => {} }) {
    this.repo = repo;
    this.selector = selector;
    this.onEvent = onEvent;
    this.session = null;
    this.mi = null;
    this.gdbChild = null;
    this.serverChild = null;
    this.queue = Promise.resolve();
    this.sequence = 0;
    assertImplements(this, IRttDebugGateway, ['start', 'action', 'stop', 'snapshot']);
  }

  isActive(status) { return ACTIVE.has(status === undefined ? (this.session && this.session.status) : status); }
  snapshot() {
    if (!this.session) return null;
    const s = this.session;
    return {
      id: s.id, backend: 'openocd', bspId: s.bspId, bspName: s.bspName, status: s.status,
      startedAt: s.startedAt, endedAt: s.endedAt, port: s.port, elf: s.elf, error: s.error,
      location: s.location, frames: s.frames.map(x => ({ ...x })),
      variables: s.variables.map(x => ({ ...x })), breakpoints: s.breakpoints.map(x => ({ ...x })),
      log: cleanLog(s.log)
    };
  }
  enqueue(op) {
    const run = this.queue.then(op, op);
    this.queue = run.then(() => undefined, () => undefined);
    return run;
  }
  append(text) {
    if (!this.session || !text) return;
    this.session.log += String(text || '');
    if (this.session.log.length > MAX_LOG_CHARS) {
      this.session.log = `… (earlier output omitted) …\n${this.session.log.slice(-MAX_LOG_CHARS)}`;
    }
    this.onEvent('rtt:debugEvent', { type: 'output', text: String(text || '') });
  }
  emitState() {
    this.onEvent('rtt:debugEvent', { type: 'state', status: this.session ? this.session.status : 'idle', signal: this.snapshot() });
  }

  /** GDB 与编译器取自当前工作区的 toolchain/（OpenOCD 取自工作区 debugger/，不使用内置副本） */
  resolveGdb(bsp, environment) {
    const env = tcEnv.discover(environment && environment.root);
    const key = this.selector.selectToolchainKey(bsp);
    const tc = env.toolchains.find(t => t.key === key);
    if (!tc || !tc.available || tc.source !== 'workspace' || !tcEnv.isUnderToolchain(env, tc.bin)) {
      throw new Error(`工作区 toolchain 内未找到匹配工具链: ${key}（${env.toolchainDir || path.join(env.workspaceRoot, 'toolchain')}）`);
    }
    const gdb = tcEnv.resolveToolExecutable(env, tc, 'gdb');
    const gcc = tcEnv.resolveToolExecutable(env, tc, 'gcc');
    if (!gdb || !gcc || !tcEnv.isUnderToolchain(env, gdb)) {
      throw new Error(`工作区 toolchain 内缺少 GDB/编译器: ${tc.label}`);
    }
    return { gdb, gcc, toolchain: tc };
  }

  async start(bsp, environment) {
    return this.enqueue(() => this.startInternal(bsp, environment));
  }

  async startInternal(bsp, environment) {
    if (this.isActive()) return { ok: false, error: '已有调试会话正在运行', session: this.snapshot() };
    const elfPath = path.join(path.resolve(bsp.path), 'rtthread.elf');
    if (!exists(elfPath)) return { ok: false, error: '请先编译该 BSP 生成 rtthread.elf', session: this.snapshot() };
    const target = this.repo.resolveOpenocdTarget(bsp, environment);
    if (!target) return { ok: false, error: `未找到 ${bsp.name} 对应的 GD-Link OpenOCD 配置`, session: this.snapshot() };
    let tool;
    try { tool = this.resolveGdb(bsp, environment); }
    catch (err) { return { ok: false, error: err.message, session: this.snapshot() }; }

    const session = {
      id: ++this.sequence, backend: 'openocd', bspId: bsp.id, bspName: bsp.name,
      status: 'starting', startedAt: new Date().toISOString(), endedAt: null,
      port: null, elf: { path: 'rtthread.elf', size: fs.statSync(elfPath).size }, error: null,
      location: null, frames: [], variables: [], breakpoints: [], log: '', stopping: false,
      launching: true
    };
    this.session = session;
    this.emitState();
    this.append(`[GD32 RT-Thread] OpenOCD: ${target.config}\n[GD32 RT-Thread] GDB: ${tool.gdb}\n`);

    try {
      const port = await freeTcpPort();
      session.port = port;
      await this.launchOpenOcd(session, target, port);
      await this.launchGdb(session, tool, elfPath, port);
      return { ok: true, session: this.snapshot() };
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      session.status = 'error';
      session.error = message;
      session.endedAt = new Date().toISOString();
      this.append(`\n[GD32 RT-Thread] ${message}\n`);
      await this.shutdownProcesses(session);
      this.emitState();
      return { ok: false, error: message, session: this.snapshot() };
    }
  }

  async launchOpenOcd(session, target, port) {
    // 端口配置必须在 -f 之前：RISC-V 目标配置末尾自带 init，
    // 在 init 之后调用 'gdb port' 会报 "must be used before 'init'"。
    const args = [
      '-s', slash(target.scripts),
      '-c', `gdb port ${port}`,
      '-c', 'tcl port disabled',
      '-c', 'telnet port disabled',
      '-f', slash(target.config)
    ];
    const server = spawn(target.exe, args, {
      cwd: path.dirname(target.exe), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
    });
    this.serverChild = server;
    server.stdout.setEncoding('utf8');
    server.stderr.setEncoding('utf8');
    let ready = false, settled = false;
    let resolveReady, rejectReady;
    const readyPromise = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
    const finish = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      err ? rejectReady(err) : resolveReady();
    };
    const timer = setTimeout(() => finish(new Error('OpenOCD 未能在限定时间内打开 GDB 端口（请检查 GD-Link/CMSIS-DAP 探针连接）')), 9000);
    const onData = chunk => {
      this.append(chunk);
      if (!ready && /Listening on port \d+ for gdb connections/i.test(session.log)) { ready = true; finish(null); }
    };
    server.stdout.on('data', onData);
    server.stderr.on('data', onData);
    server.once('error', err => finish(new Error(`无法启动 OpenOCD: ${err.message}`)));
    server.once('exit', (code, signal) => {
      if (this.serverChild === server) this.serverChild = null;
      if (!ready) finish(new Error(`OpenOCD 提前退出 (code ${code === null ? '?' : code}${signal ? ', ' + signal : ''})`));
      else if (this.session === session && !session.stopping && this.isActive()) {
        void this.failSession(session, `OpenOCD 意外退出 (code ${code === null ? '?' : code})`);
      }
    });
    await readyPromise;
  }

  async launchGdb(session, tool, elfPath, port) {
    const child = spawn(tool.gdb, ['--interpreter=mi2', '--nx', '--nh'], {
      cwd: path.dirname(elfPath), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' }
    });
    this.gdbChild = child;
    const mi = new GdbMiClient(child, {
      onRecord: record => { try { this.handleRecord(session, record); } catch (err) { this.append(`\n[GD32 RT-Thread] 事件解析错误: ${err.message}\n`); } },
      onStderr: chunk => this.append(chunk),
      onExit: info => {
        if (this.session === session && !session.stopping && this.isActive()) {
          void this.failSession(session, `GDB 意外退出${info.code !== null ? ` (code ${info.code})` : ''}`);
        }
      }
    });
    this.mi = mi;
    const stage = async (fn) => {
      try { return await fn(); }
      catch (err) { this.append(`\n[GD32 RT-Thread] ${err.message}\n`); throw err; }
    };
    await stage(() => mi.send('-gdb-set mi-async on', { timeoutMs: 8000 }));
    await stage(() => mi.send(`-file-exec-and-symbols "${slash(elfPath)}"`, { timeoutMs: 15000 }));
    await stage(() => mi.send(`-target-select extended-remote 127.0.0.1:${port}`, { timeoutMs: 15000 }));
    await stage(() => mi.send('-target-download', { timeoutMs: 90000 }));
    await stage(() => mi.send('-interpreter-exec console "monitor reset halt"', { timeoutMs: 15000 }));
    try {
      const inserted = await mi.send('-break-insert -t main', { timeoutMs: 10000 });
      const bkpt = inserted.results && inserted.results.bkpt;
      this.append(`\n[GD32 RT-Thread] 已在 main 设置临时断点${bkpt ? ` (${bkpt.addr || '?'})` : ''}\n`);
    } catch (err) {
      this.append(`\n[GD32 RT-Thread] main 临时断点设置失败: ${err.message}\n`);
    }
    if (this.session !== session || session.stopping) throw new Error('调试启动被取消');
    session.launching = false;
    session.status = 'running';
    await stage(() => mi.send('-exec-continue', { timeoutMs: 10000 }));
    if (this.session === session && !session.stopping) this.emitState();
  }

  handleRecord(session, record) {
    if (this.session !== session || session.stopping) return;
    // 启动阶段（烧录/复位/设置 main 临时断点）的暂停事件不对外暴露，避免界面闪现 Reset_Handler
    if (session.launching && (record.type === 'exec' || record.type === 'notify')) return;
    if (record.type === 'exec' && record.class === 'running') { session.status = 'running'; this.emitState(); return; }
    if (record.type === 'exec' && record.class === 'stopped') {
      const r = record.results || {};
      const reason = String(r.reason || '');
      if (reason === 'exited-normally' || reason === 'exited') {
        session.status = 'exited';
        session.endedAt = new Date().toISOString();
        session.location = r.frame ? frameFromMi(r.frame) : session.location;
        this.append('\n[GD32 RT-Thread] 程序正常退出\n');
        void this.shutdownProcesses(session);
        this.emitState();
        return;
      }
      session.status = 'paused';
      if (r.frame) session.location = frameFromMi(r.frame);
      if (reason) this.append(`\n[GD32 RT-Thread] 目标暂停: ${reason}${r.bkptno ? ` (断点 ${r.bkptno})` : ''}\n`);
      void this.refreshDebugState(session);
      this.emitState();
      return;
    }
    if (record.type === 'console' || record.type === 'target' || record.type === 'log') {
      if (record.text) this.append(record.text);
    }
  }

  async refreshDebugState(session) {
    const mi = this.mi;
    if (!mi || mi.closed || this.session !== session || session.status !== 'paused') return;
    try {
      const rec = await mi.send('-stack-list-frames', { timeoutMs: 8000 });
      const stack = rec.results && rec.results.stack;
      if (Array.isArray(stack) && this.session === session) {
        session.frames = stack.map(x => x && x.frame || x).filter(Boolean).slice(0, 12).map(frameFromMi).filter(Boolean);
        if (session.frames[0]) session.location = { ...session.frames[0] };
      }
    } catch (err) { this.append(`\n[GD32 RT-Thread] 读取调用栈失败: ${err.message}\n`); }
    if (this.session !== session || session.status !== 'paused' || this.mi !== mi) return;
    try {
      const rec = await mi.send('-stack-list-variables --simple-values', { timeoutMs: 8000 });
      const vars = rec.results && rec.results.variables;
      if (Array.isArray(vars) && this.session === session) {
        session.variables = vars.filter(Boolean).slice(0, 40).map(v => ({
          name: String(v.name || '?'), type: v.type ? String(v.type) : '',
          value: v.value === undefined ? '' : String(v.value)
        }));
      }
    } catch (err) { this.append(`\n[GD32 RT-Thread] 读取局部变量失败: ${err.message}\n`); }
    this.emitState();
  }

  async failSession(session, message) {
    if (this.session !== session || session.stopping) return;
    session.status = 'error';
    session.error = message;
    session.endedAt = new Date().toISOString();
    this.append(`\n[GD32 RT-Thread] ${message}\n`);
    await this.shutdownProcesses(session);
    this.emitState();
  }

  async shutdownProcesses(session) {
    if (!session) return;
    session.stopping = true;
    const mi = this.mi, gdb = this.gdbChild, server = this.serverChild;
    this.mi = null; this.gdbChild = null; this.serverChild = null;
    if (mi && !mi.closed) { try { await mi.send('-gdb-exit', { timeoutMs: 1500 }); } catch { /* ignore */ } }
    if (gdb) {
      await new Promise(r => setTimeout(r, 80));
      if (gdb.exitCode === null) { try { gdb.kill(); } catch { /* ignore */ } }
    }
    if (server) killTree(server);
  }

  async action(action, arg = {}) {
    return this.enqueue(async () => {
      const session = this.session, mi = this.mi;
      if (action === 'stop') {
        if (!session || !this.isActive()) return { ok: true, session: this.snapshot() };
        await this.shutdownProcesses(session);
        session.status = 'stopped';
        session.error = null;
        session.endedAt = new Date().toISOString();
        this.append('\n[GD32 RT-Thread] 调试会话已停止\n');
        this.emitState();
        return { ok: true, session: this.snapshot() };
      }
      if (!session || !this.isActive() || !mi || mi.closed) return { ok: false, error: '没有活动的调试会话', session: this.snapshot() };
      try {
        if (action === 'continue') {
          if (session.status === 'paused') {
            session.status = 'running';
            try { await mi.send('-exec-continue', { timeoutMs: 10000 }); }
            catch (err) { session.status = 'paused'; throw err; }
          }
        } else if (action === 'interrupt') {
          if (session.status === 'running') await mi.send('-exec-interrupt --all', { timeoutMs: 8000 });
        } else if (['step-over', 'step-into', 'step-out'].includes(action)) {
          if (session.status !== 'paused') throw new Error('请先暂停目标再单步执行');
          const cmd = action === 'step-over' ? '-exec-next' : action === 'step-into' ? '-exec-step' : '-exec-finish';
          session.status = 'running';
          try { await mi.send(cmd, { timeoutMs: 10000 }); }
          catch (err) { session.status = 'paused'; throw err; }
        } else if (action === 'add-breakpoint') {
          if (session.status !== 'paused') throw new Error('请先暂停目标再添加断点');
          const loc = normalizeBreakpointSpec(arg.location);
          if (!loc) throw new Error('断点格式无效（仅支持函数名或 文件:行号）');
          const rec = await mi.send(`-break-insert ${loc}`, { timeoutMs: 10000 });
          const bkpt = rec.results && rec.results.bkpt;
          if (!bkpt || bkpt.number === undefined) throw new Error('GDB 未返回断点');
          if (!session.breakpoints.some(b => b.id === String(bkpt.number))) {
            session.breakpoints.push(breakpointFromMi(bkpt, loc));
          }
        } else if (action === 'remove-breakpoint') {
          const id = String(arg.id === undefined ? '' : arg.id);
          if (!/^\d+$/.test(id) || !session.breakpoints.some(b => b.id === id)) throw new Error('断点不存在');
          await mi.send(`-break-delete ${id}`, { timeoutMs: 8000 });
          session.breakpoints = session.breakpoints.filter(b => b.id !== id);
        } else {
          throw new Error(`未知调试动作: ${action}`);
        }
        this.emitState();
        return { ok: true, session: this.snapshot() };
      } catch (err) {
        return { ok: false, error: err.message, session: this.snapshot() };
      }
    });
  }

  stop() { return this.action('stop'); }
  dispose() {
    const session = this.session;
    if (!session) return;
    session.stopping = true;
    killTree(this.gdbChild);
    killTree(this.serverChild);
    this.mi = null; this.gdbChild = null; this.serverChild = null;
  }
}

module.exports = { RttDebugGateway };
