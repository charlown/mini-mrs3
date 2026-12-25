/* MVVM View：命令面板、右键菜单、模态对话框与 Toast */
'use strict';

class OverlayView {
  constructor(app) {
    this.app = app;
    this.vm = app.overlay;
    this.palette = document.getElementById('palette');
    this.paletteInput = document.getElementById('palette-input');
    this.paletteList = document.getElementById('palette-list');
    this.menu = document.getElementById('context-menu');
    this.modalLayer = document.getElementById('modal-layer');
    this.toastHost = document.getElementById('toast-host');

    this._bindPalette();
    this._bindContextMenu();
    this._bindModal();
    this._bindToasts();
  }

  _bindPalette() {
    this.vm.paletteVisible.subscribe(v => {
      this.palette.hidden = !v;
      if (v) { this.paletteInput.focus(); }
    });
    this.vm.paletteItems.subscribe(() => this._renderPalette());
    this.vm.paletteSelected.subscribe(() => this._renderPalette());
    this.vm.paletteMode.subscribe(mode => {
      document.getElementById('palette-placeholder').textContent =
        mode === 'commands' ? '输入命令名称…' : '输入文件名以快速打开（输入 > 切换命令面板）';
    });
    this.paletteInput.addEventListener('input', () => {
      this.vm.paletteQuery.set(this.paletteInput.value);
      this.vm.updatePalette();
    });
    this.paletteInput.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); this.vm.movePalette(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); this.vm.movePalette(-1); }
      else if (e.key === 'Enter') { e.preventDefault(); this.vm.choosePalette(); }
      else if (e.key === 'Escape') { e.preventDefault(); this.vm.hidePalette(); }
    });
    this.palette.addEventListener('mousedown', e => {
      if (e.target === this.palette) this.vm.hidePalette();
    });
  }

  _renderPalette() {
    const items = this.vm.paletteItems();
    const mode = this.vm.paletteMode();
    const sel = this.vm.paletteSelected();
    this.paletteList.innerHTML = '';
    if (!items.length) { this.paletteList.innerHTML = '<div class="palette-empty">没有匹配项</div>'; return; }
    items.forEach((it, i) => {
      const el = document.createElement('div');
      el.className = 'palette-item' + (i === sel ? ' active' : '');
      el.innerHTML = mode === 'commands'
        ? `<span class="pi-icon">${U.icon(it.icon || 'command', 15)}</span><span class="pi-label">${U.esc(it.label)}</span>` +
          (it.key ? `<span class="pi-key">${U.esc(it.key)}</span>` : '')
        : `<span class="pi-icon">${U.fileBadge(it.label)}</span><span class="pi-label">${U.esc(it.label)}</span>` +
          `<span class="pi-detail">${U.esc(it.detail || '')}</span>`;
      el.onmouseenter = () => this.vm.paletteSelected.set(i);
      el.onclick = () => this.vm.choosePalette(i);
      this.paletteList.appendChild(el);
    });
    const active = this.paletteList.querySelector('.palette-item.active');
    if (active && document.activeElement === this.paletteInput) active.scrollIntoView({ block: 'nearest' });
  }

  _bindContextMenu() {
    this.vm.contextVisible.subscribe(v => { this.menu.hidden = !v; });
    this.vm.contextItems.subscribe(items => {
      this.menu.innerHTML = '';
      for (const it of items || []) {
        if (it.type === 'separator') { this.menu.appendChild(U.el('div', 'ctx-sep')); continue; }
        const el = U.el('div', 'ctx-item' + (it.disabled ? ' disabled' : ''));
        el.innerHTML = (it.icon ? U.icon(it.icon, 14) : '<span class="ctx-icon-space"></span>') +
          `<span>${U.esc(it.label)}</span>` + (it.key ? `<span class="ctx-key">${U.esc(it.key)}</span>` : '');
        if (!it.disabled) el.onclick = () => { this.vm.hideContextMenu(); it.action && it.action(); };
        this.menu.appendChild(el);
      }
      if (this.vm.contextVisible()) {
        const pos = this.vm.contextPos();
        const w = this.menu.offsetWidth, h = this.menu.offsetHeight;
        this.menu.style.left = Math.min(pos.x, window.innerWidth - w - 8) + 'px';
        this.menu.style.top = Math.min(pos.y, window.innerHeight - h - 8) + 'px';
      }
    });
    document.addEventListener('mousedown', e => {
      if (!this.menu.contains(e.target)) this.vm.hideContextMenu();
    });
  }

  _bindModal() {
    this.vm.modal.subscribe(m => {
      if (!m) { this.modalLayer.hidden = true; this.modalLayer.innerHTML = ''; return; }
      this.modalLayer.hidden = false;
      if (m.kind === 'prompt') {
        this.modalLayer.innerHTML = `
          <div class="dialog-box">
            <div class="dialog-title">${U.icon(m.icon || 'edit', 16)} ${U.esc(m.title)}</div>
            <input type="text" class="dialog-input" id="dialog-input" spellcheck="false" value="${U.esc(m.value)}">
            <div class="dialog-actions">
              <button class="btn" id="dialog-cancel">取消</button>
              <button class="btn primary" id="dialog-ok">确定</button>
            </div>
          </div>`;
        const inp = this.modalLayer.querySelector('#dialog-input');
        this.modalLayer.querySelector('#dialog-ok').onclick = () => this.vm.closeModal(inp.value.trim() || null);
        this.modalLayer.querySelector('#dialog-cancel').onclick = () => this.vm.closeModal(null);
        inp.addEventListener('keydown', e => {
          if (e.key === 'Enter') { e.preventDefault(); this.vm.closeModal(inp.value.trim() || null); }
          else if (e.key === 'Escape') { e.preventDefault(); this.vm.closeModal(null); }
        });
        setTimeout(() => { inp.focus(); inp.select(); }, 0);
      } else {
        this.modalLayer.innerHTML = `
          <div class="dialog-box wide">
            <div class="dialog-title">${U.icon('info', 16)} ${U.esc(m.title)}</div>
            <div class="dialog-content">${m.html}</div>
            <div class="dialog-actions"><button class="btn primary" id="dialog-close">关闭</button></div>
          </div>`;
        this.modalLayer.querySelector('#dialog-close').onclick = () => this.vm.closeModal(null);
        if (typeof m.onMount === 'function') {
          try { m.onMount(this.modalLayer); } catch (err) { console.error('modal onMount 失败', err); }
        }
      }
    });
  }

  _bindToasts() {
    const render = () => {
      this.toastHost.innerHTML = '';
      for (const t of this.vm.toasts()) {
        const el = U.el('div', 'toast ' + t.type,
          U.icon(t.type === 'error' ? 'error' : t.type === 'warning' ? 'warning' : 'info', 14) +
          `<span>${U.esc(t.message)}</span>`);
        this.toastHost.appendChild(el);
      }
    };
    this.vm.toasts.subscribe(render);
  }
}

window.OverlayView = OverlayView;
