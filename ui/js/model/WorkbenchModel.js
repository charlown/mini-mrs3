/* MVVM Model：工作台配置、状态、启动信息与窗口/对话框 */
'use strict';

class WorkbenchModel {
  constructor(api) { this.api = api; }
  startup() { return this.api.invoke('appStartup'); }
  info() { return this.api.invoke('appInfo'); }
  getConfig() { return this.api.invoke('configGet'); }
  setConfig(patch) { return this.api.invoke('configSet', patch); }
  getState() { return this.api.invoke('stateGet'); }
  setState(patch) { return this.api.invoke('stateSet', patch); }
  openFolderDialog(defaultPath) { return this.api.invoke('dialogOpenFolder', defaultPath ? { defaultPath } : undefined); }
  openFileDialog() { return this.api.invoke('dialogOpenFile'); }
  saveAsDialog(arg) { return this.api.invoke('dialogSaveAs', arg); }
  minimize() { return this.api.invoke('winMinimize'); }
  toggleMaximize() { return this.api.invoke('winToggleMaximize'); }
  close() { return this.api.invoke('winClose'); }
  isMaximized() { return this.api.invoke('winIsMaximized'); }
  onMenuAction(cb) { return this.api.on('onMenuAction', cb); }
}

window.WorkbenchModel = WorkbenchModel;
