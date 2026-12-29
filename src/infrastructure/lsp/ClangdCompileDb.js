// -*- coding: utf-8 -*-
/**
 * 基础设施：为 clangd 生成编译数据库（compile_commands.json）。
 *
 * 通过 SCons 干跑（`-n --verbose`）取得 RT-Thread BSP 每个 C/C++ 源文件的真实编译命令，
 * 解析为 LSP 编译数据库并缓存到 <userDir>/lsp/compile-db/<hash>/。
 * 编译器使用工作区 toolchain/ 内匹配工具链（经 SconsBuildGateway.prepare 解析与镜像），
 * 同时把编译器绝对路径写入 --query-driver，让 clangd 从交叉 GCC 提取系统头目录；
 * 对输出通用三元组（riscv-none-elf / riscv-nuclei-elf，clangd 无法识别为 RISC-V 目标）的
 * 工具链则改为显式注入 --target 与 GCC 系统头路径，避免 clangd 退回宿主机目标导致 AST 无效。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');

const CACHE_VERSION = 4;
const MAX_STDOUT = 8 * 1024 * 1024;
const DRY_RUN_TIMEOUT_MS = 90000;

function slash(p) { return String(p || '').replace(/\\/g, '/'); }
function exists(p) { try { return fs.existsSync(p); } catch (_) { return false; } }
function norm(p) { return slash(path.resolve(p)); }

function stripAnsi(text) {
  return String(text || '').replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '');
}

/** 按空白切分命令，尊重单/双引号（引号可嵌在 token 中，如 -I"E:/a b"） */
function splitCommand(line) {
  const args = [];
  let cur = '', quote = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote) quote = null; else cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (/\s/.test(ch)) { if (cur) { args.push(cur); cur = ''; } continue; }
    cur += ch;
  }
  if (cur) args.push(cur);
  return args;
}

function killChild(child) {
  if (!child) return;
  try { child.kill(); } catch (_) { /* ignore */ }
  if (process.platform === 'win32' && child.pid) {
    try { spawnSyncQuiet('taskkill', ['/PID', String(child.pid), '/T', '/F']); } catch (_) { /* ignore */ }
  }
}

// 仅用于结束干跑子进程的同步轻量封装（避免额外引入）
function spawnSyncQuiet(cmd, args) {
  try {
    const { spawnSync } = require('child_process');
    spawnSync(cmd, args, { windowsHide: true, stdio: 'ignore', timeout: 3000 });
  } catch (_) { /* ignore */ }
}

class ClangdCompileDb {
  constructor({ userDir }) {
    this.userDir = userDir;
    this._pending = new Map();
  }

  cacheDirFor(bspPath, workspaceRoot) {
    const key = `${slash(norm(bspPath)).toLowerCase()}|${slash(norm(workspaceRoot || '')).toLowerCase()}`;
    const hash = crypto.createHash('sha1').update(key).digest('hex').slice(0, 10);
    return path.join(this.userDir, 'lsp', 'compile-db', hash);
  }

  _stamps(bspPath) {
    const out = {};
    for (const rel of ['SConstruct', 'rtconfig.py', 'rtconfig.h', 'SConscript', 'applications/SConscript', 'board/SConscript', 'ble/SConscript']) {
      const f = path.join(bspPath, rel);
      try { out[rel] = fs.statSync(f).mtimeMs; } catch (_) { out[rel] = 0; }
    }
    return out;
  }

  /**
   * 确保指定 BSP 的编译数据库存在且为最新。
   * @param {object} opts { bsp, env, scons, ensureFile? }
   * @returns {Promise<{dir,file,entries,queryDrivers,generated,error?}>}
   */
  async ensure(opts) {
    const bspPath = path.resolve(opts.bsp.path);
    const cacheDir = this.cacheDirFor(bspPath, opts.env && opts.env.root);
    // 同一缓存的并发调用（clangd 启动与资源管理器收集编译源文件）共享同一次干跑
    if (this._pending.has(cacheDir)) return this._pending.get(cacheDir);
    const job = this._ensureImpl(opts, bspPath, cacheDir);
    this._pending.set(cacheDir, job);
    try { return await job; } finally { this._pending.delete(cacheDir); }
  }

