/* MVVM ViewModel：GD32 RT-Thread 调试会话、断点、调用栈与局部变量 */
'use strict';

class DebugViewModel extends ViewModel {
  constructor({ rttModel, overlay, app, editor, editorPort }) {
    super('DebugViewModel');
    this.rttModel = rttModel;
    this.overlay = overlay;
    this.app = app;
    this.editor = editor;
    this.port = editorPort;

    this.debugging = new Observable(false);
    this.toolbarHidden = new Computed(() => !this.debugging(), [this.debugging]);
    this.statusText = new Observable('就绪');
    this.breakpoints = new ObservableList([]);  // { file, line }
    this.breakpointCount = new Computed(() => this.breakpoints().length, [this.breakpoints]);
    this.frames = new ObservableList([]);
    this.variables = new ObservableList([]);
    this.debugLines = new ObservableList([]);
    this.activeDataTab = new Observable('registers');
    this._remoteMap = new Map();
    this._syncing = new Set();
    this._lastLocKey = '';
    this._debugFile = '';
  }

  currentSession() {
    return (this.app.services.rtt && this.app.services.rtt.debugSession && this.app.services.rtt.debugSession()) || null;
  }
  normPath(p) { return String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase(); }
  findTabByPath(p) {
    const key = this.normPath(p);
    return this.editor.tabs().find(t => this.normPath(t.path) === key) || null;
  }

