// -*- coding: utf-8 -*-
/* 基础设施：GD32 工作区（rtt/ + toolchain/ + debugger/）源码与 BSP 盘点适配器 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { IGd32RttRepository, assertImplements } = require('../../domain/repository');
const { RttToolchain, Gd32Bsp, Gd32RttEnvironment, slash } = require('../../domain/model/Gd32Rtt');
const { Gd32ToolchainSelector } = require('../../domain/service/Gd32ToolchainSelector');
const tcEnv = require('../toolchain/ToolchainEnvironment');
const { SconsVendor } = require('./SconsVendor');

const ARCH_DIRS = [
  { key: 'arm', label: 'Arm', dir: 'arm' },
  { key: 'risc-v', label: 'RISC-V', dir: 'risc-v' }
];
const GDB_SUFFIXES = { arm: 'arm-none-eabi-gdb.exe', gcc15: 'riscv-none-elf-gdb.exe', gcc10: 'riscv-nuclei-elf-gdb.exe' };
// 调试器盘点（gd32-develop/debugger）：OpenOCD 用于当前调试会话，其余仅盘点展示
const DEBUGGER_DEFS = [
  { key: 'gdlink', name: 'GD-Link GDB Server', parts: ['GDLinkGDBServer', 'GDLinkGDBServer.exe'] },
  { key: 'jlink', name: 'SEGGER J-Link GDB Server', parts: ['J-Link', 'JLinkGDBServerCL.exe'] },
  { key: 'openocd', name: 'OpenOCD', parts: ['OpenOCD', 'bin', 'openocd.exe'] }
];

function exists(p) { try { return fs.existsSync(p); } catch { return false; } }
function isDir(p) { try { return fs.statSync(p).isDirectory(); } catch { return false; } }
function safeRead(p) { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } }
function safeDirs(dir) {
  try { return fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory() && !e.name.startsWith('.')); }
  catch { return []; }
}
function fileInfo(p) {
  try {
    const st = fs.statSync(p);
    return st.isFile() ? { size: st.size, modifiedAt: st.mtime.toISOString() } : null;
  } catch { return null; }
}

function findPython() {
  const candidates = [];
  if (process.env.SCONS_PYTHON) candidates.push(process.env.SCONS_PYTHON);
  if (process.env.DSH_PYTHON) candidates.push(process.env.DSH_PYTHON);
  candidates.push('python', 'python3');
  for (const p of candidates) {
    if (p === 'python' || p === 'python3' || exists(p)) {
      const res = spawnSync(p, ['--version'], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
      if (res && res.status === 0) return p;
    }
  }
  return null;
}

class Gd32RttRepository {
  constructor({ userDir } = {}) {
    this.userDir = userDir || '';
    this.selector = new Gd32ToolchainSelector();
    assertImplements(this, IGd32RttRepository, ['scan', 'resolveOpenocdTarget', 'resolveGdLinkGdbServer', 'resolveGdLinkCli', 'defaultRoot', 'defaultRttRoot']);
  }

  defaultRoot() { return tcEnv.defaultWorkspaceRoot(); }
  defaultRttRoot() { return process.env.GD32_RTT_ROOT ? path.resolve(process.env.GD32_RTT_ROOT) : path.join(this.defaultRoot(), 'rtt'); }

  /**
   * 规范化 GD32 工作区目录：允许传工作区根（含 rtt/ 与 debugger/）、rtt 源码目录，
   * 或 rtt/bsp/gd32/<arch>/<bsp> 下的 BSP 目录；均向上回溯到工作区根。
   */
  normalizeRoots(workspaceRoot) {
    const given = workspaceRoot === undefined || workspaceRoot === null ? '' : String(workspaceRoot).trim();
    let raw = path.resolve(given || this.defaultRoot());
    const isWorkspaceRoot = p => exists(path.join(p, 'rtt', 'include', 'rtthread.h'));
    if (!isWorkspaceRoot(raw)) {
      let cur = raw;
      for (let i = 0; i < 8; i++) {
        const parent = path.dirname(cur);
        if (parent === cur) break;
        cur = parent;
        if (isWorkspaceRoot(cur)) { raw = cur; break; }
      }
    }
    const isRttRoot = !isWorkspaceRoot(raw) && path.basename(raw).toLowerCase() === 'rtt'
      && exists(path.join(raw, 'include', 'rtthread.h'));
    const root = isRttRoot ? path.dirname(raw) : raw;
    const rtt = isRttRoot ? raw : path.join(raw, 'rtt');
    return { root, rtt };
  }

  readRttVersion(rttRoot) {
    const text = safeRead(path.join(rttRoot, 'include', 'rtdef.h'));
    const part = name => {
      const m = text.match(new RegExp(`#\\s*define\\s+RT_VERSION_${name}\\s+(\\d+)`));
      return m ? Number(m[1]) : null;
    };
    const major = part('MAJOR'), minor = part('MINOR'), patch = part('PATCH');
    return major === null || minor === null || patch === null ? null : `${major}.${minor}.${patch}`;
  }

  readHardware(rtconfigPath) {
    const text = safeRead(rtconfigPath);
    return {
      series: (text.match(/^\s*#define\s+SOC_SERIES_(\w+)/m) || [])[1] || null,
      soc: (text.match(/^\s*#define\s+SOC_(GD32\w+)/m) || [])[1] || null
    };
  }

  readReadmeTitle(readmePath) {
    const heading = safeRead(readmePath).replace(/^\uFEFF/, '').split(/\r?\n/)
      .map(l => l.trim()).find(l => l.startsWith('# '));
    return heading ? heading.slice(2).trim() || null : null;
  }

  packagesReady(bspPath, arch) {
    const pkgRoot = path.join(bspPath, 'packages');
    const deps = arch === 'arm'
      ? ['gd32-arm-cmsis-latest', 'gd32-arm-series-latest']
      : ['gd32-riscv-series-latest'];
    return exists(path.join(pkgRoot, 'SConscript'))
      && deps.every(name => exists(path.join(pkgRoot, name, 'SConscript')));
  }

  scan(workspaceRoot) {
    const { root, rtt } = this.normalizeRoots(workspaceRoot);
    // 编译器 / GDB 取自当前工作区的 toolchain/（不使用内置副本）
    const env = tcEnv.discover(root);
    const errors = [];
    if (!isDir(root)) errors.push(`GD32 工作区不存在: ${root}`);
    if (!isDir(rtt)) errors.push(`RT-Thread 源码目录不存在: ${rtt}`);
    for (const msg of env.errors || []) errors.push(msg);

    const toolchains = (env.toolchains || []).filter(t => t.available && t.source === 'workspace').map(t => {
      const gdb = tcEnv.resolveToolExecutable(env, t, 'gdb');
      const gcc = tcEnv.resolveToolExecutable(env, t, 'gcc');
      return new RttToolchain({
        key: t.key, label: t.label, arch: t.arch, binDir: t.bin,
        compiler: gcc, debugger: gdb || path.join(t.bin, GDB_SUFFIXES[t.key] || ''),
        ready: !!(gcc && gdb && exists(gdb))
      });
    });

    const bsps = [];
    for (const archDef of ARCH_DIRS) {
      const bspRoot = path.join(rtt, 'bsp', 'gd32', archDef.dir);
      for (const entry of safeDirs(bspRoot)) {
        const abs = path.join(bspRoot, entry.name);
        if (!exists(path.join(abs, 'rtconfig.h'))) continue;
        const hw = this.readHardware(path.join(abs, 'rtconfig.h'));
        const key = `${archDef.key}/${entry.name}`;
        const probe = { id: key, name: entry.name, arch: archDef.key, series: hw.series };
        bsps.push(new Gd32Bsp({
          id: key,
          name: entry.name,
          arch: archDef.key,
          architecture: archDef.label,
          series: hw.series,
          soc: hw.soc,
          readmeTitle: this.readReadmeTitle(path.join(abs, 'README.md')),
          path: abs,
          relativePath: path.relative(root, abs),
          packagesReady: this.packagesReady(abs, archDef.key),
          toolchainKey: this.selector.selectToolchainKey(probe),
          artifacts: {
            elf: fileInfo(path.join(abs, 'rtthread.elf')),
            bin: fileInfo(path.join(abs, 'rtthread.bin'))
          }
        }));
      }
    }
    bsps.sort((a, b) => (a.arch === b.arch ? (a.name < b.name ? -1 : 1) : (a.arch === 'arm' ? -1 : 1)));

    // 调试器盘点：仅检查可执行文件是否存在，不启动
    const debuggerRoot = path.join(root, 'debugger');
    const debuggers = DEBUGGER_DEFS.map(def => {
      const exe = path.join(debuggerRoot, ...def.parts);
      return { key: def.key, name: def.name, path: slash(exe), available: exists(exe) };
    });

    // GD32 OpenOCD（含 GD-Link / CMSIS-DAP 目标配置）
    const ocdBin = path.join(root, 'debugger', 'OpenOCD', 'bin');
    const ocdExe = path.join(ocdBin, 'openocd.exe');
    const ocdScripts = path.join(root, 'debugger', 'OpenOCD', 'openocd', 'scripts');
    const openocd = {
      exe: exists(ocdExe) ? slash(ocdExe) : null,
      bin: slash(ocdBin),
      scripts: isDir(ocdScripts) ? slash(ocdScripts) : null,
      source: exists(ocdExe) ? 'gd32-develop/debugger/OpenOCD' : null
    };
    // GD-Link GDB Server（原厂 GDB Server，可直接通过 GDB/MI 烧录，绕开 OpenOCD）
    const gdlinkExe = path.join(debuggerRoot, 'GDLinkGDBServer', 'GDLinkGDBServer.exe');
    const gdlinkGdbServer = {
      exe: exists(gdlinkExe) ? slash(gdlinkExe) : null,
      dir: slash(path.dirname(gdlinkExe)),
      ready: exists(gdlinkExe) && exists(path.join(path.dirname(gdlinkExe), 'GDLink.dll'))
    };
    // GDLink_CLI.exe：GD32EmbeddedBuilder 原厂命令行烧录器（仅作兼容回退）
    const cliExe = path.join(debuggerRoot, 'GDLinkGDBServer', 'GDLink_CLI.exe');
    const gdlinkCli = {
      exe: exists(cliExe) ? slash(cliExe) : null,
      dir: slash(path.dirname(cliExe)),
      ready: exists(cliExe) && exists(path.join(path.dirname(cliExe), 'GDLink.dll'))
    };
    if (!openocd.exe && !gdlinkGdbServer.ready && !gdlinkCli.ready) {
      errors.push('未找到 GD32 OpenOCD 或 GD-Link 下载工具（下载/调试不可用）');
    }

    // 内置 SCons：依次查找外置 vendor/scons（exe 同级/上级、应用根、工作区等），
    // 仍缺失时从随应用分发的离线压缩包按需解压到用户目录（便携 exe 无需额外拷贝 vendor/scons）
    const python = findPython();
    const scons = SconsVendor.resolve({ userDir: this.userDir, workspaceRoot: env.root, python });
    if (!scons.ready) errors.push('未找到内置 SCons 4.9.1');
    if (!python) errors.push('未找到 Python 运行时（SCons 不可用）');

    const ready = exists(path.join(rtt, 'include', 'rtthread.h')) && exists(path.join(rtt, 'src', 'thread.c'));
    if (!ready) errors.push('RT-Thread 源码不完整（缺少 include/rtthread.h 或 src/thread.c）');

    return new Gd32RttEnvironment({
      root, rttRoot: rtt, rttVersion: this.readRttVersion(rtt), reachable: isDir(root) && ready,
      toolchainDir: env.toolchainDir, toolchains, debuggers, bsps, openocd, gdlinkGdbServer, gdlinkCli, scons, python, errors
    }).toDTO();
  }

  /** 解析指定 BSP 的 OpenOCD 接口/目标配置（GD32VF103 走标准 CMSIS-DAP + 上游配置） */
  resolveOpenocdTarget(bsp, env) {
    const e = env || this.scan();
    if (!e.openocd || !e.openocd.exe || !e.openocd.scripts) return null;
    const name = this.selector.openocdTargetName(bsp);
    if (!name) return null;
    const config = path.join(e.openocd.scripts, 'target', name);
    if (!exists(config)) return null;
    const interfaceName = this.selector.openocdInterfaceName(bsp);
    const interfaceCfg = interfaceName ? path.join(e.openocd.scripts, interfaceName) : null;
    if (interfaceCfg && !exists(interfaceCfg)) return null;
    return {
      exe: e.openocd.exe, scripts: e.openocd.scripts, config: slash(config),
      interface: interfaceCfg ? slash(interfaceCfg) : null,
      commands: this.selector.openocdProgramCommands(bsp),
      speedKhz: this.selector.openocdSpeedKhz(bsp),
      speedFallbackKhz: this.selector.openocdSpeedFallback(bsp)
    };
  }

  /** 解析工作区内的 GD-Link GDB Server */
  resolveGdLinkGdbServer(env) {
    const e = env || this.scan();
    const s = e.gdlinkGdbServer;
    return s && s.ready ? { exe: s.exe, dir: s.dir } : null;
  }

  /** 解析工作区内的 GDLink_CLI.exe（原厂命令行烧录器） */
  resolveGdLinkCli(env) {
    const e = env || this.scan();
    const s = e.gdlinkCli;
    return s && s.ready ? { exe: s.exe, dir: s.dir } : null;
  }
}

module.exports = { Gd32RttRepository };
