/* MVVM ViewModel：clangd 语言服务（插件状态/安装、编译数据库、会话、文档同步、诊断与 LSP 请求） */
'use strict';

const LSP_COMPLETION_KIND = {
  2: 'method', 3: 'function', 4: 'function', 5: 'property', 6: 'variable',
  7: 'class', 8: 'interface', 9: 'namespace', 10: 'property', 13: 'enum',
  14: 'keyword', 15: 'text', 20: 'enum', 21: 'constant', 22: 'struct',
  23: 'text', 24: 'operator', 25: 'type'
};

class LspViewModel extends ViewModel {
  constructor({ lspModel, app, editor, editorPort, overlay, fileModel, workbenchModel }) {
    super('LspViewModel');
    this.model = lspModel;
    this.app = app;
    this.editor = editor;
    this.editorPort = editorPort;
    this.overlay = overlay;
    this.fileModel = fileModel;
    this.workbenchModel = workbenchModel;

    this.enabled = new Observable(true);
    this.plugin = new Observable({ found: false, exe: '', version: '', source: '', tried: [], installDir: '' });
    this.serverState = new Observable('stopped'); // stopped | starting | running | error
    this.serverMessage = new Observable('');
    this.root = new Observable('');
    this.compileDb = new Observable(null);
    this.progress = new Observable(null);
    this.installing = new Observable(false);
    this.installInfo = new Observable(null);
    this.activeStatus = new Observable('');
    this.problems = new ObservableList([]);

    this.ready = new Computed(() => this.serverState() === 'running', [this.serverState]);
    this.statusLabel = new Computed(() => {
      if (!this.enabled()) return 'clangd: 已禁用';
      if (!this.plugin().found) return 'clangd: 未安装';
      const st = this.serverState();
      if (st === 'running') {
        const p = this.progress();
        if (p && p.active) return `clangd: 索引${p.percentage !== null && p.percentage !== undefined ? ' ' + p.percentage + '%' : '中…'}`;
        return 'clangd: 就绪';
      }
      if (st === 'starting') return 'clangd: 启动中…';
      if (st === 'error') return 'clangd: 错误';
      return 'clangd: 未启动';
    }, [this.enabled, this.plugin, this.serverState, this.progress]);

    this.statusTitle = new Computed(() => {
      const p = this.plugin();
      const parts = [this.statusLabel()];
      if (p.found) parts.push(`clangd ${p.version || ''} (${p.source || '未知识别'})`);
      else parts.push('未找到 clangd 可执行文件（设置 → 插件可安装或指定路径）');
      const msg = this.serverMessage();
      if (msg) parts.push(msg);
      const db = this.compileDb();
      if (db && db.entries) parts.push(`编译数据库 ${db.entries} 条`);
      if (this.activeStatus()) parts.push(this.activeStatus());
      return parts.join(' · ');
    }, [this.statusLabel, this.plugin, this.serverMessage, this.compileDb, this.activeStatus]);

    this._diagByKey = new Map();    // pathKey -> { path, version, list }
    this._openDocs = new Map();     // pathKey -> { path }
    this._openPromises = new Map(); // pathKey -> Promise<boolean>
    this._timers = new Map();       // pathKey -> debounce timer
    this._fileStatus = new Map();
    this._startPromise = null;
    this._lastWorkspace = null;
    this._lastStartError = '';
  }

  // ---------- 基础工具 ----------
  _norm(p) { return window.LspPaths.normalizePath(p); }
  _key(p) { return window.LspPaths.pathKey(p); }
  _isLsp(p) { return !!p && window.LspPaths.isLspFile(p); }
  _tabText(tab) { return tab && tab.view ? tab.view.state.doc.toString() : ((tab && tab.content) || ''); }
  _tabByPath(path) {
    const key = this._key(path);
    return this.editor.tabs().find(t => this._key(t.path) === key) || null;
  }
  _uriOf(tab) { return window.LspPaths.pathToUri(tab.path); }
  _positionOf(text, offset) { return window.LspPaths.offsetToPosition(text, offset); }

  // ---------- 生命周期 ----------
  async init() {
    this.enabled.set(this.app.config().clangdEnabled !== false);
    this._lastWorkspace = this.app.workspace() || '';
    this.track(this.model.onEvent(ev => this._onEvent(ev)));
    this.track(this.app.workspace.subscribe(w => this._onWorkspaceChanged(w)));
    await this.refreshStatus({ force: true });
  }

