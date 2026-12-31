/* MVVM ViewModel：应用根视图模型（工作台布局、命令、菜单、配置与状态） */
'use strict';

class AppViewModel extends ViewModel {
  constructor({ workbenchModel, fileModel, overlay }) {
    super('AppViewModel');
    this.workbenchModel = workbenchModel;
    this.fileModel = fileModel;
    this.overlay = overlay;

    this.config = new Observable({});
    this.state = new Observable({});
    this.appInfo = new Observable({});
    this.workspace = new Observable(null);
    this.title = new Observable('RTTForGigadeviceStudio');
    this.activeView = new Observable('explorer');
    this.sidebarVisible = new Observable(true);
    this.panelVisible = new Observable(false);
    // 主界面（GD32 RT-Thread 环境总览）是否占据编辑区
    this.homeVisible = new Observable(true);
    this.sidebarHidden = new Computed(() => !this.sidebarVisible(), [this.sidebarVisible]);
    this.panelHidden = new Computed(() => !this.panelVisible(), [this.panelVisible]);
    this.activePanel = new Observable('build');
    this.sidebarTitle = new Observable('工程资源管理器');
    this.windowMaximized = new Observable(false);
    this.status = new Observable({ cursor: { line: 1, col: 1, sel: 0 }, lines: 0, language: 'Plain Text' });
    this.sidebarWidth = new Computed(() => (this.config().sidebarWidth || 290) + 'px', [this.config]);
    this.panelHeight = new Computed(() => (this.config().panelHeight || 230) + 'px', [this.config]);
    this.themeIcon = new Computed(() => this.config().theme === 'light' ? 'sun' : 'moon', [this.config]);
    this.abThemeIcon = new Computed(() => this.config().theme === 'light' ? 'moon' : 'sun', [this.config]);
    this.themeSvg = new Computed(() => U.icon(this.themeIcon(), 13), [this.themeIcon]);
    this.abThemeSvg = new Computed(() => U.icon(this.abThemeIcon(), 18), [this.abThemeIcon]);
    this.workspaceName = new Computed(() => this.workspace() ? U.basename(this.workspace()) : '打开 BSP 以开始', [this.workspace]);
    this.sbWorkspace = new Computed(() => this.workspace() ? U.basename(this.workspace()) : '未打开工程', [this.workspace]);
    this.tabSizeLabel = new Computed(() => `空格: ${this.config().tabSize || 4}`, [this.config]);
    this.wordWrapLabel = new Computed(() => this.config().wordWrap ? '自动换行: 开' : '自动换行: 关', [this.config]);
    this.cursorLabel = new Computed(() => {
      const c = this.status().cursor || { line: 1, col: 1, sel: 0 };
      return `行 ${c.line}, 列 ${c.col}` + (c.sel ? ` (已选 ${c.sel})` : '');
    }, [this.status]);
    this.linesLabel = new Computed(() => this.status().lines ? `${this.status().lines} 行` : '', [this.status]);
    this.languageLabel = new Computed(() => this.status().language || 'Plain Text', [this.status]);

    this.services = {};
    this.commands = [];
    this.menuDefs = [];
    this.logLines = new ObservableList([]);
  }

  bindServices(services) {
    this.services = services;
    this.registerCommands();
    this.registerMenu();
  }

  async init() {
    const boot = await this.workbenchModel.startup();
    const info = await this.workbenchModel.info();
    this.config.set(boot.config);
    if (window.I18n) window.I18n.setLang((boot.config && boot.config.language) || 'zh-CN');
    this.state.set(boot.state);
    this.startupPaths = boot.startupPaths || [];
    this.appInfo.set({ ...info, version: boot.version, exe: boot.exe });

    this.track(this.workbenchModel.onMenuAction(action => this.runCommand(action)));
  }

  async handleStartupPaths(paths) {
    if (!paths || !paths.length) return;
    let folder = null;
    const files = [];
    for (const p of paths) {
      const st = await this.fileModel.stat(p);
      if (st.ok && st.isDirectory) folder = p;
      else if (st.ok && st.isFile) files.push(p);
    }
    if (folder) await this.setWorkspace(folder);
    for (const f of files) {
      if (!this.workspace()) await this.setWorkspace(U.dirname(f), false);
      await this.services.editor.openFile(f);
    }
    if (!folder && !files.length && paths[0]) this.overlay.toast('无法访问: ' + paths[0], 'warning');
  }

