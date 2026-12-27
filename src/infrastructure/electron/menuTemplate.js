// -*- coding: utf-8 -*-
/* 原生菜单模板（GD32 RT-Thread 开发环境）：声明式描述，动作统一发往命令总线 */
'use strict';

const act = (label, cmd, accelerator) => ({ label, accelerator, click: `menu:${cmd}` });
const sep = { type: 'separator' };

function createMenuTemplate() {
  return [
    { label: '文件(&F)', submenu: [
      act('打开 BSP 文件夹...', 'openFolder', 'CmdOrCtrl+O'),
      act('打开文件...', 'openFile', 'CmdOrCtrl+Shift+O'),
      sep,
      act('新建文件', 'newFile', 'CmdOrCtrl+N'),
      act('保存', 'save', 'CmdOrCtrl+S'),
      act('另存为...', 'saveAs', 'CmdOrCtrl+Shift+S'),
      act('全部保存', 'saveAll', 'CmdOrCtrl+K S'),
      sep,
      act('关闭编辑器', 'closeTab', 'CmdOrCtrl+W'),
      act('关闭文件夹', 'closeFolder'),
      sep,
      { label: '退出', accelerator: 'Alt+F4', role: 'quit' }
    ]},
    { label: '编辑(&E)', submenu: [
      act('撤销', 'undo', 'CmdOrCtrl+Z'),
      act('重做', 'redo', 'CmdOrCtrl+Y'),
      sep,
      { label: '剪切', accelerator: 'CmdOrCtrl+X', role: 'cut' },
      { label: '复制', accelerator: 'CmdOrCtrl+C', role: 'copy' },
      { label: '粘贴', accelerator: 'CmdOrCtrl+V', role: 'paste' },
      { label: '全选', accelerator: 'CmdOrCtrl+A', role: 'selectAll' },
      sep,
      act('查找', 'find', 'CmdOrCtrl+F'),
      act('替换', 'replace', 'CmdOrCtrl+H'),
      act('在工程中搜索', 'globalSearch', 'CmdOrCtrl+Shift+F'),
      act('切换行注释', 'toggleComment', 'CmdOrCtrl+/'),
      act('缩进一行', 'indentMore', 'CmdOrCtrl+]'),
      act('减少缩进', 'indentLess', 'CmdOrCtrl+[')
    ]},
    { label: '工程(&P)', submenu: [
      act('打开 BSP 文件夹...', 'openFolder'),
      sep,
      act('编译当前 BSP (SCons)', 'build'),
      act('下载到芯片 (F8)', 'download', 'F8'),
      act('清理当前 BSP', 'clean'),
      act('取消构建任务', 'cancelTask'),
      sep,
      act('定位当前 BSP', 'showRtt'),
      act('重新扫描 BSP 列表', 'refreshBsp'),
      act('在文件资源管理器中打开', 'revealProject')
    ]},
    { label: '构建(&B)', submenu: [
      act('编译当前 BSP (F7)', 'build', 'F7'),
      act('下载到芯片 (F8)', 'download', 'F8'),
      act('清理当前 BSP', 'clean'),
      sep,
      act('显示完整构建输出', 'showBuildOutput')
    ]},
    { label: '调试(&D)', submenu: [
      act('启动 / 继续调试 (F5)', 'debugStart', 'F5'),
      act('暂停调试 (F6)', 'debugPause', 'F6'),
      act('停止调试 (Shift+F5)', 'debugStop', 'Shift+F5'),
      sep,
      act('继续运行', 'debugContinue'),
      act('单步跳过 (Step Over)', 'debugOver', 'F10'),
      act('单步进入 (Step Into)', 'debugIn', 'Shift+F10'),
      act('单步跳出 (Step Out)', 'debugOut', 'Ctrl+F10'),
      sep,
      act('切换断点', 'toggleBreakpoint', 'F9')
    ]},
    { label: '工具(&T)', submenu: [
      act('串口监视器', 'serialMonitor'),
      act('终端', 'toggleTerminal', 'CmdOrCtrl+`'),
      act('命令面板...', 'commandPalette', 'CmdOrCtrl+Shift+P'),
      act('快速打开文件...', 'quickOpen', 'CmdOrCtrl+P')
    ]},
    { label: '视图(&V)', submenu: [
      act('工程资源管理器', 'showExplorer', 'CmdOrCtrl+Shift+E'),
      act('运行与调试视图', 'showDebug', 'CmdOrCtrl+Shift+D'),
      act('GD32 RT-Thread 环境', 'showRtt'),
      act('设置', 'showSettings'),
      sep,
      act('切换侧边栏', 'toggleSidebar', 'CmdOrCtrl+B'),
      act('切换底部面板', 'togglePanel', 'CmdOrCtrl+J'),
      act('切换深色/浅色主题', 'toggleTheme', 'CmdOrCtrl+K CmdOrCtrl+T'),
      sep,
      act('放大', 'zoomIn', 'CmdOrCtrl+='),
      act('缩小', 'zoomOut', 'CmdOrCtrl+-'),
      act('重置缩放', 'zoomReset', 'CmdOrCtrl+0'),
      { label: '全屏', action: 'fullscreen' },
      { label: '开发者工具', accelerator: 'F12', action: 'devtools' }
    ]},
    { label: '帮助(&H)', submenu: [
      act('关于 RTTForGigadeviceStudio', 'about'),
      act('键盘快捷键速查', 'shortcuts')
    ]}
  ];
}

module.exports = { createMenuTemplate };
