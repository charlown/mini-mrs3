/* MVVM ViewModel：多标签文档、CM6 实例池、保存与光标状态 */
'use strict';

class EditorViewModel extends ViewModel {
  constructor({ fileModel, workbenchModel, overlay, app, editorPort }) {
    super('EditorViewModel');
    this.fileModel = fileModel;
    this.workbenchModel = workbenchModel;
    this.overlay = overlay;
    this.app = app;
    this.port = editorPort;

    this.tabs = new ObservableList([]);
    this.activeTab = new Observable(null);
    this.activeView = new Observable(null);
    this.untitledSeq = 0;
    this.autoSaveTimers = new Map();
    this.lsp = null;
  }

  _lspExtensions(tab) {
    if (!this.lsp || !window.LspEditor || !window.LspEditor.isSupported(tab)) return [];
    return window.LspEditor.extensions({
      complete: info => this.lsp.completeAt(tab, info),
      hover: info => this.lsp.hoverAt(tab, info),
      definition: info => this.lsp.definitionAt(tab, info)
    });
  }

  _lspNotify(method, ...args) {
    if (!this.lsp || typeof this.lsp[method] !== 'function') return;
    try { this.lsp[method](...args); } catch (err) { console.error('LSP ' + method + ' 异常', err); }
  }

  findTab(path) { return this.tabs().find(t => t.path === path) || null; }

  async openFile(filePath, opts = {}) {
    if (!filePath) return null;
    const existing = this.findTab(filePath);
    if (existing) {
      this.setActive(filePath);
      if (opts.line) this.port.revealLine(existing.view, opts.line, opts.col, opts.focus, opts.length);
      return existing;
    }
    let content = opts.content;
    let mtime = 0;
    if (content == null) {
      const res = await this.fileModel.readText(filePath);
      if (!res.ok) { this.overlay.toast(res.error || '无法读取文件', 'error'); return null; }
      content = res.content;
      mtime = res.mtime;
    }
    const tab = {
      path: filePath, name: U.basename(filePath), content,
      savedContent: opts.savedContent == null ? content : opts.savedContent,
      mtime, isUntitled: /^untitled:/.test(filePath),
      langComp: null, languageName: 'Plain Text', view: null, pane: null
    };
    tab.dirty = tab.content !== tab.savedContent;
    this.tabs.add(tab);
    this.port.createEditor(tab, {
      onDocChanged: content => this._onDocChanged(tab, content),
      onSelectionChanged: () => this._emitStatus(),
      lspExtensions: t => this._lspExtensions(t)
    });
    this.setActive(filePath);
    if (opts.line) this.port.revealLine(tab.view, opts.line, opts.col, opts.focus, opts.length);
    this._lspNotify('documentOpened', tab);
    return tab;
  }

  /** 当前编辑器选中的文本（用于「在项目中查找所选内容」） */
  selectedText() {
    const tab = this.activeTab();
    return tab ? this.port.getSelectedText(tab) : '';
  }

  _onDocChanged(tab, content) {
    tab.content = content;
    const dirty = tab.content !== tab.savedContent;
    if (dirty !== tab.dirty) {
      tab.dirty = dirty;
      this.tabs._emit({ type: 'update' });
      this.app.updateTitle();
      this.app.saveStateSoon();
    }
    this._scheduleAutoSave(tab);
    this._lspNotify('documentChanged', tab);
    this._emitStatus();
  }

  _scheduleAutoSave(tab) {
    const c = this.app.config();
    clearTimeout(this.autoSaveTimers.get(tab.path));
    if (c.autoSave === 'afterDelay' && tab.dirty && !tab.isUntitled) {
      const t = setTimeout(() => this.save(tab), Math.max(300, c.autoSaveDelay || 1000));
      this.autoSaveTimers.set(tab.path, t);
    }
  }

  onFocusChange() {
    const c = this.app.config();
    const tab = this.activeTab();
    if (c.autoSave === 'onFocusChange' && tab && tab.dirty && !tab.isUntitled) this.save(tab);
  }

  setActive(path) {
    const tab = this.findTab(path);
    if (!tab) return;
    if (this.activeTab() && this.activeTab() !== tab) this.onFocusChange();
    this.activeTab.set(tab);
    this.activeView.set(tab.view);
    if (this.app.homeVisible && this.app.homeVisible()) this.app.homeVisible.set(false);
    this.port.setActive(tab);
    this._emitStatus();
    this.app.saveStateSoon();
    this._lspNotify('documentActivated', tab);
  }

