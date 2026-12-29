/* MVVM ViewModel：工程资源管理器（文件树状态、展开与文件操作） */
'use strict';

const COMPILED_ROOT_KEY = 'scons://compiled';

function slashPath(p) { return String(p || '').replace(/\\/g, '/').replace(/\/+$/, ''); }

class ExplorerViewModel extends ViewModel {
  constructor({ fileModel, overlay, app, rttModel }) {
    super('ExplorerViewModel');
    this.fileModel = fileModel;
    this.overlay = overlay;
    this.app = app;
    this.rttModel = rttModel || null;

    this.root = new Observable(null);
    this.expanded = new Set();
    this.selected = new Observable(null);
    this.visibleNodes = new ObservableList([]);
    this.cache = new Map();

    // SCons 实际编译的源文件（虚拟分组，独立展开状态）
    this.compiled = new Observable(null);
    this.compiledExpanded = new Set();
    this._compiledFiles = [];
    this._compiledTree = [];
    this._compiledSeq = 0;
    this._compiledBusy = false;

    if (this.rttModel && typeof this.rttModel.onBuildEvent === 'function') {
      this.track(this.rttModel.onBuildEvent(ev => {
        if (ev && ev.type === 'done' && ev.result && ev.result.ok) this.reloadCompiledSources();
      }));
    }
  }

  async setWorkspace(root) {
    this.root.set(root);
    this.expanded.clear();
    this.cache.clear();
    this.selected.set(null);
    this.compiledExpanded.clear();
    this._compiledFiles = [];
    this._compiledTree = [];
    this.compiled.set(null);
    this._compiledSeq++;
    if (root) this.expanded.add(slashPath(root));
    await this.rebuildTree();
    if (root) this.loadCompiledSources();
  }

  /** 加载当前 BSP 经 SCons 实际编译的源文件列表（非 BSP 目录返回空，不显示分组） */
  async loadCompiledSources() {
    const root = this.root();
    if (!root || !this.rttModel || typeof this.rttModel.compiledSources !== 'function') return;
    const seq = ++this._compiledSeq;
    let res = null;
    try { res = await this.rttModel.compiledSources({ path: root }); } catch (_) { res = null; }
    if (seq !== this._compiledSeq) return;
    if (!res || !res.ok || !Array.isArray(res.sources) || !res.sources.length) {
      const had = this._compiledFiles.length > 0;
      this._compiledFiles = [];
      this._compiledTree = [];
      this.compiled.set(null);
      if (had) await this.rebuildTree();
      return;
    }
    const files = Array.from(new Set(res.sources.map(slashPath).filter(Boolean)));
    this._compiledFiles = files;
    this._compiledTree = this.buildCompiledTree(files);
    this.compiledExpanded.add(COMPILED_ROOT_KEY);
    // 默认展开虚拟分组根与一级目录（rtt / SDK 等），下级目录按需展开
    for (const node of this._compiledTree) {
      if (node.type === 'dir' && node.children && node.children.length) this.compiledExpanded.add(node.path);
    }
    this.compiled.set({ count: files.length, bspPath: slashPath(res.bspPath || root) });
    await this.rebuildTree();
  }

  async reloadCompiledSources() {
    if (this._compiledBusy) return;
    this._compiledBusy = true;
    try { await this.loadCompiledSources(); } finally { this._compiledBusy = false; }
  }

