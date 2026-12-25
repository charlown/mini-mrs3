/* MVVM Model：串口枚举、连接与收发、终端任务 */
'use strict';

class SerialModel {
  constructor(api) { this.api = api; }
  ports() { return this.api.invoke('serialPorts'); }
  open(arg) { return this.api.invoke('serialOpen', arg); }
  close() { return this.api.invoke('serialClose'); }
  send(text) { return this.api.invoke('serialSend', text); }
  onData(cb) { return this.api.on('onSerialData', cb); }
}

class TerminalModel {
  constructor(api) { this.api = api; }
  run(command, cwd) { return this.api.invoke('taskRun', command, cwd); }
  kill() { return this.api.invoke('taskKill'); }
  onStart(cb) { return this.api.on('onTaskStart', cb); }
  onOutput(cb) { return this.api.on('onTaskOutput', cb); }
  onEnd(cb) { return this.api.on('onTaskEnd', cb); }
}

window.SerialModel = SerialModel;
window.TerminalModel = TerminalModel;