  async setWorkspace(folder, save = true) {
    this.workspace.set(folder);
    await this.services.explorer.setWorkspace(folder);
    if (this.services.rtt) {
      if (folder) await this.services.rtt.attachWorkspace(folder);
      else this.services.rtt.clearWorkspace();
    }
    if (save) this.saveStateSoon();
    this.updateTitle();
  }

  async openFile(path, opts = {}) {
    if (!path) return;
    if (!this.workspace() && !/^untitled:/.test(path)) await this.setWorkspace(U.dirname(path));
    this.services.explorer.expandTo(path);
    await this.services.editor.openFile(path, opts);
    this.updateTitle();
  }

  updateTitle() {
    const tab = this.services.editor && this.services.editor.activeTab();
    const title = tab ? `${tab.dirty ? '● ' : ''}${tab.name} - RTTForGigadeviceStudio` : 'RTTForGigadeviceStudio';
    this.title.set(title);
  }

  updateStatus(status) {
    this.status.set(status || {});
  }

  async setConfig(patch) {
    const next = await this.workbenchModel.setConfig(patch);
    this.config.set(next);
    if (window.I18n && next && next.language) window.I18n.setLang(next.language);
    if (this.services.editor) this.services.editor.refresh();
  }

  saveStateSoon() {
    clearTimeout(this._stateTimer);
    this._stateTimer = setTimeout(() => this.saveStateNow(), 400);
  }

  saveStateNow() {
    const ed = this.services.editor;
    if (!ed) return;
    this.workbenchModel.setState({
      lastWorkspace: this.workspace(),
      openTabs: ed.tabs().filter(t => !t.isUntitled).map(t => t.path),
      activeTab: ed.activeTab() ? ed.activeTab().path : null
    });
  }

  async restoreTabs() {
    const paths = (this.state().openTabs || []).filter(p => p && !/^untitled:/.test(p));
    for (const p of paths) await this.services.editor.openFile(p);
    if (this.state().activeTab) this.services.editor.setActive(this.state().activeTab);
  }

  showView(view) {
    // 'rtt' 为主界面页：占据编辑区，不渲染侧边栏视图
    if (view === 'rtt') {
      this.activeView.set('rtt');
      this.sidebarTitle.set('GD32 RT-Thread 环境');
      this.homeVisible.set(true);
      this.sidebarVisible.set(false);
      return;
    }
    this.activeView.set(view);
    this.sidebarVisible.set(true);
    this.sidebarTitle.set({
      explorer: '工程资源管理器', search: '在项目中查找', debug: '运行与调试', settings: '设置'
    }[view] || '侧边栏');
    if (view === 'debug' && this.services.debug) this.services.debug.renderBreakpoints();
    if (view === 'search' && this.services.searchView) this.services.searchView.focus();
  }

  /** 返回主界面（GD32 RT-Thread 环境总览） */
  showHome() { this.showView('rtt'); }

  toggleSidebar() {
    const next = !this.sidebarVisible();
    if (next && this.activeView() === 'rtt') {
      this.activeView.set('explorer');
      this.sidebarTitle.set('工程资源管理器');
    }
    this.sidebarVisible.set(next);
  }

  /** 展开指定底部面板（幂等：已显示时不收起） */
  openPanel(which) {
    this.activePanel.set(which);
    this.panelVisible.set(true);
  }

  togglePanel(which) {
    if (which) {
      if (this.activePanel() === which && this.panelVisible()) { this.panelVisible.set(false); return; }
      this.activePanel.set(which);
      this.panelVisible.set(true);
    } else {
      this.panelVisible.set(!this.panelVisible());
    }
  }

  async openFolderDialog() {
    const p = await this.workbenchModel.openFolderDialog();
    if (p) {
      await this.setWorkspace(p);
      this.showView('explorer');
      this.overlay.toast('已打开文件夹: ' + U.basename(p), 'info', 1800);
    }
  }

  async openFileDialog() {
    const list = await this.workbenchModel.openFileDialog();
    for (const f of list) await this.openFile(f);
  }

  log(line) {
    const entry = `[${new Date().toLocaleTimeString()}] ${line}`;
    this.logLines.add(entry);
    if (this.services.build) this.services.build.appendLine(`[RTTForGigadeviceStudio] ${line}\n`, 'log-dim');
  }

