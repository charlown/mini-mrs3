// -*- coding: utf-8 -*-
/* 领域仓储接口：由基础设施层实现，领域与应用层仅依赖此契约 */
'use strict';

/**
 * IFileSystemRepository
 *  readText(path): { ok, content, mtime, error? }
 *  writeText(path, content): { ok, mtime, error? }
 *  listDir(dir): { ok, items, error? }
 *  stat(path): { ok, isFile, isDirectory, size, mtime }
 *  create(path, isDir): { ok, error? }
 *  rename(oldPath, newPath): { ok, error? }
 *  remove(path): { ok, error? }
 *  reveal(path): void
 *  allFiles(root, excludes): string[]
 *  search(arg): Promise<{ ok, results, truncated, root?, scanned?, totalFiles?, durationMs?, cancelled?, error? }>
 *    arg: { root, roots?, files?, query, caseSensitive?, regex?, wholeWord?, include?, excludePatterns?, maxResults?, maxFiles? }
 */
const IFileSystemRepository = Symbol('IFileSystemRepository');

/**
 * IConfigurationRepository
 *  loadConfig(): object
 *  saveConfig(config): boolean
 *  loadState(): object
 *  saveState(state): boolean
 */
const IConfigurationRepository = Symbol('IConfigurationRepository');

/**
 * IGd32RttRepository
 *  scan(rttRoot?): Gd32RttEnvironment DTO （RT-Thread 源码、GD32 BSP、工具链与调试器盘点）
 *  resolveOpenocdTarget(bsp, env?): { exe, scripts, config, interface?, commands?, speedKhz?, speedFallbackKhz? } | null
 *  resolveGdLinkGdbServer(env?): { exe, dir, ready } | null
 *  resolveGdLinkCli(env?): { exe, dir, ready } | null
 */
const IGd32RttRepository = Symbol('IGd32RttRepository');

/**
 * ISconsBuildGateway
 *  start(action, bsp, env): { ok, task }
 *  cancel(): { ok, task }
 *  snapshot(): RttBuildTask DTO | null
 */
const ISconsBuildGateway = Symbol('ISconsBuildGateway');

/**
 * IRttDebugGateway
 *  start(bsp, env): { ok, session?, error? }
 *  action(action, arg): { ok, session?, error? }
 *  stop(): { ok, session? }
 */
const IRttDebugGateway = Symbol('IRttDebugGateway');

/**
 * IRttDownloadGateway
 *  start(bsp, env): { ok, task?, error? }
 *  cancel(): { ok, task? }
 *  snapshot(): RttDownloadTask DTO | null
 */
const IRttDownloadGateway = Symbol('IRttDownloadGateway');

/**
 * ILspGateway
 *  locate(opts): { found, exe, path, dir, version, source, tried, pluginsRoot }
 *  install(opts): { ok, dir, exe, version }
 *  start(opts): 会话状态 DTO
 *  stop(): 会话状态 DTO
 *  dispose(): void
 *  status(): { state, message, root, pid, docs, compileDb, progress }
 *  openDocument(doc) / changeDocument(doc) / closeDocument(path) / saveDocument(doc)
 *  request(method, params): Promise<result>
 */
const ILspGateway = Symbol('ILspGateway');

function assertImplements(instance, symbol, methods) {
  for (const name of methods) {
    if (!instance || typeof instance[name] !== 'function') {
      throw new Error(`契约违反: ${String(symbol.description)} 缺少方法 ${name}`);
    }
  }
  return instance;
}

module.exports = {
  IFileSystemRepository, IConfigurationRepository,
  IGd32RttRepository, ISconsBuildGateway, IRttDebugGateway, IRttDownloadGateway, ILspGateway,
  assertImplements
};
