// -*- coding: utf-8 -*-
/* 基础设施：Node.js 文件系统仓储实现 */
'use strict';

const fs = require('fs');
const path = require('path');
const { IFileSystemRepository, assertImplements } = require('../../domain/repository');

function isBinaryBuffer(buf) {
  const sample = buf.subarray(0, 8192);
  for (let i = 0; i < sample.length; i++) if (sample[i] === 0) return true;
  return false;
}

/** 把单个 glob 模式（支持 * ? ** 与 {a,b}）转为匹配相对路径/文件名的正则 */
function globToRegExp(glob) {
  const s = String(glob || '').replace(/\\/g, '/');
  if (!s) return null;
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '*') {
      if (s[i + 1] === '*') {
        i++;
        if (s[i + 1] === '/') { i++; out += '(?:.*/)?'; } else out += '.*';
      } else out += '[^/]*';
    } else if (c === '?') {
      out += '[^/]';
    } else if (c === '{') {
      const end = s.indexOf('}', i);
      if (end > i) {
        const alts = s.slice(i + 1, end).split(',').map(a => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        out += '(?:' + alts.join('|') + ')';
        i = end;
      } else out += '\\{';
    } else if ('.+^$()|[]\\'.includes(c)) {
      out += '\\' + c;
    } else out += c;
  }
  try {
    return new RegExp('^' + out + '$', 'i');
  } catch (_) {
    return null;
  }
}

/** 解析 include 过滤：以逗号/空格/分号分隔，支持 ! 前缀排除与 *.c / *.{c,h} / src/** 等 glob */
function parseIncludeMatchers(include) {
  const raw = String(include || '').trim();
  if (!raw) return null;
  const tokens = [];
  let cur = '', depth = 0;
  for (const ch of raw) {
    if (ch === '{') depth++;
    else if (ch === '}' && depth > 0) depth--;
    if (depth === 0 && /[\s,;]/.test(ch)) {
      if (cur) { tokens.push(cur); cur = ''; }
      continue;
    }
    cur += ch;
  }
  if (cur) tokens.push(cur);
  const inc = [], exc = [];
  for (const token of tokens) {
    const neg = token.startsWith('!');
    const pat = neg ? token.slice(1) : token;
    const re = globToRegExp(pat);
    if (!re) continue;
    const entry = { re, pathPattern: /[\\/]/.test(pat) };
    (neg ? exc : inc).push(entry);
  }
  if (!inc.length && !exc.length) return null;
  return { inc, exc };
}

class NodeFileSystemRepository {
  constructor() {
    this._searchToken = 0;
    assertImplements(this, IFileSystemRepository, [
      'readText', 'writeText', 'listDir', 'stat', 'create', 'rename',
      'remove', 'reveal', 'allFiles', 'search', 'exists', 'readRaw'
    ]);
  }

  exists(p) { return fs.existsSync(p); }
  readRaw(p) { return fs.readFileSync(p, 'utf8'); }

  readText(filePath) {
    try {
      const buf = fs.readFileSync(filePath);
      if (isBinaryBuffer(buf)) return { ok: false, error: '二进制文件，无法作为文本打开' };
      return { ok: true, content: buf.toString('utf8'), mtime: fs.statSync(filePath).mtimeMs };
    } catch (err) { return { ok: false, error: err.message }; }
  }

  writeText(filePath, content) {
    try {
      fs.writeFileSync(filePath, content == null ? '' : content, 'utf8');
      return { ok: true, mtime: fs.statSync(filePath).mtimeMs };
    } catch (err) { return { ok: false, error: err.message }; }
  }

