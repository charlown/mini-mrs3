/* MVVM View：工作台布局、声明式绑定、快捷键与拖拽 */
'use strict';

class LayoutView {
  constructor(app) {
    this.app = app;
    this.bindDeclarative();
    this.bindCommands();
    this.bindSidebar();
    this.bindActivitybar();
    this.bindPanelTabs();
    this.bindStatusBar();
    this.bindResizers();
    this.bindShortcuts();
    this.app.sidebarTitle.subscribe(() => this.renderSidebarActions());
    this.renderSidebarActions();
  }

  bindDeclarative() {
    CMTheme.init(this.app.config());
    this.app.config.subscribe(c => CMTheme.setConfig(c));
    this.app.sidebarWidth.subscribe(v => document.documentElement.style.setProperty('--sidebar-width', v));
    this.app.panelHeight.subscribe(v => document.documentElement.style.setProperty('--panel-height', v));
    this.app.title.subscribe(t => { document.title = t; });
    Binder.bind(document.getElementById('app'), this.app);
  }

  bindCommands() {
    document.querySelectorAll('#ide-toolbar [data-cmd],#debug-toolbar [data-cmd]')
      .forEach(b => { b.onclick = () => this.app.runCommand(b.dataset.cmd); });
  }

  bindSidebar() {
    this.app.activeView.subscribe(() => this.renderSidebarViews());
    this.app.sidebarVisible.subscribe(() => this.renderSidebarViews());
    this.app.homeVisible.subscribe(v => {
      if (v && this.app.services.editorPort) this.app.services.editorPort.showWelcome();
      this.syncHomeMode();
      this.renderSidebarViews();
    });
    this.syncHomeMode();
    this.renderSidebarViews();
  }

  /** 主界面显示时隐藏标签栏与面包屑，保证整页布局与设计稿一致 */
  syncHomeMode() {
    document.documentElement.classList.toggle('home-mode', !!this.app.homeVisible());
  }

  renderSidebarViews() {
    const view = this.app.activeView();
    for (const name of ['explorer', 'search', 'debug', 'settings']) {
      const el = document.getElementById('view-' + name);
      if (el) el.hidden = name !== view;
    }
    document.querySelectorAll('#activitybar .activity-btn[data-view]').forEach(b => {
      const v = b.dataset.view;
      const active = v === 'rtt' ? this.app.homeVisible() : (v === view && this.app.sidebarVisible());
      b.classList.toggle('active', active);
    });
    this.renderSidebarActions();
  }

  renderSidebarActions() {
    const view = this.app.activeView();
    const host = document.getElementById('sidebar-actions');
    if (view !== 'explorer') { host.innerHTML = ''; return; }
    host.innerHTML =
      `<button class="sb-btn" data-act="newFile" title="新建文件">${U.icon('file', 15)}</button>` +
      `<button class="sb-btn" data-act="newFolder" title="新建文件夹">${U.icon('folder', 15)}</button>` +
      `<button class="sb-btn" data-act="refresh" title="刷新">${U.icon('refresh', 15)}</button>` +
      `<button class="sb-btn" data-act="collapse" title="折叠全部">${U.icon('collapse', 15)}</button>`;
    const ex = this.app.services.explorer;
    host.querySelectorAll('.sb-btn').forEach(b => {
      b.onclick = () => {
        const a = b.dataset.act;
        if (a === 'newFile') ex.create(ex.root(), false);
        else if (a === 'newFolder') ex.create(ex.root(), true);
        else if (a === 'refresh') ex.refresh();
        else if (a === 'collapse') ex.collapseAll();
      };
    });
  }

  bindActivitybar() {
    document.querySelectorAll('#activitybar .activity-btn').forEach(btn => {
      btn.onclick = () => {
        const view = btn.dataset.view;
        if (view === 'rtt') { this.app.showView('rtt'); return; }
        if (view === 'settings') { this.app.showView('settings'); return; }
        if (this.app.activeView() === view && this.app.sidebarVisible()) {
          this.app.toggleSidebar();
          // 若主界面正显示，侧边栏收起后保持主界面；再点一次回到主界面
          if (this.app.homeVisible()) this.app.showView('rtt');
        } else this.app.showView(view);
      };
    });
  }

  bindPanelTabs() {
    document.querySelectorAll('#panel-tabs .panel-tab').forEach(t => {
      t.onclick = () => this.app.togglePanel(t.dataset.panel);
    });
    document.getElementById('panel-close').onclick = () => this.app.togglePanel();
    this.app.activePanel.subscribe(p => {
      document.querySelectorAll('#panel-tabs .panel-tab').forEach(t => t.classList.toggle('active', t.dataset.panel === p));
    });
  }