  async _ensureImpl({ bsp, env, scons, ensureFile }, bspPath, cacheDir) {
    const dbFile = path.join(cacheDir, 'compile_commands.json');
    const metaFile = path.join(cacheDir, 'meta.json');

    let meta = null;
    try { meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')); } catch (_) { meta = null; }

    // 判断缓存是否仍匹配（工具链变更或关键构建脚本更新则重建）
    let prep = null;
    let cachedOk = false;
    if (meta && meta.version === CACHE_VERSION && exists(dbFile)) {
      try {
        const envNow = require('../toolchain/ToolchainEnvironment').discover(env.root);
        const key = new (require('../../domain/service/Gd32ToolchainSelector').Gd32ToolchainSelector)().selectToolchainKey(bsp);
        const tc = envNow.toolchains.find(t => t.key === key);
        // 比较工作区原始编译器目录（meta.gcc）而非 execBin：RISC-V 经 ASCII 镜像（硬链接目录带随机后缀），
        // 镜像路径每次重建都会变化，旧逻辑会导致 RISC-V 编译数据库缓存永不命中、每次启动都重跑 SCons 干跑。
        const tcBin = slash(tc && tc.bin || '').toLowerCase();
        const gccBin = meta.gcc ? slash(path.dirname(meta.gcc)).toLowerCase() : '';
        cachedOk = !!(tc && tcBin && gccBin && tcBin === gccBin
          && JSON.stringify(this._stamps(bspPath)) === JSON.stringify(meta.stamps || {}));
      } catch (_) { cachedOk = false; }
    }

    if (cachedOk) {
      let entries = null;
      try { entries = JSON.parse(fs.readFileSync(dbFile, 'utf8')); } catch (_) { entries = null; }
      if (Array.isArray(entries) && entries.length) {
        let changed = false;
        if (ensureFile) changed = this._ensureExtraEntry(entries, bspPath, ensureFile);
        if (changed) this._writeDb(dbFile, entries);
        const queryDrivers = (meta.queryDrivers || []).join(',');
        const sources = Array.isArray(meta.sources) && meta.sources.length
          ? meta.sources.map(slash) : entries.map(e => slash(e.file));
        const headers = Array.isArray(meta.headers) ? meta.headers.map(slash) : [];
        return { dir: slash(cacheDir), file: slash(dbFile), entries: entries.length, queryDrivers, sources, headers, generated: false };
      }
    }

    // 生成：复用 SconsBuildGateway.prepare 解析工作区工具链与 ASCII 镜像 / 全局宏
    prep = scons.prepare(bsp, env);
    const vendorScons = env.scons && env.scons.vendor;
    const args = ['-m', 'SCons', '-n', '-Q', '--verbose', `--exec-path=${slash(prep.execPath)}`,
      ...prep.macros.map(m => `--global-macros=${m}`)];
    // 通过 sitecustomize 把 SCons 签名库重定向到缓存目录的空库，强制干跑输出全部编译命令
    // （不移动/不修改工作区的 .sconsign.dblite）
    fs.mkdirSync(cacheDir, { recursive: true });
    const injectDir = path.join(cacheDir, '_scons_inject');
    fs.mkdirSync(injectDir, { recursive: true });
    const siteFile = path.join(injectDir, 'sitecustomize.py');
    const siteCode = [
      'import os',
      'try:',
      '    import SCons.SConsign as _sc',
      '    _p = os.environ.get("GD32_SCONSIGN_TMP")',
      '    if _p:',
      '        _sc.DB_Name = _p',
      'except Exception:',
      '    pass',
      ''
    ].join('\n');
    if (!exists(siteFile) || fs.readFileSync(siteFile, 'utf8') !== siteCode) fs.writeFileSync(siteFile, siteCode, 'utf8');
    const signFile = path.join(cacheDir, '_scons_inject', 'dryrun.sconsign');
    try { fs.rmSync(signFile, { force: true }); } catch (_) { /* ignore */ }

    const run = await this._runDryRun(env, prep, args, bspPath, vendorScons, injectDir, signFile);
    if (!run.ok) {
      throw new Error(run.error || 'SCons 干跑失败，无法生成编译数据库');
    }
    const entries = this._parse(run.stdout, bspPath, prep);
    if (!entries.length) {
      throw new Error('SCons 干跑未输出任何 C/C++ 编译命令，无法生成编译数据库');
    }
    if (ensureFile) this._ensureExtraEntry(entries, bspPath, ensureFile);
    // 全部被 SCons 实际编译的源文件（C/C++ 与汇编），供工程资源管理器展示
    const sources = this._collectSources(run.stdout, bspPath);
    const sourceKeys = new Set(sources.map(s => s.toLowerCase()));
    for (const e of entries) {
      const f = slash(e.file);
      if (!sourceKeys.has(f.toLowerCase())) { sources.push(f); sourceKeys.add(f.toLowerCase()); }
    }
    sources.sort((a, b) => a.localeCompare(b));
    const headers = this._collectHeaders(sources, entries);

    // xPack / Nuclei 的 RISC-V GCC 输出通用三元组（如 riscv-none-elf / riscv-nuclei-elf），
    // clangd 22 无法识别为合法目标而退回宿主机 x86，导致 -march=rv32imac 解析失败、AST 无效
    // （转到定义报 invalid AST）。这类工具链直接注入显式 --target 与 GCC 系统头路径。
    const riscvPatch = this._patchRiscvForClangd(entries, prep);

    const gpp = path.join(prep.execPath, path.basename(prep.gcc).replace(/gcc(\.exe)?$/i, 'g++$1'));
    let drivers = [];
    if (!riscvPatch.patched) {
      drivers = [norm(prep.gcc)];
      if (exists(gpp)) drivers.push(norm(gpp));
    }

    fs.mkdirSync(cacheDir, { recursive: true });
    this._writeDb(dbFile, entries);
    const nextMeta = {
      version: CACHE_VERSION, bsp: slash(bspPath), workspace: slash(env.root || ''),
      execBin: slash(prep.execPath), gcc: norm(prep.gcc),
      queryDrivers: drivers, stamps: this._stamps(bspPath), count: entries.length,
      sources, headers,
      clangTarget: riscvPatch.target || '', clangTargetPatched: !!riscvPatch.patched,
      generatedAt: new Date().toISOString()
    };
    fs.writeFileSync(metaFile, JSON.stringify(nextMeta, null, 2), 'utf8');
    return { dir: slash(cacheDir), file: slash(dbFile), entries: entries.length, queryDrivers: drivers.join(','), sources, headers, generated: true };
  }

  _writeDb(dbFile, entries) {
    const tmp = `${dbFile}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(entries, null, 1), 'utf8');
    fs.renameSync(tmp, dbFile);
  }

  /** 从 GCC 的 -E -v 输出中提取系统头目录（newlib / gcc 内建头） */
  _compilerSystemIncludes(compilerExe, isCpp, cache) {
    const key = `${slash(compilerExe).toLowerCase()}|${isCpp ? 'c++' : 'c'}`;
    if (cache.has(key)) return cache.get(key);
    let dirs = [];
    try {
      const res = spawnSync(compilerExe, ['-E', '-v', '-x', isCpp ? 'c++' : 'c', '-'], {
        input: '\n', encoding: 'utf8', windowsHide: true, timeout: 15000
      });
      const text = stripAnsi(`${(res && res.stderr) || ''}\n${(res && res.stdout) || ''}`);
      const m = /#include <\.\.\.> search starts here:\s*([\s\S]*?)\s*End of search list\./.exec(text);
      if (m) dirs = m[1].split(/\r?\n/).map(s => s.trim()).filter(Boolean).map(norm);
    } catch (_) { dirs = []; }
    cache.set(key, dirs);
    return dirs;
  }

  /** 由 -march / -mabi 推导 clang 可识别的 RISC-V 目标三元组 */
  _clangTargetFor(args) {
    let bits = 0;
    for (const a of args) {
      const s = String(a || '');
      if (/^-march=rv64/i.test(s)) bits = 64;
      else if (/^-march=rv32/i.test(s)) bits = 32;
      else if (/^-mabi=lp64/i.test(s) && !bits) bits = 64;
      else if (/^-mabi=ilp32/i.test(s) && !bits) bits = 32;
    }
    return `riscv${bits || 32}-unknown-elf`;
  }

  /**
   * 对 GCC dumpmachine 为通用 riscv（缺位宽）的工具链补齐 clangd 目标与系统头。
   * 同时清空 query-driver：显式 --target 会让 clangd 反向执行 GCC 提取系统头失败（GCC 不认 -target）。
   */
  _patchRiscvForClangd(entries, prep) {
    let machine = '';
    try {
      const res = spawnSync(norm(prep.gcc), ['-dumpmachine'], { encoding: 'utf8', windowsHide: true, timeout: 8000 });
      machine = String((res && res.stdout) || '').trim();
    } catch (_) { machine = ''; }
    const isRiscv = /^riscv/i.test(machine)
      || entries.some(e => /^riscv/i.test(path.basename(String((e.arguments || [])[0] || ''))));
    if (!isRiscv) return { patched: false, target: '', machine };
    // 已是 riscv32 / riscv64 开头的三元组 clangd 可自行识别，无需改写
    if (/^riscv(32|64)-/i.test(machine)) return { patched: false, target: '', machine };

    const includeCache = new Map();
    let target = '';
    let patched = false;
    for (const entry of entries) {
      const args = entry.arguments || [];
      const nextTarget = this._clangTargetFor(args);
      let changed = false;
      if (!args.some(a => /^(?:--?target)(?:=|$)/i.test(String(a)))) {
        args.splice(1, 0, `--target=${nextTarget}`);
        changed = true;
      }
      const isCpp = /\.(?:cc|cpp|cxx)$/i.test(String(entry.file || ''));
      const compiler = String(args[0] || norm(prep.gcc));
      let incCompiler = compiler;
      if (isCpp) {
        const gpp = compiler.replace(/gcc(\.exe)?$/i, 'g++$1');
        if (exists(gpp)) incCompiler = gpp;
      }
      for (const dir of this._compilerSystemIncludes(incCompiler, isCpp, includeCache)) {
        const has = args.some((a, i) => a === '-isystem' && args[i + 1] && slash(args[i + 1]).toLowerCase() === slash(dir).toLowerCase());
        if (has) continue;
        args.push('-isystem', dir);
        changed = true;
      }
      if (changed) { patched = true; target = nextTarget; }
    }
    return { patched, target, machine };
  }

  /** 若打开的文件不在编译数据库中（新建/未加入 SConscript），复制一条同语言命令作为兜底 */
  _ensureExtraEntry(entries, bspPath, file) {
    const abs = norm(file);
    const lower = abs.toLowerCase();
    if (entries.some(e => slash(e.file).toLowerCase() === lower)) return false;
    if (!/\.(c|cc|cpp|cxx)$/i.test(abs)) return false;
    const isCpp = /\.(cc|cpp|cxx)$/i.test(abs);
    const sample = entries.find(e => (/\.(cc|cpp|cxx)$/i.test(e.file)) === isCpp) || entries[0];
    if (!sample) return false;
    const args = sample.arguments.slice();
    args[args.length - 1] = abs;
    entries.push({ directory: sample.directory, file: abs, arguments: args });
    return true;
  }

  _runDryRun(env, prep, args, bspPath, vendorScons, injectDir, signFile) {
    return new Promise(resolve => {
      const pythonPath = [injectDir, vendorScons, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter);
      let child;
      try {
        child = spawn(env.python, args, {
          cwd: bspPath,
          env: {
            ...process.env, PYTHONPATH: pythonPath,
            PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1',
            RTT_ROOT: slash(env.rttRoot), RTT_EXEC_PATH: slash(prep.execPath), RTT_CC: 'gcc',
            GD32_SCONSIGN_TMP: slash(signFile)
          },
          windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
        });
      } catch (err) { resolve({ ok: false, error: err.message }); return; }
      let stdout = '', stderr = '', settled = false;
      const timer = setTimeout(() => { if (!settled) { settled = true; killChild(child); resolve({ ok: false, error: 'SCons 干跑超时' }); } }, DRY_RUN_TIMEOUT_MS);
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', chunk => { if (stdout.length < MAX_STDOUT) stdout += chunk; });
      child.stderr.on('data', chunk => { if (stderr.length < 16000) stderr += chunk; });
      child.once('error', err => {
        if (settled) return; settled = true; clearTimeout(timer);
        resolve({ ok: false, error: err.message || String(err) });
      });
      child.once('close', code => {
        if (settled) return; settled = true; clearTimeout(timer);
        if (code !== 0) {
          const tail = stripAnsi(stderr || stdout).trim().split(/\r?\n/).slice(-3).join(' | ');
          resolve({ ok: false, error: `SCons 干跑失败（退出码 ${code}）${tail ? ': ' + tail : ''}` });
        } else resolve({ ok: true, stdout });
      });
    });
  }

  /**
   * 从 SCons 干跑输出中收集所有被实际编译的源文件（.c/.cc/.cpp/.cxx 与 .s/.S/.asm），去重排序。
   * 与 clangd 编译数据库条目分开维护，供资源管理器标记参与编译的文件。
   */
  _collectSources(stdout, bspPath) {
    const map = new Map();
    for (const raw of stripAnsi(stdout).split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || !/\s-c\s/.test(line)) continue;
      const head = line.split(/\s+/)[0];
      if (!/(?:gcc|g\+\+|clang|cc|as)(?:\.exe)?$/i.test(head)) continue;
      for (const token of splitCommand(line)) {
        if (!token || token.startsWith('-')) continue;
        if (!/\.(?:c|cc|cpp|cxx|s|asm)$/i.test(token)) continue;
        const abs = /^([A-Za-z]:[\\/]|\/)/.test(token) ? norm(token) : norm(path.join(bspPath, token));
        map.set(abs.toLowerCase(), abs);
      }
    }
    return Array.from(map.values());
  }

  /**
   * 由参与编译的源文件及其 #include 闭包推导实际被编译的头文件。
   * 头文件不直接出现在 SCons 命令行中，但会经 -I 路径被编译器读取，
   * 用于工程资源管理器将代码/头/汇编文件按“是否参与编译”着色。
   */
  _collectHeaders(sources, entries) {
    const includeDirs = [];
    const seenDirs = new Set();
    const addDir = d => {
      if (!d) return;
      const abs = /^([A-Za-z]:[\\/]|\/)/.test(d) ? norm(d) : norm(path.resolve(d));
      const k = abs.toLowerCase();
      if (!seenDirs.has(k)) { seenDirs.add(k); includeDirs.push(abs); }
    };
    for (const e of entries || []) {
      const args = Array.isArray(e.arguments) ? e.arguments : splitCommand(slash(e.command || ''));
      const dir = slash(e.directory || '');
      for (let i = 0; i < args.length; i++) {
        const a = args[i];
        let d = '';
        const im = /^-(I|isystem|iquote)(.+)$/.exec(a);
        if (im) d = im[2];
        else if ((a === '-I' || a === '-isystem' || a === '-iquote') && i + 1 < args.length) d = args[++i];
        if (d) addDir(/^([A-Za-z]:[\\/]|\/)/.test(d) ? d : (dir ? path.join(dir, d) : d));
      }
    }
    const resolve = (name, localDirs, cache) => {
      const key = name.toLowerCase();
      if (cache.has(key)) return cache.get(key);
      let found = '';
      const candidates = [];
      if (/^([A-Za-z]:[\\/]|\/)/.test(name)) candidates.push(name);
      else {
        for (const d of localDirs) candidates.push(path.join(d, name));
        for (const d of includeDirs) candidates.push(path.join(d, name));
      }
      for (const c of candidates) {
        const abs = norm(c);
        if (exists(abs)) { found = abs; break; }
      }
      cache.set(key, found);
      return found;
    };
    const cache = new Map();
    const headers = new Map();
    const queue = [];
    for (const s of sources || []) {
      if (!/\.(?:c|cc|cpp|cxx|s|asm)$/i.test(s)) continue;
      queue.push({ file: s, dirs: [slash(path.dirname(s))] });
    }
    const MAX_HEADERS = 4000;
    while (queue.length && headers.size < MAX_HEADERS) {
      const item = queue.shift();
      let text = '';
      try { text = fs.readFileSync(item.file, 'utf8'); } catch (_) { continue; }
      const re = /^\s*#\s*include\s*["<]([^">]+)[">]/gm;
      let m;
      while ((m = re.exec(text)) && headers.size < MAX_HEADERS) {
        const inc = m[1];
        if (!/\.(?:h|hpp|hh|hxx|inc)$/i.test(inc)) continue;
        const abs = resolve(inc, item.dirs, cache);
        if (!abs) continue;
        const k = abs.toLowerCase();
        if (headers.has(k)) continue;
        headers.set(k, abs);
        queue.push({ file: abs, dirs: [slash(path.dirname(abs))] });
      }
    }
    return Array.from(headers.values()).sort((a, b) => a.localeCompare(b));
  }

  _parse(stdout, bspPath, prep) {
    const map = new Map();
    const execPath = path.resolve(prep.execPath);
    for (const raw of stripAnsi(stdout).split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || !/\s-c\s/.test(line)) continue;
      const head = line.split(/\s+/)[0];
      if (!/(?:gcc|g\+\+|clang)(?:\.exe)?$/i.test(head)) continue;
      const args = splitCommand(line);
      const oi = args.indexOf('-o');
      if (oi < 0) continue;
      args.splice(oi, 2);
      // 源文件为最后一个参数
      const src = args[args.length - 1];
      if (!/\.(c|cc|cpp|cxx)$/i.test(src)) continue;
      const absSrc = /^([A-Za-z]:[\\/]|\/)/.test(src) ? norm(src) : norm(path.join(bspPath, src));
      args[args.length - 1] = absSrc;
      // 编译器写为工作区绝对路径（clangd 的 --query-driver 按绝对路径匹配）
      const base = path.basename(args[0]);
      const mapped = path.join(execPath, base.toLowerCase().endsWith('.exe') ? base : base + '.exe');
      args[0] = exists(mapped) ? norm(mapped) : norm(prep.gcc);
      // 过滤 clang 不认识的 GCC 专用告警参数，避免诊断噪声
      const cleaned = args.filter(a => !/^-W(?:stack-usage|maybe-uninitialized|strict-overflow)=/i.test(a));
      map.set(absSrc.toLowerCase(), { directory: slash(path.resolve(bspPath)), file: absSrc, arguments: cleaned });
    }
    return Array.from(map.values());
  }
}

module.exports = { ClangdCompileDb, splitCommand };
