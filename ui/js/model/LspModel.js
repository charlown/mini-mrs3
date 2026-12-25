/* MVVM Model：clangd 语言服务数据访问（唯一调用 lsp:* IPC 的层） */
'use strict';

class LspModel {
  constructor(api) {
    this.api = api;
  }
  status(opts) { return this.api.invoke('lspStatus', opts || {}); }
  configure(patch) { return this.api.invoke('lspConfigure', patch || {}); }
  install(opts) { return this.api.invoke('lspInstall', opts || {}); }
  start(opts) { return this.api.invoke('lspStart', opts || {}); }
  restart(opts) { return this.api.invoke('lspRestart', opts || {}); }
  stop() { return this.api.invoke('lspStop'); }
  open(doc) { return this.api.invoke('lspOpen', doc || {}); }
  change(doc) { return this.api.invoke('lspChange', doc || {}); }
  close(path) { return this.api.invoke('lspClose', { path }); }
  save(doc) { return this.api.invoke('lspSave', doc || {}); }
  request(method, params) { return this.api.invoke('lspRequest', { method, params }); }
  onEvent(cb) { return this.api.on('onLspEvent', cb); }
}

window.LspModel = LspModel;
