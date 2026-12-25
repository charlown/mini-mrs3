/* MVVM Model：唯一 Electron IPC 网关，渲染进程其他层不得直接访问 window.api */
'use strict';

class ApiGateway {
  constructor() {
    this._api = window.api;
    if (!this._api) throw new Error('安全桥接层 window.api 未就绪');
  }
  invoke(name, ...args) {
    const fn = this._api[name];
    if (typeof fn !== 'function') throw new Error('未知 IPC 方法: ' + name);
    return fn(...args);
  }
  on(name, cb) {
    const fn = this._api[name];
    if (typeof fn !== 'function') throw new Error('未知 IPC 事件: ' + name);
    return fn(cb);
  }
}

window.ApiGateway = ApiGateway;