  showWelcome() {
    this.activeTab.set(null);
    this.activeView.set(null);
    this.port.showWelcome();
    if (this.app.homeVisible && !this.app.homeVisible()) this.app.homeVisible.set(true);
    this._emitStatus();
    this._lspNotify('documentActivated', null);
  }

  async save(tab = this.activeTab()) {
    if (!tab) return false;
    if (tab.isUntitled) return this.saveAs(tab);
    const res = await this.fileModel.writeText(tab.path, tab.content);
    if (!res.ok) { this.overlay.toast('保存失败: ' + res.error, 'error'); return false; }
    tab.savedContent = tab.content;
    tab.dirty = false;
    tab.mtime = res.mtime;
    this.tabs._emit({ type: 'update' });
    this.app.updateTitle();
    this.overlay.toast('已保存 ' + tab.name, 'info', 1600);
    this._lspNotify('documentSaved', tab);
    return true;
  }

  async saveAs(tab = this.activeTab()) {
    if (!tab) return false;
    const target = await this.workbenchModel.saveAsDialog({ defaultPath: tab.isUntitled ? '' : tab.path });
    if (!target) return false;
    const res = await this.fileModel.writeText(target, tab.content);
    if (!res.ok) { this.overlay.toast('另存为失败: ' + res.error, 'error'); return false; }
    const oldPath = tab.path;
    tab.path = target;
    tab.name = U.basename(target);
    tab.isUntitled = false;
    tab.savedContent = tab.content;
    tab.dirty = false;
    tab.mtime = res.mtime;
    this.port.reconfigureLanguage(tab);
    this.port.setPath(tab, oldPath);
    this.tabs._emit({ type: 'update' });
    this._emitStatus();
    this.app.updateTitle();
    this._lspNotify('documentRenamed', tab, oldPath);
    this.overlay.toast('已另存为 ' + tab.name, 'info', 1600);
    return true;
  }

  async saveAll() {
    let ok = true;
    for (const t of this.tabs().slice()) if (t.dirty) ok = (await this.save(t)) && ok;
    return ok;
  }

  closeTab(path) {
    const idx = this.tabs().findIndex(t => t.path === path);
    if (idx < 0) return;
    const tab = this.tabs().at(idx);
    if (tab.dirty && !window.confirm(window.I18n ? I18n.t('文件 "{name}" 有未保存的更改，确定放弃并关闭吗？', { name: tab.name }) : `文件 "${tab.name}" 有未保存的更改，确定放弃并关闭吗？`)) return;
    clearTimeout(this.autoSaveTimers.get(path));
    this._lspNotify('documentClosed', tab);
    this.port.destroyEditor(tab);
    this.tabs.removeWhere(t => t === tab);
    if (this.activeTab() === tab) {
      const next = this.tabs.at(Math.min(idx, this.tabs().length - 1));
      if (next) this.setActive(next.path); else this.showWelcome();
    }
    this.app.saveStateSoon();
  }

  closeOthers(path) { for (const t of this.tabs().slice()) if (t.path !== path) this.closeTab(t.path); }
  closeAll() { for (const t of this.tabs().slice()) this.closeTab(t.path); }

  onRenamed(oldPath, newPath) {
    const tab = this.findTab(oldPath);
    if (!tab) return;
    tab.path = newPath;
    tab.name = U.basename(newPath);
    this.port.setPath(tab, oldPath);
    this.port.reconfigureLanguage(tab);
    this.tabs._emit({ type: 'update' });
    this.app.updateTitle();
    this._lspNotify('documentRenamed', tab, oldPath);
  }

  getCursor() {
    const view = this.activeView();
    if (!view) return { line: 1, col: 1, sel: 0 };
    return this.port.getCursor(view);
  }

  setLanguage(langName) {
    const tab = this.activeTab();
    if (!tab) return;
    this.port.setLanguage(tab, langName);
    this._emitStatus();
  }

  exec(cmd) { return this.port.exec(this.activeView(), cmd); }
  focus() { this.port.focus(this.activeView()); }
  refresh() { this.port.refreshAll(this.tabs()); }

  _emitStatus() {
    const view = this.activeView();
    this.app.updateStatus({
      tab: this.activeTab(),
      cursor: this.getCursor(),
      lines: view ? this.port.getLines(view) : 0,
      language: this.activeTab() ? this.activeTab().languageName : ''
    });
  }
}

window.EditorViewModel = EditorViewModel;
