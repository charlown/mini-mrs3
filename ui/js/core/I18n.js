/* MVVM Core：界面多语言（简体中文 / English）
 * 方案：以中文原文为默认文案，按“文本节点 + title/placeholder 属性”做词典/规则翻译；
 * 通过 MutationObserver 自动覆盖动态渲染与绑定更新；切换语言即可全界面即时切换。 */
'use strict';

(function () {
  const LANGS = [
    { id: 'zh-CN', label: '简体中文' },
    { id: 'en-US', label: 'English' }
  ];

  // 中文原文 -> English
  const DICT = {
    // ---- 通用 / 菜单 / 命令 ----
    '关闭': 'Close',
    '替换': 'Replace',
    '错误': 'Error',
    '可用': 'Available',
    '缺失': 'Missing',
    '主题': 'Theme',
    '设置': 'Settings',
    '保存': 'Save',
    '撤销': 'Undo',
    '重做': 'Redo',
    '文件': 'File',
    '编辑': 'Edit',
    '查找': 'Find',
    '工程': 'Project',
    '构建': 'Build',
    '调试': 'Debug',
    '工具': 'Tools',
    '终端': 'Terminal',
    '视图': 'View',
    '帮助': 'Help',
    '清理': 'Clean',
    '编译': 'Build',
    '就绪': 'Ready',
    '异常': 'Error',
    '删除': 'Delete',
    '链接器': 'Linker',
    '已找到': 'Found',
    '未找到': 'Not found',
    '可用': 'Available',
    '运行中': 'Running',
    '已停止': 'Stopped',
    '侧边栏': 'Sidebar',
    '已暂停': 'Paused',
    '已保存': 'Saved',
    '重命名': 'Rename',
    '已创建': 'Created',
    '已删除': 'Deleted',
    '未连接': 'Disconnected',
    '关闭其他': 'Close Others',
    '关闭全部': 'Close All',
    '复制路径': 'Copy Path',
    '组件齐全': 'Components Ready',
    '下载失败': 'Download Failed',
    '下载后端': 'Download backend',
    '自动（优先 OpenOCD / CMSIS-DAP）': 'Auto (prefer OpenOCD / CMSIS-DAP)',
    'OpenOCD（标准 CMSIS-DAP）': 'OpenOCD (Standard CMSIS-DAP)',
    'GDLink_CLI（原厂脚本烧录）': 'GDLink_CLI (Official Script Flash)',
    'GD-Link GDB Server': 'GD-Link GDB Server',
    'OpenOCD': 'OpenOCD',
    '尚未编译': 'Not Built Yet',
    '下载中…': 'Downloading…',
    '切换替换': 'Toggle Replace',
    '全部替换': 'Replace All',
    '全词匹配': 'Match Whole Word',
    '启动中…': 'Starting…',
    '安装中…': 'Installing…',
    '字体大小': 'Font Size',
    '自动换行': 'Word Wrap',
    '显示行号': 'Show Line Numbers',
    '自动保存': 'Auto Save',
    '停止调试': 'Stop Debugging',
    '切换断点': 'Toggle Breakpoint',
    '新建文件': 'New File',
    '全部保存': 'Save All',
    '打开设置': 'Open Settings',
    '切换终端': 'Toggle Terminal',
    '缩进一行': 'Indent',
    '减少缩进': 'Outdent',
    '放大字体': 'Increase Font Size',
    '缩小字体': 'Decrease Font Size',
    '关闭工程': 'Close Project',
    '继续运行': 'Continue',
    '命令面板': 'Command Palette',
    '清理失败': 'Clean Failed',
    '构建成功': 'Build Succeeded',
    '构建失败': 'Build Failed',
    '未知错误': 'Unknown Error',
    '设置失败': 'Settings Failed',
    '已另存为': 'Saved As',
    '重命名为': 'Renamed to',
    '重启失败': 'Restart Failed',
    '启动失败': 'Start Failed',
    '请求错误': 'Request Error',
    '搜索中…': 'Searching…',
    '关闭串口': 'Close Serial Port',
    '打开串口': 'Open Serial Port',
    '未检测到': 'Not Detected',
    '组件待补全': 'Missing Components',
    '下载已取消': 'Download Cancelled',
    '驱动包缺失': 'Driver Packages Missing',
    '区分大小写': 'Match Case',
    '未打开工程': 'No Project Open',
    '工程中搜索': 'Search in Project',
    '在项目中查找': 'Find in Project',
    '本项目': 'This Project',
    '当前 BSP': 'Current BSP',
    '整个工程目录': 'Project Folder',
    '范围': 'Scope',
    '文件过滤，如 *.c, *.h': 'File filter, e.g. *.c, *.h',
    '输入关键词开始查找': 'Type a keyword to start searching',
    '正在查找…': 'Searching…',
    '未找到匹配结果': 'No matches found',
    '查找失败': 'Search failed',
    '请先打开工程或 BSP': 'Open a project or BSP first',
    '运行与调试': 'Run and Debug',
    '调试：暂停': 'Debug: Paused',
    '串口监视器': 'Serial Monitor',
    '关闭编辑器': 'Close Editor',
    '关闭文件夹': 'Close Folder',
    '切换侧边栏': 'Toggle Sidebar',
    '切换行注释': 'Toggle Line Comment',
    '键盘快捷键': 'Keyboard Shortcuts',
    '调试错误:': 'Debug error:',
    '程序已退出': 'Program Exited',
    '新建文件夹': 'New Folder',
    '未找到定义': 'Definition Not Found',
    '未找到引用': 'References Not Found',
    '驱动包已就绪': 'Driver Packages Ready',
    'Tab 宽度': 'Tab Width',
    '取消固件下载': 'Cancel Firmware Download',
    '取消构建任务': 'Cancel Build Task',
    '另存为...': 'Save As...',
    '显示所有命令': 'Show All Commands',
    '快速打开文件': 'Quick Open File',
    '在文件中搜索': 'Search in Files',
    '切换底部面板': 'Toggle Panel',
    '切换自动换行': 'Toggle Word Wrap',
    '重置字体大小': 'Reset Font Size',
    '显示问题面板': 'Show Problems Panel',
    '在工程中搜索': 'Search in Project',
    '调试启动中…': 'Debug Starting…',
    '调试正在启动': 'Debugging is Starting',
    '无法启动调试': 'Unable to Start Debugging',
    '无法读取文件': 'Cannot Read File',
    '新建文件名称': 'New File Name',
    '未打开工作区': 'No Workspace Open',
    '未绑定工具链': 'No Toolchain Bound',
    '工作区不存在': 'Workspace Not Found',
    '固件下载失败': 'Firmware Download Failed',
    '请先打开串口': 'Open the Serial Port First',
    '输入命令名称…': 'Type a command name…',
    '收起工作区管理': 'Collapse Workspace Manager',
    '正在下载固件…': 'Downloading Firmware…',
    '下载 (F8)': 'Download (F8)',
    '暂停 (F6)': 'Pause (F6)',
    '使用正则表达式': 'Use Regular Expression',
    '工程资源管理器': 'Explorer',
    '自动换行: 开': 'Word Wrap: On',
    '自动换行: 关': 'Word Wrap: Off',
    '打开文件...': 'Open File...',
    '调试：继续运行': 'Debug: Continue',
    '调试：单步跳过': 'Debug: Step Over',
    '调试：单步进入': 'Debug: Step Into',
    '调试：单步跳出': 'Debug: Step Out',
    '运行与调试视图': 'Run and Debug View',
    '关闭其他编辑器': 'Close Other Editors',
    '关闭全部编辑器': 'Close All Editors',
    '显示资源管理器': 'Show Explorer',
    '键盘快捷键速查': 'Keyboard Shortcuts',
    '命令面板...': 'Command Palette...',
    'BSP 已清理': 'BSP Cleaned',
    '调试会话错误:': 'Debug session error:',
    '调试会话已启动': 'Debug Session Started',
    '请先打开源文件': 'Open a Source File First',
    '新建文件夹名称': 'New Folder Name',
    '命令执行失败:': 'Command failed:',
    '未选择 BSP': 'No BSP Selected',
    '正在处理工作区': 'Processing Workspace',
    '调试会话进行中': 'Debug Session in Progress',
    '请先打开文件夹': 'Open a Folder First',
    '搜索开发板或标题': 'Search boards or titles',
    '清理当前 BSP': 'Clean Current BSP',
    '显示完整构建输出': 'Show Full Build Output',
    '在当前文件中查找': 'Find in Current File',
    '在当前文件中替换': 'Replace in Current File',
    '定位当前 BSP': 'Locate Current BSP',
    '在当前行切换断点': 'Toggle Breakpoint on Current Line',
    '保存 / 另存为': 'Save / Save As',
    '缺少工作区根目录': 'Missing Workspace Root',
    '没有打开的编辑器': 'No Open Editor',
    '文档已是规范格式': 'Document is Already Formatted',
    '请输入工作区路径': 'Enter a Workspace Path',
    '在资源管理器中显示': 'Reveal in Explorer',
    '重新扫描当前工作区': 'Rescan Current Workspace',
    '继续运行 (F5)': 'Continue (F5)',
    '切换深色/浅色主题': 'Toggle Light/Dark Theme',
    '暂停调试 (F6)': 'Pause Debugging (F6)',
    '快速打开文件...': 'Quick Open File...',
    '没有活动的调试会话': 'No Active Debug Session',
    '没有需要修改的位置': 'Nothing to Format',
    '至少保留一个工作区': 'Keep at Least One Workspace',
    '输入关键词开始搜索': 'Type a keyword to start searching',
    '下载完成，目标已复位': 'Download Complete, Target Reset',
    '下载完成，Flash 读回校验通过': 'Download Complete, Flash Read-back Verified',
    '单步跳过 (F10)': 'Step Over (F10)',
    '已找到 clangd': 'clangd Found',
    '未找到 clangd': 'clangd Not Found',
    '自动保存延迟(ms)': 'Auto Save Delay (ms)',
    '打开 BSP 以开始': 'Open a BSP to Start',
    '下载到芯片 (F8)': 'Download to Chip (F8)',
    '编译下载': 'Build & Download',
    '编译并下载': 'Build & Download',
    '编译并下载当前 BSP': 'Build & Download Current BSP',
    '编译并下载当前 BSP (Ctrl+F8)': 'Build & Download Current BSP (Ctrl+F8)',
    '编译并下载指定 BSP: ': 'Build & Download selected BSP: ',
    '下载到芯片 (GD-Link 烧录)': 'Download to Chip (GD-Link Flash)',
    '下载固件到芯片（OpenOCD 标准 CMSIS-DAP，兼容原厂 GDB Server / CLI）': 'Download Firmware (OpenOCD Standard CMSIS-DAP, GDB Server / CLI fallback)',
    '打开 BSP 文件夹': 'Open BSP Folder',
    '文件内查找 / 替换': 'Find / Replace in File',
    '启动 GD32 调试': 'Start GD32 Debugging',
    'clangd: 就绪': 'clangd: Ready',
    'clangd: 错误': 'clangd: Error',
    '已有下载任务正在进行': 'A Download is Already in Progress',
    '文件编码: UTF-8': 'File Encoding: UTF-8',
    '正在校验并扫描工作区…': 'Validating and Scanning Workspace…',
    '包含的文件，如 *.c': 'Files to include, e.g. *.c',
    '重新扫描 BSP 列表': 'Rescan BSP List',
    '在文件资源管理器中打开': 'Open in File Explorer',
    '调试正在启动，请稍候…': 'Debugging is starting, please wait…',
    '在文件资源管理器中显示': 'Reveal in File Explorer',
    'clangd: 已禁用': 'clangd: Disabled',
    'clangd: 未安装': 'clangd: Not Installed',
    'clangd: 未启动': 'clangd: Stopped',
    '搜索（Enter 执行）': 'Search (Enter to run)',
    'clangd: 转到定义': 'clangd: Go to Definition',
    'clangd: 启动中…': 'clangd: Starting…',
    '正在重启 clangd…': 'Restarting clangd…',
    'clangd 插件已禁用': 'clangd Plugin Disabled',
    '光标不在可重命名的符号上': 'Cursor is not on a renameable symbol',
    '未找到 GD32 工作区': 'GD32 Workspace Not Found',
    '打开 BSP 文件夹...': 'Open BSP Folder...',
    'clangd: 格式化文档': 'clangd: Format Document',
    'clangd: 重命名符号': 'clangd: Rename Symbol',
    '编译当前 BSP (F7)': 'Build Current BSP (F7)',
    '（诊断/跳转精度可能下降）': ' (diagnostic/navigation accuracy may be reduced)',
    'SCons 构建任务进行中': 'SCons Build Task in Progress',
    '安装 / 更新 clangd': 'Install / Update clangd',
    '启动 / 继续调试 (F5)': 'Start / Continue Debugging (F5)',
    'clangd: 查找所有引用': 'clangd: Find All References',
    'clangd: 重启语言服务': 'clangd: Restart Language Server',
    'clangd: 停止语言服务': 'clangd: Stop Language Server',
    '启动调试；调试暂停时继续运行': 'Start debugging; continue when paused',
    'clangd: 触发代码补全': 'clangd: Trigger Completion',
    '放大 / 缩小 / 重置字体': 'Zoom In / Out / Reset Font',
    '正在安装 clangd 插件': 'Installing clangd Plugin',
    'clangd 语言服务已停止': 'clangd Language Server Stopped',
    'clangd 语言服务已重启': 'clangd Language Server Restarted',
    'clangd 语言服务未运行': 'clangd Language Server is Not Running',
    '请先打开 C/C++ 源文件': 'Open a C/C++ Source File First',
    'RT-Thread 环境就绪': 'RT-Thread Environment Ready',
    '单步跳出 (Ctrl+F10)': 'Step Out (Ctrl+F10)',
    '停止调试 (Shift+F5)': 'Stop Debugging (Shift+F5)',
    '单步跳出 (Step Out)': 'Step Out',
    '暂停调试（中断正在运行的目标）': 'Pause debugging (interrupt running target)',
    '侧边栏 / 底部面板 / 终端': 'Sidebar / Panel / Terminal',
    '已有 SCons 任务正在执行': 'An SCons Task is Already Running',
    '请先选择一个 GD32 BSP': 'Select a GD32 BSP First',
    '已重新扫描当前 GD32 工作区': 'Rescanned Current GD32 Workspace',
    '单步进入 (Shift+F10)': 'Step Into (Shift+F10)',
    '编译当前 BSP (SCons)': 'Build Current BSP (SCons)',
    '单步跳过 (Step Over)': 'Step Over',
    '单步进入 (Step Into)': 'Step Into',
    'GD32 RT-Thread 环境': 'GD32 RT-Thread Environment',
    'clangd: 安装 / 更新插件': 'clangd: Install / Update Plugin',
    '请先启动 GD32 调试 (F5)': 'Start GD32 Debugging First (F5)',
    '在 RT-Thread 面板中查看': 'View in RT-Thread Panel',
    '调试会话进行中，请先停止调试再下载': 'Debug session in progress; stop debugging before downloading',
    '下载到芯片 (OpenOCD 烧录)': 'Download to Chip (OpenOCD Flash)',
    'GD32 RT-Thread 开发环境': 'GD32 RT-Thread Development Environment',
    '仅 C/C++ 文件启用 clangd': 'clangd is enabled for C/C++ files only',
    '固件下载进行中，请等待完成或先取消下载': 'Firmware download in progress; wait or cancel before continuing',
    '关于 RTTForGigadeviceStudio': 'About RTTForGigadeviceStudio',
    '正在生成编译数据库并启动 clangd…': 'Generating compile database and starting clangd…',
    '调试会话进行中，请先停止调试再切换工作区': 'Debug session in progress; stop debugging before switching workspace',
    '编译当前 GD32 BSP (SCons)': 'Build Current GD32 BSP (SCons)',
    '当前没有活动的调试会话，按 F5 启动调试': 'No active debug session. Press F5 to start debugging',
    'clangd: 格式化当前 C/C++ 文档': 'clangd: Format Current C/C++ Document',
    '输入文件名以快速打开（输入 > 切换命令面板）': 'Type a file name to open (type > for commands)',
    '仅 C/C++ 文件支持 clangd 格式化': 'clangd formatting supports C/C++ files only',
    '仅 C/C++ 文件支持 clangd 重命名': 'clangd rename supports C/C++ files only',
    'GD32 / RT-Thread 开发组件已齐备': 'GD32 / RT-Thread Development Components Ready',
    'GD32 / RT-Thread 开发组件待补全': 'GD32 / RT-Thread Development Components Incomplete',
    '停止调试（结束 OpenOCD / GDB 会话）': 'Stop debugging (end OpenOCD / GDB session)',
    '调试已处于暂停状态（F5 继续 / F10 单步）': 'Debugger is paused (F5 to continue / F10 to step)',
    '固件下载进行中，请等待完成或先取消下载再切换工作区': 'Firmware download in progress; wait or cancel before switching workspace',
    '请先编译该 BSP 生成 rtthread.elf': 'Build this BSP first to generate rtthread.elf',
    '当前 GD32 工作区（点击添加、切换或修改工作区）': 'Current GD32 workspace (click to add, switch or edit)',
    '工作区目录，如 D:\\gd32-workspace': 'Workspace directory, e.g. D:\\gd32-workspace',
    '显示运行与调试视图（断点 / 调用栈 / 局部变量）': 'Show Run and Debug view (breakpoints / call stack / variables)',
    '未生成（打开 BSP 内 C/C++ 文件后自动生成）': 'Not generated (auto-generated when opening a C/C++ file in a BSP)',
    '调试正在运行（F6 暂停 / Shift+F5 停止）': 'Debugging (F6 to pause / Shift+F5 to stop)',
    '请输入绝对路径，如 D:\\gd32-workspace': 'Enter an absolute path, e.g. D:\\gd32-workspace',
    '请先在 GD32 RT-Thread 面板选择一个 BSP': 'Select a BSP in the GD32 RT-Thread panel first',
    '输入或粘贴工作区路径，如 D:\\gd32-workspace': 'Enter or paste a workspace path, e.g. D:\\gd32-workspace',
    '已有 SCons 任务正在执行，请先取消或等待完成再切换工作区': 'An SCons task is running; cancel or wait before switching workspace',
    '下载固件到芯片（OpenOCD 烧录 rtthread.elf）': 'Download firmware to chip (OpenOCD flashing rtthread.elf)',
    '未找到 clangd 可执行文件（设置 → 插件可安装或指定路径）': 'clangd executable not found (install or specify in Settings → Plugins)',
    '切换界面语言 (中文 / English)': 'Switch Language (中文 / English)',
    '界面语言: 中文 / English': 'Language: 中文 / English',
    '界面语言': 'Interface Language',
    '编辑器设置': 'Editor Settings',
    '更改立即生效并自动保存': 'Changes take effect immediately and are saved automatically',
    '深色 (Dark+)': 'Dark (Dark+)',
    '浅色 (Light+)': 'Light (Light+)',
    '关闭': 'Off',
    '延迟保存': 'Save After Delay',
    '切换标签时保存': 'Save on Tab Switch',
    '查看快捷键': 'View Shortcuts',
    // ---- 主界面 RttView ----
    '未找到工具链': 'No toolchains found',
    '未找到调试器': 'No debuggers found',
    '工具链': 'Toolchains',
    '调试器': 'Debuggers',
    'RT-Thread 与开发板支持包': 'RT-Thread & Board Support Packages',
    '源码版本与可用的 GD32 BSP。': 'Source version and available GD32 BSPs.',
    '选择一块开发板，查看路径，并在下方编译、清理或启动调试。': 'Select a board to view its path, then build, clean or debug below.',
    '全部': 'All',
    '没有匹配的 GD32 BSP': 'No matching GD32 BSPs',
    'GD32 BSP 浏览': 'GD32 BSP Browser',
    '驱动包已就绪': 'Driver packages ready',
    '驱动包缺失': 'Driver packages missing',
    '编译 (SCons)': 'Build (SCons)',
    '下载中…': 'Downloading…',
    '取消下载': 'Cancel Download',
    '取消任务': 'Cancel Task',
    '启动 GD-Link 调试': 'Start GD-Link Debug',
    '打开工程源码': 'Open Project Source',
    '调试控制': 'Debug Controls',
    '继续': 'Continue',
    '暂停': 'Pause',
    '单步跳过': 'Step Over',
    '单步进入': 'Step Into',
    '单步跳出': 'Step Out',
    '编译器': 'Compiler',
    '调试器 GDB': 'Debugger GDB',
    'OpenOCD 目标': 'OpenOCD Target',
    '当前': 'Current',
    '切换': 'Switch',
    '修改': 'Edit',
    '移除': 'Remove',
    '移除工作区': 'Remove Workspace',
    'GD32 工作区': 'GD32 Workspaces',
    '添加工作区': 'Add Workspace',
    '浏览…': 'Browse…',
    '添加并切换': 'Add & Switch',
    '尚未登记工作区，请在下方添加': 'No workspaces registered yet. Add one below.',
    '支持选择工作区根目录、其 rtt 子目录或任一 GD32 BSP 目录，会自动定位到工作区根。': 'You may pick a workspace root, its rtt folder, or any GD32 BSP folder; it will resolve to the workspace root.',
    '工作区是包含 rtt/ 源码与 debugger/ 的 GD32 开发目录。可以添加多个工作区并随时切换；环境盘点、编译与调试均作用于当前工作区。': 'A workspace is a GD32 development directory containing rtt/ sources and debugger/. You can register multiple workspaces and switch at any time; inventory, build and debug always apply to the current workspace.',
    '编译器与 GDB 取自当前工作区 toolchain/，OpenOCD 等调试器取自 debugger/；固件下载（F8）使用 OpenOCD 标准 CMSIS-DAP 协议（无需 GD-Link 原厂 DLL / CLI），写入后读回 Flash 逐字节校验以确认真实烧录；当前调试会话使用 OpenOCD + GD-Link / CMSIS-DAP，其余调试器仅盘点。': 'Compiler and GDB come from the current workspace toolchain/; OpenOCD and other debuggers come from debugger/. Firmware download (F8) uses OpenOCD standard CMSIS-DAP (no vendor GD-Link DLL / CLI), then reads back Flash for byte-by-byte verification to confirm a real write; the current debug session also uses OpenOCD + GD-Link / CMSIS-DAP, and other debuggers are listed for reference only.',
    '使用 OpenOCD 标准 CMSIS-DAP 将固件烧录到 GD32 Flash，并读回 Flash 逐字节校验确认真实写入 (F8)': 'Flash firmware to GD32 via OpenOCD standard CMSIS-DAP, then read back Flash byte-by-byte to confirm a real write (F8)',
    '已找到': 'Found',
    '未找到': 'Not Found',
    // ---- 设置页 ----
    '插件 · clangd (C/C++ 语言服务)': 'Plugins · clangd (C/C++ Language Server)',
    '启用 clangd 插件': 'Enable clangd plugin',
    '可执行文件': 'Executable',
    '版本 / 来源': 'Version / Source',
    '编译数据库': 'Compile DB',
    '服务状态': 'Server Status',
    '当前文件': 'Current File',
    '自定义路径': 'Custom Path',
    'clangd.exe 或包含 bin/clangd.exe 的目录；留空自动探测': 'clangd.exe or a directory containing bin/clangd.exe; leave empty to auto-detect',
    '重启语言服务': 'Restart Language Server',
    '停止': 'Stop',
    '重新检测': 'Recheck',
    'clangd 为 C/C++ 提供补全、诊断（问题面板 + 波浪线）、悬停文档、转到定义 (F12 / Ctrl+Click)、查找引用 (Shift+F12)、格式化 (Shift+Alt+F) 与重命名 (F2)。': 'clangd provides C/C++ completion, diagnostics (Problems panel + squiggles), hover docs, go to definition (F12 / Ctrl+Click), find references (Shift+F12), formatting (Shift+Alt+F) and rename (F2).',
    'GD32 RT-Thread 环境': 'GD32 RT-Thread Environment',
    '编译器与调试器（取自当前工作区 toolchain/ 与 debugger/，不使用内置）': 'Compilers and debuggers (from the current workspace toolchain/ and debugger/, no built-in copies)',
    '未发现当前工作区的 toolchain 工具链': 'No toolchain found in the current workspace',
    '关于': 'About',
    '定位: 仅支持 GD32 芯片 RT-Thread 开发（SCons 构建 · GD-Link/CMSIS-DAP 调试 · GDB/MI）': 'Scope: GD32 chip RT-Thread development only (SCons build · GD-Link/CMSIS-DAP debug · GDB/MI)',
    '架构: DDD（领域驱动）+ MVVM（模型-视图-视图模型）': 'Architecture: DDD (Domain-Driven Design) + MVVM (Model-View-ViewModel)',
    '未生成（打开 BSP 内 C/C++ 文件后自动生成）': 'Not generated (auto-generated when opening a C/C++ file in a BSP)',
    '生成失败:': 'Generation failed:',
    '（本次生成）': ' (generated now)',
    '（缓存复用）': ' (cached)',
    '设置': 'Settings',
    // ---- 编辑器 / 面板 / 资源管理器 / 搜索 ----
    '未保存': 'Unsaved',
    '关闭 (Ctrl+W)': 'Close (Ctrl+W)',
    '尚未打开文件夹': 'No folder opened',
    '打开文件夹': 'Open Folder',
    '或': 'or',
    '打开文件': 'Open File',
    '新建文件': 'New File',
    '新建文件夹': 'New Folder',
    '刷新': 'Refresh',
    '折叠全部': 'Collapse All',
    'SCons 编译源文件': 'SCons Build Sources',
    '未发现问题': 'No problems detected',
    '没有匹配项': 'No matches',
    '未检测到 COM 口': 'No COM ports detected',
    '取消': 'Cancel',
    '确定': 'OK',
    '点击跳转到源码': 'Click to jump to source',
    'F9 在当前行设置断点': 'Press F9 to toggle a breakpoint on the current line',
    '启动调试并暂停后显示调用栈': 'Call stack appears when paused',
    '暂停时显示局部变量': 'Locals appear when paused',
    '断点': 'Breakpoints',
    '调用栈': 'Call Stack',
    '局部变量': 'Local Variables',
    // ---- HTML 壳 ----
    '最小化': 'Minimize',
    '最大化': 'Maximize',
    '打开 BSP': 'Open BSP',
    '下载': 'Download',
    '取消': 'Cancel',
    '串口': 'Serial',
    '当前 BSP / 工具链': 'Current BSP / Toolchain',
    '切换主题 (Alt+Shift+T)': 'Toggle Theme (Alt+Shift+T)',
    '无工程': 'No Project',
    '问题': 'Problems',
    '构建输出': 'Build Output',
    '调试控制台': 'Debug Console',
    '终止任务': 'Terminate Task',
    '终止': 'Terminate',
    '关闭面板': 'Close Panel',
    '输入命令并回车（系统 shell）': 'Type a command and press Enter (system shell)',
    '运行': 'Run',
    '端口': 'Port',
    '波特率': 'Baud Rate',
    '刷新端口': 'Refresh Ports',
    '清空': 'Clear',
    'HEX 显示': 'HEX Display',
    '发送': 'Send',
    '输入要发送的文本，回车发送…': 'Type text to send, press Enter…',
    '当前 GD32 BSP': 'Current GD32 BSP',
    '架构 / 系列': 'Architecture / Series',
    '当前 BSP 绑定的工具链': 'Toolchain bound to current BSP',
    'clangd 语言服务': 'clangd language server',
    '输入文件名或命令…': 'Type a file name or command…',
    '↑↓ 选择 · Enter 打开 · Esc 关闭': '↑↓ Select · Enter Open · Esc Close',
    // ---- 权限 / 提示 / 其他 ----
    'RTTForGigadeviceStudio': 'RTTForGigadeviceStudio',
    '关于 RTTForGigadeviceStudio': 'About RTTForGigadeviceStudio',
    '关闭': 'Close',
    '文件编码: UTF-8': 'File Encoding: UTF-8',
    '已重新扫描当前 GD32 工作区': 'Rescanned Current GD32 Workspace',
    '工作区已存在:': 'Workspace already exists:',
    'RT-Thread 版本': 'RT-Thread Version',
    '应用 vendor/clangd': 'app vendor/clangd',
    'exe 同目录 vendor/clangd': 'vendor/clangd beside exe',
    '用户插件目录': 'user plugins directory',
    '工作区 toolchain/clangd': 'workspace toolchain/clangd',
    '系统 PATH': 'system PATH',
    '环境变量 GD32_CLANGD_PATH': 'env GD32_CLANGD_PATH',
    '环境变量 CLANGD_PATH': 'env CLANGD_PATH',
    '修改工作区路径:': 'Workspace path changed:',
    '文件 "{name}" 有未保存的更改，确定放弃并关闭吗？': 'File "{name}" has unsaved changes. Discard and close?',
    '确定要删除 "{name}" 吗？此操作不可撤销。': 'Delete "{name}"? This action cannot be undone.',
    '确定要将 {count} 处 "{query}" 替换为 "{replacement}" 吗？': 'Replace {count} occurrences of "{query}" with "{replacement}"?'
  };

  // 动态文本 / 模板规则（顺序匹配）
  const RULES = [
    [/^已找到 (\d+) 套工具链、(\d+) 个调试器与 (\d+) 个 GD32 BSP。环境盘点为只读；编译、清理、下载与调试仅针对所选 BSP。$/,
      'Found $1 toolchains, $2 debuggers and $3 GD32 BSPs. The inventory is read-only; build, clean, download and debug apply only to the selected BSP.'],
    [/^(\d+)\/(\d+) 已找到$/, '$1/$2 found'],
    [/^(\d+) 个 BSP$/, '$1 BSPs'],
    [/^(\d+) 个工作区$/, '$1 workspaces'],
    [/^(\d+) 条编译命令（本次生成）$/, '$1 compile commands (generated now)'],
    [/^(\d+) 条编译命令（缓存复用）$/, '$1 compile commands (cached)'],
    [/^clangd: 索引中…$/, 'clangd: Indexing…'],
    [/^clangd: 索引 (\d+)%$/, 'clangd: Indexing $1%'],
    [/^索引中(.*)$/, 'Indexing$1'],
    [/^行 (\d+), 列 (\d+)(.*)$/, 'Ln $1, Col $2$3'],
    [/^(\d+) 行$/, '$1 lines'],
    [/^空格: (\d+)$/, 'Spaces: $1'],
    [/^最近任务：(.*?) · 退出码 (.*)$/, 'Last task: $1 · exit code $2'],
    [/^OpenOCD 提前退出 \(code (.*?)\)$/, 'OpenOCD exited early (code $1)'],
    [/^OpenOCD 退出码 (.*)$/, 'OpenOCD exit code $1'],
    [/^调试错误：(.*)$/, 'Debug error: $1'],
    [/^正在烧录 (.*)$/, 'Flashing $1'],
    [/^调试暂停: (.*)$/, 'Debug paused: $1'],
    [/^调试启动中: (.*)$/, 'Debug starting: $1'],
    [/^调试运行中: (.*)$/, 'Debug running: $1'],
    [/^下载中: (.*)$/, 'Downloading: $1'],
    [/^下载失败: (.*)$/, 'Download failed: $1'],
    [/^下载完成: (.*)$/, 'Download complete: $1'],
    [/^构建失败: (.*)$/, 'Build failed: $1'],
    [/^编译成功: (.*)$/, 'Build succeeded: $1'],
    [/^SCons (编译|清理)中: (.*)$/, 'SCons $1: $2'],
    [/^已格式化 \((\d+) 处修改\)$/, 'Formatted ($1 changes)'],
    [/^已重命名 (\d+) 处引用$/, 'Renamed $1 references'],
    [/^已替换 (\d+) 个文件$/, 'Replaced in $1 files'],
    [/^引用 \((\d+)\)$/, 'References ($1)'],
    [/^重命名符号 “(.*)”$/, 'Rename symbol “$1”'],
    [/^clangd (.*) 已安装$/, 'clangd $1 installed'],
    [/^clangd (.*) 安装完成$/, 'clangd $1 installation complete'],
    [/^clangd (.*) \(应用 vendor\/clangd\)$/, 'clangd $1 (app vendor/clangd)'],
    [/^内置 v(.*)$/, 'Bundled v$1'],
    [/^RT-Thread 源码: (.*)$/, 'RT-Thread source: $1'],
    [/^GD32 BSP: (\d+) 个（Arm (\d+) \/ RISC-V (\d+)）$/, 'GD32 BSP: $1 (Arm $2 / RISC-V $3)'],
    [/^工具链目录: (.*)$/, 'Toolchain dir: $1'],
    [/^缓存目录: (.*)$/, 'Cache dir: $1'],
    [/^插件目录: (.*)$/, 'Plugin dir: $1'],
    [/^内核: (.*)$/, 'Kernel: $1'],
    [/^配置目录: (.*)$/, 'Config dir: $1'],
    [/^定位: 仅支持(.*)$/, 'Scope: GD32 chip RT-Thread development only$1'],
    [/^已打开文件夹: (.*)$/, 'Folder opened: $1'],
    [/^已切换到工作区: (.*)$/, 'Switched to workspace: $1'],
    [/^已添加工作区: (.*)$/, 'Workspace added: $1'],
    [/^已移除工作区: (.*)$/, 'Workspace removed: $1'],
    [/^已修改工作区路径: (.*)$/, 'Workspace path changed: $1'],
    [/^工作区已存在: (.*)$/, 'Workspace already exists: $1'],
    [/^工作区中没有 GD32 BSP：?(.*)$/, 'No GD32 BSP in workspace: $1'],
    [/^不是有效的 GD32 工作区：(.*)$/, 'Not a valid GD32 workspace: $1'],
    [/^未找到 rtt\/include\/rtthread\.h 与 rtt\/src\/thread\.c$/, 'rtt/include/rtthread.h and rtt/src/thread.c not found'],
    [/^已打开 (.*)$/, 'Opened $1'],
    [/^SCons 编译源文件 \((\d+)\)$/, 'SCons Build Sources ($1)'],
    [/^当前 BSP: (.*)$/, 'Current BSP: $1'],
    [/^(\d+) 个结果，分布在 (\d+) 个文件$/, '$1 results in $2 files'],
    [/^(\d+) 个结果，分布在 (\d+) 个文件 · (.*)$/, '$1 results in $2 files · $3'],
    [/^(\d+) 个结果，分布在 (\d+) 个文件（结果已截断） · (.*)$/, '$1 results in $2 files (truncated) · $3'],
    [/^(\d+) 个结果，分布在 (\d+) 个文件（结果已截断）$/, '$1 results in $2 files (truncated)'],
    [/^(\d+) 个$/, '$1'],
    [/^已选 (\d+)$/, '$1 selected'],
    [/^RTTForGigadeviceStudio[\s\u00a0]*·[\s\u00a0]*F5 启动\/继续调试 · F6 暂停 · F7 编译 · F8 下载 · F9 断点 · F10 单步$/, 'RTTForGigadeviceStudio · F5 Start/Continue · F6 Pause · F7 Build · F8 Download · F9 Breakpoint · F10 Step'],
    [/^SCons: 内置 v(.*)$/, 'SCons: Bundled v$1'],
    [/^生成失败: BSP 驱动包不完整，请先安装 packages\/ 下的 GD32 驱动包: (.*)$/, 'Generation failed: BSP driver packages incomplete; install the GD32 driver packages under packages/ first: $1'],
    [/^BSP 驱动包不完整，请先安装 packages\/ 下的 GD32 驱动包: (.*)$/, 'BSP driver packages incomplete; install the GD32 driver packages under packages/ first: $1'],
    [/^未检测到 GD-Link \/ CMSIS-DAP 调试探针（请检查 USB 连接与驱动）$/, 'GD-Link / CMSIS-DAP debug probe not detected (check USB connection and drivers)'],
    [/^目标芯片 Flash 未被识别（请确认所选 BSP 与目标芯片型号一致，并检查 SWD 连线）$/, 'Target flash not recognized (verify the selected BSP matches the chip and check SWD wiring)'],
    [/^行 (\d+)$/, 'Line $1']
  ];

  let lang = 'zh-CN';
  const rec = new WeakMap();
  let observer = null;
  let applying = false;
  let pending = false;

  function lookup(zh) {
    if (!zh) return null;
    if (Object.prototype.hasOwnProperty.call(DICT, zh)) return DICT[zh];
    for (let i = 0; i < RULES.length; i++) {
      const [re, to] = RULES[i];
      if (re.test(zh)) return zh.replace(re, to);
    }
    return null;
  }

  function translateCore(core) {
    let out = lookup(core);
    if (out === null) return core;
    // 前缀已翻译但尾部内嵌的错误信息仍是中文时，继续翻译分隔符（冒号 / 中点）之后的内容
    for (let i = 0; i < 2 && /[\u4e00-\u9fff]/.test(out); i++) {
      const cands = [];
      const cm = out.match(/^([\s\S]*[:：]\s*)([^:：]+)$/);
      if (cm) cands.push([cm[1], cm[2]]);
      const dot = out.lastIndexOf(' · ');
      if (dot >= 0) cands.push([out.slice(0, dot + 3), out.slice(dot + 3)]);
      let done = false;
      for (let j = 0; j < cands.length; j++) {
        const [pre, tail] = cands[j];
        const tm = tail.trim();
        if (!/[\u4e00-\u9fff]/.test(tm)) continue;
        const tr = lookup(tm);
        if (tr !== null) { out = pre + tr; done = true; break; }
      }
      if (!done) break;
    }
    return out;
  }

  function t(zh, vars) {
    let s = String(zh === undefined || zh === null ? '' : zh);
    if (lang === 'en-US') { const o = lookup(s.trim()); if (o !== null) s = o; }
    if (vars && typeof vars === 'object') {
      s = s.replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m));
    }
    return s;
  }

  const SKIP_TAGS = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEXTAREA: 1, PRE: 1 };
  function skipEl(el) {
    if (!el || el.nodeType !== 1) return false;
    if (SKIP_TAGS[el.tagName]) return true;
    if (el.id === 'editor-panes' || el.closest && (el.closest('#editor-panes') || el.closest('[data-no-i18n]'))) return true;
    return false;
  }

  function translateTextNode(node) {
    const parent = node.parentNode;
    if (!parent || skipEl(parent)) return;
    const raw = node.nodeValue;
    if (!raw || !/[\u4e00-\u9fff]/.test(raw)) {
      // 英文态恢复中文时即使没有中文也应能还原，交由 rec 处理
      if (lang === 'zh-CN' && rec.has(node)) {
        const r = rec.get(node);
        if (raw !== r.zh) { setNodeValue(node, r.zh); }
      }
      return;
    }
    let r = rec.get(node);
    if (!r || raw !== r.out) {
      // 文本被应用更新（或首次看到），将当前内容记作中文原文
      r = { zh: raw, out: raw };
      rec.set(node, r);
    }
    if (lang === 'zh-CN') {
      if (node.nodeValue !== r.zh) setNodeValue(node, r.zh);
      return;
    }
    const m = raw.match(/^(\s*)([\s\S]*?)(\s*)$/);
    const core = m ? m[2] : raw;
    if (!core) return;
    const tr = translateCore(core);
    const out = (tr === core) ? raw : (m[1] + tr + m[3]);
    r.out = out;
    if (node.nodeValue !== out) setNodeValue(node, out);
  }

  function setNodeValue(node, val) {
    try { node.nodeValue = val; } catch (_) { /* ignore */ }
  }

  const ATTRS = ['title', 'placeholder', 'aria-label'];
  function translateAttr(el, name) {
    if (!el || el.nodeType !== 1 || skipEl(el)) return;
    const raw = el.getAttribute(name);
    if (raw === null || raw === '') return;
    const key = el;
    let map = rec.get(key);
    if (!map) { map = {}; rec.set(key, map); }
    let r = map[name];
    if (!r || raw !== r.out) {
      r = { zh: raw, out: raw };
      map[name] = r;
    }
    if (lang === 'zh-CN') {
      if (raw !== r.zh) el.setAttribute(name, r.zh);
      return;
    }
    const core = raw.trim();
    if (!core) return;
    const tr = translateCore(core);
    const out = tr === core ? raw : raw.replace(core, tr);
    r.out = out;
    if (raw !== out) el.setAttribute(name, out);
  }

  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) { translateTextNode(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if (root.nodeType === 1 && skipEl(root)) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode(node) {
        if (node.nodeType === 1) return skipEl(node) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    let n;
    while ((n = walker.nextNode())) {
      if (n.nodeType === 3) translateTextNode(n);
      else if (n.nodeType === 1) {
        for (let i = 0; i < ATTRS.length; i++) {
          if (n.hasAttribute && n.hasAttribute(ATTRS[i])) translateAttr(n, ATTRS[i]);
        }
      }
    }
  }

  function apply(root) {
    if (applying) return;
    applying = true;
    try { walk(root || document.body); } finally { applying = false; }
  }

  function scheduleApply() {
    if (pending) return;
    pending = true;
    const run = () => { pending = false; apply(document.body); };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
    else setTimeout(run, 16);
  }

  function onMutations(muts) {
    if (applying) return;
    let need = false;
    for (let i = 0; i < muts.length; i++) {
      const m = muts[i];
      if (m.type === 'characterData') { translateTextNode(m.target); need = true; }
      else if (m.type === 'attributes') { translateAttr(m.target, m.attributeName); need = true; }
      else if (m.type === 'childList') { need = true; }
    }
    if (need) scheduleApply();
  }

  function observe() {
    if (observer || typeof MutationObserver === 'undefined' || !document.body) return;
    observer = new MutationObserver(onMutations);
    observer.observe(document.body, {
      childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ATTRS
    });
  }

  function setLang(next) {
    const id = (next === 'en-US' || next === 'en' || next === 'English') ? 'en-US' : 'zh-CN';
    lang = id;
    try { document.documentElement.setAttribute('lang', id); } catch (_) { /* ignore */ }
    apply(document.body);
  }

  window.I18n = {
    LANGS,
    get lang() { return lang; },
    setLang,
    t,
    apply,
    observe,
    translate: (text) => translateCore(String(text || '')),
    dict: DICT,
    rules: RULES
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { observe(); apply(document.body); });
  else { observe(); apply(document.body); }
})();
