// -*- coding: utf-8 -*-
/* 基础设施：IPC 薄适配层，仅做 channel 与应用服务 DTO 的映射 */
'use strict';

const { ipcMain } = require('electron');
const { EVENT_TYPES } = require('../../domain/event/DomainEventBus');

class IpcAdapter {
  constructor({ container, shell }) {
    this.c = container;
    this.shell = shell;
    shell.useEventSink((channel, payload) => shell.send(channel, payload));
  }

  bindDomainEvents() {
    const bus = this.c.bus;
    const send = (ch, payload) => this.shell.send(ch, payload);

    bus.subscribe(EVENT_TYPES.SERIAL_DATA, e => send('serial:data', e.payload));
    bus.subscribe(EVENT_TYPES.SERIAL_CLOSED, e => send('serial:data', { type: 'closed', error: e.payload.error }));

    bus.subscribe(EVENT_TYPES.TERMINAL_STARTED, e => send('task:start', e.payload));
    bus.subscribe(EVENT_TYPES.TERMINAL_OUTPUT, e => send('task:output', e.payload));
    bus.subscribe(EVENT_TYPES.TERMINAL_ENDED, e => send('task:end', e.payload));
  }

  register() {
    const wb = this.c.workbenchApp;
    const file = this.c.fileApp;
    const serial = this.c.serialApp;
    const terminal = this.c.terminalApp;
    const rtt = this.c.rttApp;

    const h = (channel, fn) => ipcMain.handle(channel, (ev, arg) => fn(arg));

    // 窗口与对话框
    h('win:minimize', () => wb.winMinimize());
    h('win:toggleMaximize', () => wb.winToggleMaximize());
    h('win:close', () => wb.winClose());
    h('win:isMaximized', () => wb.winIsMaximized());
    h('dialog:openFolder', arg => wb.openFolderDialog(arg && arg.defaultPath));
    h('dialog:openFile', () => wb.openFileDialog());
    h('dialog:saveAs', arg => wb.saveAsDialog(arg));

    // 文件系统
    h('fs:readText', p => file.readText(p));
    h('fs:writeText', arg => file.writeText(arg.path, arg.content));
    h('fs:listDir', p => file.listDir(p));
    h('fs:stat', p => file.stat(p));
    h('fs:create', arg => file.create(arg.path, arg.isDir));
    h('fs:rename', arg => file.rename(arg.oldPath, arg.newPath));
    h('fs:delete', arg => file.remove(arg.path));
    h('fs:reveal', p => file.reveal(p));
    h('fs:allFiles', root => file.allFiles(root));
    h('fs:search', arg => file.search(arg));

    // 配置与状态
    h('config:get', () => wb.getConfig());
    h('config:set', patch => wb.setConfig(patch));
    h('state:get', () => wb.getState());
    h('state:set', patch => wb.setState(patch));
    h('app:startup', () => wb.startup());
    h('app:info', () => wb.appInfo());

    // 终端
    h('task:run', arg => terminal.run(arg));
    h('task:kill', () => terminal.kill());

    // 串口
    h('serial:ports', () => serial.ports());
    h('serial:open', arg => {
      try { return Object.assign({ ok: true }, serial.open(arg || {})); }
      catch (err) { return { ok: false, error: err.message }; }
    });
    h('serial:close', () => serial.close());
    h('serial:send', text => serial.send(text));

    // GD32 RT-Thread 开发环境
    h('rtt:environment', arg => rtt.environment((arg || {}).root));
    h('rtt:build', opts => rtt.build(opts || {}));
    h('rtt:cancel', () => rtt.cancel());
    h('rtt:task', () => rtt.task());
    h('rtt:openBsp', opts => rtt.openBsp(opts || {}));
    h('rtt:compiledSources', opts => rtt.compiledSources(opts || {}));
    h('rtt:debugStart', opts => rtt.debugStart(opts || {}));
    h('rtt:debugAction', arg => rtt.debugAction((arg || {}).action, (arg || {}).arg));
    h('rtt:debugStop', () => rtt.debugStop());
    h('rtt:debugSnapshot', () => rtt.debugSnapshot());
    h('rtt:download', opts => rtt.download(opts || {}));
    h('rtt:downloadCancel', () => rtt.downloadCancel());
    h('rtt:downloadSnapshot', () => rtt.downloadSnapshot());

    // clangd 语言服务（插件）
    const lsp = this.c.lspApp;
    h('lsp:status', () => lsp.status());
    h('lsp:configure', patch => lsp.configure(patch || {}));
    h('lsp:install', opts => lsp.install(opts || {}));
    h('lsp:start', opts => lsp.start(opts || {}));
    h('lsp:restart', opts => lsp.restart(opts || {}));
    h('lsp:stop', () => lsp.stop());
    h('lsp:open', doc => lsp.openDocument(doc || {}));
    h('lsp:change', doc => lsp.changeDocument(doc || {}));
    h('lsp:close', arg => lsp.closeDocument((arg || {}).path));
    h('lsp:save', doc => lsp.saveDocument(doc || {}));
    h('lsp:request', arg => lsp.request((arg || {}).method, (arg || {}).params));
  }
}

module.exports = { IpcAdapter };
