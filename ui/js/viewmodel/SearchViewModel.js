/* MVVM ViewModel：工程全局搜索与批量替换 */
'use strict';

class SearchViewModel extends ViewModel {
  constructor({ fileModel, overlay, editor, explorer, app }) {
    super('SearchViewModel');
    this.fileModel = fileModel;
    this.overlay = overlay;
    this.editor = editor;
    this.explorer = explorer;
    this.app = app;

    this.query = new Observable('');
    this.replaceText = new Observable('');
    this.caseSensitive = new Observable(false);
    this.regex = new Observable(false);
    this.wholeWord = new Observable(false);
    this.include = new Observable('');
    this.showReplace = new Observable(false);
    this.summary = new Observable('输入关键词开始搜索');
    this.results = new ObservableList([]);
    this.groups = new Computed(() => {
      const map = new Map();
      for (const r of this.results()) {
        if (!map.has(r.path)) map.set(r.path, []);
        map.get(r.path).push(r);
      }
      return Array.from(map.entries()).map(([path, items]) => ({ path, items }));
    }, [this.results]);
  }

  async run() {
    const query = this.query();
    const root = this.app.workspace();
    if (!query.trim() || !root) {
      this.results.replace([]);
      this.summary.set(root ? '输入关键词开始搜索' : '请先打开文件夹');
      return;
    }
    this.summary.set('搜索中…');
    const res = await this.fileModel.search({
      root, query,
      caseSensitive: this.caseSensitive(),
      regex: this.regex(),
      wholeWord: this.wholeWord(),
      include: this.include().trim()
    });
    if (!res.ok) { this.summary.set(res.error); this.results.replace([]); return; }
    this.results.replace(res.results || []);
    const files = new Set(this.results().map(r => r.path));
    this.summary.set(`${this.results().length} 个结果，分布在 ${files.size} 个文件${res.truncated ? '（结果已截断）' : ''}`);
  }

  toggleReplace() { this.showReplace.set(!this.showReplace()); }

  async replaceAll() {
    if (!this.results().length || !this.app.workspace()) return;
    const query = this.query();
    const replacement = this.replaceText();
    if (!window.confirm(window.I18n ? I18n.t('确定要将 {count} 处 "{query}" 替换为 "{replacement}" 吗？', { count: this.results().length, query, replacement }) : `确定要将 ${this.results().length} 处 "${query}" 替换为 "${replacement}" 吗？`)) return;
    let re;
    try {
      const pattern = this.regex() ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      re = new RegExp((this.wholeWord() ? '\\b' : '') + pattern + (this.wholeWord() ? '\\b' : ''), this.caseSensitive() ? 'g' : 'gi');
    } catch (err) { this.overlay.toast('正则无效: ' + err.message, 'error'); return; }
    const byFile = new Map();
    for (const r of this.results()) {
      if (!byFile.has(r.path)) byFile.set(r.path, []);
      byFile.get(r.path).push(r.line);
    }
    let done = 0;
    for (const [filePath, lines] of byFile) {
      const res = await this.fileModel.readText(filePath);
      if (!res.ok) continue;
      const arr = res.content.split('\n');
      const lineSet = new Set(lines);
      for (const n of lineSet) if (arr[n - 1] != null) arr[n - 1] = arr[n - 1].replace(re, replacement);
      const w = await this.fileModel.writeText(filePath, arr.join('\n'));
      if (w.ok) done++;
      const tab = this.editor.findTab(filePath);
      if (tab && !tab.dirty) {
        const nr = await this.fileModel.readText(filePath);
        if (nr.ok) {
          tab.content = nr.content; tab.savedContent = nr.content; tab.mtime = nr.mtime;
          this.editor.port.reloadContent(tab, nr.content);
        }
      }
    }
    this.overlay.toast(`已替换 ${done} 个文件`, 'info');
    await this.run();
    this.explorer.refresh();
  }
}

window.SearchViewModel = SearchViewModel;