  bindStatusBar() {
    document.getElementById('sb-theme').onclick = () => this.app.runCommand('toggleTheme');
    document.getElementById('sb-language').onclick = () => {
      const langs = ['C/C++', 'JavaScript', 'TypeScript', 'Python', 'JSON', 'HTML', 'CSS', 'Markdown', 'XML', 'Java', 'Rust', 'SQL', 'Shell', 'Plain Text'];
      this.app.overlay.showContextMenu(400, window.innerHeight - 140,
        langs.map(l => ({ label: l, action: () => this.app.services.editor.setLanguage(l) })));
    };
    document.getElementById('sb-indent').onclick = () =>
      this.app.setConfig({ tabSize: (this.app.config().tabSize || 4) % 8 + 1 });
    document.getElementById('sb-wrap').onclick = () => this.app.runCommand('toggleWordWrap');
    document.getElementById('sb-encoding').onclick = () => this.app.overlay.toast('文件编码: UTF-8', 'info', 1500);
    const sbBsp = document.getElementById('sb-bsp');
    if (sbBsp) sbBsp.onclick = () => this.app.showView('rtt');
    const sbToolchain = document.getElementById('sb-toolchain');
    if (sbToolchain) sbToolchain.onclick = () => this.app.showView('settings');
    const sbLsp = document.getElementById('sb-clangd');
    if (sbLsp) {
      sbLsp.onclick = () => this.app.showView('settings');
      const lsp = this.app.services.lsp;
      if (lsp) {
        const upd = () => {
          sbLsp.textContent = lsp.statusLabel();
          sbLsp.title = lsp.statusTitle();
          sbLsp.classList.toggle('lsp-error', lsp.serverState() === 'error');
          sbLsp.classList.toggle('lsp-ok', lsp.serverState() === 'running');
        };
        if (lsp.statusLabel.subscribe) lsp.statusLabel.subscribe(upd);
        if (lsp.statusTitle.subscribe) lsp.statusTitle.subscribe(upd);
        upd();
      }
    }
  }

  bindResizers() {
    let tmpSideW = 0, tmpPanelH = 0;
    // 侧边栏
    const side = document.getElementById('sidebar-resizer');
    side.onmousedown = e => {
      e.preventDefault();
      const startX = e.clientX, startW = this.app.config().sidebarWidth || 290;
      const move = ev => {
        tmpSideW = Math.max(180, Math.min(600, startW + ev.clientX - startX));
        document.documentElement.style.setProperty('--sidebar-width', tmpSideW + 'px');
      };
      const up = () => {
        window.removeEventListener('mousemove', move);
        window.removeEventListener('mouseup', up);
        if (tmpSideW) this.app.setConfig({ sidebarWidth: tmpSideW });
      };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
    };
    // 底部面板
    const panel = document.getElementById('panel-resizer');
    panel.onmousedown = e => {
      e.preventDefault();
      const startY = e.clientY, startH = this.app.config().panelHeight || 230;
      const move = ev => {
        tmpPanelH = Math.max(100, Math.min(window.innerHeight - 200, startH + startY - ev.clientY));
        document.documentElement.style.setProperty('--panel-height', tmpPanelH + 'px');
      };
      const up = () => {
        window.removeEventListener('mousemove', move);
        window.removeEventListener('mouseup', up);
        if (tmpPanelH) this.app.setConfig({ panelHeight: tmpPanelH });
      };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
    };
  }

