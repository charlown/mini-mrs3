# RTTForGigadeviceStudio（mini-mrs3）

GD32 / RT-Thread 嵌入式集成开发环境（Windows x64）。主进程采用 **DDD 分层**，渲染层采用 **MVVM**，内核为 Miniblink（minielectron v34.5.8），内置 SCons 4.9.1 构建、GD-Link / CMSIS-DAP 下载调试、clangd 22.1.1 C/C++ 语言服务、中英文界面。

> **免责声明**：程序和源码仅用于技术交流，如若侵权，请联系作者删除。

> 开发规范（架构约束 + Git 提交规范）见 [AGENTS.md](AGENTS.md)。本 README 只说明**在一台新机器上克隆仓库后，需要准备哪些外部资源、按什么步骤把环境跑起来**。

---

## 界面预览

| 主界面 · 组件概览 | 主界面 · GD32 BSP 浏览 |
|:---:|:---:|
| ![主界面 · 组件概览](docs/images/main-1.png) | ![主界面 · GD32 BSP 浏览](docs/images/main-2.png) |
| 工具链（Arm / RISC-V / Nuclei）、调试器、RT-Thread 版本与 24 个 GD32 BSP 的盘点概览；顶部为菜单栏与工具栏（打开 BSP / 编译 / 下载 / 清理 / 取消 / 调试 / 串口 / RT-Thread） | 按架构（Arm / RISC-V）筛选的 BSP 列表与当前 BSP 详情；下方为工具链/调试器/GDB/OpenOCD 目标信息及构建、下载、调试、打开工程源码入口 |

> 截图为中文界面示例（工作区 `E:\projects\gd32-develop` 为演示用路径，实际默认工作区为程序运行目录或 `GD32_ROOT` 指定目录）。

---

## 1. 仓库里有什么、没有什么

| 内容 | 是否入库 | 说明 |
|---|---|---|
| `src/`、`ui/`（除 `ui/vendor/` 外的源码）、`tools/`、`main.js`、`preload.js` | 入库 | 主进程 DDD 源码、渲染层 MVVM 源码、架构守护/E2E/提交助手等工具脚本 |
| `package.json`、`electron-builder.yml`、`build-dir.bat`、`build-exe.bat`、`start.bat` | 入库 | 工程配置与启动/打包脚本 |
| `ui/vendor/cm6.js` | 入库 | 已构建好的 CodeMirror 6 离线包（~1MB），运行时直接加载，**改界面无需重新构建** |
| `AGENTS.md`、`README.md`、`.gitignore` | 入库 | 开发规则、说明文档 |
| `docs/images/main-1.png`、`docs/images/main-2.png` | 入库 | README「界面预览」使用的两张主界面截图（2220×1380 PNG，共约 385KB） |
| `vendor/scons/`（~28MB） | **不入库** | 内置 SCons 4.9.1（Python 源码），可外置优先使用；缺失时由随包 `tools/scons-4.9.1.zip` 自动解压兜底 |
| `tools/scons-4.9.1.zip`（5.59MB） | 入库 | SCons 4.9.1 离线压缩包，随应用打包；外部 `vendor/scons` 缺失时首次按需解压到用户目录 |
| `vendor/clangd/`（~58MB） | **不入库** | clangd 22.1.1 运行时（`bin/clangd.exe`）；C/C++ 语言服务需要 |
| `node_modules/` | **不入库** | 仅重建 `ui/vendor/cm6.js` 时才需要（CodeMirror 6 包 + esbuild） |
| `build/electron-dist/`、`dist/`、`RTTForGigadeviceStudio-portable/`、`RTTForGigadeviceStudio.exe` | **不入库** | Minielectron 运行时副本与打包产物 |
| `tools/e2e-result.json` | **不入库** | E2E 运行结果 |
| GD32 工作区（`rtt/` + `toolchain/` + `debugger/`，其中工具链约 4GB） | **不在仓库内** | 独立的 RT-Thread 源码/GD32 BSP/编译器/调试器目录，由应用按路径加载 |

---

## 2. 新机器前置条件

