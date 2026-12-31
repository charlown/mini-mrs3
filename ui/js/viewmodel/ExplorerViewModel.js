/* MVVM ViewModel：工程资源管理器（文件树状态、展开与文件操作） */
'use strict';

function slashPath(p) { return String(p || '').replace(/\\/g, '/').replace(/\/+$/, ''); }
const SOURCE_EXTS = new Set(['c', 'cc', 'cpp', 'cxx', 'h', 'hpp', 'hh', 'hxx', 'inc', 's', 'asm']);

class ExplorerViewModel extends ViewModel {
  constructor({ fileModel, overlay, app, rttModel }) {
    super('ExplorerViewModel');
    this.fileModel = fileModel;
    this.overlay = overlay;
    this.app = app;
    this.rttModel = rttModel || null;

    this.root = new Observable(null);
    this.projectRoot = new Observable(null);
    this.expanded = new Set();
    this.selected = new Observable(null);
    this.visibleNodes = new ObservableList([]);
    this.cache = new Map();

    // SCons 实际编译的源文件与被 include 的头文件（用于文件名着色）
    this.compiled = new Observable(null);
    this._compiledFiles = [];
    this._compiledHeaders = [];
    this._compiledSet = new Set();
    this._compiledSeq = 0;
    this._compiledBusy = false;
    this._defaultExpanded = false;

    if (this.rttModel && typeof this.rttModel.onBuildEvent === 'function') {
      this.track(this.rttModel.onBuildEvent(ev => {
        if (ev && ev.type === 'done' && ev.result && ev.result.ok) this.reloadCompiledSources();
      }));
    }
  }

  /** 资源管理器显示的目录根：当前 BSP 所属的 RT-Thread 工程根，否则回退到打开的文件夹 */
  treeRoot() { return this.projectRoot() || this.root(); }

  /** 判断文件是否参与当前 BSP 的 SCons 编译（C/C++、头文件、汇编） */
  isCompiledFile(p) {
    if (!this._compiledSet.size) return false;
    if (!SOURCE_EXTS.has(U.extname(p))) return false;
    return this._compiledSet.has(slashPath(p).toLowerCase());
  }

  /** SCons 编译源文件与头文件闭包（供本项目查找覆盖 BSP / 工程外的 SDK 文件） */
  compiledPaths() {
    return this._compiledFiles.concat(this._compiledHeaders);
  }

  async setWorkspace(root) {
    this.root.set(root);
    this.projectRoot.set(null);
    this.expanded.clear();
    this.cache.clear();
    this.selected.set(null);
    this._compiledFiles = [];
    this._compiledHeaders = [];
    this._compiledSet.clear();
    this.compiled.set(null);
    this._compiledSeq++;
    this._defaultExpanded = false;
    if (root) this.expanded.add(slashPath(root));
    await this.rebuildTree();
    if (root) this.loadCompiledSources();
  }

