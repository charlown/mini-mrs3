// -*- coding: utf-8 -*-
/*
 * RTTForGigadeviceStudio - 应用入口（薄引导层）
 * 架构：主进程 DDD（domain / application / infrastructure）+ 渲染进程 MVVM（model / viewmodel / view）
 * 内核：minielectron-v34.5.8-win32-x64.exe
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { app } = require('electron');

if (!app || !app.whenReady) {
  console.error('[RTTForGigadeviceStudio] Electron API 未初始化。请检查 ELECTRON_RUN_AS_NODE 环境变量是否已被清除。');
  process.exit(1);
}

const { Container } = require('./src/bootstrap/Container');

/** 配置目录；从旧品牌目录首次迁移，保留已有工作区与编辑器设置（依次回退 GigadeviceStudio → MiniRiverStudio3） */
function resolveUserDir() {
  const base = app.getPath('appData');
  const userDir = path.join(base, 'RTTForGigadeviceStudio');
  const legacyDirs = ['GigadeviceStudio', 'MiniRiverStudio3'].map(n => path.join(base, n));
  try {
    if (!fs.existsSync(userDir)) {
      const legacyDir = legacyDirs.find(d => fs.existsSync(d));
      if (legacyDir) fs.cpSync(legacyDir, userDir, { recursive: true });
    }
  } catch (_) { /* 迁移失败不影响启动，按全新配置运行 */ }
  return userDir;
}

app.whenReady().then(() => {
  const container = new Container({
    root: __dirname,
    app,
    userDir: resolveUserDir()
  });
  container.boot();
});

app.on('window-all-closed', () => app.quit());