| 项目 | 要求 | 用途 |
|---|---|---|
| 操作系统 | Windows 10 / 11 x64 | 运行与打包 |
| Git | 2.40+ | 克隆仓库；仓库启用了本地 Git 钩子 |
| Node.js | 18 LTS 及以上（含 npm） | 运行 `tools/*.js`、重建 CM6、调用 electron-builder |
| Python | 3.x，`python --version` 可在 PATH 中执行（也可用 `SCONS_PYTHON` / `DSH_PYTHON` 指定） | SCons 构建、clangd 生成 `compile_commands.json` |
| Miniblink 运行时 | `minielectron-v34.5.8-win32-x64.exe` | 开发运行与打包的内核（不在仓库内，见 3.2） |
| GD32 工作区 | 含 `rtt/`、`toolchain/`、`debugger/` 的目录（见 3.5） | 源码索引、编译、下载调试 |
| 网络 | 首次打包（electron-builder / NSIS 缓存）与在线安装 clangd 时需要 | 可离线，拷贝缓存即可 |

---

## 3. 新机器上的准备步骤

### 3.1 克隆仓库

```bash
git clone <仓库地址> mini-mrs3
cd mini-mrs3
node tools/check-architecture.js     # 可选：确认分层守护可运行（0 违规）
git config --get core.hooksPath      # 应为 tools/git-hooks（随仓库配置）
```

### 3.2 准备 Minielectron 运行时

两种方式任选其一：

- **方式 A（推荐，开发与打包脚本默认路径）**：把 `minielectron-v34.5.8-win32-x64.exe` 放到仓库同级目录：
  ```
  <父目录>/
    miniblink132_261127/
      minielectron-v34.5.8-win32-x64.exe
    mini-mrs3/                     ← 本仓库
  ```
  `start.bat`、`build-dir.bat`、`build-exe.bat` 都从 `..\miniblink132_261127\minielectron-v34.5.8-win32-x64.exe` 取运行时。
- **方式 B**：手工复制到打包器期望位置：
  ```bat
  mkdir build\electron-dist
  copy minielectron-v34.5.8-win32-x64.exe build\electron-dist\electron.exe
  ```
  此方式仅供 `build-dir.bat` / `build-exe.bat` 使用；`start.bat` 仍走方式 A 的路径，或直接用完整路径调用 `minielectron...exe <仓库目录>`。

> 脚本已处理 `ELECTRON_RUN_AS_NODE` 环境变量（置空）。若你从自带该变量的终端启动，请先 `set ELECTRON_RUN_AS_NODE=`，否则运行时会被当成 Node 解析而不弹窗口。

### 3.3 恢复外置运行时：`vendor/scons` 与 `vendor/clangd`

`vendor/` 被 `.gitignore` 排除，克隆后不存在。**SCons 已随应用提供离线压缩包作为兜底，不必手动准备**；clangd 可按需要安装或拷贝。

**① `vendor/scons/`（构建 / 生成编译数据库必需，通常无需手动准备）**

应用按以下顺序定位 SCons 4.9.1：

1. 环境变量 `GD32_SCONS_VENDOR` 指定的目录；
2. `GD32_STUDIO_ROOT`、`PORTABLE_EXECUTABLE_DIR`、exe 所在目录、当前目录、用户目录及其上级（最多 5 层）下的 `vendor/scons`；
3. 应用根目录 / 工作区根下的 `vendor/scons`；
4. **兜底**：如果以上都没有，会自动把随包分发的 `tools/scons-4.9.1.zip`（5.59MB，已随源码和打包产物提供）解压到 `%APPDATA%\RTTForGigadeviceStudio\vendor\scons`，之后直接使用，无需联网。

如需自行替换/升级 SCons，可从旧机器拷贝 `vendor/scons/`（含 `SCons/`、`bin/`、`scons-4.9.1.dist-info/`）到仓库根，或安装到自定义位置后用 `GD32_SCONS_VENDOR` 指向：

```bat
pip install --target vendor\scons scons==4.9.1
```

> 若更新了 `vendor/scons` 并希望随包兜底生效，运行 `node tools/build-scons-zip.js` 重新生成 `tools/scons-4.9.1.zip`。

