// -*- coding: utf-8 -*-
/* 基础设施：内置 SCons 4.9.1 构建/清理 GD32 RT-Thread BSP */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { ISconsBuildGateway, assertImplements } = require('../../domain/repository');
const { RttBuildTask, slash } = require('../../domain/model/Gd32Rtt');
const { Gd32ToolchainSelector } = require('../../domain/service/Gd32ToolchainSelector');
const tcEnv = require('../toolchain/ToolchainEnvironment');

const MAX_LOG_CHARS = 220000;
const RISCV_REMAP_TOOLS = ['gcc', 'g++', 'ar', 'size', 'objdump', 'objcopy', 'nm', 'readelf', 'strip'];
const CLEAN_REMAINS = ['rtthread.elf', 'rtthread.bin', 'rtthread.hex', 'rtthread.map', '.sconsign.dblite'];
// ASCII 安全镜像根目录的默认回退（工作区路径含非 ASCII 字符时使用）
const DEFAULT_ASCII_BASE = 'E:/projects/gd32-develop';

/** 选择可安全写入硬链接镜像的 ASCII 根目录：优先当前工作区根，含非 ASCII 时回退默认目录 */
function asciiMirrorBase(workspaceRoot) {
  const candidate = String(workspaceRoot || '').replace(/\\/g, '/').replace(/\/+$/, '');
  if (candidate && /^[\x20-\x7e]+$/.test(candidate)) return candidate;
  return DEFAULT_ASCII_BASE;
}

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

function fileInfo(p) {
  try {
    const st = fs.statSync(p);
    return st.isFile() ? { size: st.size, modifiedAt: st.mtime.toISOString() } : null;
  } catch { return null; }
}

function artifactsOf(bspPath) {
  return { elf: fileInfo(path.join(bspPath, 'rtthread.elf')), bin: fileInfo(path.join(bspPath, 'rtthread.bin')) };
}

class SconsBuildGateway {
  constructor({ repo, onEvent = () => {} }) {
    this.repo = repo;
    this.onEvent = onEvent;
    this.selector = new Gd32ToolchainSelector();
    this.current = null;
    this.child = null;
    this.sequence = 0;
    assertImplements(this, ISconsBuildGateway, ['start', 'cancel', 'snapshot']);
  }

  get busy() { return !!(this.current && this.current.status === 'running'); }

  snapshot() {
    return this.current ? { ...this.current, log: cleanLog(this.current.log) } : null;
  }

  append(text) {
    if (!this.current) return;
    this.current.log += String(text || '');
    if (this.current.log.length > MAX_LOG_CHARS) {
      this.current.log = `… (earlier output omitted) …\n${this.current.log.slice(-MAX_LOG_CHARS)}`;
    }
    this.onEvent('rtt:buildEvent', { type: 'output', text: String(text || '') });
  }

