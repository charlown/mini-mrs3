// -*- coding: utf-8 -*-
/**
 * 基础设施：clangd LSP 客户端（stdio JSON-RPC，Content-Length 分帧）。
 * 管理单条 clangd 子进程会话：初始化握手、全量文档同步、诊断/进度/文件状态事件、
 * 服务端反向请求应答、请求超时与进程异常清理。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { ILspGateway, assertImplements } = require('../../domain/repository');
const { normalizePath, pathToUri, uriToPath, normalizeDiagnostics } = require('../../domain/model/Lsp');

const REQUEST_TIMEOUTS = {
  'textDocument/completion': 8000,
  'textDocument/hover': 5000,
  'textDocument/definition': 8000,
  'textDocument/references': 20000,
  'textDocument/rename': 15000,
  'textDocument/formatting': 10000,
  'textDocument/documentSymbol': 8000,
  'textDocument/signatureHelp': 5000
};

function keyOf(p) { return normalizePath(p).toLowerCase(); }
function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

function splitArgs(text) {
  const out = [];
  const s = String(text || '');
  let cur = '', quote = null;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) { if (ch === quote) quote = null; else cur += ch; continue; }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (/\s/.test(ch)) { if (cur) { out.push(cur); cur = ''; } continue; }
    cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

function killTree(child) {
  if (!child || !child.pid) return;
  try { child.kill(); } catch (_) { /* ignore */ }
  if (process.platform === 'win32') {
    try { spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); } catch (_) { /* ignore */ }
  }
}

class ClangdGateway {
  constructor({ userDir, resolveAppRoot, onEvent = () => {} }) {
    this.userDir = userDir;
    this.resolveAppRoot = resolveAppRoot || '';
    this.onEvent = onEvent;
    this.session = null;
    this.state = 'stopped';
    this.message = '';
    this.root = '';
    this.compileDb = null;
    this.progress = new Map();
    this._pluginInfo = null;
    this._pluginKey = '';
    this._chain = Promise.resolve();
    assertImplements(this, ILspGateway, ['locate', 'install', 'start', 'stop', 'dispose', 'status', 'openDocument', 'changeDocument', 'closeDocument', 'saveDocument', 'request']);
  }

  _emit(payload) {
    try { this.onEvent(payload); } catch (_) { /* ignore */ }
  }

  _enqueue(fn) {
    const run = this._chain.then(fn, fn);
    this._chain = run.catch(() => {});
    return run;
  }

  _appRoot() {
    try { return typeof this.resolveAppRoot === 'function' ? this.resolveAppRoot() : String(this.resolveAppRoot || ''); }
    catch (_) { return ''; }
  }

  /** 定位 clangd（结果按自定义路径 + 工作区缓存；force 时重新扫描） */
  locate({ customPath = '', workspaceRoot = '', force = false } = {}) {
    const appRoot = this._appRoot();
    const key = `${customPath}|${workspaceRoot}|${appRoot}`;
    if (!force && this._pluginInfo && this._pluginKey === key) return this._pluginInfo;
    const plugin = require('./ClangdPlugin');
    const info = plugin.locateClangd({ userDir: this.userDir, customPath, workspaceRoot, appRoot });
    this._pluginInfo = info;
    this._pluginKey = key;
    return info;
  }

  /** 安装 clangd 插件（在线 PyPI 或本地 zip/whl），安装完成后清除定位缓存 */
  async install(opts = {}) {
    const plugin = require('./ClangdPlugin');
    const res = await plugin.installClangd({
      userDir: this.userDir,
      zipPath: opts.zipPath || '',
      onProgress: p => this._emit({ type: 'install', ...p })
    });
    this._pluginInfo = null;
    this._pluginKey = '';
    return res;
  }

  status() {
    return {
      state: this.state,
      message: this.message,
      root: this.root,
      pid: this.session ? this.session.pid : null,
      docs: this.session ? this.session.docs.size : 0,
      compileDb: this.compileDb,
      progress: this._progressSnapshot(),
      stderrTail: this.session ? this.session.stderrTail : ''
    };
  }

  _progressSnapshot() {
    let active = false, title = '', percentage = null;
    for (const p of this.progress.values()) {
      if (p.active) {
        active = true;
        title = p.title || title;
        if (p.percentage !== null && p.percentage !== undefined) percentage = p.percentage;
      }
    }
    return active ? { active, title, percentage } : null;
  }

  _emitState() {
    this._emit({
      type: 'state', state: this.state, message: this.message, root: this.root,
      compileDb: this.compileDb, progress: this._progressSnapshot()
    });
  }

