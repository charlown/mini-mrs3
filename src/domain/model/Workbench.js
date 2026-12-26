// -*- coding: utf-8 -*-
/* Workbench 聚合根：当前工作区、用户配置与会话状态的一致性边界 */
'use strict';

const { EditorDocument } = require('./ValueObjects');
const { DomainEvent, EVENT_TYPES } = require('../event/DomainEventBus');

const DEFAULT_CONFIG = Object.freeze({
  theme: 'dark',
  // 界面语言：zh-CN 简体中文 / en-US English
  language: 'zh-CN',
  fontSize: 14,
  fontFamily: 'Consolas, "Cascadia Code", "Microsoft YaHei UI", monospace',
  tabSize: 4,
  insertSpaces: true,
  wordWrap: false,
  autoSave: 'off',
  autoSaveDelay: 1000,
  showLineNumbers: true,
  sidebarWidth: 290,
  panelHeight: 230,
  excludePatterns: ['node_modules', '.git', '__pycache__', '.venv', 'dist', 'build', '.DS_Store'],
  // GD32 工作区列表（含 rtt/ 与 debugger/ 的目录）与当前激活工作区
  gd32Workspaces: [],
  gd32ActiveWorkspace: '',
  // clangd 插件（C/C++ 语言服务）
  clangdEnabled: true,
  clangdPath: '',
  clangdArgs: '',
  // 固件下载后端：auto（RISC-V 优先 GDLink_CLI 脚本烧录，其余优先 GD-Link GDB Server）/ gdlink-cli / gdlink / openocd
  downloadBackend: 'auto',
  // 可选：手动指定 GD-Link 芯片型号（留空按 BSP 自动推断）
  gdLinkDevice: ''
});

class Workbench {
  constructor({ config = {}, state = {}, bus = null } = {}) {
    this._bus = bus;
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.state = {
      lastWorkspace: null, openTabs: [], activeTab: null, ...state
    };
    this.workspace = null;
    this.documents = new Map();
    this.activeDocumentPath = null;
  }

  get id() { return 'workbench'; }
  get activeDocument() { return this.documents.get(this.activeDocumentPath) || null; }
  get openDocumentPaths() { return Array.from(this.documents.keys()); }

  openWorkspace(root) {
    const next = root ? String(root).replace(/\\/g, '/').replace(/\/+$/, '') : null;
    if (next === this.workspace) return false;
    const previous = this.workspace;
    this.workspace = next;
    this.state.lastWorkspace = next;
    if (this._bus) this._bus.publish(
      next ? EVENT_TYPES.WORKSPACE_OPENED : EVENT_TYPES.WORKSPACE_CLOSED,
      this.id, { workspace: next, previous }
    );
    return true;
  }

  updateConfig(patch) {
    const changed = {};
    for (const [k, v] of Object.entries(patch || {})) {
      if (this.config[k] !== v) changed[k] = v;
    }
    if (!Object.keys(changed).length) return { ...this.config };
    this.config = { ...this.config, ...changed };
    if (this._bus) this._bus.publish(new DomainEvent(EVENT_TYPES.CONFIG_CHANGED, this.id, { patch: changed, config: this.config }));
    return { ...this.config };
  }

  updateState(patch) {
    this.state = { ...this.state, ...patch };
    if (this._bus) this._bus.publish(new DomainEvent(EVENT_TYPES.STATE_CHANGED, this.id, { state: { ...this.state } }));
    return { ...this.state };
  }

  registerDocument(path, content, mtime) {
    let doc = this.documents.get(path);
    if (doc) doc.updateContent(content);
    else doc = new EditorDocument({ path, content, mtime });
    this.documents.set(path, doc);
    if (this._bus) this._bus.publish(new DomainEvent(EVENT_TYPES.STATE_CHANGED, this.id, { documents: this.openDocumentPaths }));
    return doc;
  }

  setActiveDocument(path) {
    this.activeDocumentPath = path;
    return this.activeDocument;
  }

  syncOpenTabs(paths, activeTab) {
    const list = (paths || []).filter(p => p && !/^untitled:/.test(p));
    this.state.openTabs = list;
    this.state.activeTab = activeTab || null;
    return { ...this.state };
  }

  toDTO() {
    return {
      config: { ...this.config },
      state: { ...this.state },
      workspace: this.workspace
    };
  }
}

module.exports = { Workbench, DEFAULT_CONFIG };
