/* MVVM ViewModel：命令面板、快速打开、上下文菜单、模态对话框与提示 */
'use strict';

class OverlayViewModel extends ViewModel {
  constructor({ fileModel, app }) {
    super('OverlayViewModel');
    this.fileModel = fileModel;
    this.app = app;

    this.paletteVisible = new Observable(false);
    this.paletteMode = new Observable('files');
    this.paletteQuery = new Observable('');
    this.paletteItems = new ObservableList([]);
    this.paletteSelected = new Observable(0);
    this.contextVisible = new Observable(false);
    this.contextItems = new Observable([]);
    this.contextPos = new Observable({ x: 0, y: 0 });
    this.modal = new Observable(null); // { kind:'prompt'|'info', title, value, html, resolve }
    this.toasts = new ObservableList([]);
  }

  _fuzzy(text, query) {
    if (!query) return 1;
    const s = text.toLowerCase(), q = query.toLowerCase();
    let qi = 0, score = 0, streak = 0, last = -2;
    for (let i = 0; i < s.length && qi < q.length; i++) {
      if (s[i] === q[qi]) {
        score += 2 + (i === last + 1 ? streak * 3 : 0) + (i === 0 || /[/\\._\- ]/.test(s[i - 1]) ? 4 : 0);
        streak++; last = i; qi++;
      } else streak = 0;
    }
    return qi === q.length ? score - s.length * 0.05 : -1;
  }

  _filtered(items, query) {
    return items.map(it => ({ it, score: this._fuzzy(it.label + ' ' + (it.detail || ''), query) }))
      .filter(x => x.score >= 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 80)
      .map(x => x.it);
  }

  async openPalette(initial = '') {
    this.paletteVisible.set(true);
    this.paletteQuery.set(initial);
    await this.updatePalette();
  }

  hidePalette() { this.paletteVisible.set(false); }

  async updatePalette() {
    const raw = this.paletteQuery();
    const isCmd = raw.startsWith('>');
    this.paletteMode.set(isCmd ? 'commands' : 'files');
    const query = (isCmd ? raw.slice(1) : raw).trim();
    if (isCmd) {
      this.paletteItems.replace(this._filtered(this.app.commands, query));
    } else {
      const ed = this.app.services.editor;
      let files = ed.tabs().map(t => ({ label: t.name, detail: t.path, path: t.path, opened: true }));
      const root = this.app.workspace();
      if (root) {
        const all = await this.fileModel.allFiles(root);
        const opened = new Set(files.map(f => f.path));
        for (const rel of all) {
          const full = root.replace(/\\/g, '/').replace(/\/+$/, '') + '/' + rel;
          if (!opened.has(full)) files.push({ label: U.basename(rel), detail: rel, path: full });
        }
      }
      this.paletteItems.replace(this._filtered(files, query).slice(0, 60));
    }
    this.paletteSelected.set(0);
  }

  movePalette(delta) {
    const len = this.paletteItems().length;
    if (!len) return;
    this.paletteSelected.set((this.paletteSelected() + delta + len) % len);
  }

  choosePalette(index = this.paletteSelected()) {
    const it = this.paletteItems.at(index);
    this.hidePalette();
    if (!it) return;
    if (this.paletteMode() === 'commands') {
      try { it.action(); }
      catch (err) { console.error(err); this.toast('命令执行失败: ' + err.message, 'error'); }
    } else {
      this.app.openFile(it.path);
    }
  }

  showContextMenu(x, y, items) {
    this.contextPos.set({ x, y });
    this.contextItems.set(items || []);
    this.contextVisible.set(true);
  }

  hideContextMenu() { this.contextVisible.set(false); }

  promptInput(title, defaultValue = '', iconName = 'edit') {
    return new Promise(resolve => {
      this.modal.set({ kind: 'prompt', title, value: defaultValue, icon: iconName, resolve });
    });
  }

  showInfo(title, html, onMount) {
    this.modal.set({ kind: 'info', title, html, onMount: typeof onMount === 'function' ? onMount : null, resolve: () => {} });
  }

  closeModal(result) {
    const m = this.modal();
    if (!m) return;
    this.modal.set(null);
    if (m.resolve) m.resolve(result);
  }

  toast(message, type = 'info', duration = 2600) {
    const item = { id: Date.now() + Math.random(), message, type };
    this.toasts.add(item);
    setTimeout(() => {
      this.toasts.removeWhere(t => t.id === item.id);
    }, duration);
  }
}

window.OverlayViewModel = OverlayViewModel;
