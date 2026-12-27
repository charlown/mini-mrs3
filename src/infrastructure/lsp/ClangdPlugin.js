// -*- coding: utf-8 -*-
/**
 * 基础设施：clangd 插件定位与安装。
 * 查找顺序：自定义路径 → 环境变量 → 应用 vendor/clangd → exe 同目录/上级 vendor/clangd
 * → 用户插件目录（%APPDATA%/RTTForGigadeviceStudio/plugins）→ 工作区 toolchain/clangd → 系统 PATH。
 * 安装：从 PyPI 的 clangd wheel（或本地 zip/whl）解压 clangd.exe 与 lib/clang 资源头到用户插件目录。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const { spawnSync } = require('child_process');

const CLANGD_VERSION = '22.1.1';
const CLANGD_WHEEL_FILE = `clangd-${CLANGD_VERSION}-py2.py3-none-win_amd64.whl`;
const CLANGD_WHEEL_URL = 'https://files.pythonhosted.org/packages/6e/1a/2a3ad71897b255238022305168e472c2187850dd61163efc1620cbd936e4/clangd-22.1.1-py2.py3-none-win_amd64.whl';
const PYPI_JSON_URL = 'https://pypi.org/pypi/clangd/json';

const versionCache = new Map();

function exists(p) { try { return fs.existsSync(p); } catch (_) { return false; } }
function isDir(p) { try { return fs.statSync(p).isDirectory(); } catch (_) { return false; } }
function slash(p) { return String(p || '').replace(/\\/g, '/'); }

/** 执行 clangd --version 并解析版本（按可执行文件路径缓存） */
function clangdVersion(exe) {
  if (!exe || !exists(exe)) return null;
  const key = slash(exe).toLowerCase();
  if (versionCache.has(key)) return versionCache.get(key);
  let version = null;
  try {
    const res = spawnSync(exe, ['--version'], { encoding: 'utf8', windowsHide: true, timeout: 8000 });
    if (res && res.status === 0) {
      const m = /clangd version\s+([\w.\-]+)/i.exec(String(res.stdout || ''));
      if (m) version = m[1];
    }
  } catch (_) { /* 无法执行 */ }
  versionCache.set(key, version);
  return version;
}

function addCandidate(list, seen, exe, source) {
  if (!exe) return;
  const abs = path.resolve(exe);
  const key = slash(abs).toLowerCase();
  if (seen.has(key)) return;
  seen.add(key);
  list.push({ exe: abs, source });
}

