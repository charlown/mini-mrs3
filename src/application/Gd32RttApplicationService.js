// -*- coding: utf-8 -*-
/* 应用服务：GD32 RT-Thread 环境盘点、SCons 构建与调试用例 */
'use strict';

const fs = require('fs');
const path = require('path');

class Gd32RttApplicationService {
  constructor({ container }) {
    this.c = container;
    this.repo = container.get('rttRepo');
    this.scons = container.get('sconsGateway');
    this.debug = container.get('rttDebugGateway');
    this.downloader = container.get('rttDownloadGateway');
  }

  /** 盘点指定 GD32 工作区（不传则使用默认/当前工作区） */
  environment(root) {
    const target = root && typeof root === 'object' ? root.root : root;
    return this.repo.scan(target || undefined);
  }

  resolveBsp(bspId, root) {
    const env = this.repo.scan(root || undefined);
    const bsp = env.bsps.find(b => b.id === bspId);
    if (!bsp) throw new Error(`未找到 GD32 BSP: ${bspId}`);
    return { env, bsp };
  }

  task() { return this.scons.snapshot(); }
  cancel() { return this.scons.cancel(); }

  async build(opts = {}) {
    const action = opts.action === 'clean' ? 'clean' : 'build';
    if (this.debug.isActive()) return { ok: false, error: '请先停止调试会话再编译或清理' };
    if (this.downloader.busy) return { ok: false, error: '固件下载进行中，请等待完成或先取消下载' };
    const { env, bsp } = this.resolveBsp(opts.bspId, opts.root);
    return this.scons.start(action, bsp, env);
  }

  async openBsp(opts = {}) {
    const { bsp } = this.resolveBsp(opts.bspId, opts.root);
    return { ok: true, path: bsp.path, bsp };
  }

  /**
   * 收集指定 BSP 经 SCons 构建实际编译的源文件（含 C/C++ 与汇编）及被 include 的头文件，
   * 供工程资源管理器按“是否参与编译”着色。
   * 基于与 clangd 共享的 SCons 干跑编译数据库缓存（编译脚本/工具链变化时自动重建）。
   */
  async compiledSources(opts = {}) {
    const folder = String(opts.path || '').trim();
    if (!folder) return { ok: false, reason: 'empty', sources: [] };
    let target = '';
    try { target = path.resolve(folder); } catch (_) { return { ok: false, reason: 'invalid', sources: [] }; }
    const isBsp = fs.existsSync(path.join(target, 'SConstruct'))
      && fs.existsSync(path.join(target, 'rtconfig.py'));
    if (!isBsp) return { ok: false, reason: 'not-bsp', sources: [] };
    const key = p => path.resolve(String(p || '')).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
    try {
      const env = this.repo.scan(target);
      const bsp = (env.bsps || []).find(b => key(b.path) === key(target));
      if (!bsp) return { ok: false, reason: 'not-bsp', sources: [] };
      const db = await this.c.get('clangdCompileDb').ensure({ bsp, env, scons: this.scons });
      return {
        ok: true, bspId: bsp.id, bspName: bsp.name, bspPath: bsp.path,
        workspaceRoot: env.root || '', generated: !!db.generated,
        sources: Array.isArray(db.sources) ? db.sources : [],
        headers: Array.isArray(db.headers) ? db.headers : []
      };
    } catch (err) {
      return { ok: false, reason: 'error', error: err.message || String(err), sources: [] };
    }
  }

  async debugStart(opts = {}) {
    if (this.scons.busy) return { ok: false, error: '请等待 SCons 构建任务完成后再启动调试' };
    if (this.downloader.busy) return { ok: false, error: '固件下载进行中，请等待完成或先取消下载' };
    const { env, bsp } = this.resolveBsp(opts.bspId, opts.root);
    return this.debug.start(bsp, env);
  }

  async debugAction(action, arg) { return this.debug.action(action, arg); }
  debugStop() { return this.debug.stop(); }
  debugSnapshot() { return this.debug.snapshot(); }

  /** 通过 OpenOCD 将 BSP 的 rtthread.elf 烧录到目标 GD32 Flash 并复位 */
  async download(opts = {}) {
    if (this.scons.busy) return { ok: false, error: '请等待 SCons 构建任务完成后再下载固件' };
    if (this.debug.isActive()) return { ok: false, error: '调试会话进行中，请先停止调试再下载固件' };
    if (this.downloader.busy) return { ok: false, error: '已有下载任务正在进行', task: this.downloader.snapshot() };
    let resolved;
    try { resolved = this.resolveBsp(opts.bspId, opts.root); }
    catch (err) { return { ok: false, error: err.message || String(err) }; }
    return this.downloader.start(resolved.bsp, resolved.env);
  }

  downloadCancel() { return this.downloader.cancel(); }
  downloadSnapshot() { return this.downloader.snapshot(); }
}

module.exports = { Gd32RttApplicationService };