  subscribeEvents() {
    this.track(this.rttModel.onDebugEvent(ev => {
      if (ev.type === 'output' && ev.text) {
        const clean = String(ev.text).replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '');
        for (const line of clean.split(/\r?\n/)) {
          if (line.trim()) this.appendConsole(line + '\n');
        }
      }
      if (ev.signal) this.applySession(ev.signal);
      else if (ev.type === 'state') {
        this.rttModel.debugSnapshot().then(s => { if (s) this.applySession(s); });
      }
    }));
  }

  appendConsole(text, cls = '') { this.debugLines.add({ text, cls }); }

  applySession(s) {
    if (!s) return;
    const active = ['starting', 'running', 'paused'].includes(s.status);
    const was = this.debugging();
    this.debugging.set(active);
    if (s.status === 'starting') this.statusText.set('调试启动中…');
    else if (s.status === 'running') this.statusText.set('运行中');
    else if (s.status === 'paused') {
      const loc = s.location && (s.location.function || s.location.file);
      this.statusText.set('已暂停' + (loc ? ' · ' + loc : ''));
    } else if (s.status === 'error') this.statusText.set('调试错误: ' + (s.error || ''));
    else if (s.status === 'stopped') this.statusText.set('已停止');
    else if (s.status === 'exited') this.statusText.set('程序已退出');
    else this.statusText.set('就绪');

    this.frames.replace(active ? (s.frames || []).map((f, i) => ({
      func: f.function || f.func || '??', file: f.file || '',
      fullname: f.fullname || f.file || '', line: f.line || 0, idx: i
    })) : []);
    this.variables.replace(active ? (s.variables || []).slice(0, 60) : []);
    if (!active) { this._remoteMap.clear(); this._syncing.clear(); }
    if (s.status === 'paused') {
      void this.showLocation(s);
      if (this.breakpoints().length) this.syncRemoteBreakpoints(s);
    } else {
      this.clearLocation();
    }
    if (!active && was && s.status === 'error') {
      this.overlay.toast('调试会话错误: ' + (s.error || '未知错误'), 'error');
    }
  }

  /** 调试暂停时在编辑器中打开源码并高亮当前执行行 */
  async showLocation(session) {
    const loc = (session && session.location) || (session && session.frames && session.frames[0]);
    const raw = loc && (loc.fullname || loc.file);
    const line = loc && Number(loc.line);
    if (!raw || !line) return;
    const file = String(raw).replace(/\\/g, '/');
    if (!/^(?:[a-zA-Z]:\/|\/)/.test(file)) return; // 无完整路径时仅在调用栈中展示
    const key = this.normPath(file) + ':' + line;
    const existing = this.findTabByPath(file);
    if (key === this._lastLocKey && existing) {
      this.port.setDebugLine(existing, line);
      return;
    }
    this._lastLocKey = key;
    this._debugFile = file;
    try {
      await this.app.openFile(file, { line, focus: false });
      const tab = this.findTabByPath(file);
      for (const t of this.editor.tabs()) {
        if (t !== tab) this.port.setDebugLine(t, null);
      }
      if (tab) this.port.setDebugLine(tab, line);
    } catch (_) { /* 定位失败不影响调试会话 */ }
  }

  clearLocation() {
    this._lastLocKey = '';
    if (!this._debugFile) return;
    this._debugFile = '';
    for (const t of this.editor.tabs()) this.port.setDebugLine(t, null);
  }

  /** F5：无会话时启动调试；暂停时继续运行；运行中不重复启动 */
  async f5() {
    const s = this.currentSession();
    if (s && ['starting', 'running', 'paused'].includes(s.status)) {
      if (s.status === 'paused') return this.debugAction('continue');
      if (s.status === 'running') {
        this.overlay.toast('调试正在运行（F6 暂停 / Shift+F5 停止）', 'info', 1400);
        return { ok: true, noop: true, session: s };
      }
      return { ok: true, pending: true, session: s };
    }
    return this.startDebug();
  }

  /** F6：暂停正在运行的目标 */
  async pause() {
    const s = this.currentSession();
    if (!s || !['starting', 'running', 'paused'].includes(s.status)) {
      this.overlay.toast('当前没有活动的调试会话，按 F5 启动调试', 'warning');
      return { ok: false, error: '没有活动的调试会话' };
    }
    if (s.status === 'paused') {
      this.overlay.toast('调试已处于暂停状态（F5 继续 / F10 单步）', 'info', 1200);
      return { ok: true, noop: true, session: s };
    }
    if (s.status === 'starting') {
      this.overlay.toast('调试正在启动，请稍候…', 'info', 1200);
      return { ok: false, error: '调试正在启动' };
    }
    return this.debugAction('pause');
  }

  async startDebug() {
    const rtt = this.app.services.rtt;
    const bsp = rtt.selectedBsp();
    if (!bsp) { this.overlay.toast('请先在 GD32 RT-Thread 面板选择一个 BSP', 'warning'); return; }
    this.app.openPanel('debugconsole');
    this.appendConsole('\n=== 启动 GD32 调试会话 (OpenOCD + GDB) ===\n', 'log-cmd');
    const r = await this.rttModel.debugStart({ bspId: bsp.id, root: rtt.activeRoot() || undefined });
    if (r && r.ok) {
      if (r.session) this.applySession(r.session);
      this.app.showView('debug');
      this.overlay.toast('调试会话已启动', 'info');
    } else {
      this.appendConsole((r && r.error || '无法启动调试') + '\n', 'log-err');
      this.overlay.toast('无法启动调试: ' + ((r && r.error) || '未知错误'), 'error');
    }
  }

  async stopDebug() {
    const r = await this.rttModel.debugStop();
    if (r && r.session) this.applySession(r.session);
    else { this.debugging.set(false); this.statusText.set('就绪'); }
    this.appendConsole('调试会话已结束\n', 'log-dim');
    return r;
  }

  async debugAction(action, arg) {
    if (action === 'toggleBreakpoint') return this.toggleBreakpoint();
    if (!this.debugging()) {
      this.overlay.toast('请先启动 GD32 调试 (F5)', 'warning');
      return;
    }
    const map = {
      continue: 'continue', pause: 'interrupt', interrupt: 'interrupt',
      over: 'step-over', in: 'step-into', out: 'step-out',
      'step-over': 'step-over', 'step-into': 'step-into', 'step-out': 'step-out',
      'add-breakpoint': 'add-breakpoint', 'remove-breakpoint': 'remove-breakpoint'
    };
    const mapped = map[action] || action;
    const r = await this.rttModel.debugAction(mapped, arg || {});
    if (r && r.session) this.applySession(r.session);
    if (!r || !r.ok) this.appendConsole('[调试错误] ' + ((r && r.error) || '未知错误') + '\n', 'log-err');
    return r;
  }

  async syncRemoteBreakpoints(session) {
    if (!session || session.status !== 'paused') return;
    for (const b of this.breakpoints()) {
      const key = b.file + ':' + b.line;
      if (this._remoteMap.has(key) || this._syncing.has(key)) continue;
      this._syncing.add(key);
      try {
        const r = await this.rttModel.debugAction('add-breakpoint', { location: `${b.file}:${b.line}` });
        if (r && r.session) {
          const list = r.session.breakpoints || [];
          const base = U.basename(b.file);
          const hit = list.find(x => {
            const spec = String(x.spec || '').replace(/\\/g, '/');
            return spec.endsWith(`${base}:${b.line}`) || (x.line === b.line && x.file && String(x.file).replace(/\\/g, '/').endsWith(base));
          });
          if (hit) this._remoteMap.set(key, hit.id);
        }
        if (r && !r.ok) this.appendConsole('[断点] ' + (r.error || '设置失败') + '\n', 'log-err');
        if (r && r.session) this.applySession(r.session);
      } catch (err) {
        this.appendConsole('[断点] ' + (err && err.message || err) + '\n', 'log-err');
      } finally {
        this._syncing.delete(key);
      }
    }
  }

  toggleBreakpoint(filePath, lineNo) {
    const tab = (filePath && this.editor.findTab(filePath)) || this.editor.activeTab();
    if (!tab) { this.overlay.toast('请先打开源文件', 'warning'); return; }
    const line = lineNo || this.editor.getCursor().line;
    const key = tab.path;
    const idx = this.breakpoints().findIndex(b => b.file === key && b.line === line);
    const added = idx < 0;
    if (added) this.breakpoints.add({ file: key, line });
    else this.breakpoints.removeWhere(b => b.file === key && b.line === line);
    this.syncBreakpointMarkers();
    if (this.debugging()) {
      if (added) {
        const s = this.app.services.rtt.debugSession();
        if (s && s.status === 'paused') this.syncRemoteBreakpoints(s);
      } else {
        const id = this._remoteMap.get(key + ':' + line);
        if (id) {
          this._remoteMap.delete(key + ':' + line);
          this.rttModel.debugAction('remove-breakpoint', { id }).then(r => {
            if (r && r.session) this.applySession(r.session);
          });
        }
      }
    }
    this.overlay.toast(`${U.basename(key)}:${line} ${added ? '已设置' : '已移除'}断点`, 'info', 1200);
  }

  removeBreakpoint(file, line) {
    this.breakpoints.removeWhere(b => b.file === file && b.line === Number(line));
    if (this.debugging()) {
      const id = this._remoteMap.get(file + ':' + Number(line));
      if (id) {
        this._remoteMap.delete(file + ':' + Number(line));
        this.rttModel.debugAction('remove-breakpoint', { id }).then(r => {
          if (r && r.session) this.applySession(r.session);
        });
      }
    }
    this.syncBreakpointMarkers();
  }

  syncBreakpointMarkers() {
    const map = new Map();
    for (const b of this.breakpoints()) {
      if (!map.has(b.file)) map.set(b.file, new Set());
      map.get(b.file).add(b.line);
    }
    this.port.markBreakpoints(this.editor.tabs(), map);
  }

  renderBreakpoints() { this.syncBreakpointMarkers(); }
}

window.DebugViewModel = DebugViewModel;
