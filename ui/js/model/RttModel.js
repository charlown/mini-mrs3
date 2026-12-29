/* MVVM Model：GD32 RT-Thread 环境数据访问（唯一调用 rtt:* IPC 的层） */
'use strict';

class RttModel {
  constructor(api) {
    this.api = api;
  }
  environment(root) { return this.api.invoke('rttEnvironment', root ? { root } : {}); }
  pickFolder(defaultPath) { return this.api.invoke('dialogOpenFolder', { defaultPath: defaultPath || '' }); }
  build(opts) { return this.api.invoke('rttBuild', opts); }
  cancel() { return this.api.invoke('rttCancel'); }
  task() { return this.api.invoke('rttTask'); }
  openBsp(opts) { return this.api.invoke('rttOpenBsp', opts); }
  compiledSources(opts) { return this.api.invoke('rttCompiledSources', opts); }
  debugStart(opts) { return this.api.invoke('rttDebugStart', opts); }
  debugAction(action, arg) { return this.api.invoke('rttDebugAction', action, arg); }
  debugStop() { return this.api.invoke('rttDebugStop'); }
  debugSnapshot() { return this.api.invoke('rttDebugSnapshot'); }
  download(opts) { return this.api.invoke('rttDownload', opts); }
  downloadCancel() { return this.api.invoke('rttDownloadCancel'); }
  downloadSnapshot() { return this.api.invoke('rttDownloadSnapshot'); }
  onBuildEvent(cb) { return this.api.on('onRttBuildEvent', cb); }
  onDebugEvent(cb) { return this.api.on('onRttDebugEvent', cb); }
  onDownloadEvent(cb) { return this.api.on('onRttDownloadEvent', cb); }
}

window.RttModel = RttModel;