  async refreshStatus(opts = {}) {
    try {
      const st = await this.model.status({
        workspaceRoot: this.app.workspace() || undefined,
        force: !!opts.force
      });
      this._applyStatus(st);
      return st;
    } catch (err) {
      this.serverState.set('error');
      this.serverMessage.set('无法读取 clangd 插件状态: ' + (err && err.message || err));
      return null;
    }
  }

  _applyStatus(st) {
    if (!st) return;
    if (typeof st.enabled === 'boolean') this.enabled.set(st.enabled);
    if (st.plugin) this.plugin.set(st.plugin);
    if (st.state) this.serverState.set(st.state);
    if (st.message !== undefined) this.serverMessage.set(st.message || '');
    if (st.root !== undefined) this.root.set(st.root || '');
    if (st.compileDb !== undefined) this.compileDb.set(st.compileDb || null);
    if (st.progress !== undefined) this.progress.set(st.progress || null);
  }

  _applyStartResult(res) {
    if (!res) return;
    if (res.plugin) this.plugin.set(res.plugin);
    this.serverMessage.set(res.message || '');
    if (res.root) this.root.set(res.root);
    if (res.compileDb !== undefined) this.compileDb.set(res.compileDb || null);
    if (res.progress !== undefined) this.progress.set(res.progress || null);
    this.serverState.set(res.state || 'running');
    this._lastStartError = '';
  }

  _resetSessionState() {
    for (const t of this._timers.values()) clearTimeout(t);
    this._timers.clear();
    this._openDocs.clear();
    this._openPromises.clear();
    this._startPromise = null;
    this.activeStatus.set('');
    this._clearDiagnostics();
  }

  async configure(patch = {}) {
    try {
      const st = await this.model.configure(patch);
      this._applyStatus(st);
      try {
        const cfg = await this.workbenchModel.getConfig();
        this.app.config.set(cfg);
      } catch (_) { /* 配置回读失败不阻塞 */ }
      this._lastStartError = '';
      if (patch && patch.clangdEnabled === false) this._resetSessionState();
      if (patch && patch.clangdEnabled !== false) {
        const tab = this.editor.activeTab();
        if (tab && this._isLsp(tab.path)) void this._openTab(tab);
      }
      return st;
    } catch (err) {
      this.overlay.toast('保存 clangd 配置失败: ' + (err && err.message || err), 'error');
      return null;
    }
  }

  async install() {
    if (this.installing()) return { ok: false, error: '正在安装 clangd 插件' };
    this.installing.set(true);
    this.installInfo.set({ phase: 'start', percent: 0, message: '准备安装 clangd 插件…' });
    try {
      const res = await this.model.install({});
      if (res && res.ok) {
        if (res.plugin) this.plugin.set(res.plugin);
        this.installInfo.set({ phase: 'done', percent: 100, message: `clangd ${res.version || ''} 已安装` });
        this.overlay.toast(`clangd ${res.version || ''} 安装完成`, 'info', 2400);
        await this.refreshStatus({ force: true });
      } else {
        const err = (res && res.error) || '未知错误';
        this.installInfo.set({ phase: 'error', percent: 0, message: '安装失败: ' + err });
        if (res && res.plugin) this.plugin.set(res.plugin);
        this.overlay.toast('clangd 安装失败: ' + err, 'error', 3600);
      }
      return res;
    } catch (err) {
      const msg = err && err.message || String(err);
      this.installInfo.set({ phase: 'error', percent: 0, message: '安装失败: ' + msg });
      this.overlay.toast('clangd 安装失败: ' + msg, 'error', 3600);
      return { ok: false, error: msg };
    } finally {
      this.installing.set(false);
    }
  }

  async stop(silent = false) {
    this._resetSessionState();
    try { await this.model.stop(); } catch (_) { /* ignore */ }
    this.serverState.set('stopped');
    this.serverMessage.set('');
    this.progress.set(null);
    if (!silent) this.overlay.toast('clangd 语言服务已停止', 'info', 1600);
    return { ok: true };
  }

