/* MVVM Core：clangd 语言服务共享纯函数（路径/URI、LSP 位置换算与诊断定位，无 DOM/CM6 依赖） */
'use strict';

const LspPaths = {
  LANG_BY_EXT: {
    c: 'c', h: 'c',
    cc: 'cpp', cpp: 'cpp', cxx: 'cpp', 'c++': 'cpp',
    hpp: 'cpp', hh: 'cpp', hxx: 'cpp', 'h++': 'cpp', inl: 'cpp', tcc: 'cpp'
  },

  extOf(p) {
    const s = String(p || '').replace(/\\/g, '/');
    const base = s.slice(s.lastIndexOf('/') + 1);
    const i = base.lastIndexOf('.');
    return i <= 0 ? '' : base.slice(i + 1).toLowerCase();
  },

  isLspFile(p) { return !!LspPaths.LANG_BY_EXT[LspPaths.extOf(p)]; },

  languageIdFor(p) { return LspPaths.LANG_BY_EXT[LspPaths.extOf(p)] || 'c'; },

  normalizePath(p) {
    let s = String(p || '').replace(/\\/g, '/');
    s = s.replace(/\/{2,}/g, '/').replace(/\/+$/, '');
    return s;
  },

  /** 路径比较键（Windows 不区分大小写） */
  pathKey(p) { return LspPaths.normalizePath(p).toLowerCase(); },

  /** 绝对路径 → file URI（逐段百分号编码） */
  pathToUri(p) {
    const s = LspPaths.normalizePath(p);
    if (/^[A-Za-z]:/.test(s)) {
      const parts = s.split('/');
      const drive = parts.shift();
      return 'file:///' + drive + (parts.length ? '/' + parts.map(encodeURIComponent).join('/') : '');
    }
    const abs = s.startsWith('/') ? s : '/' + s;
    return 'file://' + abs.split('/').map(encodeURIComponent).join('/');
  },

  uriToPath(uri) {
    let s = String(uri || '');
    if (!/^file:/i.test(s)) return '';
    s = s.replace(/^file:\/\/\//i, '/').replace(/^file:\/\//i, '');
    try { s = decodeURIComponent(s); } catch (_) { /* 保留原始编码 */ }
    if (/^\/[A-Za-z]:/.test(s)) s = s.slice(1);
    return s.replace(/\\/g, '/');
  },

  /** 文档文本偏移（CM6 使用 \n 换行）→ LSP 0 基位置 */
  offsetToPosition(text, offset) {
    const s = String(text || '');
    const pos = Math.max(0, Math.min(Number(offset) || 0, s.length));
    let line = 0, last = 0;
    for (let i = 0; i < pos; i++) {
      if (s.charCodeAt(i) === 10) { line++; last = i + 1; }
    }
    return { line, character: pos - last };
  },

  /** LSP 0 基位置 → 文档偏移（越界自动夹紧到行尾/文末） */
  positionToOffset(text, position) {
    const s = String(text || '');
    const lineNo = Math.max(0, Number(position && position.line) || 0);
    const ch = Math.max(0, Number(position && position.character) || 0);
    let line = 0, start = 0;
    for (let i = 0; i < s.length && line < lineNo; i++) {
      if (s.charCodeAt(i) === 10) { line++; start = i + 1; }
    }
    if (line < lineNo) return s.length;
    let end = s.indexOf('\n', start);
    if (end < 0) end = s.length;
    return Math.min(start + ch, end);
  },

  /** 光标附近标识符范围（用于 F12 / F2 / 查找引用） */
  wordAt(text, offset) {
    const s = String(text || '');
    const re = /[A-Za-z_][A-Za-z0-9_]*/g;
    let m;
    while ((m = re.exec(s))) {
      const from = m.index, to = from + m[0].length;
      if (offset >= from && offset <= to) return { word: m[0], from, to };
      if (from > offset) break;
    }
    return null;
  },

  /** LSP range → CM6 诊断（零基行列 → 文档偏移，附带严重度映射） */
  toCmDiagnostics(text, diagnostics) {
    const s = String(text || '');
    const sev = { 1: 'error', 2: 'warning', 3: 'info', 4: 'hint' };
    const out = [];
    for (const d of diagnostics || []) {
      if (!d || !d.range) continue;
      let from = LspPaths.positionToOffset(s, d.range.start);
      let to = LspPaths.positionToOffset(s, d.range.end);
      if (to < from) to = from;
      if (to === from && from < s.length) to = Math.min(s.length, from + 1);
      out.push({
        from, to,
        severity: sev[d.severity] || 'error',
        message: d.message || '',
        source: d.source || 'clangd'
      });
    }
    return out;
  }
};

window.LspPaths = LspPaths;
