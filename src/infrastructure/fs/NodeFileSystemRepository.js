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

class NodeFileSystemRepository {
  constructor() {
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

  search({ root, query, caseSensitive, regex, wholeWord, include, excludePatterns = [] }) {
    const results = [];
    if (!root || !query) return { ok: true, results, truncated: false };
    let re;
    try {
      const pattern = regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      re = new RegExp((wholeWord ? '\\b' : '') + pattern + (wholeWord ? '\\b' : ''), caseSensitive ? 'g' : 'gi');
    } catch (err) { return { ok: false, error: '正则表达式无效: ' + err.message }; }
    const excluded = new Set(excludePatterns);
    const incRe = include ? new RegExp(include, 'i') : null;
    let fileCount = 0, truncated = false;
    const walk = (dir, depth) => {
      if (truncated || depth > 16) return;
      let entries;
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
      for (const e of entries) {
        if (truncated) break;
        if (excluded.has(e.name) || (e.name.startsWith('.') && e.name !== '.gitignore')) continue;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) { walk(full, depth + 1); continue; }
        if (!e.isFile()) continue;
        if (incRe && !incRe.test(e.name)) continue;
        if (fileCount++ > 3000) { truncated = true; break; }
        let buf;
        try { buf = fs.readFileSync(full); } catch (_) { continue; }
        if (buf.length > 2 * 1024 * 1024 || isBinaryBuffer(buf)) continue;
        const lines = buf.toString('utf8').split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          re.lastIndex = 0;
          let m;
          while ((m = re.exec(line)) !== null) {
            results.push({
              path: full, rel: path.relative(root, full).replace(/\\/g, '/'),
              line: i + 1, col: m.index + 1, length: m[0].length,
              text: line.length > 400 ? line.slice(0, 400) + '…' : line
            });
            if (m[0].length === 0) re.lastIndex++;
            if (results.length >= 2000) { truncated = true; break; }
          }
          if (truncated) break;
        }
      }
    };
    walk(root, 0);
    return { ok: true, results, truncated };
  }
}

module.exports = { NodeFileSystemRepository, isBinaryBuffer };