  /**
   * 由扁平的编译源文件路径列表构建分层树：
   * 以公共父目录为基准得到相对路径，单子目录且无文件的路径链压缩显示（a/b/c）。
   */
  buildCompiledTree(sources) {
    const files = Array.from(new Set((sources || []).map(slashPath).filter(Boolean)));
    if (!files.length) return [];
    const under = (dir, base) => dir === base || dir.indexOf(base + '/') === 0;
    let base = slashPath(U.dirname(files[0]));
    for (const f of files) {
      const dir = slashPath(U.dirname(f));
      while (base && !under(dir, base)) {
        const parent = slashPath(U.dirname(base));
        if (!parent || parent === base) break;
        base = parent;
      }
    }
    const root = { dirs: new Map(), files: [] };
    for (const f of files) {
      const rel = base && f.indexOf(base + '/') === 0 ? f.slice(base.length + 1) : f;
      const parts = rel.split('/');
      let cur = root;
      for (let i = 0; i < parts.length - 1; i++) {
        const seg = parts[i];
        let next = cur.dirs.get(seg);
        if (!next) {
          const prefix = parts.slice(0, i + 1).join('/');
          next = { name: seg, path: base ? base + '/' + prefix : prefix, dirs: new Map(), files: [] };
          cur.dirs.set(seg, next);
        }
        cur = next;
      }
      cur.files.push({ name: parts[parts.length - 1], path: f });
    }
    const byName = (a, b) => a[0].localeCompare(b[0], undefined, { sensitivity: 'base' });
    const filesByName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    const display = (dir, namePrefix, pathPrefix) => {
      let label = namePrefix;
      let cur = dir;
      let curPath = pathPrefix;
      // 单子目录且无文件的链压缩：rtt/bsp/gd32/risc-v/...
      while (!cur.files.length && cur.dirs.size === 1) {
        const [seg, child] = Array.from(cur.dirs.entries())[0];
        label = label ? label + '/' + seg : seg;
        cur = child;
        curPath = child.path;
      }
      const children = [];
      for (const [seg, child] of Array.from(cur.dirs.entries()).sort(byName)) {
        children.push(display(child, seg, child.path));
      }
      for (const f of cur.files.slice().sort(filesByName)) {
        children.push({ name: f.name, type: 'file', path: f, children: null });
      }
      return { name: label, type: 'dir', path: curPath, children };
    };
    const out = [];
    for (const [seg, child] of Array.from(root.dirs.entries()).sort(byName)) {
      out.push(display(child, seg, child.path));
    }
    for (const f of root.files.slice().sort(filesByName)) {
      out.push({ name: f.name, type: 'file', path: f, children: null });
    }
    return out;
  }

  appendCompiledNodes(out) {
    if (!this._compiledFiles.length) return;
    const rootOpen = this.compiledExpanded.has(COMPILED_ROOT_KEY);
    out.push({
      path: COMPILED_ROOT_KEY, name: `SCons 编译源文件 (${this._compiledFiles.length})`, depth: 0,
      type: 'dir', isOpen: rootOpen, scope: 'compiled', virtualRoot: true
    });
    if (!rootOpen) return;
    const walk = (node, depth) => {
      if (node.type === 'dir') {
        const open = this.compiledExpanded.has(node.path);
        out.push({ path: node.path, name: node.name, depth, type: 'dir', isOpen: open, scope: 'compiled' });
        if (open && node.children) for (const child of node.children) walk(child, depth + 1);
      } else {
        out.push({ path: node.path, name: node.name, depth, type: 'file', isOpen: false, scope: 'compiled' });
      }
    };
    for (const node of this._compiledTree) walk(node, 1);
  }

  async getChildren(dir) {
    if (this.cache.has(dir)) return this.cache.get(dir);
    const res = await this.fileModel.listDir(dir);
    const items = res.ok ? res.items : [];
    this.cache.set(dir, items);
    return items;
  }

  async refresh() {
    this.cache.clear();
    await this.rebuildTree();
    this.loadCompiledSources();
  }

  expandTo(filePath) {
    if (!filePath || !this.root()) return;
    const norm = slashPath(filePath);
    const rootNorm = slashPath(this.root());
    let cur = slashPath(U.dirname(norm));
    let guard = 0;
    while (cur && cur.indexOf(rootNorm) === 0 && guard++ < 40) {
      this.expanded.add(cur);
      if (cur === rootNorm) break;
      cur = slashPath(U.dirname(cur));
    }
    // SCons 编译源文件可能在工程目录之外，同步展开虚拟分组中所在路径
    if (this._compiledFiles.some(p => p.toLowerCase() === norm.toLowerCase())) {
      this.compiledExpanded.add(COMPILED_ROOT_KEY);
      const key = norm.toLowerCase();
      const expandFor = nodes => {
        for (const node of nodes || []) {
          if (node.type !== 'dir') continue;
          const dirKey = String(node.path || '').toLowerCase();
          if (key === dirKey || key.indexOf(dirKey + '/') === 0) {
            this.compiledExpanded.add(node.path);
            expandFor(node.children);
          }
        }
      };
      expandFor(this._compiledTree);
    }
    this.rebuildTree();
  }

  async toggle(path, scope) {
    const set = scope === 'compiled' ? this.compiledExpanded : this.expanded;
    if (set.has(path)) set.delete(path);
    else set.add(path);
    await this.rebuildTree();
  }