  /** 加载当前 BSP 经 SCons 实际编译的源文件与头文件，并确定工程根 */
  async loadCompiledSources() {
    const root = this.root();
    if (!root || !this.rttModel || typeof this.rttModel.compiledSources !== 'function') return;
    const seq = ++this._compiledSeq;
    let res = null;
    try { res = await this.rttModel.compiledSources({ path: root }); } catch (_) { res = null; }
    if (seq !== this._compiledSeq) return;
    if (!res || !res.ok || !Array.isArray(res.sources) || !res.sources.length) {
      const had = this._compiledSet.size > 0 || this.projectRoot();
      this._compiledFiles = [];
      this._compiledHeaders = [];
      this._compiledSet.clear();
      this.projectRoot.set(null);
      this.compiled.set(null);
      if (had) await this.rebuildTree();
      return;
    }
    const bspPath = slashPath(res.bspPath || root);
    const ws = slashPath(res.workspaceRoot || '');
    const under = (p, base) => p === base || p.indexOf(base + '/') === 0;
    // 从当前 BSP 向上查找 RT-Thread 根目录（同时含 bsp、src 与 components/libcpu），
    // 避免把 workspaceRoot（可能是更上层的工具链/SDK 集合目录）当作工程根。
    let rttRoot = '';
    let cur = bspPath;
    for (let i = 0; i < 12 && cur; i++) {
      const items = await this.getChildren(cur);
      const names = new Set(items.map(item => item.name));
      if (names.has('bsp') && names.has('src') && (names.has('components') || names.has('libcpu'))) {
        rttRoot = cur;
        break;
      }
      const parent = slashPath(U.dirname(cur));
      if (!parent || parent === cur) break;
      cur = parent;
    }
    const projectRoot = rttRoot || (ws && under(bspPath, ws) ? ws : bspPath);
    this._compiledFiles = Array.from(new Set(res.sources.map(slashPath).filter(Boolean)));
    this._compiledHeaders = Array.from(new Set((res.headers || []).map(slashPath).filter(Boolean)));
    this._compiledSet = new Set([...this._compiledFiles, ...this._compiledHeaders].map(p => p.toLowerCase()));
    this.projectRoot.set(projectRoot);
    this.compiled.set({
      count: this._compiledFiles.length,
      headerCount: this._compiledHeaders.length,
      bspPath, projectRoot
    });
    if (!this._defaultExpanded) {
      this._defaultExpanded = true;
      this.expanded.add(projectRoot);
      // 默认展开一级目录（bsp / components / libcpu / src 等）及当前 BSP 路径
      const top = await this.getChildren(projectRoot);
      for (const item of top) {
        if (item.type === 'dir') this.expanded.add(slashPath(item.path));
      }
      let cur = bspPath;
      let guard = 0;
      while (cur && under(cur, projectRoot) && guard++ < 12) {
        this.expanded.add(cur);
        if (cur === projectRoot) break;
        cur = slashPath(U.dirname(cur));
      }
    }
    await this.rebuildTree();
  }

  async reloadCompiledSources() {
    if (this._compiledBusy) return;
    this._compiledBusy = true;
    try { await this.loadCompiledSources(); } finally { this._compiledBusy = false; }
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
    if (!filePath || !this.treeRoot()) return;
    const norm = slashPath(filePath);
    const rootNorm = slashPath(this.treeRoot());
    let cur = slashPath(U.dirname(norm));
    let guard = 0;
    while (cur && cur.indexOf(rootNorm) === 0 && guard++ < 40) {
      this.expanded.add(cur);
      if (cur === rootNorm) break;
      cur = slashPath(U.dirname(cur));
    }
    this.rebuildTree();
  }

  async toggle(path) {
    if (this.expanded.has(path)) this.expanded.delete(path);
    else this.expanded.add(path);
    await this.rebuildTree();
  }

  async rebuildTree() {
    const root = this.treeRoot();
    if (!root) { this.visibleNodes.replace([]); return; }
    const out = [];
    const walk = async (dir, depth, label, chain) => {
      const norm = slashPath(dir);
      const children = await this.getChildren(norm);
      // 单子目录且无文件的路径链压缩显示（如 bsp/gd32/risc-v、libcpu/risc-v/common），
      // 以合并后的标签替代当前目录行，避免多出一行同缩进的父目录
      if (depth > 0 && chain < 6 && children.length === 1 && children[0].type === 'dir') {
        const p = slashPath(children[0].path);
        return walk(p, depth, (label || U.basename(norm)) + '/' + children[0].name, chain + 1);
      }
      const isOpen = depth === 0 || this.expanded.has(norm);
      out.push({ path: norm, name: label || U.basename(norm), depth, type: 'dir', isOpen, compiled: false });
      if (!isOpen) return;
      for (const child of children) {
        const p = slashPath(child.path);
        if (child.type === 'dir') await walk(p, depth + 1, null, 0);
        else out.push({
          path: p, name: child.name, depth: depth + 1, type: 'file',
          isOpen: false, size: child.size, compiled: this.isCompiledFile(p)
        });
      }
    };
    await walk(root, 0, null, 0);
    this.visibleNodes.replace(out);
  }

  contextMenuItems(target, type, opts = {}) {
    const isRoot = target === this.treeRoot();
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
    if (!target || target === this.treeRoot()) return;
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
    if (!target || target === this.treeRoot()) return;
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
    const root = this.treeRoot();
    if (root) this.expanded.add(slashPath(root));
    this.rebuildTree();
  }
}

window.ExplorerViewModel = ExplorerViewModel;