  async restart() {
    const tab = this.editor.activeTab();
    const ensureFile = tab && this._isLsp(tab.path) ? tab.path : undefined;
    const root = this.app.workspace() || (ensureFile ? U.dirname(ensureFile) : '');
    if (!root) { this.overlay.toast('请先打开 GD32 工作区或 C/C++ 源文件', 'warning'); return { ok: false, error: '缺少工作区根目录' }; }
    this._resetSessionState();
    this.serverState.set('starting');
    this.serverMessage.set('正在重启 clangd…');
    try {
      const res = await this.model.restart({
        root, ensureFile,
        workspaceRoot: this.app.workspace() || undefined
      });
      if (res && res.ok) {
        this._applyStartResult(res);
        this.overlay.toast('clangd 语言服务已重启', 'info', 1600);
        if (tab && this._isLsp(tab.path)) void this._openTab(tab);
      } else {
        const err = (res && res.error) || '重启失败';
        this.serverState.set('error');
        this.serverMessage.set(err);
        this.overlay.toast('clangd 重启失败: ' + err, 'error', 3200);
      }
      return res;
    } catch (err) {
      const msg = err && err.message || String(err);
      this.serverState.set('error');
      this.serverMessage.set(msg);
      this.overlay.toast('clangd 重启失败: ' + msg, 'error', 3200);
      return { ok: false, error: msg };
    }
  }

  async ensureStarted(opts = {}) {
    if (!this.enabled()) return { ok: false, error: 'clangd 插件已禁用' };
    if (this.serverState() === 'running') return { ok: true };
    if (this._startPromise) return this._startPromise;
    const ensureFile = opts.ensureFile || ((this.editor.activeTab() && this.editor.activeTab().path) || '');
    const root = opts.root || this.app.workspace() || (ensureFile ? U.dirname(ensureFile) : '');
    if (!root) return { ok: false, error: '未打开工作区' };
    if (!this.plugin().found) {
      const err = '未找到 clangd 可执行文件（请在 设置 → 插件 安装或指定路径）';
      if (this._lastStartError !== err) { this._lastStartError = err; this.overlay.toast('clangd: ' + err, 'warning', 2800); }
      return { ok: false, error: err };
    }
    this.serverState.set('starting');
    this.serverMessage.set('正在生成编译数据库并启动 clangd…');
    this._startPromise = (async () => {
      try {
        const res = await this.model.start({
          root, ensureFile: ensureFile || undefined,
          workspaceRoot: this.app.workspace() || root
        });
        if (res && res.ok) {
          this._applyStartResult(res);
          const db = res.compileDb;
          if (db && db.error && this._lastStartError !== db.error) {
            this._lastStartError = db.error;
            this.overlay.toast('clangd 编译数据库未生成: ' + db.error + '（诊断/跳转精度可能下降）', 'warning', 3200);
          }
          return res;
        }
        const err = (res && res.error) || '启动失败';
        if (res && res.plugin) this.plugin.set(res.plugin);
        this.serverState.set('error');
        this.serverMessage.set(err);
        if (this._lastStartError !== err) { this._lastStartError = err; this.overlay.toast('clangd: ' + err, 'warning', 3200); }
        return { ok: false, error: err };
      } catch (err) {
        const msg = err && err.message || String(err);
        this.serverState.set('error');
        this.serverMessage.set(msg);
        if (this._lastStartError !== msg) { this._lastStartError = msg; this.overlay.toast('clangd 启动失败: ' + msg, 'error', 3400); }
        return { ok: false, error: msg };
      }
    })().finally(() => { this._startPromise = null; });
    return this._startPromise;
  }

  _onWorkspaceChanged(w) {
    const next = w || '';
    if (next === this._lastWorkspace) return;
    this._lastWorkspace = next;
    this._lastStartError = '';
    if (this.serverState() !== 'stopped') {
      this._resetSessionState();
      void this.model.stop().catch(() => {});
      this.serverState.set('stopped');
      this.serverMessage.set('');
    }
    void this.refreshStatus({ force: true }).then(() => {
      const tab = this.editor.activeTab();
      if (tab && this._isLsp(tab.path)) this.documentActivated(tab);
    });
  }