  async rebuildTree() {
    const root = this.root();
    if (!root) { this.visibleNodes.replace([]); return; }
    const out = [];
    const walk = async (dir, depth) => {
      const norm = slashPath(dir);
      const isOpen = this.expanded.has(norm);
      out.push({ path: norm, name: depth === 0 ? U.basename(norm) : U.basename(norm), depth, type: 'dir', isOpen });
      if (!isOpen) return;
      const children = await this.getChildren(norm);
      for (const child of children) {
        const p = slashPath(child.path);
        if (child.type === 'dir') await walk(p, depth + 1);
        else out.push({ path: p, name: child.name, depth: depth + 1, type: 'file', isOpen: false, size: child.size });
      }
    };
    await walk(root, 0);
    this.appendCompiledNodes(out);
    this.visibleNodes.replace(out);
  }

  contextMenuItems(target, type, opts = {}) {
    if (opts.virtualRoot) {
      return [
        { label: '刷新', icon: 'refresh', action: () => this.reloadCompiledSources() },
        { label: '折叠全部', icon: 'collapse', action: () => { this.compiledExpanded.clear(); this.rebuildTree(); } }
      ];
    }
    const isRoot = target === this.root();
    const rttItems = isRoot ? [
      { label: '编译当前 BSP (SCons)', icon: 'build', action: () => this.app.runCommand('build') },
      { label: '清理当前 BSP', icon: 'trash', action: () => this.app.runCommand('clean') },
      { label: '启动 GD32 调试', icon: 'bug', action: () => this.app.runCommand('debugStart') },
      { label: '在 RT-Thread 面板中查看', icon: 'terminal', action: () => this.app.runCommand('showRtt') },
      { type: 'separator' }
    ] : [];
    return [
      ...rttItems,
      { label: '新建文件', icon: 'file', action: () => this.create(target, false) },
      { label: '新建文件夹', icon: 'folder', action: () => this.create(target, true) },
      { type: 'separator' },
      { label: '重命名', icon: 'edit', disabled: isRoot, action: () => this.rename(target) },
      { label: '删除', icon: 'trash', disabled: isRoot, action: () => this.remove(target) },
      { type: 'separator' },
      { label: '在文件资源管理器中显示', icon: 'external', action: () => this.fileModel.reveal(target) },
      { label: '复制路径', icon: 'copy', action: () => U.copyToClipboard(target) }
    ];
  }

  async create(parent, isDir) {
    if (!parent || !this.root()) return;
    const st = await this.fileModel.stat(parent);
    const dir = st.ok && st.isFile ? U.dirname(parent) : parent;
    const name = await this.overlay.promptInput(isDir ? '新建文件夹名称' : '新建文件名称', '', isDir ? 'folder' : 'file');
    if (!name) return;
    const full = dir.replace(/\\/g, '/').replace(/\/+$/, '') + '/' + name.trim();
    const res = await this.fileModel.create(full, isDir);
    if (!res.ok) { this.overlay.toast('创建失败: ' + res.error, 'error'); return; }
    this.expanded.add(dir);
    await this.refresh();
    if (!isDir) this.app.openFile(full);
    this.overlay.toast('已创建 ' + name.trim(), 'info', 1500);
  }

  async rename(target) {
    if (!target || target === this.root()) return;
    const oldName = U.basename(target);
    const name = await this.overlay.promptInput('重命名为', oldName, 'edit');
    if (!name || name.trim() === oldName) return;
    const newPath = U.dirname(target.replace(/\\/g, '/')).replace(/\/+$/, '') + '/' + name.trim();
    const res = await this.fileModel.rename(target, newPath);
    if (!res.ok) { this.overlay.toast('重命名失败: ' + res.error, 'error'); return; }
    this.app.services.editor.onRenamed(target, newPath);
    await this.refresh();
  }

  async remove(target) {
    if (!target || target === this.root()) return;
    const name = U.basename(target);
    if (!window.confirm(window.I18n ? I18n.t('确定要删除 "{name}" 吗？此操作不可撤销。', { name }) : `确定要删除 "${name}" 吗？此操作不可撤销。`)) return;
    const res = await this.fileModel.remove(target);
    if (!res.ok) { this.overlay.toast('删除失败: ' + res.error, 'error'); return; }
    for (const t of this.app.services.editor.tabs().slice()) {
      if (t.path === target || t.path.startsWith(target.replace(/\\/g, '/') + '/')) {
        this.app.services.editor.closeTab(t.path);
      }
    }
    await this.refresh();
    this.overlay.toast('已删除 ' + name, 'info', 1500);
  }

  collapseAll() {
    this.expanded.clear();
    this.compiledExpanded.clear();
    if (this.root()) this.expanded.add(slashPath(this.root()));
    this.rebuildTree();
  }
}

window.ExplorerViewModel = ExplorerViewModel;
