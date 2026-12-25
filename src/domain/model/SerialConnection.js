// -*- coding: utf-8 -*-
/* SerialConnection 实体：串口连接配置与收发状态 */
'use strict';

const { EVENT_TYPES } = require('../event/DomainEventBus');

class SerialConnection {
  constructor({ bus = null } = {}) {
    this._bus = bus;
    this.port = '';
    this.baudrate = 115200;
    this.connected = false;
    this.hexDisplay = false;
    this.lastError = null;
  }

  get id() { return this.connected ? `${this.port}@${this.baudrate}` : 'serial'; }

  open(port, baudrate = 115200) {
    if (!/^COM\d+$/i.test(String(port || '').trim())) {
      throw new Error('无效串口号: ' + port);
    }
    this.port = String(port).trim().toUpperCase();
    this.baudrate = Number(baudrate) || 115200;
    this.connected = true;
    this.lastError = null;
    return { ok: true, port: this.port, baudrate: this.baudrate };
  }

  close(error = null) {
    const previous = this.connected;
    this.connected = false;
    this.lastError = error;
    if (previous && this._bus) {
      this._bus.publish(EVENT_TYPES.SERIAL_CLOSED, this.id, { error });
    }
  }

  appendText(text) {
    if (this._bus) this._bus.publish(EVENT_TYPES.SERIAL_DATA, this.id, { type: 'data', data: String(text) });
  }

  setHexDisplay(enabled) { this.hexDisplay = !!enabled; return this; }
  toDTO() {
    return { port: this.port, baudrate: this.baudrate, connected: this.connected, hexDisplay: this.hexDisplay, lastError: this.lastError };
  }
}

module.exports = { SerialConnection };