  /**
   * 选择 SCons 使用的编译器 bin 目录（编译器取自当前工作区 toolchain/）：
   * - 工作区工具链路径为纯 ASCII 且无需 RISC-V embed 前缀别名时，直接使用工作区 bin；
   * - 否则（路径含中文，或 RISC-V 需要 riscv-none-embed-* 别名）在纯 ASCII 目录建立
   *   指向工作区 toolchain 同卷文件的硬链接镜像（不复制文件内容，inode 与工作区一致）。
   * 镜像目录按源路径哈希命名；不会删除任何历史镜像目录。
   */
  ensureAsciiMirror(toolchain, needsEmbedPrefix = false, workspaceRoot = '') {
    const env = tcEnv.discover(workspaceRoot);
    const gcc = tcEnv.resolveToolExecutable(env, toolchain, 'gcc');
    if (!gcc || !tcEnv.isUnderToolchain(env, gcc)) {
      throw new Error(`编译器必须位于工作区 toolchain 目录内: ${env.toolchainDir || path.join(env.workspaceRoot, 'toolchain')}`);
    }
    const sourceBin = path.dirname(gcc);
    if (process.platform !== 'win32') return sourceBin;
    // 工作区 toolchain 位于纯 ASCII 路径且无需别名时直接使用，无需镜像
    if (/^[\x20-\x7e]+$/.test(sourceBin) && !needsEmbedPrefix) return sourceBin;

    const sourceRoot = path.dirname(sourceBin);
    const hash = crypto.createHash('sha1').update(sourceRoot.replace(/\\/g, '/').toLowerCase()).digest('hex').slice(0, 8);
    let mirrorRoot = path.join(asciiMirrorBase(workspaceRoot), '.gd32-env', 'ws-toolchain', `${path.basename(toolchain.dir)}-${hash}`);
    let mirrorBin = path.join(mirrorRoot, 'bin');
    let aliasGcc = path.join(mirrorBin, path.basename(gcc));
    const usable = () => {
      if (!exists(aliasGcc)) return false;
      try { return fs.statSync(aliasGcc, { bigint: true }).ino === fs.statSync(gcc, { bigint: true }).ino; } catch (_) { return false; }
    };
    if (!usable()) {
      // 不复用半成品/来源已变的镜像，改用新目录重建（不删除旧目录，避免批量删除保护）
      mirrorRoot = `${mirrorRoot}-${Date.now().toString(36)}`;
      mirrorBin = path.join(mirrorRoot, 'bin');
      aliasGcc = path.join(mirrorBin, path.basename(gcc));
      fs.mkdirSync(mirrorBin, { recursive: true });
      const linkOrCopy = (src, dst) => {
        if (exists(dst)) return;
        try { fs.linkSync(src, dst); }
        catch (err) { if (err.code === 'EEXIST') return; fs.copyFileSync(src, dst); }
      };
      const walk = (srcDir, dstDir) => {
        for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
          const s = path.join(srcDir, entry.name);
          const d = path.join(dstDir, entry.name);
          if (entry.isDirectory()) { fs.mkdirSync(d, { recursive: true }); walk(s, d); }
          else if (entry.isFile()) linkOrCopy(s, d);
        }
      };
      walk(sourceRoot, mirrorRoot);
    }
    if (!exists(aliasGcc)) throw new Error(`无法建立 ASCII 硬链接工具链镜像: ${mirrorRoot}`);

