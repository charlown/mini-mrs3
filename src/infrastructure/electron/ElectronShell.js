// -*- coding: utf-8 -*-
/* 基础设施：Electron 窗口、原生菜单、对话框与主题适配 */
'use strict';

const path = require('path');
const { app, BrowserWindow, Menu, dialog, nativeTheme, screen } = require('electron');
const { createMenuTemplate } = require('./menuTemplate');

class ElectronShell {
  constructor({ root, app, config }) {
    this.root = root;
    this.app = app;
    this.config = config;
    this.window = null;
    this._onReady = null;
    this._onClosed = null;
    this._send = () => {};
  }

  useEventSink(sink) { this._send = sink; }
  onReady(cb) { this._onReady = cb; }
  onClosed(cb) { this._onClosed = cb; }

  send(channel, payload) {
    if (this.window && !this.window.isDestroyed()) {
      try { this.window.webContents.send(channel, payload); } catch (_) {}
    }
  }

  setTheme(theme) {
    nativeTheme.themeSource = theme === 'light' ? 'light' : 'dark';
    if (this.window && !this.window.isDestroyed()) {
      this.window.setBackgroundColor(theme === 'light' ? '#ffffff' : '#1e1e1e');
    }
  }

  /**
   * 窗口消息层功能键钩子（minielectron 无 before-input-event，globalShortcut 为空实现）。
   *
   * 实测 Miniblink 内核对功能键的三种行为：
   * - F9 能送达页面，页面 preventDefault 即可阻断内核的开发者工具默认行为，无需在此处理，
   *   否则钩子与页面会各派发一次造成断点重复切换；
   * - F10（含 Shift+F10 / Ctrl+F10）在 Windows 下只以 WM_SYSKEYDOWN 到达窗口，不会进入页面，
   *   只能由本钩子拦截并转发为调试命令（单步跳过 / 单步进入 / 单步跳出）；
   * - F11 会被内核直接用于弹出 miniblink_devtools 窗口且无法拦截，步进快捷键因此不使用 F11。
   */
  _bindFunctionKeys(win) {
    if (process.platform !== 'win32' || typeof win.hookWindowMessage !== 'function') return;
    const num = v => {
      if (typeof v === 'number') return v;
      if (v && typeof v.readUInt32LE === 'function') return v.readUInt32LE(0);
      return Number(v) || 0;
    };
    const mods = { shift: false, ctrl: false };
    const isModifier = vk => (vk >= 0x10 && vk <= 0x12) || (vk >= 0xA0 && vk <= 0xA5);
    const setModifier = (vk, down) => {
      if (vk === 0x10 || vk === 0xA0 || vk === 0xA1) mods.shift = down;      // VK_SHIFT / VK_LSHIFT / VK_RSHIFT
      else if (vk === 0x11 || vk === 0xA2 || vk === 0xA3) mods.ctrl = down;  // VK_CONTROL / VK_LCONTROL / VK_RCONTROL
    };
    const onKeyDown = (wParam, lParam) => {
      const vk = num(wParam);
      const lp = num(lParam);
      if (isModifier(vk)) { setModifier(vk, true); return; }
      if (vk !== 0x79) return;                      // 仅处理 VK_F10
      if ((lp & 0x40000000) !== 0) return;          // 忽略按住产生的重复按键
      this.send('menu:action', mods.shift ? 'debugIn' : (mods.ctrl ? 'debugOut' : 'debugOver'));
    };
    const onKeyUp = (wParam) => {
      const vk = num(wParam);
      if (isModifier(vk)) setModifier(vk, false);
    };
    try {
      win.hookWindowMessage(0x0100, onKeyDown); // WM_KEYDOWN
      win.hookWindowMessage(0x0104, onKeyDown); // WM_SYSKEYDOWN（F10 走系统按键）
      win.hookWindowMessage(0x0101, onKeyUp);   // WM_KEYUP
      win.hookWindowMessage(0x0105, onKeyUp);   // WM_SYSKEYUP
      win.on('blur', () => { mods.shift = false; mods.ctrl = false; });
    } catch (_) { /* 内核不支持窗口消息钩子时由渲染层兜底 */ }
  }

