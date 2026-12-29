/* MVVM View：工程资源管理器文件树 */
'use strict';

class ExplorerView {
  constructor(app) {
    this.app = app;
    this.vm = app.services.explorer;
    this.container = document.getElementById('view-explorer-tree');
    this.vm.visibleNodes.subscribe(() => this.render());
    this.vm.root.subscribe(() => this.render());
    this.render();
  }

  render() {
    const root = this.vm.root();
    if (!root) {
      this.container.innerHTML =
        `<div class="empty-hint">` +
        `<div class="empty-title">尚未打开文件夹</div>` +
        `<button class="primary-btn" id="exp-open-folder">${U.icon('folderOpen', 15)} 打开文件夹</button>` +
        `<div class="empty-sub">或 <a href="#" id="exp-open-file">打开文件</a></div>` +
        `</div>`;
      const b = this.container.querySelector('#exp-open-folder');
      if (b) b.onclick = () => this.app.openFolderDialog();
      const f = this.container.querySelector('#exp-open-file');
      if (f) { f.onclick = e => { e.preventDefault(); this.app.openFileDialog(); }; }
      return;
    }
    const frag = document.createDocumentFragment();
    const selected = this.vm.selected();
    for (const node of this.vm.visibleNodes()) {
      const row = document.createElement('div');
      row.className = 'tree-row' + (selected === node.path ? ' selected' : '') + (node.virtualRoot ? ' tree-virtual-root' : '');
      row.style.paddingLeft = (8 + node.depth * 14) + 'px';
      row.dataset.path = node.path;
      const arrow = node.type === 'dir'
        ? U.icon(node.isOpen ? 'chevronDown' : 'chevronRight', 14)
        : '<span class="tree-arrow-space"></span>';
      const icon = node.type === 'dir'
        ? (node.virtualRoot
          ? U.icon('build', 15, 'compiled-root-icon')
          : U.icon(node.isOpen ? 'folderOpen' : 'folder', 15, 'folder-icon'))
        : U.fileBadge(node.name);
      if (node.scope === 'compiled' && node.type === 'file') row.title = node.path;
      row.innerHTML = `<span class="tree-arrow">${arrow}</span><span class="tree-icon">${icon}</span><span class="tree-name">${U.esc(node.name)}</span>`;
      row.addEventListener('click', e => {
        e.stopPropagation();
        this.vm.selected.set(node.path);
        this.container.querySelectorAll('.tree-row.selected').forEach(x => x.classList.remove('selected'));
        row.classList.add('selected');
        if (node.type === 'dir') this.vm.toggle(node.path, node.scope);
        else this.app.openFile(node.path);
      });
      row.addEventListener('contextmenu', e => {
        e.preventDefault(); e.stopPropagation();
        this.vm.selected.set(node.path);
        this.container.querySelectorAll('.tree-row.selected').forEach(x => x.classList.remove('selected'));
        row.classList.add('selected');
        this.app.overlay.showContextMenu(e.clientX, e.clientY, this.vm.contextMenuItems(node.path, node.type, { scope: node.scope, virtualRoot: !!node.virtualRoot }));
      });
      frag.appendChild(row);
    }
    this.container.innerHTML = '';
    this.container.appendChild(frag);
  }
}

window.ExplorerView = ExplorerView;
