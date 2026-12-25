// -*- coding: utf-8 -*-
/* 应用服务：clangd 语言服务用例编排（插件状态/安装、编译数据库、会话与文档同步、请求转发） */
'use strict';

const fs = require('fs');
const path = require('path');
const {
  LSP_METHODS, languageIdFor, isLspFile, normalizePath, samePath
} = require('../domain/model/Lsp');

const ALLOWED_CONFIG_KEYS = ['clangdEnabled', 'clangdPath', 'clangdArgs'];

class LspApplicationService {
  constructor({ container }) {
    this.c = container;
    this.gateway = container.get('lspGateway');
    this.compileDb = container.get('clangdCompileDb');
    this.rttRepo = container.get('rttRepo');
  }

  _cfg() {
    const wb = this.c.workbench;
    return {
      enabled: wb.config.clangdEnabled !== false,
      path: String(wb.config.clangdPath || '').trim(),
      args: String(wb.config.clangdArgs || '').trim()
    };
  }

  _workspaceRootHint() {
    const wb = this.c.workbench;
    const active = (wb.config && wb.config.gd32ActiveWorkspace) || '';
    try { return this.rttRepo.normalizeRoots(active || undefined).root; } catch (_) { return active || ''; }
  }

  _plugin(opts = {}) {
    return this.gateway.locate({
      customPath: this._cfg().path,
      workspaceRoot: opts.workspaceRoot || this._workspaceRootHint(),
      force: !!opts.force
    });
  }

  status(opts = {}) {
    const cfg = this._cfg();
    let plugin;
    try { plugin = this._plugin(opts); }
    catch (err) { plugin = { found: false, error: err.message || String(err), tried: [] }; }
    return { enabled: cfg.enabled, plugin, ...this.gateway.status() };
  }

  /** 更新 clangd 相关配置（立即持久化）；关闭插件时停止会话 */
  async configure(patch = {}) {
    const next = {};
    for (const key of ALLOWED_CONFIG_KEYS) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) next[key] = patch[key];
    }
    if (Object.keys(next).length) {
      if ('clangdPath' in next) next.clangdPath = String(next.clangdPath || '').trim();
      this.c.workbenchApp.setConfig(next);
    }
    if (next.clangdEnabled === false) await this.gateway.stop();
    return this.status();
  }

  async install(opts = {}) {
    try {
      const res = await this.gateway.install({ zipPath: opts.zipPath || '' });
      return { ...res, plugin: this._plugin({ force: true }) };
    } catch (err) {
      return { ok: false, error: err.message || String(err) };
    }
  }

  async stop() {
    await this.gateway.stop();
    return this.status();
  }

  /** 启动/重启会话：生成（或复用）BSP 编译数据库，然后拉起 clangd */
  async start(opts = {}) {
    try {
      const cfg = this._cfg();
      if (!cfg.enabled) return { ok: false, error: 'clangd 插件已禁用（可在设置 → 插件中启用）' };
      const plugin = this._plugin({ force: false, workspaceRoot: opts.workspaceRoot });
      if (!plugin.found) {
        return { ok: false, error: '未找到 clangd 可执行文件（请在 设置 → 插件 中安装或指定路径）', plugin };
      }
      let root = normalizePath(path.resolve(opts.root || ''));
      if (!root || !fs.existsSync(root)) throw new Error('工程目录不存在: ' + (root || '(空)'));
      const ensureFile = opts.ensureFile ? normalizePath(path.resolve(opts.ensureFile)) : '';

      // 若传入根目录不是 BSP，尝试从当前文件向上查找含 SConstruct 的 BSP 目录
      let bspRoot = root;
      if (!fs.existsSync(path.join(bspRoot, 'SConstruct')) && ensureFile) {
        let dir = path.dirname(ensureFile);
        for (let i = 0; i < 8; i++) {
          if (fs.existsSync(path.join(dir, 'SConstruct')) && fs.existsSync(path.join(dir, 'rtconfig.py'))) { bspRoot = normalizePath(dir); break; }
          const parent = path.dirname(dir);
          if (parent === dir) break;
          dir = parent;
        }
      }

      let compileInfo = null;
      let dbWarning = '';
      if (fs.existsSync(path.join(bspRoot, 'SConstruct'))) {
        try {
          const hint = opts.workspaceRoot || this._workspaceRootHint() || bspRoot;
          const env = this.rttRepo.scan(hint);
          const bsp = (env.bsps || []).find(b => samePath(b.path, bspRoot));
          if (!bsp) throw new Error(`未在当前 GD32 工作区中找到 BSP: ${bspRoot}`);
          const db = await this.compileDb.ensure({
            bsp, env, scons: this.c.get('sconsGateway'), ensureFile: ensureFile || undefined
          });
          compileInfo = { dir: db.dir, file: db.file, entries: db.entries, generated: db.generated, queryDrivers: db.queryDrivers, error: '' };
        } catch (err) {
          dbWarning = err.message || String(err);
          compileInfo = { dir: '', file: '', entries: 0, generated: false, queryDrivers: '', error: dbWarning };
        }
      }

      const res = await this.gateway.start({
        root, clangdPath: plugin.exe,
        compileCommandsDir: compileInfo && compileInfo.entries ? compileInfo.dir : '',
        queryDrivers: compileInfo && compileInfo.entries ? compileInfo.queryDrivers : '',
        extraArgs: cfg.args,
        compileDb: compileInfo
      });
      return { ...res, plugin };
    } catch (err) {
      return { ok: false, error: err.message || String(err) };
    }
  }

  async restart(opts = {}) {
    await this.gateway.stop();
    return this.start(opts);
  }

  _requireRunning() {
    const st = this.gateway.status();
    if (st.state !== 'running') throw new Error('clangd 语言服务未运行');
  }

  openDocument(doc = {}) {
    try {
      this._requireRunning();
      const p = doc.path;
      if (!isLspFile(p)) return { ok: false, error: '仅 C/C++ 文件启用 clangd' };
      return this.gateway.openDocument({
        path: normalizePath(path.resolve(p)),
        languageId: doc.languageId || languageIdFor(p),
        text: doc.text || '',
        version: Number(doc.version) || 1
      });
    } catch (err) { return { ok: false, error: err.message || String(err) }; }
  }

  changeDocument(doc = {}) {
    try {
      this._requireRunning();
      if (!isLspFile(doc.path)) return { ok: false, error: '仅 C/C++ 文件启用 clangd' };
      return this.gateway.changeDocument({
        path: normalizePath(path.resolve(doc.path)), text: doc.text || '', version: Number(doc.version) || 0
      });
    } catch (err) { return { ok: false, error: err.message || String(err) }; }
  }

  saveDocument(doc = {}) {
    try {
      this._requireRunning();
      return this.gateway.saveDocument({ path: normalizePath(path.resolve(doc.path)) });
    } catch (err) { return { ok: false, error: err.message || String(err) }; }
  }

  closeDocument(filePath) {
    if (!filePath) return { ok: true };
    try { return this.gateway.closeDocument(normalizePath(path.resolve(filePath))); }
    catch (err) { return { ok: false, error: err.message || String(err) }; }
  }

  async request(method, params) {
    if (!LSP_METHODS.includes(method)) return { ok: false, error: '不支持的 LSP 方法: ' + String(method) };
    try {
      this._requireRunning();
      const result = await this.gateway.request(method, params);
      return { ok: true, result };
    } catch (err) {
      return { ok: false, error: err.message || String(err) };
    }
  }
}

module.exports = { LspApplicationService };
