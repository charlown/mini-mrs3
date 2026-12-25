/* MVVM ViewModel：串口监视器 */
'use strict';

class SerialViewModel extends ViewModel {
  constructor({ serialModel, overlay }) {
    super('SerialViewModel');
    this.serialModel = serialModel;
    this.overlay = overlay;

    this.ports = new ObservableList([]);
    this.port = new Observable('');
    this.baudrate = new Observable('115200');
    this.connected = new Observable(false);
    this.hexDisplay = new Observable(false);
    this.draft = new Observable('');
    this.text = new Observable('');
    this.statusText = new Computed(() => this.connected() ? `${this.port()} @ ${this.baudrate()}` : '未连接', [this.connected, this.port, this.baudrate]);
    this.toggleLabel = new Computed(() => this.connected() ? '关闭串口' : '打开串口', [this.connected]);
  }

  subscribeEvents() {
    this.track(this.serialModel.onData(ev => {
      if (ev.type === 'data') this.append(ev.data);
      else if (ev.type === 'closed') {
        this.connected.set(false);
        if (ev.error) this.append(`[串口错误] ${ev.error}\n`);
      }
    }));
  }

  async refreshPorts() {
    const r = await this.serialModel.ports();
    const prev = this.port();
    this.ports.replace(r.ports || []);
    if (prev && (r.ports || []).includes(prev)) this.port.set(prev);
    else if ((r.ports || []).length) this.port.set(r.ports[0]);
    return r.ports || [];
  }

  async toggle() {
    if (this.connected()) {
      await this.serialModel.close();
      this.connected.set(false);
      return;
    }
    const r = await this.serialModel.open({ port: this.port(), baudrate: Number(this.baudrate()) });
    if (r.ok) {
      this.connected.set(true);
      this.append(`[已打开 ${r.port} @ ${r.baudrate}]\n`);
    } else {
      this.overlay.toast('打开串口失败: ' + r.error, 'error');
    }
  }

  append(text) {
    let out = String(text);
    if (this.hexDisplay()) {
      const bytes = new TextEncoder().encode(out);
      out = Array.from(bytes).map(b => b.toString(16).padStart(2, '0') + ' ').join('');
    }
    this.text.set(this.text() + out);
  }

  clear() { this.text.set(''); }

  async send(text = this.draft()) {
    if (!text) return;
    if (!this.connected()) { this.overlay.toast('请先打开串口', 'warning'); return; }
    const r = await this.serialModel.send(text);
    if (r.ok) this.draft.set('');
    else this.overlay.toast(r.error, 'error');
  }
}

window.SerialViewModel = SerialViewModel;