**② `vendor/clangd/`（C/C++ 语言服务：诊断、补全、悬停、跳转、引用、重命名、格式化）**

任选一种方式：

- **拷贝**：从旧机器拷贝 `vendor/clangd/`（含 `bin/clangd.exe`、`lib/`）到 `mini-mrs3/vendor/clangd/`；
- **应用内安装**：先按 3.6 启动应用，打开「设置 → 插件 · clangd」点击「安装 / 更新」，自动从 PyPI 下载 clangd 并安装到用户插件目录 `%APPDATA%\RTTForGigadeviceStudio\plugins\clangd-<版本>`；
- **指定路径**：设置页「可执行文件」填写自定义路径，或设置环境变量 `GD32_CLANGD_PATH` / `CLANGD_PATH`。

查找优先级（先命中先用）：自定义路径 → 环境变量 → 应用 `vendor/clangd` → exe 同目录及上级 `vendor/clangd`（最多向上 4 层）→ 用户插件目录 `plugins/clangd*` → 工作区 `toolchain/clangd` → 系统 PATH。

### 3.4 恢复开发依赖（仅当需要重建 CM6 离线包时）

运行界面不需要 `node_modules`（`ui/vendor/cm6.js` 已入库）。只有修改 `tools/cm6-entry.js` 或升级 CodeMirror 时才需要：

```bat
npm install --no-save @codemirror/state @codemirror/view @codemirror/commands @codemirror/language ^
  @codemirror/autocomplete @codemirror/search @codemirror/lint ^
  @codemirror/lang-cpp @codemirror/lang-css @codemirror/lang-html @codemirror/lang-java ^
  @codemirror/lang-javascript @codemirror/lang-json @codemirror/lang-markdown @codemirror/lang-python ^
  @codemirror/lang-rust @codemirror/lang-sql @codemirror/lang-xml @lezer/highlight esbuild
npm run build:cm6      # 等价于 node tools/build-cm6.js，重新生成 ui/vendor/cm6.js
```

### 3.5 准备 GD32 工作区

工作区是一个独立目录，默认值为**程序运行的当前目录**（便携版解包到临时目录时取 exe 所在目录；也可用环境变量 `GD32_ROOT` 指定，或在界面「工作区管理」里添加/切换）。目录结构需满足：

```
<工作区>/
  rtt/
    include/rtthread.h                     ← 必需：用于识别工作区根
    bsp/gd32/arm/<bsp>/                    ← Arm 系列 BSP
    bsp/gd32/risc-v/<bsp>/                 ← RISC-V 系列 BSP
      packages/                            ← 离线 BSP 需已安装 GD32 驱动包，否则构建报「驱动包不完整」
  toolchain/
    RISCVGCC15.2.0/                        ← riscv-none-elf-gcc / gdb 等
    NucleiGCC10.2.0/                       ← riscv-nuclei-elf-*（部分 RISC-V BSP）
    GdARMGCC15.2.1/                        ← arm-none-eabi-gcc / gdb 等
  debugger/
    GDLinkGDBServer/GDLinkGDBServer.exe
    OpenOCD/bin/openocd.exe
    JLink/JLinkGDBServerCL.exe
```

- 编译器与 GDB 只从 `<工作区>/toolchain/<上述目录>` 取，不使用应用内置副本，也不回退系统 PATH；
- 调试器从 `<工作区>/debugger` 盘点；
- 若把 `rtt` 单独放置，可用 `GD32_RTT_ROOT` 指定（默认 `<工作区>/rtt`）。

### 3.6 启动、验证与打包

**开发运行**（`start.bat` 会 cd 到仓库目录，因此默认工作区会变成仓库目录，建议指定 `GD32_ROOT`）：

```bat
set GD32_ROOT=D:\gd32-workspace
start.bat
```

或先 `set GD32_ROOT=...` 后直接运行：

```bat
set ELECTRON_RUN_AS_NODE=
..\miniblink132_261127\minielectron-v34.5.8-win32-x64.exe .
```

**E2E 自检**（在 `cmd` 中，约 1~2 分钟，结果写入 `tools/e2e-result.json`，其中 `errors` 应为空数组）：