  registerCommands() {
    const s = this.services;
    const m = id => () => s.cmd.handleCommand(id);
    const ed = () => s.editor;
    this.commands = [
      { id: 'openFolder', label: '打开 BSP 文件夹...', icon: 'folderOpen', key: 'Ctrl+O', action: m('openFolder') },
      { id: 'openFile', label: '打开文件...', icon: 'file', action: () => this.openFileDialog() },
      { id: 'build', label: '编译当前 BSP (SCons)', icon: 'build', key: 'F7', action: m('build') },
      { id: 'buildDownload', label: '编译并下载当前 BSP', icon: 'download', key: 'Ctrl+F8', action: m('buildDownload') },
      { id: 'download', label: '下载到芯片 (GD-Link 烧录)', icon: 'download', key: 'F8', action: m('download') },
      { id: 'downloadCancel', label: '取消固件下载', icon: 'stop', action: m('downloadCancel') },
      { id: 'clean', label: '清理当前 BSP', icon: 'trash', action: m('clean') },
      { id: 'cancelTask', label: '取消构建任务', icon: 'stop', action: m('cancelTask') },
      { id: 'refreshBsp', label: '重新扫描 BSP 列表', icon: 'refresh', action: m('refreshBsp') },
      { id: 'debugStart', label: '启动 / 继续调试 (F5)', icon: 'bug', key: 'F5', action: m('debugStart') },
      { id: 'debugPause', label: '调试：暂停', icon: 'pause', key: 'F6', action: m('debugPause') },
      { id: 'debugStop', label: '停止调试', icon: 'stop', key: 'Shift+F5', action: m('debugStop') },
      { id: 'debugContinue', label: '调试：继续运行', icon: 'play', action: m('debugContinue') },
      { id: 'debugOver', label: '调试：单步跳过', icon: 'stepOver', key: 'F10', action: m('debugOver') },
      { id: 'debugIn', label: '调试：单步进入', icon: 'stepIn', key: 'Shift+F10', action: m('debugIn') },
      { id: 'debugOut', label: '调试：单步跳出', icon: 'stepOut', key: 'Ctrl+F10', action: m('debugOut') },
      { id: 'toggleBreakpoint', label: '切换断点', icon: 'breakpoint', key: 'F9', action: m('toggleBreakpoint') },
      { id: 'serialMonitor', label: '串口监视器', icon: 'serial', action: m('serialMonitor') },
      { id: 'showBuildOutput', label: '显示完整构建输出', icon: 'output', action: m('showBuildOutput') },
      { id: 'showDebug', label: '运行与调试视图', icon: 'bug', key: 'Ctrl+Shift+D', action: m('showDebug') },
      { id: 'showRtt', label: 'GD32 RT-Thread 开发环境', icon: 'terminal', action: m('showRtt') },
      { id: 'revealProject', label: '在文件资源管理器中打开', icon: 'external', action: m('revealProject') },
      { id: 'newFile', label: '新建文件', icon: 'file', key: 'Ctrl+N', action: () => ed().newUntitled() },
      { id: 'save', label: '保存', icon: 'save', key: 'Ctrl+S', action: () => ed().save() },
      { id: 'saveAs', label: '另存为...', icon: 'save', key: 'Ctrl+Shift+S', action: () => ed().saveAs() },
      { id: 'saveAll', label: '全部保存', icon: 'save', key: 'Ctrl+K S', action: () => ed().saveAll() },
      { id: 'closeTab', label: '关闭编辑器', icon: 'close', key: 'Ctrl+W', action: () => ed().activeTab() && ed().closeTab(ed().activeTab().path) },
      { id: 'closeOthers', label: '关闭其他编辑器', icon: 'close', action: () => ed().activeTab() && ed().closeOthers(ed().activeTab().path) },
      { id: 'closeAll', label: '关闭全部编辑器', icon: 'close', action: () => ed().closeAll() },
      { id: 'closeFolder', label: '关闭文件夹', icon: 'folder', action: () => this.setWorkspace(null) },
      { id: 'commandPalette', label: '显示所有命令', icon: 'command', key: 'Ctrl+Shift+P / F1', action: () => this.overlay.openPalette('>') },
      { id: 'quickOpen', label: '快速打开文件', icon: 'search', key: 'Ctrl+P', action: () => this.overlay.openPalette('') },
      { id: 'globalSearch', label: '在项目中查找', icon: 'search', key: 'Ctrl+Shift+F', action: () => this.services.search.searchFromEditor() },
      { id: 'showExplorer', label: '显示资源管理器', icon: 'files', key: 'Ctrl+Shift+E', action: () => this.showView('explorer') },
      { id: 'showSettings', label: '打开设置', icon: 'settings', action: () => this.showView('settings') },
      { id: 'toggleSidebar', label: '切换侧边栏', icon: 'collapse', key: 'Ctrl+B', action: () => this.toggleSidebar() },
      { id: 'togglePanel', label: '切换底部面板', icon: 'terminal', key: 'Ctrl+J', action: () => this.togglePanel() },
      { id: 'toggleTerminal', label: '切换终端', icon: 'terminal', key: 'Ctrl+`', action: () => this.togglePanel('terminal') },
      { id: 'toggleTheme', label: '切换深色/浅色主题', icon: 'sun', key: 'Ctrl+K Ctrl+T', action: () => this.setConfig({ theme: this.config().theme === 'light' ? 'dark' : 'light' }) },
      { id: 'toggleWordWrap', label: '切换自动换行', icon: 'collapse', action: () => this.setConfig({ wordWrap: !this.config().wordWrap }) },
      { id: 'find', label: '在当前文件中查找', icon: 'search', key: 'Ctrl+F', action: () => ed().exec('find') },
      { id: 'replace', label: '在当前文件中替换', icon: 'search', key: 'Ctrl+H', action: () => ed().exec('replace') },
      { id: 'undo', label: '撤销', icon: 'refresh', key: 'Ctrl+Z', action: () => ed().exec('undo') },
      { id: 'redo', label: '重做', icon: 'refresh', key: 'Ctrl+Y', action: () => ed().exec('redo') },
      { id: 'toggleComment', label: '切换行注释', icon: 'edit', key: 'Ctrl+/', action: () => ed().exec('toggleComment') },
      { id: 'indentMore', label: '缩进一行', icon: 'edit', key: 'Ctrl+]', action: () => ed().exec('indentMore') },
      { id: 'indentLess', label: '减少缩进', icon: 'edit', key: 'Ctrl+[', action: () => ed().exec('indentLess') },
      { id: 'zoomIn', label: '放大字体', icon: 'plus', key: 'Ctrl+=', action: () => this.setConfig({ fontSize: Math.min(32, (this.config().fontSize || 14) + 1) }) },
      { id: 'zoomOut', label: '缩小字体', icon: 'minimize', key: 'Ctrl+-', action: () => this.setConfig({ fontSize: Math.max(10, (this.config().fontSize || 14) - 1) }) },
      { id: 'zoomReset', label: '重置字体大小', icon: 'refresh', key: 'Ctrl+0', action: () => this.setConfig({ fontSize: 14 }) },
      // clangd 语言服务（C/C++ 插件）
      { id: 'lspGotoDefinition', label: 'clangd: 转到定义', icon: 'link', key: 'F12', action: () => s.lsp && s.lsp.gotoDefinition() },
      { id: 'lspFindReferences', label: 'clangd: 查找所有引用', icon: 'search', key: 'Shift+F12', action: () => s.lsp && s.lsp.findReferences() },
      { id: 'lspFormatDocument', label: 'clangd: 格式化文档', icon: 'edit', key: 'Shift+Alt+F', action: () => s.lsp && s.lsp.formatDocument() },
      { id: 'lspRenameSymbol', label: 'clangd: 重命名符号', icon: 'edit', key: 'F2', action: () => s.lsp && s.lsp.renameSymbol() },
      { id: 'lspRestart', label: 'clangd: 重启语言服务', icon: 'refresh', action: () => s.lsp && s.lsp.restart() },
      { id: 'lspStop', label: 'clangd: 停止语言服务', icon: 'stop', action: () => s.lsp && s.lsp.stop() },
      { id: 'lspInstall', label: 'clangd: 安装 / 更新插件', icon: 'download', action: () => s.lsp && s.lsp.install() },
      { id: 'showProblems', label: '显示问题面板', icon: 'warning', key: 'Ctrl+Shift+M', action: () => s.app.openPanel('problems') },
      { id: 'about', label: '关于 RTTForGigadeviceStudio', icon: 'info', action: () => this.showAbout() },
      { id: 'toggleLanguage', label: '切换界面语言 (中文 / English)', icon: 'settings', action: () => this.setConfig({ language: this.config().language === 'en-US' ? 'zh-CN' : 'en-US' }) },
      { id: 'shortcuts', label: '键盘快捷键速查', icon: 'keyboard', action: () => this.showShortcuts() }
    ];
  }