  // ---------- 事件 ----------
  _onEvent(ev) {
    if (!ev || !ev.type) return;
    if (ev.type === 'state') {
      const prev = this.serverState();
      this.serverState.set(ev.state || 'stopped');
      this.serverMessage.set(ev.message || '');
      if (ev.root !== undefined) this.root.set(ev.root || '');
      if (ev.compileDb !== undefined) this.compileDb.set(ev.compileDb || null);
      if (ev.progress !== undefined) this.progress.set(ev.progress || null);
      if ((ev.state === 'stopped' || ev.state === 'error') && prev !== 'stopped' && prev !== 'error') {
        this._resetSessionState();
      }
      if (ev.state === 'error' && ev.message && this._lastStartError !== ev.message) {
        this._lastStartError = ev.message;
        this.overlay.toast(ev.message, 'error', 3600);
      }
      return;
    }
    if (ev.type === 'diagnostics') { this._onDiagnostics(ev); return; }
    if (ev.type === 'fileStatus') {
      if (!ev.path) return;
      const key = this._key(ev.path);
      this._fileStatus.set(key, { path: this._norm(ev.path), state: ev.state || '' });
      const tab = this.editor.activeTab();
      if (tab && this._key(tab.path) === key) this.activeStatus.set(ev.state || '');
      return;
    }
    if (ev.type === 'progress') { this.progress.set(ev.progress || null); return; }
    if (ev.type === 'message') {
      const type = ev.level === 1 ? 'error' : ev.level === 2 ? 'warning' : 'info';
      if (ev.message) this.overlay.toast('clangd: ' + ev.message, type, 2800);
      return;
    }
    if (ev.type === 'install') {
      this.installInfo.set({ phase: ev.phase || '', percent: ev.percent, message: ev.message || '' });
    }
  }

  _onDiagnostics(ev) {
    const path = this._norm(ev.path);
    if (!path) return;
    const key = this._key(path);
    const list = Array.isArray(ev.diagnostics) ? ev.diagnostics : [];
    if (list.length) this._diagByKey.set(key, { path, version: ev.version || 0, list });
    else this._diagByKey.delete(key);
    this._rebuildProblems();
    const tab = this._tabByPath(path);
    if (tab) this._applyDiagnostics(tab);
  }