  _buildMenu() {
    // Windows 无边框窗口使用自绘菜单，若挂载原生应用菜单会拦截 F10（激活菜单栏）等
    // 调试功能键；因此 Windows 下不挂载原生菜单，功能键与编辑快捷键统一由渲染层处理。
    if (process.platform === 'win32') { Menu.setApplicationMenu(null); return; }
    const materialize = node => {
      const item = { ...node };
      // F5~F10 调试/构建功能键统一由渲染进程 LayoutView 处理，避免原生菜单加速键
      // 抢先消费或与调试快捷键冲突（菜单仍显示加速键文本，点击照常发往命令总线）
      if (item.accelerator && /^(Shift\+|Ctrl\+)?F(?:[5-9]|10)$/.test(item.accelerator)
          && typeof node.click === 'string' && node.click.startsWith('menu:')) {
        item.registerAccelerator = false;
      }
      if (item.click && typeof item.click === 'string') {
        const target = item.click;
        if (target.startsWith('menu:')) item.click = () => this.send('menu:action', target.slice(5));
        else if (target === 'fullscreen') item.click = () => this.window && this.window.setFullScreen(!this.window.isFullScreen());
        else if (target === 'devtools') item.click = () => this.window && this.window.webContents.toggleDevTools();
      }
      if (item.submenu) item.submenu = item.submenu.map(materialize);
      return item;
    };
    Menu.setApplicationMenu(Menu.buildFromTemplate(createMenuTemplate().map(materialize)));
  }

  createWindow() {
    const area = screen.getPrimaryDisplay().workArea;
    const width = Math.min(1480, Math.max(900, Math.floor(area.width * 0.85)));
    const height = Math.min(920, Math.max(600, Math.floor(area.height * 0.90)));
    this.window = new BrowserWindow({
      width, height, minWidth: 900, minHeight: 600,
      frame: false, show: false,
      backgroundColor: this.config.theme === 'light' ? '#ffffff' : '#1e1e1e',
      title: 'RTTForGigadeviceStudio',
      webPreferences: {
        preload: path.join(this.root, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: false,
        devTools: false,
        webSecurity: true
      }
    });
    try { this.window.center(); } catch (_) {}
    this.window.loadFile(path.join(this.root, 'ui', 'index.html'));
    this._bindFunctionKeys(this.window);
    this.window.once('ready-to-show', () => {
      try {
        const wa = screen.getPrimaryDisplay().workArea;
        const b = this.window.getBounds();
        this.window.setPosition(
          Math.max(wa.x, Math.min(b.x, wa.x + wa.width - b.width)),
          Math.max(wa.y, Math.min(b.y, wa.y + wa.height - b.height))
        );
      } catch (_) {}
      this.window.show();
      if (this._onReady) this._onReady();
    });
    this.window.on('closed', () => {
      this.window = null;
      if (this._onClosed) this._onClosed();
    });
    this._buildMenu();
    return this.window;
  }

  executeJavaScript(code) {
    return this.window && this.window.webContents.executeJavaScript(code);
  }

  onConsoleMessage(cb) {
    if (this.window) this.window.webContents.on('console-message', cb);
  }

  minimize() { return this.window && this.window.minimize(); }
  toggleMaximize() {
    if (!this.window) return false;
    if (this.window.isMaximized()) this.window.unmaximize(); else this.window.maximize();
    return this.window.isMaximized();
  }
  close() { return this.window && this.window.close(); }
  isMaximized() { return !!(this.window && this.window.isMaximized()); }

  async openFolder(defaultPath) {
    const r = await dialog.showOpenDialog(this.window, {
      title: '选择工程文件夹', properties: ['openDirectory'],
      defaultPath: defaultPath || app.getPath('documents')
    });
    return r.canceled ? null : r.filePaths[0];
  }

  async openFile(defaultPath) {
    const r = await dialog.showOpenDialog(this.window, {
      title: '打开文件', properties: ['openFile', 'multiSelections'],
      defaultPath: defaultPath || app.getPath('documents')
    });
    return r.canceled ? [] : r.filePaths;
  }

  async saveAs(arg) {
    const r = await dialog.showSaveDialog(this.window, {
      title: '另存为',
      defaultPath: (arg && arg.defaultPath) || path.join(app.getPath('documents'), 'untitled.c'),
      filters: [{ name: '所有文件', extensions: ['*'] }]
    });
    return r.canceled ? null : r.filePath;
  }
}

module.exports = { ElectronShell };
