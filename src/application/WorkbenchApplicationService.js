// -*- coding: utf-8 -*-
/* 应用服务：工作台启动、配置/状态、窗口与对话框用例编排 */
'use strict';

const fs = require('fs');

class WorkbenchApplicationService {
  constructor({ container }) {
    this.container = container;
    this.workbench = container.workbench;
    this.configRepo = container.get('configRepo');
    this.fsRepo = container.get('fsRepo');
    this.dialogGateway = container.get('dialogGateway');
    this.windowGateway = container.get('windowGateway');
    this.bus = container.bus;
    this.startupPaths = [];
  }

  setStartupPaths(argv) {
    this.startupPaths = (argv || []).filter(a =>
      !a.startsWith('--') && a !== '.' && a !== './' && a !== '.\\' && fs.existsSync(a)
    );
    return this.startupPaths;
  }

  startup() {
    const wb = this.workbench;
    let paths = this.startupPaths.slice();
    if (!paths.length && wb.state.lastWorkspace && wb.state.lastWorkspace !== '.' && fs.existsSync(wb.state.lastWorkspace)) {
      paths = [wb.state.lastWorkspace];
    }
    return {
      startupPaths: paths,
      config: { ...wb.config },
      state: { ...wb.state },
      version: this.container.app.getVersion(),
      exe: process.execPath
    };
  }

  appInfo() {
    return {
      version: this.container.app.getVersion(),
      name: this.container.app.getName(),
      platform: process.platform,
      node: process.versions.node,
      electron: process.versions.electron,
      userData: this.container.userDir,
      exe: process.execPath,
      toolchainDir: (this.container.get('toolchainEnv') || {}).toolchainDir || ''
    };
  }

  getConfig() { return { ...this.workbench.config }; }

  setConfig(patch) {
    const config = this.workbench.updateConfig(patch);
    this.configRepo.saveConfig(config);
    this.windowGateway.setTheme(config.theme);
    return config;
  }

  getState() { return { ...this.workbench.state }; }

  setState(patch) {
    const state = this.workbench.updateState(patch);
    this.configRepo.saveState(state);
    return state;
  }

  recordOpenTabs(paths, activeTab) {
    return this.setState(this.workbench.syncOpenTabs(paths, activeTab));
  }

  openWorkspace(root) {
    const changed = this.workbench.openWorkspace(root);
    if (changed) this.setState({ lastWorkspace: this.workbench.workspace });
    return this.workbench.workspace;
  }

  openFolderDialog(defaultPath) {
    return this.dialogGateway.openFolder(defaultPath || this.workbench.state.lastWorkspace);
  }
  openFileDialog() { return this.dialogGateway.openFile(this.workbench.state.lastWorkspace); }
  saveAsDialog(arg) { return this.dialogGateway.saveAs(arg); }

  winMinimize() { return this.windowGateway.minimize(); }
  winToggleMaximize() { return this.windowGateway.toggleMaximize(); }
  winClose() { return this.windowGateway.close(); }
  winIsMaximized() { return this.windowGateway.isMaximized(); }
}

module.exports = { WorkbenchApplicationService };