  bindShortcuts() {
    const ctrl = e => e.ctrlKey || e.metaKey;
    // 功能键说明：
    // - F5 启动/继续调试、Shift+F5 停止调试、F6 暂停、F7 编译、F8 下载、F9 切换断点；
    // - F10 单步跳过、Shift+F10 单步进入、Ctrl+F10 单步跳出。
    // Miniblink 内核原生响应 F11（弹出 miniblink_devtools 窗口，页面 preventDefault 无法拦截
    // 且会引发崩溃），因此步进类快捷键不再使用 F11 系列。
    // Windows 下 F10 以 WM_SYSKEYDOWN 送达窗口而不进入页面，由主进程 ElectronShell 的窗口
    // 消息钩子转发为命令；这里保留同样的映射，用于合成键盘事件（E2E）与兜底。
    const isFnKey = key => /^F(5|6|7|8|9|10)$/.test(key);
    document.addEventListener('keydown', e => {
      const ov = this.app.overlay;
      if (isFnKey(e.key) && !e.altKey && !e.metaKey) {
        // 无论焦点在哪、是否有浮层，都先阻止内核默认行为（F9 开发者工具等）
        e.preventDefault();
        if (ov.paletteVisible() || ov.modal() || e.repeat) return;
        const typingInInput = e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA');
        const plain = !e.ctrlKey && !e.shiftKey;
        let cmd = null;
        if (e.key === 'F9') cmd = plain ? 'toggleBreakpoint' : null;
        else if (e.key === 'F10') cmd = e.shiftKey ? 'debugIn' : (e.ctrlKey ? 'debugOut' : 'debugOver');
        else if (e.key === 'F8') cmd = e.ctrlKey ? 'buildDownload' : 'download';
        else if (!e.ctrlKey) {
          if (e.key === 'F5') cmd = e.shiftKey ? 'debugStop' : 'debugStart';
          else if (e.key === 'F6') cmd = 'debugPause';
          else if (e.key === 'F7') cmd = 'build';
        }
        if (e.key === 'F9' && typingInInput) return;
        return cmd ? this.app.runCommand(cmd) : undefined;
      }
      if (ov.paletteVisible() || ov.modal()) return;
      const k = e.key.toLowerCase();
      const typingInInput = e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA');

      // clangd 语言服务快捷键
      if (e.key === 'F12' && !ctrl(e) && !e.altKey) {
        e.preventDefault();
        if (e.repeat) return;
        return this.app.runCommand(e.shiftKey ? 'lspFindReferences' : 'lspGotoDefinition');
      }
      if (e.altKey && e.shiftKey && k === 'f') { e.preventDefault(); return this.app.runCommand('lspFormatDocument'); }
      if (e.key === 'F2' && !ctrl(e) && !e.altKey && !e.shiftKey && !typingInInput) {
        e.preventDefault();
        return this.app.runCommand('lspRenameSymbol');
      }
      if (ctrl(e) && e.shiftKey && k === 'm') { e.preventDefault(); return this.app.openPanel('problems'); }
      if (ctrl(e) && e.key === ' ' && !typingInInput) { e.preventDefault(); return this.app.services.editor.exec('startCompletion'); }

      if (ctrl(e) && e.shiftKey && k === 'd') { e.preventDefault(); return this.app.showView('debug'); }

      if (!ctrl(e) && e.key !== 'F1' && !(e.altKey && k === 'shift')) return;
      if (typingInInput && !ctrl(e)) return;

      if (e.key === 'F1') { e.preventDefault(); return ov.openPalette('>'); }
      if (e.altKey && e.shiftKey && k === 't') { e.preventDefault(); return this.app.runCommand('toggleTheme'); }
      if (ctrl(e) && e.shiftKey && k === 'p') { e.preventDefault(); return ov.openPalette('>'); }
      if (ctrl(e) && e.shiftKey && k === 'f') { e.preventDefault(); return this.app.services.search.searchFromEditor(); }
      if (ctrl(e) && e.shiftKey && k === 'e') { e.preventDefault(); return this.app.showView('explorer'); }
      if (ctrl(e) && !e.shiftKey && k === 'p') { e.preventDefault(); return ov.openPalette(''); }
      if (ctrl(e) && !e.shiftKey && k === 'k') { e.preventDefault(); this._chordK = Date.now(); return; }
      if (this._chordK && Date.now() - this._chordK < 1500) {
        this._chordK = 0;
        if (ctrl(e) && !e.shiftKey && k === 's') { e.preventDefault(); return this.app.services.editor.saveAll(); }
      }
      if (ctrl(e) && k === 's') { e.preventDefault(); return e.shiftKey ? this.app.services.editor.saveAs() : this.app.services.editor.save(); }
      if (ctrl(e) && k === 'o') { e.preventDefault(); return e.shiftKey ? this.app.openFileDialog() : this.app.openFolderDialog(); }
      if (ctrl(e) && k === 'n') { e.preventDefault(); return this.app.services.editor.newUntitled(); }
      if (ctrl(e) && k === 'w') { e.preventDefault(); const t = this.app.services.editor.activeTab(); return t && this.app.services.editor.closeTab(t.path); }
      if (ctrl(e) && k === 'f') { e.preventDefault(); return this.app.services.editor.exec('find'); }
      if (ctrl(e) && k === 'h') { e.preventDefault(); return this.app.services.editor.exec('replace'); }
      if (ctrl(e) && k === '/') { e.preventDefault(); return this.app.services.editor.exec('toggleComment'); }
      if (ctrl(e) && k === ']') { e.preventDefault(); return this.app.services.editor.exec('indentMore'); }
      if (ctrl(e) && k === '[') { e.preventDefault(); return this.app.services.editor.exec('indentLess'); }
      if (ctrl(e) && !e.shiftKey && k === 'b') { e.preventDefault(); return this.app.toggleSidebar(); }
      if (ctrl(e) && !e.shiftKey && k === 'j') { e.preventDefault(); return this.app.togglePanel(); }
      if (ctrl(e) && e.key === '`') { e.preventDefault(); return this.app.togglePanel('terminal'); }
      if (ctrl(e) && e.key === '=') { e.preventDefault(); return this.app.runCommand('zoomIn'); }
      if (ctrl(e) && e.key === '-') { e.preventDefault(); return this.app.runCommand('zoomOut'); }
      if (ctrl(e) && e.key === '0') { e.preventDefault(); return this.app.runCommand('zoomReset'); }
    });
  }
}

window.LayoutView = LayoutView;
