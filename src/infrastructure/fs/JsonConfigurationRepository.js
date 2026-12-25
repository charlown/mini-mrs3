// -*- coding: utf-8 -*-
/* 基础设施：JSON 配置与会话状态仓储 */
'use strict';

const fs = require('fs');
const path = require('path');
const { IConfigurationRepository, assertImplements } = require('../../domain/repository');
const { DEFAULT_CONFIG } = require('../../domain/model/Workbench');

class JsonConfigurationRepository {
  constructor(userDir) {
    this.configFile = path.join(userDir, 'config.json');
    this.stateFile = path.join(userDir, 'state.json');
    fs.mkdirSync(userDir, { recursive: true });
    assertImplements(this, IConfigurationRepository, ['loadConfig', 'saveConfig', 'loadState', 'saveState']);
  }

  _read(file, fallback) {
    try {
      const obj = JSON.parse(fs.readFileSync(file, 'utf8'));
      return obj && typeof obj === 'object' ? obj : fallback;
    } catch (_) { return fallback; }
  }

  _write(file, obj) {
    try { fs.writeFileSync(file, JSON.stringify(obj, null, 2), 'utf8'); return true; }
    catch (_) { return false; }
  }

  loadConfig() { return { ...DEFAULT_CONFIG, ...this._read(this.configFile, {}) }; }
  saveConfig(config) { return this._write(this.configFile, config); }
  loadState() {
    return {
      lastWorkspace: null, openTabs: [], activeTab: null,
      buildConfig: 'obj', toolchain: 'gcc12', ...this._read(this.stateFile, {})
    };
  }
  saveState(state) { return this._write(this.stateFile, state); }
}

module.exports = { JsonConfigurationRepository };
