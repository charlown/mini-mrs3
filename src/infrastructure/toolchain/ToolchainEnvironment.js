// -*- coding: utf-8 -*-
/**
 * 工具链环境探测：编译器（gcc/g++/objcopy/size/...）与 GDB 一律取自当前 GD32 工作区
 * 的 <工作区根>/toolchain 目录，不使用应用内置（mini-mrs3/toolchain）副本，也不回退系统 PATH。
 * 调试器（OpenOCD 等）由 Gd32RttRepository 从 <工作区根>/debugger 盘点，同属工作区资源。
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const TOOLCHAIN_DEFS = [
  { key: 'gcc15', dir: 'RISCVGCC15.2.0', prefix: 'riscv-none-elf-', arch: 'riscv', label: 'RISC-V GCC 15.2.0' },
  { key: 'gcc10', dir: 'NucleiGCC10.2.0', prefix: 'riscv-nuclei-elf-', arch: 'riscv', label: 'Nuclei RISC-V GCC 10.2.0' },
  { key: 'arm', dir: 'GdARMGCC15.2.1', prefix: 'arm-none-eabi-', arch: 'arm', label: 'ARM GCC 15.2.1' }
];

// 未指定工作区时的默认 GD32 工作区：程序运行的当前目录（与 Gd32RttRepository.defaultRoot 保持一致）
function defaultWorkspaceRoot() {
  if (process.env.GD32_ROOT) return path.resolve(process.env.GD32_ROOT);
  const cwd = path.resolve(process.cwd());
  const norm = (p) => path.resolve(p).toLowerCase();
  const inTemp = (p) => {
    const t = norm(os.tmpdir());
    const x = norm(p);
    return x === t || x.startsWith(t + path.sep) || /[\\/]appdata[\\/]local[\\/]temp([\\/]|$)/.test(x);
  };
  const isWinDir = (p) => {
    const win = process.env.SystemRoot || process.env.windir || '';
    if (win && norm(p) === norm(win)) return true;
    return /[\\/]windows([\\/]system32)?$/.test(norm(p));
  };
  // 单文件便携版会解包到临时目录再运行：此时取可执行文件所在目录；快捷方式（系统目录）同理
  if (process.env.PORTABLE_EXECUTABLE_DIR && (inTemp(cwd) || isWinDir(cwd))) {
    return path.resolve(process.env.PORTABLE_EXECUTABLE_DIR);
  }
  if (!process.env.PORTABLE_EXECUTABLE_DIR && isWinDir(cwd) && process.execPath) {
    return path.dirname(path.resolve(process.execPath));
  }
  return cwd;
}

const EXE = process.platform === 'win32' ? '.exe' : '';

function exists(p) {
  try { return fs.existsSync(p); } catch { return false; }
}

function isDir(p) {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

const cache = new Map();

/**
 * 解析应用根目录（仅用于定位外置的 vendor/scons 等应用级资源；
 * 编译器与调试器不再从应用目录取，而是来自工作区）。
 */