  registerMenu() {
    this.menuDefs = [
      { label: '文件', items: [
        { label: '打开 BSP 文件夹...', cmd: 'openFolder', key: 'Ctrl+O' },
        { label: '打开文件...', cmd: 'openFile' }, { type: 'separator' },
        { label: '新建文件', cmd: 'newFile', key: 'Ctrl+N' },
        { label: '保存', cmd: 'save', key: 'Ctrl+S' },
        { label: '另存为...', cmd: 'saveAs', key: 'Ctrl+Shift+S' },
        { label: '全部保存', cmd: 'saveAll', key: 'Ctrl+K S' }, { type: 'separator' },
        { label: '关闭编辑器', cmd: 'closeTab', key: 'Ctrl+W' },
        { label: '关闭工程', cmd: 'closeFolder' }
      ]},
      { label: '编辑', items: [
        { label: '撤销', cmd: 'undo', key: 'Ctrl+Z' },
        { label: '重做', cmd: 'redo', key: 'Ctrl+Y' }, { type: 'separator' },
        { label: '查找', cmd: 'find', key: 'Ctrl+F' },
        { label: '替换', cmd: 'replace', key: 'Ctrl+H' },
        { label: '在项目中查找', cmd: 'globalSearch', key: 'Ctrl+Shift+F' },
        { label: '切换行注释', cmd: 'toggleComment', key: 'Ctrl+/' }
      ]},
      { label: '工程', items: [
        { label: '打开 BSP 文件夹...', cmd: 'openFolder' }, { type: 'separator' },
        { label: '编译当前 BSP (SCons)', cmd: 'build' },
        { label: '编译并下载当前 BSP (Ctrl+F8)', cmd: 'buildDownload', key: 'Ctrl+F8' },
        { label: '下载到芯片 (F8)', cmd: 'download', key: 'F8' },
        { label: '清理当前 BSP', cmd: 'clean' },
        { label: '取消构建任务', cmd: 'cancelTask' }, { type: 'separator' },
        { label: '定位当前 BSP', cmd: 'showRtt' },
        { label: '重新扫描 BSP 列表', cmd: 'refreshBsp' },
        { label: '在文件资源管理器中打开', cmd: 'revealProject' }
      ]},
      { label: '构建', items: [
        { label: '编译当前 BSP (F7)', cmd: 'build', key: 'F7' },
        { label: '编译并下载当前 BSP (Ctrl+F8)', cmd: 'buildDownload', key: 'Ctrl+F8' },
        { label: '下载到芯片 (F8)', cmd: 'download', key: 'F8' },
        { label: '取消固件下载', cmd: 'downloadCancel' },
        { label: '清理当前 BSP', cmd: 'clean' }, { type: 'separator' },
        { label: '显示完整构建输出', cmd: 'showBuildOutput' }
      ]},
      { label: '调试', items: [
        { label: '启动 / 继续调试 (F5)', cmd: 'debugStart', key: 'F5' },
        { label: '暂停调试 (F6)', cmd: 'debugPause', key: 'F6' },
        { label: '停止调试 (Shift+F5)', cmd: 'debugStop', key: 'Shift+F5' },
        { label: '继续运行', cmd: 'debugContinue' },
        { label: '单步跳过 (Step Over)', cmd: 'debugOver', key: 'F10' },
        { label: '单步进入 (Step Into)', cmd: 'debugIn', key: 'Shift+F10' },
        { label: '单步跳出 (Step Out)', cmd: 'debugOut', key: 'Ctrl+F10' }, { type: 'separator' },
        { label: '切换断点', cmd: 'toggleBreakpoint', key: 'F9' }
      ]},
      { label: '工具', items: [
        { label: '串口监视器', cmd: 'serialMonitor' },
        { label: '终端', cmd: 'toggleTerminal', key: 'Ctrl+`' },
        { label: '命令面板...', cmd: 'commandPalette', key: 'Ctrl+Shift+P' },
        { label: '快速打开文件...', cmd: 'quickOpen', key: 'Ctrl+P' }, { type: 'separator' },
        { label: 'clangd: 转到定义', cmd: 'lspGotoDefinition', key: 'F12' },
        { label: 'clangd: 查找所有引用', cmd: 'lspFindReferences', key: 'Shift+F12' },
        { label: 'clangd: 格式化文档', cmd: 'lspFormatDocument', key: 'Shift+Alt+F' },
        { label: 'clangd: 重命名符号', cmd: 'lspRenameSymbol', key: 'F2' }, { type: 'separator' },
        { label: 'clangd: 重启语言服务', cmd: 'lspRestart' },
        { label: 'clangd: 停止语言服务', cmd: 'lspStop' },
        { label: 'clangd: 安装 / 更新插件', cmd: 'lspInstall' }
      ]},
      { label: '视图', items: [
        { label: '工程资源管理器', cmd: 'showExplorer', key: 'Ctrl+Shift+E' },
        { label: '运行与调试', cmd: 'showDebug', key: 'Ctrl+Shift+D' },
        { label: 'GD32 RT-Thread 开发环境', cmd: 'showRtt' },
        { label: '设置', cmd: 'showSettings' }, { type: 'separator' },
        { label: '切换侧边栏', cmd: 'toggleSidebar', key: 'Ctrl+B' },
        { label: '切换底部面板', cmd: 'togglePanel', key: 'Ctrl+J' },
        { label: '切换深色/浅色主题', cmd: 'toggleTheme', key: 'Ctrl+K Ctrl+T' },
        { label: '界面语言: 中文 / English', cmd: 'toggleLanguage' }
      ]},
      { label: '帮助', items: [
        { label: '关于 RTTForGigadeviceStudio', cmd: 'about' },
        { label: '键盘快捷键速查', cmd: 'shortcuts' }
      ]}
    ];
  }

