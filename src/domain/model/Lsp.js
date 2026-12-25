// -*- coding: utf-8 -*-
/* 领域模型：clangd 语言服务（C/C++）的纯规则——文档类型、路径/URI 转换与诊断规范化 */
'use strict';

// 参与 clangd 同步的源码扩展名 → LSP languageId
const LSP_LANGUAGE_BY_EXT = Object.freeze({
  c: 'c', h: 'c',
  cc: 'cpp', cpp: 'cpp', cxx: 'cpp', 'c++': 'cpp',
  hpp: 'cpp', hh: 'cpp', hxx: 'cpp', 'h++': 'cpp', inl: 'cpp', tcc: 'cpp'
});

// 允许从渲染层转发的只读/编辑类 LSP 方法（白名单，避免暴露任意协议方法）
const LSP_METHODS = Object.freeze([
  'textDocument/completion',
  'textDocument/hover',
  'textDocument/definition',
  'textDocument/references',
  'textDocument/formatting',
  'textDocument/rename',
  'textDocument/documentSymbol',
  'textDocument/signatureHelp'
]);

function extOf(filePath) {
  const s = String(filePath || '').replace(/\\/g, '/');
  const base = s.slice(s.lastIndexOf('/') + 1);
  const i = base.lastIndexOf('.');
  return i <= 0 ? '' : base.slice(i + 1).toLowerCase();
}

function isLspFile(filePath) {
  return !!LSP_LANGUAGE_BY_EXT[extOf(filePath)];
}

function languageIdFor(filePath) {
  return LSP_LANGUAGE_BY_EXT[extOf(filePath)] || 'c';
}

/** 统一为正斜杠、去掉尾部斜杠（不改变大小写） */
function normalizePath(p) {
  let s = String(p || '').replace(/\\/g, '/');
  s = s.replace(/\/{2,}/g, '/').replace(/\/+$/, '');
  return s;
}

function samePath(a, b) {
  const na = normalizePath(a), nb = normalizePath(b);
  return process.platform === 'win32' ? na.toLowerCase() === nb.toLowerCase() : na === nb;
}

/** 绝对路径 → file URI（Windows: file:///E:/a/b.c，路径段逐段编码） */
function pathToUri(p) {
  const s = normalizePath(p);
  if (/^[A-Za-z]:/.test(s)) {
    const parts = s.split('/');
    const drive = parts.shift();
    return 'file:///' + drive + (parts.length ? '/' + parts.map(encodeURIComponent).join('/') : '');
  }
  const abs = s.startsWith('/') ? s : '/' + s;
  return 'file://' + abs.split('/').map(encodeURIComponent).join('/');
}

/** file URI → 本地绝对路径（正斜杠） */
function uriToPath(uri) {
  let s = String(uri || '');
  if (!/^file:/i.test(s)) return normalizePath(s);
  s = s.replace(/^file:\/\/\//i, '/').replace(/^file:\/\//i, '');
  try { s = decodeURIComponent(s); } catch (_) { /* 保留原始编码 */ }
  if (/^\/[A-Za-z]:/.test(s)) s = s.slice(1);
  return normalizePath(s);
}

/** clangd publishDiagnostics 规范化（保留 LSP 0 基 range，路径统一为正斜杠） */
function normalizeDiagnostics(uri, rawList) {
  const file = uriToPath(uri);
  const list = Array.isArray(rawList) ? rawList : [];
  return list.map(d => ({
    path: file,
    range: d.range || { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
    severity: d.severity || 1,
    code: d.code === undefined || d.code === null ? '' : String(d.code),
    source: d.source || 'clangd',
    message: d.message || ''
  }));
}

module.exports = {
  LSP_LANGUAGE_BY_EXT, LSP_METHODS,
  extOf, isLspFile, languageIdFor,
  normalizePath, samePath, pathToUri, uriToPath, normalizeDiagnostics
};
