/* MVVM ViewModel：GD32 RT-Thread 命令分发（构建、调试、串口与工程操作） */
'use strict';

class CommandViewModel extends ViewModel {
  constructor({ app, rtt, build, debug, serial }) {
    super('CommandViewModel');
    this.app = app;
    this.rtt = rtt;
    this.build = build;
    this.debug = debug;
    this.serial = serial;
  }

  handleCommand(id) {
    switch (id) {
      case 'openFolder':
      case 'openProject': return this.app.openFolderDialog();
      case 'build': return this.rtt.build('build');
      case 'rebuild': return this.rtt.build('build');
      case 'buildDownload': return this.rtt.buildAndDownload();
      case 'download': return this.rtt.download();
      case 'downloadCancel': return this.rtt.cancelDownload();
      case 'clean': return this.rtt.build('clean');
      case 'cancelTask': return this.rtt.cancel();
      case 'refreshBsp': return this.rtt.refresh();
      case 'debugStart': return this.debug.f5();
      case 'debugPause': return this.debug.pause();
      case 'debugStop': return this.debug.stopDebug();
      case 'debugContinue': return this.debug.debugAction('continue');
      case 'debugOver': return this.debug.debugAction('over');
      case 'debugIn': return this.debug.debugAction('in');
      case 'debugOut': return this.debug.debugAction('out');
      case 'toggleBreakpoint': return this.debug.toggleBreakpoint();
      case 'showDebug': return this.app.showView('debug');
      case 'showRtt': return this.app.showView('rtt');
      case 'showBuildOutput': return this.app.togglePanel('build');
      case 'serialMonitor': return this.app.togglePanel('serial');
      case 'lspGotoDefinition': return this.app.services.lsp.gotoDefinition();
      case 'lspFindReferences': return this.app.services.lsp.findReferences();
      case 'lspFormatDocument': return this.app.services.lsp.formatDocument();
      case 'lspRenameSymbol': return this.app.services.lsp.renameSymbol();
      case 'lspRestart': return this.app.services.lsp.restart();
      case 'lspStop': return this.app.services.lsp.stop();
      case 'lspInstall': return this.app.services.lsp.install();
      case 'revealProject': return this.app.workspace() && this.app.services.file.reveal(this.app.workspace());
      default: return false;
    }
  }
}

window.CommandViewModel = CommandViewModel;