  runCommand(id) {
    const cmd = this.commands.find(c => c.id === id);
    if (cmd) return cmd.action();
    if (this.services.cmd) return this.services.cmd.handleCommand(id);
  }

  showAbout() {
    const i = this.appInfo();
    const e = (this.services.rtt && this.services.rtt.env()) || {};
    this.overlay.showInfo('关于 RTTForGigadeviceStudio', `
      <div style="text-align:center;padding:8px 0">
        <div style="font-size:22px;font-weight:600;margin-bottom:6px">RTTForGigadeviceStudio</div>
        <div class="dim">版本 ${i.version} · 基于 Miniblink / MiniElectron 的 GD32 RT-Thread 集成开发环境</div>
        <div class="dim" style="margin-top:10px">Electron ${i.electron} · Node ${i.node} · CodeMirror 6 · DDD + MVVM</div>
        <div class="dim" style="margin-top:6px">RT-Thread: ${U.esc((e.rttRoot || '-') + (e.rttVersion ? ' (v' + e.rttVersion + ')' : ''))}</div>
      </div>`);
  }

  showShortcuts() {
    const rows = [
      ['F7', '编译当前 GD32 BSP (SCons)'],
      ['F8', '下载固件到芯片（OpenOCD 标准 CMSIS-DAP，兼容原厂 GDB Server / CLI）'],
      ['Ctrl + F8', '编译并下载当前 GD32 BSP'],
      ['F5', '启动调试；调试暂停时继续运行'],
      ['F6', '暂停调试（中断正在运行的目标）'],
      ['Shift + F5', '停止调试（结束 OpenOCD / GDB 会话）'],
      ['F9', '在当前行切换断点'],
      ['F10', '单步跳过 (Step Over)'],
      ['Shift + F10', '单步进入 (Step Into)'],
      ['Ctrl + F10', '单步跳出 (Step Out)'],
      ['Ctrl + Shift + D', '显示运行与调试视图（断点 / 调用栈 / 局部变量）'],
      ['Ctrl + Shift + P / F1', '命令面板'],
      ['Ctrl + P', '快速打开文件'],
      ['Ctrl + O', '打开 BSP 文件夹'],
      ['Ctrl + S / Ctrl + Shift + S', '保存 / 另存为'],
      ['Ctrl + F / Ctrl + H', '文件内查找 / 替换'],
      ['Ctrl + Shift + F', '在项目中查找'],
      ['F12 / Ctrl + Click', 'clangd: 转到定义'],
      ['Shift + F12', 'clangd: 查找所有引用'],
      ['Shift + Alt + F', 'clangd: 格式化当前 C/C++ 文档'],
      ['F2', 'clangd: 重命名符号'],
      ['Ctrl + Space', 'clangd: 触发代码补全'],
      ['Ctrl + Shift + M', '显示问题面板'],
      ['Ctrl + B / Ctrl + J / Ctrl + `', '侧边栏 / 底部面板 / 终端'],
      ['Ctrl + = / Ctrl + - / Ctrl + 0', '放大 / 缩小 / 重置字体'],
      ['Alt + Shift + T', '切换深色/浅色主题']
    ];
    this.overlay.showInfo('键盘快捷键', '<table class="shortcut-table">' +
      rows.map(r => `<tr><td><kbd>${r[0]}</kbd></td><td>${r[1]}</td></tr>`).join('') + '</table>');
  }
}

window.AppViewModel = AppViewModel;