    if (needsEmbedPrefix) {
      const prefix = path.basename(gcc).replace(/gcc\.exe$/i, '');
      const linkOrCopy = (src, dst) => {
        if (exists(dst)) return;
        try { fs.linkSync(src, dst); }
        catch (err) { if (err.code === 'EEXIST') return; fs.copyFileSync(src, dst); }
      };
      for (const tool of RISCV_REMAP_TOOLS) {
        const src = path.join(mirrorBin, `${prefix}${tool}.exe`);
        if (exists(src)) linkOrCopy(src, path.join(mirrorBin, `riscv-none-embed-${tool}.exe`));
      }
    }
    return mirrorBin;
  }

  /** 解析并校验编译器/GDB 取自当前工作区的 toolchain/（不使用内置副本） */
  resolveToolchain(bsp, environment) {
    const env = tcEnv.discover(environment && environment.root);
    const key = this.selector.selectToolchainKey(bsp) || (environment.toolchains.find(t => t.ready) || {}).key;
    const tc = env.toolchains.find(t => t.key === key);
    if (!tc || !tc.available || tc.source !== 'workspace' || !tcEnv.isUnderToolchain(env, tc.bin)) {
      throw new Error(`工作区 toolchain 内未找到匹配的工具链: ${key}（${env.toolchainDir || path.join(env.workspaceRoot, 'toolchain')}）`);
    }
    const gcc = tcEnv.resolveToolExecutable(env, tc, 'gcc');
    const gdb = tcEnv.resolveToolExecutable(env, tc, 'gdb');
    if (!gcc || !gdb) throw new Error(`工作区 toolchain 内缺少编译器或 GDB: ${tc.label}`);
    return { env, tc, gcc, gdb };
  }

  prepare(bsp, environment) {
    if (!environment || !environment.reachable) throw new Error(`${environment && environment.root ? environment.root : 'GD32 工作区'}/rtt 源码不可用`);
    if (!environment.python) throw new Error('未找到 Python 运行时，无法执行内置 SCons');
    if (!environment.scons || !environment.scons.ready) throw new Error('未找到内置 SCons 4.9.1');
    if (!bsp.packagesReady) throw new Error(`BSP 驱动包不完整，请先安装 packages/ 下的 GD32 驱动包: ${bsp.name}`);

    const resolved = this.resolveToolchain(bsp, environment);
    const execPath = this.ensureAsciiMirror(resolved.tc, this.selector.needsRiscvCompat(bsp), environment.root);
    const macros = this.selector.globalMacros(bsp);
    return { ...resolved, execPath, macros, bspPath: path.resolve(bsp.path) };
  }

  async start(action, bsp, environment) {
    if (action !== 'build' && action !== 'clean') throw new Error(`不支持的 SCons 动作: ${action}`);
    if (this.busy) return { ok: false, error: '已有 SCons 任务正在执行', task: this.current };

    const task = new RttBuildTask({
      id: ++this.sequence, action, bspId: bsp.id, bspName: bsp.name,
      status: 'running', startedAt: new Date().toISOString(), finishedAt: null,
      durationMs: null, exitCode: null, cancelRequested: false, log: '',
      artifacts: artifactsOf(path.resolve(bsp.path))
    });
    this.current = task;
    this.onEvent('rtt:buildEvent', { type: 'start', mode: 'rtt-' + action, project: bsp.name });

    try {
      const prep = this.prepare(bsp, environment);
      if (action === 'build') {
        for (const name of ['rtthread.elf', 'rtthread.bin', 'rtthread.hex', 'rtthread.map']) {
          fs.rmSync(path.join(prep.bspPath, name), { force: true });
        }
      }
      const sconsArgs = [
        '-Q',
        ...(action === 'build' ? ['-j' + Math.min(4, Math.max(1, os.cpus().length))] : ['-c']),
        `--exec-path=${slash(prep.execPath)}`,
        ...prep.macros.map(m => `--global-macros=${m}`)
      ];
      const args = ['-m', 'SCons', ...sconsArgs];
      const pythonPath = [environment.scons.vendor, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter);
      this.append(`$ python -m SCons ${sconsArgs.join(' ')}\n# cwd: ${bsp.relativePath}\n# toolchain: ${prep.tc.label} (${slash(prep.gcc)})\n\n`);

      const child = spawn(environment.python, args, {
        cwd: prep.bspPath,
        env: {
          ...process.env,
          PYTHONPATH: pythonPath,
          PYTHONIOENCODING: 'utf-8',
          PYTHONUTF8: '1',
          RTT_ROOT: slash(environment.rttRoot),
          RTT_EXEC_PATH: slash(prep.execPath),
          RTT_CC: 'gcc'
        },
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      });
      this.child = child;
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', chunk => this.append(chunk));
      child.stderr.on('data', chunk => this.append(chunk));

      let settled = false;
      const finish = (code, signal, spawnError) => {
        if (settled) return;
        settled = true;
        if (spawnError) this.append(`\n${spawnError.message || String(spawnError)}\n`);
        if (action === 'clean' && code === 0 && !task.cancelRequested) {
          for (const name of CLEAN_REMAINS) fs.rmSync(path.join(prep.bspPath, name), { force: true, recursive: true });
          fs.rmSync(path.join(prep.bspPath, 'build'), { force: true, recursive: true });
          this.append('\n# 已清理残留产物: rtthread.bin / rtthread.hex / rtthread.map / build\n');
        }
        try { child.stdout.destroy(); child.stderr.destroy(); } catch { /* ignore */ }
        task.exitCode = typeof code === 'number' ? code : null;
        task.finishedAt = new Date().toISOString();
        task.durationMs = Math.max(0, Date.parse(task.finishedAt) - Date.parse(task.startedAt));
        task.status = task.cancelRequested ? 'cancelled' : code === 0 ? 'success' : 'failed';
        if (signal) task.signal = signal;
        task.artifacts = artifactsOf(prep.bspPath);
        if (this.child === child) this.child = null;
        const result = { ok: task.status === 'success' && action === 'build', task: { ...task } };
        this.onEvent('rtt:buildEvent', { type: 'done', result: { ...result, builder: 'scons', compiler: prep.gcc, debugger: prep.gdb } });
        return result;
      };
      child.once('error', err => finish(null, null, err));
      child.once('close', (code, signal) => finish(code, signal, null));
      return { ok: true, task: { ...task } };
    } catch (err) {
      this.append(`\n${err.message || String(err)}\n`);
      task.status = 'failed';
      task.finishedAt = new Date().toISOString();
      task.durationMs = 0;
      const result = { ok: false, error: err.message, task: { ...task } };
      this.onEvent('rtt:buildEvent', { type: 'done', result });
      return result;
    }
  }

  cancel() {
    if (!this.busy || !this.current) return { ok: true, task: this.current };
    if (!this.current.cancelRequested) {
      this.current.cancelRequested = true;
      this.append('\n# 已请求取消 SCons 任务…\n');
      killTree(this.child);
    }
    return { ok: true, task: this.current };
  }

  dispose() {
    if (this.child && this.busy) killTree(this.child);
  }
}

module.exports = { SconsBuildGateway };
