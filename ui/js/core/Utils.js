/* 通用工具与 SVG 图标集（完全离线，无外部依赖） */
'use strict';

const ICONS = {
  files: '<path d="M4 3h8l4 4v14H4z"/><path d="M12 3v4h4"/><path d="M7 12h6M7 16h6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  git: '<circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="9" r="2.5"/><path d="M6 8.5v7M18 11.5c0 3-6 1.5-6 4.5"/>',
  play: '<polygon points="7,4 19,12 7,20"/>',
  pause: '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>',
  extensions: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M17.5 14v7M14 17.5h7"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  chevronRight: '<path d="M9 6l6 6-6 6"/>',
  chevronDown: '<path d="M6 9l6 6 6-6"/>',
  folder: '<path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  folderOpen: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v1"/><path d="M3 9h18l-2 10a2 2 0 0 1-2 1.5H5a2 2 0 0 1-2-2z"/>',
  file: '<path d="M5 3h9l5 5v13H5z"/><path d="M14 3v5h5"/>',
  fileCode: '<path d="M5 3h9l5 5v13H5z"/><path d="M14 3v5h5"/><path d="M10 12l-2 2 2 2M14 12l2 2-2 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2 6"/><path d="M20 4v7h-7"/>',
  more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  minimize: '<path d="M5 12h14"/>',
  maximize: '<rect x="5" y="5" width="14" height="14" rx="1"/>',
  restore: '<path d="M8 5h11v11"/><path d="M5 8v11h11"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3M13 15h4"/>',
  output: '<path d="M4 5h16M4 10h16M4 15h10"/>',
  warning: '<path d="M12 3L2 20h20z"/><path d="M12 9v5M12 17v.5"/>',
  error: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16v.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7v.5"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  edit: '<path d="M4 20h4l11-11-4-4L4 16z"/><path d="M13 7l4 4"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="1"/><path d="M16 8V4H4v12h4"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5H5V6h5"/>',
  command: '<path d="M9 9V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z"/>',
  keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.5M10 10h.5M14 10h.5M18 10h.5M7 14h10"/>',
  save: '<path d="M4 4h13l3 3v13H4z"/><path d="M8 4v6h8V4M8 20v-7h8v7"/>',
  split: '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M12 4v16"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.5M3 12h.5M3 18h.5"/>',
  collapse: '<path d="M4 12h16"/>',
  expand: '<path d="M12 4v16M4 12h16"/>',
  chevronLeft: '<path d="M15 6l-6 6 6 6"/>',
  chip: '<rect x="6" y="6" width="12" height="12" rx="1.5"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 12.5l9 5 9-5"/><path d="M3 17l9 5 9-5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  project: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M8 13h8M12 10v6"/>',
  build: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-2.5z"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>',
  bug: '<rect x="7" y="8" width="10" height="11" rx="5"/><path d="M9 8V5h6v3M4 11h3M17 11h3M4 16h3M17 16h3M12 8v11"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1"/>',
  link: '<path d="M9 15l6-6M10.5 7.5l1.5-1.5a4 4 0 0 1 5.7 5.7L16 13M13.5 16.5L12 18a4 4 0 0 1-5.7-5.7L8 11"/>',
  serial: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3M13 15h4M13 9h4"/>',
  stepOver: '<path d="M5 5v14M9 12h10M15 8l4 4-4 4"/>',
  stepIn: '<path d="M5 5v14M9 12h8M13 8l4 4-4 4"/>',
  stepOut: '<path d="M5 5v14M9 12h8M17 8l-4 4 4 4"/>',
  breakpoint: '<circle cx="12" cy="12" r="5" fill="currentColor" stroke="none"/>'
};

const EXT_ICONS = {
  c: 'C', h: 'H', cpp: 'C++', hpp: 'H', cc: 'C++', cxx: 'C++',
  js: 'JS', mjs: 'JS', cjs: 'JS', jsx: 'JS', ts: 'TS', tsx: 'TS',
  py: 'PY', json: '{}', html: '<>', htm: '<>', xml: '<>', svg: '<>',
  css: '#', scss: '#', md: 'M', sh: '>_', bat: '>_', ps1: '>_',
  mk: 'MK', cmake: 'CM', ini: 'IN', cfg: 'IN', conf: 'IN', toml: 'IN',
  java: 'J', rs: 'RS', sql: 'DB', exe: 'EXE', dll: 'DLL', png: 'IMG', jpg: 'IMG',
  zip: 'ZIP', '7z': 'ZIP', txt: 'TXT'
};

const EXT_COLORS = {
  c: '#519aba', h: '#a074c4', cpp: '#519aba', hpp: '#a074c4', cc: '#519aba',
  js: '#e5c07b', mjs: '#e5c07b', ts: '#4f9ee9', tsx: '#4f9ee9',
  py: '#4b8bbe', json: '#cbcb41', html: '#e37933', htm: '#e37933',
  css: '#519aba', scss: '#c6538c', md: '#519aba', sh: '#89e051',
  bat: '#89e051', ps1: '#4f9ee9', java: '#cc3e44', rs: '#dea584',
  sql: '#e38c00', ini: '#a0a0a0', cfg: '#a0a0a0', mk: '#cbcb41'
};

const U = {
  icon(name, size = 16, cls = '') {
    const d = ICONS[name] || ICONS.file;
    return `<svg class="icon ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  },
  fileBadge(name) {
    const ext = (name.split('.').pop() || '').toLowerCase();
    const label = EXT_ICONS[ext] || (name.startsWith('.') ? '•' : '⋅');
    const color = EXT_COLORS[ext] || 'var(--fg-muted)';
    return `<span class="file-badge" style="color:${color}">${label.length > 3 ? label.slice(0, 3) : label}</span>`;
  },
  esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  },
  basename(p) { return (p || '').replace(/\\/g, '/').split('/').pop() || p; },
  dirname(p) {
    const s = (p || '').replace(/\\/g, '/');
    const i = s.lastIndexOf('/');
    return i < 0 ? '' : s.slice(0, i);
  },
  extname(p) { const b = U.basename(p); const i = b.lastIndexOf('.'); return i < 0 ? '' : b.slice(i + 1).toLowerCase(); },
  relative(p, root) {
    if (!p || !root) return p || '';
    const a = p.replace(/\\/g, '/'), b = root.replace(/\\/g, '/').replace(/\/+$/, '');
    return a.startsWith(b + '/') ? a.slice(b.length + 1) : a;
  },
  debounce(fn, ms) {
    let t = null;
    return function (...args) { clearTimeout(t); t = setTimeout(() => fn.apply(this, args), ms); };
  },
  formatSize(n) {
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1024 / 1024).toFixed(1) + ' MB';
  },
  el(tag, cls, html) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  },
  async copyToClipboard(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (_) { return false; }
  },
  keyLabel(e) {
    const parts = [];
    if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
    if (e.altKey) parts.push('Alt');
    if (e.shiftKey) parts.push('Shift');
    let k = e.key;
    if (k === ' ') k = 'Space';
    else if (k.length === 1) k = k.toUpperCase();
    parts.push(k);
    return parts.join('+');
  }
};

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('[data-icon]').forEach(el => {
    el.innerHTML = U.icon(el.dataset.icon, el.classList.contains('titlebar-btn') ? 15 : 16);
  });
});

window.U = U;