  _rebuildProblems() {
    const out = [];
    for (const entry of this._diagByKey.values()) {
      for (const d of entry.list) {
        const sev = Number(d.severity) || 1;
        const kind = sev === 1 ? 'error' : sev === 2 ? 'warning' : 'info';
        const r = d.range || { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
        out.push({
          kind, origin: 'clangd', source: d.source || 'clangd', code: d.code || '',
          file: entry.path,
          line: (r.start.line || 0) + 1, col: (r.start.character || 0) + 1,
          endLine: (r.end.line || 0) + 1, endCol: (r.end.character || 0) + 1,
          message: d.message || ''
        });
      }
    }
    out.sort((a, b) =>
      a.file.localeCompare(b.file) || a.line - b.line || a.col - b.col || a.message.localeCompare(b.message));
    this.problems.replace(out);
  }

  _applyDiagnostics(tab) {
    if (!tab || !tab.view) return;
    const entry = this._diagByKey.get(this._key(tab.path));
    if (!entry) { this.editorPort.setDiagnostics(tab, []); return; }
    const cm = window.LspPaths.toCmDiagnostics(this._tabText(tab), entry.list);
    this.editorPort.setDiagnostics(tab, cm);
  }

  _applyStoredDiagnostics(tab) {
    if (!tab || !tab.view) return;
    if (this._diagByKey.has(this._key(tab.path))) this._applyDiagnostics(tab);
    else this.editorPort.setDiagnostics(tab, []);
  }

  _clearDiagnostics() {
    this._diagByKey.clear();
    this._rebuildProblems();
    for (const tab of this.editor.tabs()) {
      if (tab.view) this.editorPort.setDiagnostics(tab, []);
    }
  }

  // ---------- 文档同步 ----------
  async _openTab(tab) {
    if (!tab || !this._isLsp(tab.path) || tab._lspClosed) return false;
    const key = this._key(tab.path);
    if (this._openDocs.has(key)) return true;
    if (this._openPromises.has(key)) return this._openPromises.get(key);
    const p = (async () => {
      const res = await this.ensureStarted({ ensureFile: tab.path });
      if (!res || !res.ok) return false;
      if (tab._lspClosed || !this._tabByPath(tab.path)) return false;
      const openKey = this._key(tab.path);
      if (this._openDocs.has(openKey)) return true;
      const version = (tab.lspVersion || 0) + 1;
      const r = await this.model.open({
        path: this._norm(tab.path),
        languageId: window.LspPaths.languageIdFor(tab.path),
        text: this._tabText(tab),
        version
      });
      if (r && r.ok) {
        tab.lspVersion = version;
        this._openDocs.set(openKey, { path: this._norm(tab.path) });
        return true;
      }
      return false;
    })().finally(() => { this._openPromises.delete(key); });
    this._openPromises.set(key, p);
    return p;
  }

  async _flushChange(tab) {
    if (!tab || !this._isLsp(tab.path) || tab._lspClosed) return;
    const key = this._key(tab.path);
    if (!this._openDocs.has(key)) {
      if (this.serverState() === 'running') await this._openTab(tab);
      return;
    }
    if (this.serverState() !== 'running') return;
    const version = (tab.lspVersion || 0) + 1;
    const r = await this.model.change({ path: this._norm(tab.path), text: this._tabText(tab), version });
    if (r && r.ok) tab.lspVersion = version;
  }

  async _syncBeforeRequest(tab) {
    if (!tab || !this._isLsp(tab.path)) return false;
    if (this.serverState() !== 'running') return false;
    const key = this._key(tab.path);
    if (!this._openDocs.has(key)) {
      const ok = await this._openTab(tab);
      if (!ok) return false;
    } else if (this._timers.has(key)) {
      clearTimeout(this._timers.get(key));
      this._timers.delete(key);
      await this._flushChange(tab);
    }
    return this.serverState() === 'running';
  }

  documentOpened(tab) {
    if (!tab || !this._isLsp(tab.path)) return;
    this._applyStoredDiagnostics(tab);
    if (this.enabled()) void this._openTab(tab);
  }

  documentActivated(tab) {
    if (!tab || !this._isLsp(tab.path)) { this.activeStatus.set(''); return; }
    this._applyStoredDiagnostics(tab);
    if (!this.enabled()) return;
    if (this.serverState() === 'running' || this.plugin().found) void this._openTab(tab);
  }

  documentChanged(tab) {
    if (!tab || !this._isLsp(tab.path) || tab._lspClosed) return;
    const key = this._key(tab.path);
    clearTimeout(this._timers.get(key));
    this._timers.set(key, setTimeout(() => {
      this._timers.delete(key);
      void this._flushChange(tab);
    }, 180));
  }

  async documentSaved(tab) {
    if (!tab || !this._isLsp(tab.path)) return;
    const key = this._key(tab.path);
    if (this._timers.has(key)) { clearTimeout(this._timers.get(key)); this._timers.delete(key); }
    if (this.serverState() !== 'running') return;
    if (!this._openDocs.has(key)) { await this._openTab(tab); return; }
    await this._flushChange(tab);
    if (this._openDocs.has(key)) {
      try { await this.model.save({ path: this._norm(tab.path) }); } catch (_) { /* ignore */ }
    }
  }

  documentClosed(tab) {
    if (!tab || !tab.path) return;
    const key = this._key(tab.path);
    clearTimeout(this._timers.get(key));
    this._timers.delete(key);
    this._openDocs.delete(key);
    tab._lspClosed = true;
    this._diagByKey.delete(key);
    this._rebuildProblems();
    if (this._isLsp(tab.path) && this.serverState() === 'running') {
      void this.model.close(this._norm(tab.path)).catch(() => {});
    }
  }

  documentRenamed(tab, oldPath) {
    if (!tab) return;
    const oldKey = this._key(oldPath || '');
    clearTimeout(this._timers.get(oldKey));
    this._timers.delete(oldKey);
    if (oldKey) {
      this._openDocs.delete(oldKey);
      this._diagByKey.delete(oldKey);
      this._rebuildProblems();
      if (this.serverState() === 'running') void this.model.close(this._norm(oldPath)).catch(() => {});
    }
    tab.lspVersion = 0;
    if (this._isLsp(tab.path)) void this._openTab(tab);
  }

  // ---------- LSP 请求：补全 / 悬停 / 定义 / 引用 / 格式化 / 重命名 ----------
  _markdown(contents) {
    if (contents == null) return '';
    if (typeof contents === 'string') return contents;
    if (Array.isArray(contents)) return contents.map(c => this._markdown(c)).filter(Boolean).join('\n\n');
    if (typeof contents === 'object') {
      if (typeof contents.value === 'string') return contents.value;
      if (typeof contents.language === 'string' && typeof contents.value === 'string') {
        return '```' + contents.language + '\n' + contents.value + '\n```';
      }
    }
    return '';
  }

  _docTextOf(it) {
    const d = it && it.documentation;
    if (!d) return '';
    if (typeof d === 'string') return d;
    if (typeof d.value === 'string') return d.value;
    return '';
  }

  _completionOption(it) {
    if (!it || !it.label) return null;
    const opt = { label: String(it.label).trim(), type: LSP_COMPLETION_KIND[it.kind] || 'text' };
    if (it.detail) opt.detail = String(it.detail);
    const doc = this._docTextOf(it);
    if (doc) opt.info = doc.length > 1200 ? doc.slice(0, 1197) + '...' : doc;
    return opt;
  }

  async completeAt(tab, { position, explicit, triggerCharacter }) {
    if (!tab || !this._isLsp(tab.path)) return null;
    if (!(await this._syncBeforeRequest(tab))) return null;
    const context = { triggerKind: explicit ? 1 : (triggerCharacter ? 2 : 1) };
    if (triggerCharacter) context.triggerCharacter = triggerCharacter;
    const r = await this.model.request('textDocument/completion', {
      textDocument: { uri: this._uriOf(tab) }, position, context
    });
    if (!r || !r.ok || !r.result) return null;
    const raw = Array.isArray(r.result) ? r.result : (r.result.items || []);
    const options = raw.slice(0, 300).map(it => this._completionOption(it)).filter(Boolean);
    return options.length ? { options } : null;
  }

  async hoverAt(tab, { position }) {
    if (!tab || !this._isLsp(tab.path)) return null;
    if (!(await this._syncBeforeRequest(tab))) return null;
    const r = await this.model.request('textDocument/hover', {
      textDocument: { uri: this._uriOf(tab) }, position
    });
    if (!r || !r.ok || !r.result) return null;
    const markdown = this._markdown(r.result.contents);
    if (!markdown) return null;
    return { markdown, range: r.result.range || null };
  }

  _locations(result) {
    const arr = Array.isArray(result) ? result : (result ? [result] : []);
    const out = [];
    for (const item of arr) {
      if (!item) continue;
      if (item.uri) out.push({ uri: item.uri, range: item.range });
      else if (item.targetUri) out.push({ uri: item.targetUri, range: item.targetSelectionRange || item.targetRange });
    }
    return out.filter(l => l.uri && /^file:/i.test(l.uri));
  }

  async openLocation(loc) {
    if (!loc) return false;
    const path = window.LspPaths.uriToPath(loc.uri);
    if (!path) return false;
    const range = loc.range || { start: { line: 0, character: 0 } };
    const line = (range.start.line || 0) + 1;
    const col = (range.start.character || 0) + 1;
    await this.app.openFile(path, { line, col });
    return true;
  }

  async definitionAt(tab, { position }) {
    if (!tab || !this._isLsp(tab.path)) return false;
    if (this.serverState() !== 'running') { this.overlay.toast('clangd 语言服务未运行', 'warning', 1800); return false; }
    if (!(await this._syncBeforeRequest(tab))) return false;
    const r = await this.model.request('textDocument/definition', {
      textDocument: { uri: this._uriOf(tab) }, position
    });
    if (!r || !r.ok) {
      this.overlay.toast('转到定义失败: ' + ((r && r.error) || '请求错误'), 'warning', 2200);
      return false;
    }
    const locs = this._locations(r.result);
    if (!locs.length) { this.overlay.toast('未找到定义', 'info', 1500); return false; }
    await this.openLocation(locs[0]);
    return true;
  }

  async referencesAt(tab, { position }) {
    if (!tab || !this._isLsp(tab.path)) return [];
    if (this.serverState() !== 'running') { this.overlay.toast('clangd 语言服务未运行', 'warning', 1800); return []; }
    if (!(await this._syncBeforeRequest(tab))) return [];
    const r = await this.model.request('textDocument/references', {
      textDocument: { uri: this._uriOf(tab) }, position, context: { includeDeclaration: true }
    });
    if (!r || !r.ok) {
      this.overlay.toast('查找引用失败: ' + ((r && r.error) || '请求错误'), 'warning', 2200);
      return [];
    }
    const locs = this._locations(r.result).map(l => {
      const p = window.LspPaths.uriToPath(l.uri);
      const range = l.range || { start: { line: 0, character: 0 } };
      return { ...l, path: p, line: (range.start.line || 0) + 1, col: (range.start.character || 0) + 1 };
    }).sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line || a.col - b.col);
    if (!locs.length) { this.overlay.toast('未找到引用', 'info', 1500); return []; }
    if (locs.length === 1) { await this.openLocation(locs[0]); return locs; }
    const root = this.app.workspace() || '';
    const html = `<div class="lsp-refs">${locs.map((l, i) => {
      const rel = root ? U.relative(l.path, root) : l.path;
      return `<div class="lsp-ref" data-i="${i}">
        <span class="lsp-ref-loc">${U.esc(U.basename(l.path))}:${l.line}:${l.col}</span>
        <span class="lsp-ref-path">${U.esc(rel || l.path)}</span>
      </div>`;
    }).join('')}</div>`;
    this.overlay.showInfo(`引用 (${locs.length})`, html, layer => {
      layer.querySelectorAll('.lsp-ref').forEach(el => {
        el.onclick = () => {
          const loc = locs[Number(el.dataset.i)];
          this.overlay.closeModal(null);
          void this.openLocation(loc);
        };
      });
    });
    return locs;
  }

