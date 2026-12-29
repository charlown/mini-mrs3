// -*- coding: utf-8 -*-
/* 安全桥接层：仅向渲染进程暴露白名单 API（GD32 RT-Thread 开发环境） */
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

function call(channel, ...args) {
  return ipcRenderer.invoke(channel, ...args);
}
function on(channel, cb) {
  const listener = (ev, payload) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('api', {
  // 窗口
  winMinimize: () => call('win:minimize'),
  winToggleMaximize: () => call('win:toggleMaximize'),
  winClose: () => call('win:close'),
  winIsMaximized: () => call('win:isMaximized'),

  // 对话框
  dialogOpenFolder: (arg) => call('dialog:openFolder', arg),
  dialogOpenFile: () => call('dialog:openFile'),
  dialogSaveAs: (arg) => call('dialog:saveAs', arg),

  // 文件系统
  fsReadText: (p) => call('fs:readText', p),
  fsWriteText: (p, content) => call('fs:writeText', { path: p, content }),
  fsListDir: (p) => call('fs:listDir', p),
  fsStat: (p) => call('fs:stat', p),
  fsCreate: (p, isDir) => call('fs:create', { path: p, isDir }),
  fsRename: (oldPath, newPath) => call('fs:rename', { oldPath, newPath }),
  fsDelete: (p) => call('fs:delete', { path: p }),
  fsReveal: (p) => call('fs:reveal', p),
  fsAllFiles: (root) => call('fs:allFiles', root),
  fsSearch: (arg) => call('fs:search', arg),

  // 配置与状态
  configGet: () => call('config:get'),
  configSet: (patch) => call('config:set', patch),
  stateGet: () => call('state:get'),
  stateSet: (patch) => call('state:set', patch),
  appInfo: () => call('app:info'),
  appStartup: () => call('app:startup'),

  // 终端任务
  taskRun: (command, cwd) => call('task:run', { command, cwd }),
  taskKill: () => call('task:kill'),

  // 串口
  serialPorts: () => call('serial:ports'),
  serialOpen: (arg) => call('serial:open', arg),
  serialClose: () => call('serial:close'),
  serialSend: (text) => call('serial:send', text),

  // GD32 RT-Thread 开发环境
  rttEnvironment: (arg) => call('rtt:environment', arg),
  rttBuild: (opts) => call('rtt:build', opts),
  rttCancel: () => call('rtt:cancel'),
  rttTask: () => call('rtt:task'),
  rttOpenBsp: (opts) => call('rtt:openBsp', opts),
  rttCompiledSources: (opts) => call('rtt:compiledSources', opts),
  rttDebugStart: (opts) => call('rtt:debugStart', opts),
  rttDebugAction: (action, arg) => call('rtt:debugAction', { action, arg }),
  rttDebugStop: () => call('rtt:debugStop'),
  rttDebugSnapshot: () => call('rtt:debugSnapshot'),
  rttDownload: (opts) => call('rtt:download', opts),
  rttDownloadCancel: () => call('rtt:downloadCancel'),
  rttDownloadSnapshot: () => call('rtt:downloadSnapshot'),

  // clangd 语言服务（C/C++ 插件）
  lspStatus: () => call('lsp:status'),
  lspConfigure: (patch) => call('lsp:configure', patch),
  lspInstall: (opts) => call('lsp:install', opts),
  lspStart: (opts) => call('lsp:start', opts),
  lspRestart: (opts) => call('lsp:restart', opts),
  lspStop: () => call('lsp:stop'),
  lspOpen: (doc) => call('lsp:open', doc),
  lspChange: (doc) => call('lsp:change', doc),
  lspClose: (path) => call('lsp:close', { path }),
  lspSave: (doc) => call('lsp:save', doc),
  lspRequest: (arg) => { const a = arg || {}; return call('lsp:request', { method: a.method, params: a.params }); },

  // 事件订阅
  onMenuAction: (cb) => on('menu:action', cb),
  onStartupPaths: (cb) => on('startup:paths', cb),
  onStartupState: (cb) => on('startup:state', cb),
  onTaskStart: (cb) => on('task:start', cb),
  onTaskOutput: (cb) => on('task:output', cb),
  onTaskEnd: (cb) => on('task:end', cb),
  onSerialData: (cb) => on('serial:data', cb),
  onRttBuildEvent: (cb) => on('rtt:buildEvent', cb),
  onRttDebugEvent: (cb) => on('rtt:debugEvent', cb),
  onRttDownloadEvent: (cb) => on('rtt:downloadEvent', cb),
  onLspEvent: (cb) => on('lsp:event', cb)
});