```bat
set GD32_ROOT=D:\gd32-workspace
set GD32_E2E_OUT=E:\path\to\mini-mrs3\tools\e2e-result.json
set ELECTRON_RUN_AS_NODE=
..\miniblink132_261127\minielectron-v34.5.8-win32-x64.exe . --e2e
```

**打包交付物**：

```bat
build-dir.bat   :: 目录版，输出 RTTForGigadeviceStudio-portable\RTTForGigadeviceStudio.exe
build-exe.bat   :: 单文件便携版，输出 RTTForGigadeviceStudio.exe
```

- 首次运行 electron-builder 会联网下载工具（脚本已配 npmmirror 镜像），之后走缓存；
- 打包产物**不内嵌**外置的 `vendor/clangd`、`vendor/scons`、`toolchain`：SCons 已通过 `tools/scons-4.9.1.zip` 随包兜底（无需额外文件）；clangd 若未内置，请把 `vendor/clangd` 放在 exe 同目录/上级，或在设置页点击「安装」；工作区仍按第 3.5 节准备；
- 运行时如果放在工作区内（或从工作区目录启动），默认工作区会自动识别为该目录，24 个 BSP 等组件状态显示为齐全。

---

## 4. 常见问题

| 现象 | 原因 / 处理 |
|---|---|
| 启动后没有任何窗口 | 环境里有 `ELECTRON_RUN_AS_NODE` 变量，执行 `set ELECTRON_RUN_AS_NODE=` 后重试（`start.bat` 已内置） |
| clangd 状态栏显示「clangd: 未安装」 | `vendor/clangd` 未准备；拷贝 `vendor/clangd`，或在设置页点击「安装」，或设置 `GD32_CLANGD_PATH` |
| 构建提示「未找到内置 SCons 4.9.1」 | 说明外置 `vendor/scons` 与随包 `tools/scons-4.9.1.zip` 都不可用，或缺少 Python。先确认 `python --version` 可用，再按 3.3 ① 放置 `vendor/scons` 或设置 `GD32_SCONS_VENDOR` |
| 构建提示「未找到 Python 运行时」 | 安装 Python 3 并确保 `python --version` 可用，或用 `SCONS_PYTHON` 指向解释器 |
| 构建提示「BSP 驱动包不完整」 | 该 BSP 的 `packages/` 下缺少对应 GD32 驱动包，离线安装驱动包后重试 |
| 提示「未检测到 GD-Link / CMSIS-DAP 调试探针」 | 检查调试器 USB 连接、驱动与 `<工作区>/debugger` 下的 GDB Server |
| 组件状态显示不全（工具链/调试器/BSP 数量不对） | 当前默认工作区不是 GD32 工作区。设置 `GD32_ROOT`，或在「工作区管理」中添加正确路径 |
| clangd 首次索引慢 / 无诊断 | 首次会为当前 BSP 干跑 SCons 生成 `compile_commands.json`（缓存在 `%APPDATA%\RTTForGigadeviceStudio\lsp\compile-db\<hash>`），等待索引完成 |
| 格式化后注释被重排 | 工程无 `.clang-format` 时 clangd 回退 LLVM 风格；在工程根目录放置 `.clang-format` 即可固定团队风格 |
| 修改提交被拦截 | 提交前钩子会跑架构守护 `check-architecture.js` 与 JS 语法检查、校验提交信息模板（`## 功能变更` + `## 文件变更` 的 新增/修改/删除 三节）。按提示修复后用 `node tools/git-commit.js` 提交，详见 [AGENTS.md](AGENTS.md) |
| `git status` 看不到 vendor/build 等目录 | 属正常：它们在 `.gitignore` 中被排除，不参与版本管理 |

---

## 5. 相关文档

- [AGENTS.md](AGENTS.md)：DDD 分层约束、MVVM 分层约束、Git 提交规范、每次改动后的验证清单
- `tools/check-architecture.js`：架构守护脚本（`npm run check:arch`）
- `tools/git-commit.js`：提交助手（自动汇总新增/修改/删除文件）
- `src/bootstrap/E2E.js`：端到端自检步骤定义