  _cmEdits(text, edits) {
    const out = [];
    for (const e of edits || []) {
      if (!e || !e.range) continue;
      const from = window.LspPaths.positionToOffset(text, e.range.start);
      let to = window.LspPaths.positionToOffset(text, e.range.end);
      if (to < from) to = from;
      const insert = e.newText === undefined || e.newText === null ? '' : String(e.newText);
      if (text.slice(from, to) === insert) continue;
      out.push({ from, to, insert });
    }
    out.sort((a, b) => a.from - b.from || a.to - b.to);
    return out;
  }

  _applyTextEdits(text, edits) {
    const cm = this._cmEdits(text, edits);
    let out = String(text || '');
    for (let i = cm.length - 1; i >= 0; i--) {
      const c = cm[i];
      out = out.slice(0, c.from) + c.insert + out.slice(c.to);
    }
    return out;
  }

  _collectWorkspaceEdits(result) {
    const out = [];
    if (!result) return out;
    if (result.changes && typeof result.changes === 'object') {
      for (const [uri, edits] of Object.entries(result.changes)) {
        if (Array.isArray(edits) && edits.length) out.push({ uri, edits });
      }
    } else if (Array.isArray(result.documentChanges)) {
      for (const dc of result.documentChanges) {
        if (dc && dc.textDocument && Array.isArray(dc.edits) && dc.edits.length) {
          out.push({ uri: dc.textDocument.uri, edits: dc.edits });
        }
      }
    }
    return out;
  }

