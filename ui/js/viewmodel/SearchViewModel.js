/* MVVM ViewModel：本项目查找与批量替换（范围：本项目 / 当前 BSP / 整个工程目录） */
'use strict';

function searchSlash(p) { return String(p || '').replace(/\\/g, '/').replace(/\/+$/, ''); }
function searchT(s) { return window.I18n ? window.I18n.t(s) : s; }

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
    this.summary = new Observable('输入关键词开始查找');
    this.results = new ObservableList([]);
    this.root = new Observable('');
    this.scope = new Observable('project');
    this.scopeOptions = new ObservableList([]);
    this._searchSeq = 0;
    this._resultRoot = '';
    this._lastProject = '';
    this._searched = false;

    this.groups = new Computed(() => {
      const map = new Map();
      for (const r of this.results()) {
        if (!map.has(r.path)) map.set(r.path, []);
        map.get(r.path).push(r);
      }
      return Array.from(map.entries()).map(([path, items]) => ({ path, items }));
    }, [this.results]);

    for (const dep of [this.explorer.root, this.explorer.projectRoot, this.app.workspace]) {
      if (dep && typeof dep.subscribe === 'function') {
        this.track(dep.subscribe(() => this._refreshScopes()));
      }
    }
    this.track(this.scope.subscribe(() => {
      this._refreshScopes();
      if (this.query().trim()) this.run();
      else this._updateIdleSummary();
    }));
    this._refreshScopes();
  }

  _workspaceRoot() { return searchSlash(this.app.workspace() || ''); }

  _projectRoot() {
    const bsp = this._workspaceRoot();
    return searchSlash(this.explorer.treeRoot ? (this.explorer.treeRoot() || bsp) : bsp);
  }

  /** 当前项目范围的全部搜索根目录：当前 BSP + RT-Thread 内核/组件/库 + 共享 libraries */
  _projectRoots() {
    const bsp = this._workspaceRoot();
    const project = this._projectRoot();
    const roots = [];
    const add = p => {
      if (!p) return;
      const norm = searchSlash(p);
      if (norm && !roots.some(x => x.toLowerCase() === norm.toLowerCase())) roots.push(norm);
    };
    add(bsp);
    if (project && project.toLowerCase() !== bsp.toLowerCase()) {
      for (const sub of ['src', 'components', 'include', 'libcpu']) add(project + '/' + sub);
      if (bsp && bsp.toLowerCase().startsWith(project.toLowerCase() + '/')) {
        let cur = searchSlash(U.dirname(bsp));
        let guard = 0;
        while (cur && guard++ < 16) {
          add(cur + '/libraries');
          if (cur.toLowerCase() === project.toLowerCase()) break;
          const parent = searchSlash(U.dirname(cur));
          if (!parent || parent === cur) break;
          cur = parent;
        }
      }
    }
    if (!roots.length && project) add(project);
    return roots;
  }

  _refreshScopes() {
    const bsp = this._workspaceRoot();
    const project = this._projectRoot();
    const opts = [];
    if (bsp || project) {
      opts.push({ id: 'project', label: '本项目', detail: U.basename(bsp || project), root: project || bsp });
    }
    if (bsp) opts.push({ id: 'bsp', label: '当前 BSP', detail: U.basename(bsp), root: bsp });
    if (project && bsp && project.toLowerCase() !== bsp.toLowerCase()) {
      opts.push({ id: 'all', label: '整个工程目录', detail: U.basename(project), root: project });
    }
    const valid = opts.some(o => o.id === this.scope());
    if (!valid) {
      if (!opts.length) {
        this.scopeOptions.replace([]);
        this._updateIdleSummary();
        return;
      }
      this.scope.set(opts[0].id);
      return;
    }
    this.scopeOptions.replace(opts);
    const projectChanged = this._lastProject !== project;
    this._lastProject = project;
    if (!this.query().trim()) { this._updateIdleSummary(); return; }
    if (projectChanged && this._searched) this.run();
  }

  activeScope() {
    const opts = this.scopeOptions();
    return opts.find(o => o.id === this.scope()) || opts[0] || null;
  }

  scopeRoot() {
    const scope = this.activeScope();
    return scope ? searchSlash(scope.root) : '';
  }

  resultRoot() { return this._resultRoot || this.scopeRoot(); }

  _scopeText(scope) {
    if (!scope) return '';
    return `${searchT(scope.label)} (${scope.detail})`;
  }

  _updateIdleSummary() {
    const scope = this.activeScope();
    if (!scope) { this.summary.set(searchT('请先打开工程或 BSP')); return; }
    this.summary.set(`${searchT('输入关键词开始查找')} · ${this._scopeText(scope)}`);
  }

  setScope(id) {
    if (!id || this.scope() === id) return;
    this.scope.set(id);
  }

  /** 从编辑器选中文本（或指定文本）发起本项目查找；无选中时仅打开查找面板 */
  searchFromEditor(text) {
    let q = text;
    if (q == null) q = this.editor && typeof this.editor.selectedText === 'function' ? this.editor.selectedText() : '';
    q = String(q || '').replace(/\s+/g, ' ').trim();
    if (q) this.query.set(q.length > 300 ? q.slice(0, 300) : q);
    const scopeChanged = this.scope() !== 'project' && (this.query().trim() || q);
    if (scopeChanged) this.scope.set('project');
    this.app.showView('search');
    if (q && !scopeChanged) this.run();
  }

  async run() {
    const query = this.query();
    const scope = this.activeScope();
    const root = this.scopeRoot();
    const seq = ++this._searchSeq;
    if (!query.trim() || !root || !scope) {
      this.results.replace([]);
      this._resultRoot = '';
      this.root.set(root || '');
      this._updateIdleSummary();
      return;
    }
    this._searched = true;
    const scopeText = this._scopeText(scope);
    this.summary.set(`${searchT('正在查找…')} · ${scopeText}`);
    this.root.set(root);

    const compiled = this.explorer && typeof this.explorer.compiledPaths === 'function'
      ? this.explorer.compiledPaths() : [];
    const roots = scope.id === 'all' ? [root] : (scope.id === 'bsp' ? [root] : this._projectRoots());
    const extraFiles = scope.id === 'bsp' ? [] : compiled;
    const res = await this.fileModel.search({
      root, roots, files: extraFiles, query,
      caseSensitive: this.caseSensitive(),
      regex: this.regex(),
      wholeWord: this.wholeWord(),
      include: this.include().trim()
    });
    if (seq !== this._searchSeq) return;
    if (!res || res.cancelled) return;
    if (!res.ok) {
      this.results.replace([]);
      this.summary.set(res.error || searchT('查找失败'));
      return;
    }
    const list = res.results || [];
    this._resultRoot = root;
    this.results.replace(list);
    const files = new Set(list.map(r => r.path)).size;
    const secs = ((res.durationMs || 0) / 1000).toFixed(2) + 's';
    if (!list.length) {
      this.summary.set(`${searchT('未找到匹配结果')} · ${scopeText} · ${secs}`);
      return;
    }
    const trunc = res.truncated ? '（结果已截断）' : '';
    this.summary.set(`${list.length} 个结果，分布在 ${files} 个文件${trunc} · ${scopeText} · ${secs}`);
  }

  toggleReplace() { this.showReplace.set(!this.showReplace()); }

  async replaceAll() {
    const root = this.scopeRoot();
    if (!this.results().length || !root) return;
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