/** 收集 clangd.exe 候选位置（不执行） */
function collectCandidates({ userDir, customPath, workspaceRoot, appRoot }) {
  const list = [];
  const seen = new Set();
  const add = (exe, source) => addCandidate(list, seen, exe, source);
  const addPackage = (dir, source) => add(path.join(dir, 'bin', 'clangd.exe'), source);

  if (customPath) add(/clangd(\.exe)?$/i.test(customPath) ? customPath : path.join(customPath, 'bin', 'clangd.exe'), '自定义路径');
  if (process.env.GD32_CLANGD_PATH) add(process.env.GD32_CLANGD_PATH, '环境变量 GD32_CLANGD_PATH');
  if (process.env.CLANGD_PATH) add(process.env.CLANGD_PATH, '环境变量 CLANGD_PATH');

  if (appRoot) addPackage(path.join(appRoot, 'vendor', 'clangd'), '应用 vendor/clangd');
  addPackage(path.resolve(__dirname, '..', '..', '..', 'vendor', 'clangd'), '应用 vendor/clangd');

  const seeds = [];
  if (process.env.PORTABLE_EXECUTABLE_DIR) seeds.push(path.resolve(process.env.PORTABLE_EXECUTABLE_DIR));
  try { seeds.push(path.dirname(process.execPath)); } catch (_) { /* ignore */ }
  for (const seed of seeds) {
    let dir = seed;
    for (let i = 0; i < 4; i++) {
      addPackage(path.join(dir, 'vendor', 'clangd'), 'exe 同目录 vendor/clangd');
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }

  // 用户插件目录：plugins/clangd 与 plugins/clangd-<version>（按名称倒序取最新）
  const pluginsRoot = path.join(userDir, 'plugins');
  if (isDir(pluginsRoot)) {
    let entries = [];
    try { entries = fs.readdirSync(pluginsRoot, { withFileTypes: true }); } catch (_) { entries = []; }
    const dirs = entries.filter(e => e.isDirectory() && /^clangd/i.test(e.name)).map(e => e.name).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
    for (const name of dirs) addPackage(path.join(pluginsRoot, name), '用户插件目录');
  }

  if (workspaceRoot) addPackage(path.join(workspaceRoot, 'toolchain', 'clangd'), '工作区 toolchain/clangd');

  // 系统 PATH
  try {
    const where = process.platform === 'win32' ? 'where' : 'which';
    const res = spawnSync(where, ['clangd'], { encoding: 'utf8', windowsHide: true, timeout: 4000 });
    if (res && res.status === 0) {
      for (const line of String(res.stdout || '').split(/\r?\n/)) {
        const p = line.trim();
        if (p) add(p, '系统 PATH');
      }
    }
  } catch (_) { /* ignore */ }

  return { list, pluginsRoot: slash(pluginsRoot) };
}

/** 定位可用的 clangd；返回 { found, exe, path, dir, version, source, tried, pluginsRoot } */
function locateClangd(opts = {}) {
  const { list, pluginsRoot } = collectCandidates(opts);
  const tried = [];
  for (const c of list) {
    if (!exists(c.exe)) { tried.push({ path: slash(c.exe), source: c.source, exists: false }); continue; }
    const version = clangdVersion(c.exe);
    if (!version) { tried.push({ path: slash(c.exe), source: c.source, exists: true, error: '无法执行' }); continue; }
    return {
      found: true, exe: slash(c.exe), path: slash(c.exe),
      dir: slash(path.dirname(path.dirname(c.exe))),
      version, source: c.source, tried, pluginsRoot
    };
  }
  return {
    found: false, exe: '', path: '', dir: '', version: '', source: '', tried, pluginsRoot,
    installDir: slash(path.join(pluginsRoot, `clangd-${CLANGD_VERSION}`))
  };
}

function httpGetBuffer(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('https:') ? https : http;
    const req = mod.get(url, { headers: { 'User-Agent': 'RTTForGigadeviceStudio/3.0', Accept: '*/*' } }, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects < 5) {
        res.resume();
        resolve(httpGetBuffer(new URL(res.headers.location, url).toString(), redirects + 1));
        return;
      }
      if (res.statusCode !== 200) { res.resume(); reject(new Error('HTTP ' + res.statusCode)); return; }
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(15000, () => req.destroy(new Error('请求超时')));
  });
}

/** 从 PyPI JSON 解析当前 win_amd64 wheel 地址；失败时回退内置固定地址 */
async function resolveWheelUrl() {
  try {
    const buf = await httpGetBuffer(PYPI_JSON_URL);
    const json = JSON.parse(buf.toString('utf8'));
    const files = (json && json.urls) || [];
    const hit = files.find(f => /win_amd64\.whl$/i.test(f.filename || '') && /py2\.py3|py3/i.test(f.filename || ''));
    if (hit && hit.url) return { url: hit.url, filename: hit.filename };
  } catch (_) { /* 回退固定地址 */ }
  return { url: CLANGD_WHEEL_URL, filename: CLANGD_WHEEL_FILE };
}

function downloadFile(url, dest, onProgress, redirects = 0) {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('https:') ? https : http;
    const req = mod.get(url, { headers: { 'User-Agent': 'RTTForGigadeviceStudio/3.0', Accept: '*/*' } }, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects < 5) {
        res.resume();
        resolve(downloadFile(new URL(res.headers.location, url).toString(), dest, onProgress, redirects + 1));
        return;
      }
      if (res.statusCode !== 200) { res.resume(); reject(new Error('下载失败 HTTP ' + res.statusCode)); return; }
      const total = Number(res.headers['content-length'] || 0);
      let got = 0, last = 0;
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const out = fs.createWriteStream(dest);
      res.on('data', chunk => {
        got += chunk.length;
        const now = Date.now();
        if (onProgress && (now - last > 250 || (total && got >= total))) { last = now; onProgress(got, total); }
      });
      res.on('error', err => { try { out.destroy(); } catch (_) {} reject(err); });
      out.on('error', reject);
      res.on('end', () => out.end(() => resolve({ bytes: got, total })));
      res.pipe(out);
    });
    req.on('error', reject);
    req.setTimeout(120000, () => req.destroy(new Error('下载超时')));
  });
}