  async formatDocument() {
    const tab = this.editor.activeTab();
    if (!tab || !tab.view) return { ok: false, error: '没有打开的编辑器' };
    if (!this._isLsp(tab.path)) { this.overlay.toast('仅 C/C++ 文件支持 clangd 格式化', 'info', 1800); return { ok: false }; }
    if (this.serverState() !== 'running') { this.overlay.toast('clangd 语言服务未运行', 'warning', 1800); return { ok: false }; }
    if (!(await this._syncBeforeRequest(tab))) return { ok: false };
    const c = this.app.config();
    const r = await this.model.request('textDocument/formatting', {
      textDocument: { uri: this._uriOf(tab) },
      options: {
        tabSize: Math.max(1, Number(c.tabSize) || 4),
        insertSpaces: c.insertSpaces !== false,
        trimTrailingWhitespace: true,
        insertFinalNewline: false
      }
    });
    if (!r || !r.ok) {
      this.overlay.toast('格式化失败: ' + ((r && r.error) || '请求错误'), 'error', 2400);
      return { ok: false, error: r && r.error };
    }
    const edits = Array.isArray(r.result) ? r.result : [];
    const text = this._tabText(tab);
    const changes = this._cmEdits(text, edits);
    if (!changes.length) { this.overlay.toast('文档已是规范格式', 'info', 1500); return { ok: true, edits: 0 }; }
    tab.view.dispatch({ changes });
    this.overlay.toast(`已格式化 (${changes.length} 处修改)`, 'info', 1800);
    return { ok: true, edits: changes.length };
  }

