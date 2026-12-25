// -*- coding: utf-8 -*-
/* 应用服务：系统终端任务执行与输出流转 */
'use strict';

const fs = require('fs');

class TerminalApplicationService {
  constructor({ container }) {
    this.gateway = container.get('terminalGateway');
    this.userDir = container.userDir;
    this.bus = container.bus;
    this.seq = 0;

    this.gateway.onStart(d => this.bus.publish('terminal.started', null, d));
    this.gateway.onOutput(d => this.bus.publish('terminal.output', null, d));
    this.gateway.onEnd(d => this.bus.publish('terminal.ended', null, d));
  }

  run(arg = {}) {
    const command = String(arg.command || '').trim();
    if (!command) return { ok: false, error: '空命令' };
    const cwd = arg.cwd && fs.existsSync(arg.cwd) ? arg.cwd : this.userDir;
    const id = ++this.seq;
    this.gateway.kill();
    this.gateway.run({ id, command, cwd });
    return { ok: true, id };
  }

  kill() { return this.gateway.kill(); }
}

module.exports = { TerminalApplicationService };