  /** 启动 clangd 会话（如已有会话则先停止） */
  start(opts = {}) {
    return this._enqueue(async () => {
      await this._stopInternal();
      const root = normalizePath(path.resolve(opts.root || ''));
      if (!root) throw new Error('缺少 clangd 工程根目录');
      if (!opts.clangdPath || !fs.existsSync(opts.clangdPath)) throw new Error('未找到 clangd 可执行文件');

      // --tweaks= ：关闭 clangd 22 默认的全部 AST tweak（其 SwapBinaryOperands 在部分代码上会刷
      // “replacement overlaps” 误报日志，且仅影响内部展示性重构，不影响诊断/补全/跳转）
      const args = ['--background-index', '--header-insertion=never', '--log=error', '--tweaks='];
      if (opts.compileCommandsDir) args.push(`--compile-commands-dir=${normalizePath(opts.compileCommandsDir)}`);
      if (opts.queryDrivers) args.push(`--query-driver=${opts.queryDrivers}`);
      for (const extra of splitArgs(opts.extraArgs)) args.push(extra);

      this.state = 'starting';
      this.message = '';
      this.root = root;
      this.compileDb = opts.compileDb || null;
      this.progress.clear();
      this._emitState();

      let child;
      try {
        child = spawn(opts.clangdPath, args, {
          cwd: root, env: { ...process.env }, windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe']
        });
      } catch (err) {
        this.state = 'error';
        this.message = '无法启动 clangd: ' + (err.message || String(err));
        this._emitState();
        throw new Error(this.message);
      }

      const session = {
        child, root, args, state: 'starting', initialized: false,
        pid: child.pid, nextId: 1, pending: new Map(), docs: new Map(),
        buffer: Buffer.alloc(0), stderrTail: '', exitInfo: null, stopping: false, startedAt: Date.now()
      };
      this.session = session;

      child.stdout.on('data', chunk => this._onStdout(session, chunk));
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', chunk => {
        session.stderrTail = (session.stderrTail + String(chunk || '')).slice(-4000);
      });
      child.once('error', err => this._onExit(session, null, null, err));
      child.once('exit', (code, signal) => this._onExit(session, code, signal, null));

      const params = {
        processId: process.pid,
        clientInfo: { name: 'RTTForGigadeviceStudio', version: '3.0.0' },
        rootPath: root,
        rootUri: pathToUri(root),
        workspaceFolders: [{ uri: pathToUri(root), name: path.basename(root) }],
        capabilities: {
          textDocument: {
            synchronization: { dynamicRegistration: false, willSave: false, willSaveWaitUntil: false, didSave: true },
            completion: {
              dynamicRegistration: false, contextSupport: true,
              completionItem: {
                snippetSupport: false, commitCharactersSupport: false, deprecatedSupport: false,
                preselectSupport: false, insertReplaceSupport: false,
                documentationFormat: ['markdown', 'plaintext']
              }
            },
            hover: { dynamicRegistration: false, contentFormat: ['markdown', 'plaintext'] },
            definition: { dynamicRegistration: false, linkSupport: false },
            references: { dynamicRegistration: false },
            formatting: { dynamicRegistration: false },
            rename: { dynamicRegistration: false, prepareSupport: false },
            documentSymbol: { dynamicRegistration: false, hierarchicalDocumentSymbolSupport: true },
            publishDiagnostics: { relatedInformation: false, versionSupport: false, tagSupport: { valueSet: [1, 2] } }
          },
          workspace: {
            configuration: true, workspaceFolders: true, applyEdit: false,
            workspaceEdit: { documentChanges: false },
            didChangeConfiguration: { dynamicRegistration: false }
          }
        },
        initializationOptions: {}
      };

      try {
        await this._requestOn(session, 'initialize', params, 30000);
        if (this.session !== session) throw new Error('clangd 会话已被替换');
        this._notify(session, 'initialized', {});
        session.initialized = true;
        session.state = 'running';
        this.state = 'running';
        this._emitState();
        return { ok: true, ...this.status() };
      } catch (err) {
        if (this.session === session) await this._stopInternal();
        this.state = 'error';
        this.message = 'clangd 初始化失败: ' + (err.message || String(err));
        this._emitState();
        throw new Error(this.message);
      }
    });
  }

  stop() {
    return this._enqueue(async () => {
      await this._stopInternal();
      return { ok: true, ...this.status() };
    });
  }

  async _stopInternal() {
    const session = this.session;
    this.progress.clear();
    if (!session) {
      if (this.state !== 'error') { this.state = 'stopped'; this.message = ''; }
      return;
    }
    session.stopping = true;
    this.session = null;
    try {
      if (session.initialized && !session.exitInfo) {
        const waited = this._requestOn(session, 'shutdown', null, 1200).catch(() => {});
        try { this._notify(session, 'exit', null); } catch (_) { /* ignore */ }
        await Promise.race([waited, delay(1400)]);
      }
    } catch (_) { /* ignore */ }
    const t0 = Date.now();
    while (!session.exitInfo && Date.now() - t0 < 1200) await delay(40);
    if (!session.exitInfo) {
      killTree(session.child);
      const t1 = Date.now();
      while (!session.exitInfo && Date.now() - t1 < 800) await delay(40);
    }
    try { session.child.stdout.destroy(); session.child.stderr.destroy(); } catch (_) { /* ignore */ }
    this.state = 'stopped';
    this.message = '';
    this.root = '';
    this.compileDb = null;
    this._emitState();
  }

  dispose() {
    const session = this.session;
    this.session = null;
    if (session && !session.exitInfo) killTree(session.child);
    this.state = 'stopped';
    this.message = '';
  }

  _onExit(session, code, signal, err) {
    if (session.exitInfo) return;
    session.exitInfo = { code, signal, error: err ? (err.message || String(err)) : '' };
    for (const p of session.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new Error('clangd 进程已退出'));
    }
    session.pending.clear();
    if (this.session !== session) return; // 主动停止或已被替换
    this.session = null;
    const running = this.state === 'running' || this.state === 'starting';
    if (running && !session.stopping) {
      this.state = 'error';
      const detail = err ? err.message : (code !== null && code !== undefined ? `退出码 ${code}${signal ? ' / ' + signal : ''}` : '未知原因');
      const tail = String(session.stderrTail || '').trim().split(/\r?\n/).slice(-2).join(' | ');
      this.message = `clangd 异常退出（${detail}）${tail ? ': ' + tail : ''}`;
      this.compileDb = null;
      this.progress.clear();
      this._emitState();
    }
  }

  _onStdout(session, chunk) {
    session.buffer = session.buffer.length ? Buffer.concat([session.buffer, chunk]) : chunk;
    for (;;) {
      const sep = session.buffer.indexOf('\r\n\r\n');
      if (sep < 0) break;
      const header = session.buffer.slice(0, sep).toString('ascii');
      const m = /Content-Length:\s*(\d+)/i.exec(header);
      if (!m) { session.buffer = session.buffer.slice(sep + 4); continue; }
      const len = Number(m[1]);
      const start = sep + 4;
      if (session.buffer.length < start + len) break;
      const body = session.buffer.slice(start, start + len).toString('utf8');
      session.buffer = session.buffer.slice(start + len);
      let msg;
      try { msg = JSON.parse(body); } catch (_) { continue; }
      try { this._handleMessage(session, msg); } catch (_) { /* 单条消息异常不退出会话 */ }
    }
  }

  _write(session, obj) {
    const child = session.child;
    if (!child || !child.stdin || child.stdin.destroyed || !child.stdin.writable) throw new Error('clangd 输入流不可写');
    const json = JSON.stringify(obj);
    child.stdin.write(`Content-Length: ${Buffer.byteLength(json, 'utf8')}\r\n\r\n${json}`, 'utf8');
  }

  _notify(session, method, params) {
    const msg = { jsonrpc: '2.0', method };
    if (params !== undefined) msg.params = params;
    this._write(session, msg);
  }

  _requestOn(session, method, params, timeoutMs = 10000) {
    return new Promise((resolve, reject) => {
      if (!session || session.exitInfo) { reject(new Error('clangd 进程已退出')); return; }
      const id = session.nextId++;
      const timer = setTimeout(() => {
        if (!session.pending.has(id)) return;
        session.pending.delete(id);
        reject(new Error(`clangd 请求超时: ${method}`));
      }, timeoutMs);
      session.pending.set(id, { resolve, reject, timer, method });
      try {
        this._write(session, { jsonrpc: '2.0', id, method, params });
      } catch (err) {
        clearTimeout(timer);
        session.pending.delete(id);
        reject(err);
      }
    });
  }

  _handleMessage(session, msg) {
    // 服务端反向请求（有 id 且有 method）
    if (msg.id !== undefined && msg.method) {
      const result = this._serverResult(msg.method, msg.params);
      try { this._write(session, { jsonrpc: '2.0', id: msg.id, result }); } catch (_) { /* ignore */ }
      return;
    }
    // 对我方请求的响应
    if (msg.id !== undefined && msg.method === undefined) {
      const p = session.pending.get(msg.id);
      if (!p) return;
      clearTimeout(p.timer);
      session.pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message || `clangd 错误 (${msg.error.code})`));
      else p.resolve(msg.result);
      return;
    }
    const method = msg.method, params = msg.params || {};
    if (method === 'textDocument/publishDiagnostics') {
      const file = uriToPath(params.uri);
      const diagnostics = normalizeDiagnostics(params.uri, params.diagnostics);
      this._emit({ type: 'diagnostics', path: file, version: params.version || 0, diagnostics });
      return;
    }
    if (method === 'textDocument/clangd.fileStatus') {
      this._emit({ type: 'fileStatus', path: uriToPath(params.uri), state: params.state || '' });
      return;
    }
    if (method === '$/progress') {
      const token = String(params.token);
      const val = params.value || {};
      const prev = this.progress.get(token) || { active: false, title: '', percentage: null };
      if (val.kind === 'begin') this.progress.set(token, { active: true, title: val.title || '', percentage: null });
      else if (val.kind === 'report') this.progress.set(token, { active: true, title: prev.title || val.title || '', percentage: val.percentage !== undefined ? val.percentage : prev.percentage });
      else if (val.kind === 'end') this.progress.delete(token);
      this._emit({ type: 'progress', progress: this._progressSnapshot(), token });
      return;
    }
    if (method === 'window/showMessage') {
      this._emit({ type: 'message', level: params.type || 3, message: params.message || '' });
    }
  }

  _serverResult(method, params) {
    if (method === 'workspace/configuration') {
      const items = (params && params.items) || [];
      return items.map(() => ({}));
    }
    if (method === 'workspace/applyEdit') return { applied: false };
    if (method === 'window/workDoneProgress/create') return null;
    return null;
  }

  openDocument({ path: filePath, languageId, text, version }) {
    const session = this.session;
    if (!session || session.state !== 'running') return { ok: false, error: 'clangd 未运行' };
    const pathNorm = normalizePath(filePath);
    const key = keyOf(pathNorm);
    const doc = { path: pathNorm, uri: pathToUri(pathNorm), languageId: languageId || 'c', version: Number(version) || 1, text: String(text || '') };
    const prev = session.docs.get(key);
    try {
      if (prev) {
        this._notify(session, 'textDocument/didClose', { textDocument: { uri: prev.uri } });
      }
      session.docs.set(key, doc);
      this._notify(session, 'textDocument/didOpen', { textDocument: { uri: doc.uri, languageId: doc.languageId, version: doc.version, text: doc.text } });
      return { ok: true, version: doc.version };
    } catch (err) { return { ok: false, error: err.message || String(err) }; }
  }

  changeDocument({ path: filePath, text, version }) {
    const session = this.session;
    if (!session || session.state !== 'running') return { ok: false, error: 'clangd 未运行' };
    const doc = session.docs.get(keyOf(filePath));
    if (!doc) return { ok: false, error: '文档尚未打开' };
    doc.version = Number(version) || doc.version + 1;
    doc.text = String(text || '');
    try {
      this._notify(session, 'textDocument/didChange', {
        textDocument: { uri: doc.uri, version: doc.version },
        contentChanges: [{ text: doc.text }]
      });
      return { ok: true, version: doc.version };
    } catch (err) { return { ok: false, error: err.message || String(err) }; }
  }

  saveDocument({ path: filePath }) {
    const session = this.session;
    if (!session || session.state !== 'running') return { ok: false, error: 'clangd 未运行' };
    const doc = session.docs.get(keyOf(filePath));
    if (!doc) return { ok: false, error: '文档尚未打开' };
    try {
      this._notify(session, 'textDocument/didSave', { textDocument: { uri: doc.uri } });
      return { ok: true };
    } catch (err) { return { ok: false, error: err.message || String(err) }; }
  }

  closeDocument(filePath) {
    const session = this.session;
    if (!session || session.state !== 'running') return { ok: true };
    const key = keyOf(filePath);
    const doc = session.docs.get(key);
    if (!doc) return { ok: true };
    session.docs.delete(key);
    try {
      this._notify(session, 'textDocument/didClose', { textDocument: { uri: doc.uri } });
      return { ok: true };
    } catch (err) { return { ok: false, error: err.message || String(err) }; }
  }

  async request(method, params) {
    const session = this.session;
    if (!session || session.state !== 'running') throw new Error('clangd 语言服务未运行');
    const timeout = REQUEST_TIMEOUTS[method] || 10000;
    return this._requestOn(session, method, params, timeout);
  }
}

module.exports = { ClangdGateway };