  listDir(dirPath) {
    try {
      const entries = fs.readdirSync(dirPath, { withFileTypes: true });
      const items = entries.map(e => {
        const full = path.join(dirPath, e.name);
        let size = 0, mtime = 0;
        try { const st = fs.statSync(full); size = st.size; mtime = st.mtimeMs; } catch (_) {}
        return {
          name: e.name, path: full, type: e.isDirectory() ? 'dir' : 'file',
          size, mtime, children: e.isDirectory() ? [] : undefined
        };
      }).sort((a, b) => {
        if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
        return a.name.localeCompare(b.name, 'zh-CN', { numeric: true });
      });
      return { ok: true, items };
    } catch (err) { return { ok: false, error: err.message }; }
  }

  stat(p) {
    try {
      const st = fs.statSync(p);
      return { ok: true, isFile: st.isFile(), isDirectory: st.isDirectory(), size: st.size, mtime: st.mtimeMs };
    } catch (err) { return { ok: false, error: err.message }; }
  }

  create(arg) {
    try {
      if (arg.isDir) fs.mkdirSync(arg.path, { recursive: true });
      else {
        fs.mkdirSync(path.dirname(arg.path), { recursive: true });
        fs.writeFileSync(arg.path, '', { flag: 'wx', encoding: 'utf8' });
      }
      return { ok: true };
    } catch (err) { return { ok: false, error: err.message }; }
  }

  rename(arg) {
    try {
      if (fs.existsSync(arg.newPath)) throw new Error('目标路径已存在');
      fs.renameSync(arg.oldPath, arg.newPath);
      return { ok: true };
    } catch (err) { return { ok: false, error: err.message }; }
  }

  remove(arg) {
    try {
      const st = fs.lstatSync(arg.path);
      if (st.isDirectory()) fs.rmSync(arg.path, { recursive: true, force: true });
      else fs.unlinkSync(arg.path);
      return { ok: true };
    } catch (err) { return { ok: false, error: err.message }; }
  }

  reveal(p) { try { require('electron').shell.showItemInFolder(p); } catch (_) {} }

