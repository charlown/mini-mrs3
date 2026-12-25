// -*- coding: utf-8 -*-
/* 基础设施：系统 Shell 子进程网关 */
'use strict';

const { spawn } = require('child_process');

class ProcessTerminalGateway {
  constructor() {
    this.active = null;
    this._startHandlers = [];
    this._outputHandlers = [];
    this._endHandlers = [];
  }

  onStart(cb) { this._startHandlers.push(cb); }
  onOutput(cb) { this._outputHandlers.push(cb); }
  onEnd(cb) { this._endHandlers.push(cb); }

  kill() {
    if (!this.active) return false;
    try { this.active.kill(); } catch (_) {}
    this.active = null;
    return true;
  }

  run({ id, command, cwd }) {
    const child = spawn(command, [], { cwd, shell: true, windowsHide: true });
    this.active = child;
    for (const h of this._startHandlers) h({ id, cwd, command });
    const push = (type, data) => {
      for (const h of this._outputHandlers) h({ id, type, data: data.toString('utf8') });
    };
    child.stdout.on('data', d => push('stdout', d));
    child.stderr.on('data', d => push('stderr', d));
    child.on('error', err => {
      push('error', err.message + '\r\n');
      for (const h of this._endHandlers) h({ id, code: -1 });
      if (this.active === child) this.active = null;
    });
    child.on('close', code => {
      for (const h of this._endHandlers) h({ id, code });
      if (this.active === child) this.active = null;
    });
  }
}

module.exports = { ProcessTerminalGateway };
