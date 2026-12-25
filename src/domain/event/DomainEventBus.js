// -*- coding: utf-8 -*-
/* 领域事件总线：解耦领域层与应用/基础设施层，支持按类型与全局订阅 */
'use strict';

class DomainEvent {
  constructor(type, aggregateId, payload = {}) {
    this.type = type;
    this.aggregateId = aggregateId || null;
    this.payload = payload;
    this.occurredAt = Date.now();
  }
}

const EVENT_TYPES = Object.freeze({
  WORKSPACE_OPENED: 'workbench.workspaceOpened',
  WORKSPACE_CLOSED: 'workbench.workspaceClosed',
  CONFIG_CHANGED: 'workbench.configChanged',
  STATE_CHANGED: 'workbench.stateChanged',
  SERIAL_DATA: 'serial.data',
  SERIAL_CLOSED: 'serial.closed',
  TERMINAL_STARTED: 'terminal.started',
  TERMINAL_OUTPUT: 'terminal.output',
  TERMINAL_ENDED: 'terminal.ended'
});

class DomainEventBus {
  constructor() {
    this._handlers = new Map();
  }

  subscribe(type, handler) {
    if (!this._handlers.has(type)) this._handlers.set(type, new Set());
    this._handlers.get(type).add(handler);
    return () => this.unsubscribe(type, handler);
  }

  unsubscribe(type, handler) {
    const set = this._handlers.get(type);
    if (set) set.delete(handler);
  }

  publish(type, aggregateId, payload) {
    const event = type instanceof DomainEvent ? type : new DomainEvent(type, aggregateId, payload);
    const exact = this._handlers.get(event.type);
    if (exact) for (const handler of Array.from(exact)) this._safeInvoke(handler, event);
    const wildcard = this._handlers.get('*');
    if (wildcard) for (const handler of Array.from(wildcard)) this._safeInvoke(handler, event);
    return event;
  }

  _safeInvoke(handler, event) {
    try { handler(event); }
    catch (err) { console.error('[DomainEventBus] handler failed for ' + event.type + ':', err); }
  }
}

module.exports = { DomainEventBus, DomainEvent, EVENT_TYPES };
