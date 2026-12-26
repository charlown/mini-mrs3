// -*- coding: utf-8 -*-
/* 基础设施：定位内置 SCons 4.9.1；外部 vendor/scons 缺失时，按需从随包离线压缩包解压到用户目录 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const tcEnv = require('../toolchain/ToolchainEnvironment');

const VERSION = '4.9.1';
const MAIN_REL = path.join('SCons', '__main__.py');
const ZIP_NAME = 'scons-4.9.1.zip';

function exists(p) {
  try { return fs.existsSync(p); } catch { return false; }
}
function slash(p) {
  return String(p || '').replace(/\\/g, '/');
}

/** 按优先级收集 vendor/scons 候选目录 */
function candidateDirs({ userDir, workspaceRoot } = {}) {
  const list = [];
  const add = (p) => { if (p) list.push(path.resolve(p)); };
  const addAround = (seed, depth = 5) => {
    if (!seed) return;
    let dir = path.resolve(seed);
    for (let i = 0; i < depth; i++) {
      add(path.join(dir, 'vendor', 'scons'));
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  };

  if (process.env.GD32_SCONS_VENDOR) add(process.env.GD32_SCONS_VENDOR);
  addAround(process.env.GD32_STUDIO_ROOT);
  addAround(process.env.PORTABLE_EXECUTABLE_DIR);
  addAround(process.platform === 'win32' ? path.dirname(process.execPath) : null);
  addAround(process.cwd());
  add(path.join(tcEnv.resolveAppRoot(), 'vendor', 'scons'));
  add(path.resolve(__dirname, '..', '..', '..', 'vendor', 'scons')); // 开发态仓库根
  addAround(userDir);
  if (workspaceRoot) add(path.join(workspaceRoot, 'vendor', 'scons'));
  return list;
}

function zipPath() {
  return path.resolve(__dirname, '..', '..', '..', 'tools', ZIP_NAME);
}

/** 从离线压缩包解压到 <userDir>/vendor/scons（压缩包内顶层目录为 scons/） */
function extractToUserDir(zip, userDir, python) {
  const destParent = path.join(userDir, 'vendor');
  const dest = path.join(destParent, 'scons');
  if (exists(path.join(dest, MAIN_REL))) return dest;
  fs.mkdirSync(destParent, { recursive: true });
  const code = 'import sys, zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])';
  const res = spawnSync(python, ['-c', code, zip, destParent], {
    encoding: 'utf8', windowsHide: true, timeout: 120000
  });
  if (res.status !== 0 || !exists(path.join(dest, MAIN_REL))) {
    throw new Error(`解压内置 SCons 失败: ${String(res.stderr || res.stdout || res.error || '').trim()}`);
  }
  return dest;
}

/**
 * 解析可用的 SCons。
 * @returns {{vendor:string, ready:boolean, version:string, source:string, error?:string}}
 */
function resolve({ userDir, workspaceRoot, python } = {}) {
  const dirs = candidateDirs({ userDir, workspaceRoot });
  for (const dir of dirs) {
    if (exists(path.join(dir, MAIN_REL))) {
      return { vendor: slash(dir), ready: true, version: VERSION, source: 'vendor/scons' };
    }
  }

  const zip = zipPath();
  if (userDir && exists(zip) && python) {
    try {
      const dir = extractToUserDir(zip, userDir, python);
      return { vendor: slash(dir), ready: true, version: VERSION, source: 'bundled-scons-zip' };
    } catch (err) {
      return {
        vendor: slash(path.join(userDir, 'vendor', 'scons')),
        ready: false,
        version: VERSION,
        source: 'bundled-scons-zip',
        error: String(err && err.message || err)
      };
    }
  }

  return {
    vendor: slash(path.join(tcEnv.resolveAppRoot(), 'vendor', 'scons')),
    ready: false,
    version: VERSION,
    source: 'missing'
  };
}

module.exports = { SconsVendor: { resolve, candidateDirs, zipPath } };
