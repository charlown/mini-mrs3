/* MVVM ViewModel：终端任务 */
'use strict';

class TerminalViewModel extends ViewModel {
  constructor({ terminalModel, app }) {
    super('TerminalViewModel');
    this.terminalModel = terminalModel;
    this.app = app;
    this.command = new Observable('');
    this.lines = new ObservableList([]);
  }

  subscribeEvents() {
    this.track(this.terminalModel.onStart(d => this.lines.add({ text: `\r\n> ${d.command}   [cwd: ${d.cwd}]\r\n`, cls: 'cmd' })));
    this.track(this.terminalModel.onOutput(d => this.lines.add({ text: d.data, cls: d.type === 'stderr' || d.type === 'error' ? 'err' : 'out' })));
    this.track(this.terminalModel.onEnd(d => this.lines.add({ text: `\r\n[进程退出，代码 ${d.code}]\r\n`, cls: 'dim' })));
  }

  async run() {
    const cmd = (this.command() || '').trim();
    if (!cmd) return;
    this.command.set('');
    await this.terminalModel.run(cmd, this.app.workspace());
  }

  kill() { return this.terminalModel.kill(); }
}

window.TerminalViewModel = TerminalViewModel;