  allFiles(root, excludes = []) {
    const out = [];
    const excluded = new Set(excludes);
    const walk = (dir, depth) => {
      if (depth > 16 || out.length > 8000) return;
      let entries;
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
      for (const e of entries) {
        if (excluded.has(e.name) || e.name.startsWith('.')) continue;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) walk(full, depth + 1);
        else if (e.isFile()) out.push(path.relative(root, full).replace(/\\/g, '/'));
      }
    };
    if (root) walk(root, 0);
    return out;
  }

  /**
   * 异步并发全文查找（用于「在项目中查找」）：
   * - root 为结果相对路径基准；roots 为多根目录（如当前 BSP + RT-Thread 内核目录），
   *   files 为补充的显式文件（如 SCons 编译源文件与头文件闭包，可位于工程外）
   * - include 支持 glob 与 ! 排除（如 "*.c, *.h" / "src/**" / "!libraries"）
   * - 新请求会使旧请求失效（_searchToken），旧扫描在下一个文件前自行中止
   */
  async search({
    root, roots, files: extraFiles, query, caseSensitive, regex, wholeWord, include, excludePatterns = [],
    maxResults = 2000, maxFiles = 20000, maxFileSize = 2 * 1024 * 1024
  }) {
    const empty = { ok: true, results: [], truncated: false, root: root || '', scanned: 0, skipped: 0, totalFiles: 0, durationMs: 0, cancelled: false };
    if (!root || !query) return empty;
    let re;
    try {
      const pattern = regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      re = new RegExp((wholeWord ? '\\b' : '') + pattern + (wholeWord ? '\\b' : ''), caseSensitive ? 'g' : 'gi');
    } catch (err) { return { ok: false, error: '正则表达式无效: ' + err.message }; }
    const token = ++this._searchToken;
    const t0 = Date.now();
    const rootAbs = path.resolve(root);
    const matchers = parseIncludeMatchers(include);
    const accepts = rel => {
      if (!matchers) return true;
      const base = rel.slice(rel.lastIndexOf('/') + 1);
      const test = entry => entry.re.test(entry.pathPattern ? rel : base);
      if (matchers.inc.length && !matchers.inc.some(test)) return false;
      if (matchers.exc.some(test)) return false;
      return true;
    };
    const excluded = new Set(excludePatterns || []);
    const rootsAbs = (Array.isArray(roots) && roots.length ? roots : [rootAbs])
      .filter(Boolean).map(r => path.resolve(r));
    const fileList = [];
    const seen = new Set();
    let fileCapHit = false;
    const addFile = full => {
      const key = full.toLowerCase();
      if (seen.has(key)) return;
      if (fileList.length >= maxFiles) { fileCapHit = true; return; }
      seen.add(key);
      fileList.push(full);
    };
    const walk = async (dir, depth) => {
      if (depth > 16 || this._searchToken !== token) return;
      let entries;
      try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (_) { return; }
      for (const e of entries) {
        if (this._searchToken !== token) return;
        if (excluded.has(e.name) || (e.name.startsWith('.') && e.name !== '.gitignore')) continue;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) { await walk(full, depth + 1); continue; }
        if (!e.isFile()) continue;
        addFile(full);
      }
    };
    for (const dir of rootsAbs) {
      if (this._searchToken !== token) break;
      await walk(dir, 0);
    }
    if (Array.isArray(extraFiles)) {
      for (const f of extraFiles) {
        if (!f) continue;
        const abs = path.resolve(f);
        const key = abs.toLowerCase();
        if (seen.has(key)) continue;
        if (fileList.length >= maxFiles) { fileCapHit = true; break; }
        seen.add(key);
        fileList.push(abs);
      }
    }
    const cancelled = () => ({ ...empty, cancelled: true, root: rootAbs, totalFiles: fileList.length, durationMs: Date.now() - t0 });
    if (this._searchToken !== token) return cancelled();
    const relOf = full => {
      const rel = path.relative(rootAbs, full).replace(/\\/g, '/');
      return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : full.replace(/\\/g, '/');
    };

    const results = [];
    let scanned = 0, skipped = 0, truncated = fileCapHit, cursor = 0;
    const worker = async () => {
      while (true) {
        if (this._searchToken !== token) return;
        if (truncated || results.length >= maxResults) { truncated = true; return; }
        const idx = cursor++;
        if (idx >= fileList.length) return;
        const full = fileList[idx];
        const rel = relOf(full);
        if (!accepts(rel)) { skipped++; continue; }
        let st;
        try { st = await fs.promises.stat(full); } catch (_) { skipped++; continue; }
        if (!st.isFile() || st.size > maxFileSize) { skipped++; continue; }
        let buf;
        try { buf = await fs.promises.readFile(full); } catch (_) { skipped++; continue; }
        if (buf.length > maxFileSize || isBinaryBuffer(buf)) { skipped++; continue; }
        scanned++;
        const lines = buf.toString('utf8').split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          if (this._searchToken !== token) return;
          if (results.length >= maxResults) { truncated = true; return; }
          const line = lines[i];
          re.lastIndex = 0;
          let m;
          while ((m = re.exec(line)) !== null) {
            if (results.length >= maxResults) { truncated = true; return; }
            results.push({
              path: full, rel,
              line: i + 1, col: m.index + 1, length: m[0].length,
              text: line.length > 400 ? line.slice(0, 400) + '…' : line
            });
            if (m[0].length === 0) re.lastIndex++;
          }
        }
      }
    };
    const concurrency = Math.min(32, Math.max(4, fileList.length || 1));
    await Promise.all(Array.from({ length: concurrency }, worker));
    if (this._searchToken !== token) return cancelled();
    results.sort((a, b) => a.rel.localeCompare(b.rel) || a.line - b.line || a.col - b.col);
    return {
      ok: true, results, truncated, root: rootAbs, scanned, skipped,
      totalFiles: fileList.length, durationMs: Date.now() - t0, cancelled: false
    };
  }
}

module.exports = { NodeFileSystemRepository, isBinaryBuffer };
