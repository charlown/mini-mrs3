// -*- coding: utf-8 -*-
/* 领域模型：GD32 RT-Thread 开发环境盘点与构建任务值对象 */
'use strict';

/** 将磁盘路径规范化为展示用的正斜杠形式 */
function slash(p) {
  return String(p || '').replace(/\\/g, '/');
}

/** 工具链条目（均来自当前工作区 toolchain/） */
class RttToolchain {
  constructor({ key, label, arch, binDir, compiler, debugger: gdb, ready }) {
    this.key = key;
    this.label = label;
    this.arch = arch;
    this.binDir = slash(binDir);
    this.compiler = slash(compiler);
    this.debugger = slash(gdb);
    this.ready = !!ready;
  }
  toDTO() {
    return {
      key: this.key, label: this.label, arch: this.arch,
      binDir: this.binDir, compiler: this.compiler, debugger: this.debugger,
      ready: this.ready
    };
  }
}

/** 单个 GD32 BSP */
class Gd32Bsp {
  constructor({
    id, name, arch, architecture, series, soc, readmeTitle,
    path, relativePath, packagesReady, toolchainKey, artifacts
  }) {
    this.id = id;
    this.name = name;
    this.arch = arch;
    this.architecture = architecture;
    this.series = series || null;
    this.soc = soc || null;
    this.readmeTitle = readmeTitle || null;
    this.path = slash(path);
    this.relativePath = slash(relativePath);
    this.packagesReady = !!packagesReady;
    this.toolchainKey = toolchainKey || null;
    this.artifacts = artifacts || { elf: null, bin: null };
  }
  toDTO() {
    return {
      id: this.id, name: this.name, arch: this.arch, architecture: this.architecture,
      series: this.series, soc: this.soc, readmeTitle: this.readmeTitle,
      path: this.path, relativePath: this.relativePath,
      packagesReady: this.packagesReady, toolchainKey: this.toolchainKey,
      artifacts: this.artifacts
    };
  }
}

/** RT-Thread 源码 + GD32 BSP + 工具链 + 调试器盘点结果 */
class Gd32RttEnvironment {
  constructor({ root, rttRoot, rttVersion, reachable, toolchainDir, toolchains, debuggers, bsps, openocd, gdlinkGdbServer, gdlinkCli, scons, python, errors }) {
    this.root = slash(root);
    this.rttRoot = slash(rttRoot);
    this.rttVersion = rttVersion || null;
    this.reachable = !!reachable;
    this.toolchainDir = slash(toolchainDir);
    this.toolchains = (toolchains || []).map(t => t.toDTO ? t.toDTO() : t);
    this.debuggers = debuggers || [];
    this.bsps = (bsps || []).map(b => b.toDTO ? b.toDTO() : b);
    this.openocd = openocd || null;
    this.gdlinkGdbServer = gdlinkGdbServer || null;
    this.gdlinkCli = gdlinkCli || null;
    this.scons = scons || null;
    this.python = python || null;
    this.errors = errors || [];
  }
  bsp(id) {
    return this.bsps.find(b => b.id === id) || null;
  }
  toolchain(key) {
    return this.toolchains.find(t => t.key === key) || null;
  }
  toDTO() {
    return {
      root: this.root, rttRoot: this.rttRoot, rttVersion: this.rttVersion,
      reachable: this.reachable, toolchainDir: this.toolchainDir, toolchains: this.toolchains, debuggers: this.debuggers, bsps: this.bsps,
      openocd: this.openocd, gdlinkGdbServer: this.gdlinkGdbServer, gdlinkCli: this.gdlinkCli, scons: this.scons, python: this.python,
      errors: this.errors
    };
  }
}

/** SCons 构建/清理任务快照 */
class RttBuildTask {
  constructor({ id, action, bspId, bspName, status, startedAt, finishedAt, durationMs, exitCode, cancelRequested, log, artifacts }) {
    Object.assign(this, {
      id, action, bspId, bspName, status, startedAt, finishedAt, durationMs,
      exitCode, cancelRequested: !!cancelRequested, log: log || '',
      artifacts: artifacts || { elf: null, bin: null }
    });
  }
  toDTO() {
    return { ...this };
  }
}

/** 固件下载（烧录）任务快照（OpenOCD 标准 CMSIS-DAP / GDLink_CLI / GD-Link GDB Server） */
class RttDownloadTask {
  constructor({
    id, bspId, bspName, bspPath = null, elf, status, startedAt, finishedAt = null, durationMs = null,
    exitCode = null, cancelRequested = false, stage = '', progress = 0, error = null, log = '',
    backend = 'openocd', flashSize = null, loadSize = null, verified = false, verifiedBytes = null, verifyError = null
  }) {
    Object.assign(this, {
      id, action: 'download', bspId, bspName, bspPath, elf, status, startedAt, finishedAt,
      durationMs, exitCode, cancelRequested: !!cancelRequested, stage, progress,
      error, log: log || '', backend, flashSize, loadSize, verified: !!verified, verifiedBytes, verifyError
    });
  }
  toDTO() {
    return { ...this };
  }
}

module.exports = { RttToolchain, Gd32Bsp, Gd32RttEnvironment, RttBuildTask, RttDownloadTask, slash };