/** 解压 zip/whl：优先系统 tar（bsdtar 支持 zip），回退 PowerShell Expand-Archive */
function extractZip(zipPath, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  let res = spawnSync('tar', ['-xf', zipPath, '-C', destDir], { encoding: 'utf8', windowsHide: true, timeout: 180000 });
  if (res && res.status === 0) return;
  const q = s => String(s).replace(/'/g, "''");
  const ps = `Expand-Archive -LiteralPath '${q(zipPath)}' -DestinationPath '${q(destDir)}' -Force`;
  res = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 180000 });
  if (!res || res.status !== 0) {
    const msg = (res && (res.stderr || res.stdout)) || '';
    throw new Error('解压失败: ' + String(msg).trim().slice(0, 160));
  }
}

/** 在解压目录中查找 bin/clangd.exe 的包根目录（含 bin 与 lib 的目录） */
function findPackageRoot(dir, depth = 0) {
  if (depth > 6 || !isDir(dir)) return null;
  if (exists(path.join(dir, 'bin', 'clangd.exe'))) return dir;
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return null; }
  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith('.') || e.name === '__pycache__') continue;
    const hit = findPackageRoot(path.join(dir, e.name), depth + 1);
    if (hit) return hit;
  }
  return null;
}

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else if (e.isFile()) fs.copyFileSync(s, d);
  }
}

function cleanDirSafe(dir) {
  try {
    // 仅清理安装临时目录（单层小目录），不触碰用户数据
    const st = fs.existsSync(dir) && fs.statSync(dir);
    if (st && st.isDirectory()) fs.rmSync(dir, { recursive: true, force: true });
  } catch (_) { /* 残留临时目录可忽略 */ }
}

/**
 * 安装 clangd 插件到 <userDir>/plugins/clangd-<version>。
 * @param {object} opts { userDir, zipPath?, onProgress? }
 */
async function installClangd({ userDir, zipPath, onProgress = () => {} } = {}) {
  const pluginsRoot = path.join(userDir, 'plugins');
  fs.mkdirSync(pluginsRoot, { recursive: true });
  let packageFile = zipPath ? path.resolve(zipPath) : '';
  if (!packageFile) {
    const wheel = await resolveWheelUrl();
    const dlDir = path.join(pluginsRoot, '_downloads');
    packageFile = path.join(dlDir, wheel.filename || CLANGD_WHEEL_FILE);
    onProgress({ phase: 'download', percent: 0, message: '正在下载 clangd 插件…' });
    await downloadFile(wheel.url, packageFile, (got, total) => {
      const percent = total ? Math.min(99, Math.round(got * 100 / total)) : 0;
      onProgress({ phase: 'download', percent, message: `正在下载 clangd 插件… ${(got / 1048576).toFixed(1)}${total ? '/' + (total / 1048576).toFixed(1) : ''} MB` });
    });
  } else if (!exists(packageFile)) {
    throw new Error('安装包不存在: ' + packageFile);
  }

  onProgress({ phase: 'extract', percent: 85, message: '正在解压 clangd 插件…' });
  const staging = path.join(pluginsRoot, `.staging-${Date.now().toString(36)}`);
  fs.mkdirSync(staging, { recursive: true });
  try {
    extractZip(packageFile, staging);
    const pkgRoot = findPackageRoot(staging);
    if (!pkgRoot) throw new Error('安装包内未找到 bin/clangd.exe');
    const stagedExe = path.join(pkgRoot, 'bin', 'clangd.exe');
    const version = clangdVersion(stagedExe);
    if (!version) throw new Error('安装包内的 clangd 无法运行');
    if (!isDir(path.join(pkgRoot, 'lib', 'clang'))) {
      // clangd 缺少内置资源头（stddef.h 等）时仍可安装，但提示产物可能不完整
      onProgress({ phase: 'extract', percent: 92, message: '警告：安装包缺少 lib/clang 资源头' });
    }
    let target = path.join(pluginsRoot, `clangd-${version}`);
    if (exists(target)) target = path.join(pluginsRoot, `clangd-${version}-${Date.now().toString(36)}`);
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.renameSync(pkgRoot, target);
    } catch (_) {
      copyDir(pkgRoot, target);
    }
    const exe = path.join(target, 'bin', 'clangd.exe');
    const installedVersion = clangdVersion(exe);
    if (!installedVersion) throw new Error('安装后 clangd 无法运行');
    onProgress({ phase: 'done', percent: 100, message: `clangd ${installedVersion} 已安装到用户插件目录` });
    return { ok: true, dir: slash(target), exe: slash(exe), path: slash(exe), version: installedVersion };
  } finally {
    cleanDirSafe(staging);
  }
}

module.exports = {
  CLANGD_VERSION, CLANGD_WHEEL_FILE,
  locateClangd, installClangd, resolveWheelUrl, clangdVersion
};
