/* MVVM ViewModel：工程资源管理器（文件树状态、展开与文件操作） */
'use strict';

class ExplorerViewModel extends ViewModel {
  constructor({ fileModel, overlay, app }) {
    super('ExplorerViewModel');
    this.fileModel = fileModel;
    this.overlay = overlay;
    this.app = app;

    this.root = new Observable(null);
    this.expanded = new Set();
    this.selected = new Observable(null);
    this.visibleNodes = new ObservableList([]);
    this.cache = new Map();
  }

  async setWorkspace(root) {
    this.root.set(root);
    this.expanded.clear();
    this.cache.clear();
    this.selected.set(null);
    if (root) this.expanded.add(root.replace(/\\/g, '/').replace(/\/+$/, ''));
    await this.rebuildTree();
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
  }

  expandTo(filePath) {
    if (!filePath || !this.root()) return;
    const rootNorm = this.root().replace(/\\/g, '/').replace(/\/+$/, '');
    let cur = U.dirname(filePath.replace(/\\/g, '/'));
    let guard = 0;
    while (cur && cur.startsWith(rootNorm) && guard++ < 30) {
      this.expanded.add(cur);
      if (cur === rootNorm) break;
      cur = U.dirname(cur);
    }
    this.rebuildTree();
  }

  async toggle(path) {
    if (this.expanded.has(path)) this.expanded.delete(path);
    else this.expanded.add(path);
    await this.rebuildTree();
  }

  async rebuildTree() {
    const root = this.root();
    if (!root) { this.visibleNodes.replace([]); return; }
    const out = [];
    const walk = async (dir, depth) => {
      const norm = dir.replace(/\\/g, '/').replace(/\/+$/, '');
      const isOpen = this.expanded.has(norm);
      out.push({ path: norm, name: depth === 0 ? U.basename(norm) : U.basename(norm), depth, type: 'dir', isOpen });
      if (!isOpen) return;
      const children = await this.getChildren(norm);
      for (const child of children) {
        const p = child.path.replace(/\\/g, '/');
        if (child.type === 'dir') await walk(p, depth + 1);
        else out.push({ path: p, name: child.name, depth: depth + 1, type: 'file', isOpen: false, size: child.size });
      }
    };
    await walk(root, 0);
    this.visibleNodes.replace(out);
  }

  contextMenuItems(target, type) {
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
    if (this.root()) this.expanded.add(this.root().replace(/\\/g, '/').replace(/\/+$/, ''));
    this.rebuildTree();
  }
}

window.ExplorerViewModel = ExplorerViewModel;