  async renameSymbol() {
    const tab = this.editor.activeTab();
    const view = tab && tab.view;
    if (!tab || !view) return { ok: false, error: '没有打开的编辑器' };
    if (!this._isLsp(tab.path)) { this.overlay.toast('仅 C/C++ 文件支持 clangd 重命名', 'info', 1800); return { ok: false }; }
    if (this.serverState() !== 'running') { this.overlay.toast('clangd 语言服务未运行', 'warning', 1800); return { ok: false }; }
    const docText = this._tabText(tab);
    const offset = view.state.selection.main.head;
    const word = window.LspPaths.wordAt(docText, offset);
    if (!word) { this.overlay.toast('光标不在可重命名的符号上', 'info', 1800); return { ok: false }; }
    const newName = await this.overlay.promptInput(`重命名符号 “${word.word}”`, word.word, 'edit');
    if (!newName || newName === word.word) return { ok: false, cancelled: true };
    if (!(await this._syncBeforeRequest(tab))) return { ok: false };
    const position = this._positionOf(docText, offset);
    const r = await this.model.request('textDocument/rename', {
      textDocument: { uri: this._uriOf(tab) }, position, newName
    });
    if (!r || !r.ok) {
      this.overlay.toast('重命名失败: ' + ((r && r.error) || '请求错误'), 'error', 2600);
      return { ok: false, error: r && r.error };
    }
    const fileEdits = this._collectWorkspaceEdits(r.result);
    if (!fileEdits.length) { this.overlay.toast('没有需要修改的位置', 'info', 1600); return { ok: true, applied: 0 }; }
    let applied = 0;
    for (const fe of fileEdits) {
      const path = window.LspPaths.uriToPath(fe.uri);
      if (!path) continue;
      const target = this._tabByPath(path);
      if (target && target.view) {
        const changes = this._cmEdits(this._tabText(target), fe.edits);
        if (changes.length) {
          target.view.dispatch({ changes });
          applied += changes.length;
        }
      } else {
        try {
          const read = await this.fileModel.readText(path);
          if (!read || !read.ok) continue;
          const out = this._applyTextEdits(read.content, fe.edits);
          if (out === read.content) continue;
          const w = await this.fileModel.writeText(path, out);
          if (w && w.ok) applied += fe.edits.length;
        } catch (_) { /* 单文件失败不影响其他编辑 */ }
      }
    }
    this.overlay.toast(`已重命名 ${applied} 处引用`, 'info', 2000);
    return { ok: true, applied };
  }

  // ---------- 供命令/调试使用的定位封装 ----------
  _activeLspContext() {
    const tab = this.editor.activeTab();
    const view = tab && tab.view;
    if (!tab || !view) { this.overlay.toast('请先打开 C/C++ 源文件', 'info', 1700); return null; }
    if (!this._isLsp(tab.path)) { this.overlay.toast('仅 C/C++ 文件启用 clangd', 'info', 1700); return null; }
    const docText = this._tabText(tab);
    const offset = view.state.selection.main.head;
    return { tab, view, docText, offset, position: this._positionOf(docText, offset) };
  }

  async gotoDefinition() {
    const ctx = this._activeLspContext();
    if (!ctx) return false;
    return this.definitionAt(ctx.tab, { position: ctx.position });
  }

  async findReferences() {
    const ctx = this._activeLspContext();
    if (!ctx) return [];
    return this.referencesAt(ctx.tab, { position: ctx.position });
  }

  diagnosticsFor(path) {
    const entry = this._diagByKey.get(this._key(path));
    return entry ? entry.list.slice() : [];
  }
}

window.LspViewModel = LspViewModel;
