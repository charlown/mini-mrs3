// -*- coding: utf-8 -*-
/* 应用服务：串口枚举、打开/关闭、数据收发 */
'use strict';

const { EVENT_TYPES } = require('../domain/event/DomainEventBus');

class SerialApplicationService {
  constructor({ container }) {
    this.connection = container.serialConnection;
    this.gateway = container.get('serialGateway');
    this.bus = container.bus;

    this.gateway.onData(data => this.connection.appendText(data));
    this.gateway.onClosed((code, error) => {
      this.connection.close(error || null);
      if (error) this.bus.publish(EVENT_TYPES.SERIAL_DATA, this.connection.id, { type: 'error', error });
    });
  }

  ports() {
    try { return { ok: true, ports: this.gateway.ports() }; }
    catch (err) { return { ok: false, error: err.message }; }
  }

  open(arg = {}) {
    try {
      const opened = this.connection.open(arg.port, arg.baudrate);
      this.gateway.open(opened);
      return opened;
    } catch (err) {
      this.connection.close(err.message);
      throw err;
    }
  }

  close() {
    this.gateway.close();
    this.connection.close();
    return { ok: true };
  }

  send(text) {
    if (!this.connection.connected) return { ok: false, error: '串口未打开' };
    try {
      this.gateway.send(String(text == null ? '' : text) + '\n');
      return { ok: true };
    } catch (err) { return { ok: false, error: err.message }; }
  }
}

module.exports = { SerialApplicationService };