function resolveAppRoot() {
  const devRoot = path.resolve(__dirname, '..', '..', '..');
  const seeds = [
    process.env.GD32_STUDIO_ROOT,
    process.env.PORTABLE_EXECUTABLE_DIR,
    process.platform === 'win32' ? path.dirname(process.execPath) : null,
    process.cwd()
  ].filter(Boolean).map((p) => path.resolve(p));
  const hasVendor = (dir) => isDir(path.join(dir, 'vendor', 'scons')) || isDir(path.join(dir, 'vendor', 'clangd'));
  // 优先返回真正带有外置 vendor/scons 或 vendor/clangd 的应用目录（便携版 exe 同级/上级或开发态仓库根）
  for (const seed of [...seeds, devRoot]) {
    let dir = seed;
    for (let i = 0; i < 5; i++) {
      if (hasVendor(dir)) return dir;
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  // 兼容历史逻辑：向上查找含 toolchain 的目录
  for (const seed of seeds) {
    let dir = seed;
    for (let i = 0; i < 4; i++) {
      if (isDir(path.join(dir, 'toolchain'))) return dir;
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return devRoot;
}

/** 规范化工作区根：允许传工作区根、rtt 目录或 rtt/bsp/... 下的 BSP 目录 */
function resolveWorkspaceRoot(workspaceRoot) {
  const given = workspaceRoot === undefined || workspaceRoot === null ? '' : String(workspaceRoot).trim();
  let dir = path.resolve(given || defaultWorkspaceRoot());
  const isWorkspace = (p) => isDir(path.join(p, 'rtt')) && exists(path.join(p, 'rtt', 'include', 'rtthread.h'));
  if (isWorkspace(dir)) return dir;
  let cur = dir;
  for (let i = 0; i < 8; i++) {
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
    if (isWorkspace(cur)) return cur;
  }
  // 不是完整工作区时，若传入的是 <root>/rtt 仍回溯到上一级
  if (path.basename(dir).toLowerCase() === 'rtt') return path.dirname(dir);
  return dir;
}

/**
 * 探测指定工作区的工具链目录。
 * @param {string} [workspaceRoot] GD32 工作区根（或 rtt / BSP 目录）
 * @param {boolean} [force] 跳过缓存重新探测
 */
function discover(workspaceRoot, force) {
  if (typeof workspaceRoot === 'boolean') { force = workspaceRoot; workspaceRoot = undefined; }
  const root = resolveWorkspaceRoot(workspaceRoot);
  const key = process.platform === 'win32' ? root.toLowerCase() : root;
  if (!force && cache.has(key)) return cache.get(key);

  // 编译器与 GDB 唯一来源：<工作区根>/toolchain
  const tcRoot = path.join(root, 'toolchain');
  const debuggerRoot = path.join(root, 'debugger');

  const toolchains = TOOLCHAIN_DEFS.map((def) => {
    const dir = path.join(tcRoot, def.dir);
    const bin = path.join(dir, 'bin');
    const ok = exists(path.join(bin, def.prefix + 'gcc' + EXE));
    return {
      ...def,
      dir,
      bin: ok ? bin : null,
      available: ok,
      source: ok ? 'workspace' : null
    };
  });

  const env = {
    workspaceRoot: root,
    toolchainDir: isDir(tcRoot) ? tcRoot : null,
    debuggerDir: isDir(debuggerRoot) ? debuggerRoot : null,
    toolchains,
    defaultToolchain: toolchains.find((t) => t.available) || null,
    strictWorkspace: true,
    errors: []
  };

  if (!env.toolchainDir) env.errors.push(`工作区未找到 toolchain 目录：${tcRoot}（编译器与 GDB 取自工作区，不使用内置工具链）`);
  else if (!env.toolchains.some((t) => t.available)) env.errors.push(`工作区 toolchain 内未找到可用的交叉工具链：${tcRoot}`);

  cache.set(key, env);
  return env;
}

/** 依赖前缀、架构或 key 挑选工作区 toolchain 内的工具链 */
function pickToolchain(env, { prefix, arch, key } = {}) {
  const list = (env && env.toolchains || []).filter((t) => t.available && t.source === 'workspace');
  if (!list.length) return null;
  if (key) {
    const hit = list.find((t) => t.key === key);
    if (hit) return hit;
  }
  if (prefix) {
    const hit = list.find((t) => t.prefix === prefix) || list.find((t) => prefix.startsWith(t.prefix));
    if (hit) return hit;
  }
  if (arch === 'arm') {
    const hit = list.find((t) => t.arch === 'arm');
    if (hit) return hit;
  }
  return env.defaultToolchain || list[0];
}

/** 校验路径是否位于工作区 toolchain 目录内 */
function isUnderToolchain(env, p) {
  if (!env || !env.toolchainDir || !p) return false;
  const rel = path.relative(env.toolchainDir, path.resolve(p));
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/**
 * 严格解析工作区 <root>/toolchain 内可执行文件绝对路径。
 * @param {object} env discover() 结果
 * @param {object} toolchain 选中的工具链
 * @param {string} name gcc / g++ / gdb / objcopy / size / objdump / readelf / ...
 * @returns {string|null} 绝对路径（不存在返回 null）
 */
function resolveToolExecutable(env, toolchain, name) {
  if (!toolchain || !toolchain.available || toolchain.source !== 'workspace' || !toolchain.bin) return null;
  const bin = path.resolve(toolchain.bin);
  if (!isUnderToolchain(env, bin)) return null;
  const exe = path.join(bin, toolchain.prefix + name + EXE);
  return exists(exe) ? exe : null;
}

function toolPath(toolchain, name, workspaceRoot) {
  return resolveToolExecutable(discover(workspaceRoot), toolchain, name);
}

module.exports = {
  discover, resolveAppRoot, resolveWorkspaceRoot, pickToolchain, resolveToolExecutable, isUnderToolchain, toolPath,
  exists, isDir, TOOLCHAIN_DEFS, defaultWorkspaceRoot
};
