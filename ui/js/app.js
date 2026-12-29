/* RTTForGigadeviceStudio - 渲染进程 MVVM 组合根（GD32 RT-Thread 开发环境） */
'use strict';

class MvvmBootstrap {
  constructor() {
    this.models = {};
    this.viewModels = {};
    this.views = {};
    this.app = null;
  }

  async start() {
    // 1. Model 层（唯一接触 IPC 的层）
    const api = new ApiGateway();
    this.models = {
      api,
      workbench: new WorkbenchModel(api),
      file: new FileModel(api),
      serial: new SerialModel(api),
      terminal: new TerminalModel(api),
      rtt: new RttModel(api),
      lsp: new LspModel(api)
    };

    // 2. ViewModel 层（可观察状态 + 命令，不接触 DOM）
    const overlay = new OverlayViewModel({ fileModel: this.models.file, app: null });
    const app = new AppViewModel({ workbenchModel: this.models.workbench, fileModel: this.models.file, overlay });
    overlay.app = app;

    const editorPort = new EditorPort(app);
    const editor = new EditorViewModel({
      fileModel: this.models.file, workbenchModel: this.models.workbench,
      overlay, app, editorPort
    });
    const explorer = new ExplorerViewModel({ fileModel: this.models.file, overlay, app, rttModel: this.models.rtt });
    const search = new SearchViewModel({
      fileModel: this.models.file, overlay, editor, explorer, app
    });
    const build = new BuildViewModel({ rttModel: this.models.rtt, overlay, app });
    const debug = new DebugViewModel({
      rttModel: this.models.rtt, overlay, app, editor, editorPort
    });
    const serial = new SerialViewModel({ serialModel: this.models.serial, overlay });
    const terminal = new TerminalViewModel({ terminalModel: this.models.terminal, app });
    const rtt = new RttViewModel({ rttModel: this.models.rtt, app });
    const cmd = new CommandViewModel({ app, rtt, build, debug, serial });
    const settings = new SettingsViewModel({ app });
    const lsp = new LspViewModel({
      lspModel: this.models.lsp, app, editor, editorPort,
      overlay, fileModel: this.models.file, workbenchModel: this.models.workbench
    });
    editor.lsp = lsp;
    const problems = new ProblemsViewModel({ app, build, lsp });

    const services = {
      file: this.models.file, editor, explorer, search, build, debug,
      serial, terminal, rtt, cmd, settings, overlay, editorPort,
      lsp, problems, searchView: null
    };
    app.bindServices(services);
    this.app = app;
    this.viewModels = {
      app, overlay, editor, explorer, search, build, debug,
      serial, terminal, rtt, cmd, settings, lsp, problems
    };

    // 3. View 层（DOM 渲染与输入转发，通过 Binder 与 ViewModel 同步）
    this.views = {
      menu: new MenuView(app),
      layout: new LayoutView(app),
      explorer: new ExplorerView(app),
      search: new SearchView(app),
      panel: new PanelView(app),
      debug: new DebugView(app),
      overlay: new OverlayView(app),
      settings: new SettingsView(app),
      rtt: new RttView(app)
    };
    app.views = this.views;
    services.searchView = this.views.search;

    // 4. 启动用例
    await app.init();
    await lsp.init();
    await rtt.init();
    await serial.refreshPorts();
    build.subscribeEvents();
    debug.subscribeEvents();
    terminal.subscribeEvents();
    serial.subscribeEvents();
    app.log(`RTTForGigadeviceStudio ${app.appInfo().version} 已启动 | DDD + MVVM 架构`);
    app.log(`内核: ${app.appInfo().exe}`);
    const info = app.appInfo();
    if (info.toolchainDir) app.log(`工具链目录: ${info.toolchainDir}`);
    if (rtt.env() && rtt.env().rttRoot) {
      app.log(`GD32 RT-Thread: ${rtt.env().rttRoot} (v${rtt.env().rttVersion}, ${rtt.env().bsps.length} BSP)`);
    }

    await app.handleStartupPaths(app.startupPaths);
    const openedFromShell = !!editor.activeTab();
    await app.restoreTabs();
    // 启动后默认停在主界面（GD32 RT-Thread 环境总览）；由系统关联直接打开文件时保留编辑区
    if (!openedFromShell) app.showView('rtt');

    Object.assign(this, this.viewModels);
    this.ready = true;
    window.MVVM = this;
  }
}

const bootstrap = new MvvmBootstrap();
window.addEventListener('DOMContentLoaded', () => {
  bootstrap.start().catch(err => {
    console.error('MVVM_BOOT_FAIL: ' + (err && err.stack || err));
    document.body.insertAdjacentHTML('beforeend',
      `<div style="position:fixed;bottom:30px;left:30px;background:#a33;color:#fff;padding:10px;z-index:9999;max-width:900px;white-space:pre-wrap">初始化失败: ${U.esc(err && err.stack || err)}</div>`);
  });
});
