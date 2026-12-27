# RTTForGigadeviceStudio — AI 开发规则（必须遵守）

本文件是 AI 在本仓库开发时的强制规则。任何改动都必须同时满足：**整体 DDD 架构**、**UI 层 MVVM 架构**、**Git 提交规范**。违反规则的提交会被本地钩子拦截。

## 1. 整体架构：DDD 分层

```
src/
  domain/           领域层（纯业务规则，无任何 IO / 框架依赖）
    model/          实体、值对象、配置模型（Workbench / Gd32Rtt / Lsp / SerialConnection / ValueObjects）
    service/        领域服务
    gateway/        网关接口（由基础设施实现）
    repository/     仓储接口
    event/          领域事件
  application/      应用层（编排用例，一个用例服务对应一个能力域：File / Gd32Rtt / Lsp / Serial / Terminal / Workbench）
  infrastructure/   基础设施层（electron IPC、fs、lsp、rtt、system、toolchain 的具体实现）
  bootstrap/        组合根（Container 依赖装配、E2E）
main.js / preload.js  进程入口与安全桥接（preload 只暴露 window.api）
```

依赖方向（不可逆）：

```
bootstrap → application → domain
                ↑
         infrastructure（实现 domain 定义的 gateway/repository 接口）
```

强制约束：

- `src/domain/**` 禁止 `require('electron')`、禁止 `require('fs' | 'path' | 'child_process' | 'os')`、禁止引用 `infrastructure` / `application` / `vendor`；只允许纯 JS 逻辑。
- `src/application/**` 禁止直接 `require('electron')`，禁止直接引用 `infrastructure/` 实现；依赖通过构造函数注入的 gateway/repository 接口调用。
- 新增能力的标准链路（缺一不可）：
  1. `src/domain/model` 定义模型/常量（如 `Lsp.js` 的扩展名映射、LSP 方法白名单、URI/行列转换）；必要时在 `domain/gateway` 加接口。
  2. `src/infrastructure/<域>/` 写具体实现（如 `ClangdGateway.js`、`ClangdPlugin.js`）。
  3. `src/application/XxxApplicationService.js` 暴露用例方法（白名单校验、参数校验）。
  4. `src/infrastructure/electron/IpcAdapter.js` 注册 `xxx:*` IPC 通道；`preload.js` 暴露对应 `window.api.*`。
  5. `src/bootstrap/Container.js` 注册实例，经 `AppContext` 暴露给 IPC 与 E2E。
- 领域层/应用层不得把 UI 概念（DOM、HTML）带进来；错误消息可以用中文，界面翻译由 `ui/js/core/I18n.js` 负责。

## 2. UI 层：MVVM

```
ui/
  index.html        结构 + 脚本加载顺序（core → model → view → viewmodel → app.js）
  style.css
  js/core/          基础设施无关的纯工具（Observable / Binder / Utils / I18n / LspPaths），无 DOM 查询、无 IPC
  js/model/         数据访问层：ApiGateway（唯一 IPC 入口）+ XxxModel（把 window.api 包装成领域方法）
  js/viewmodel/     XxxViewModel：状态（Observable / Computed / ObservableList）+ 动作 + 命令处理
  js/view/          XxxView + EditorPort：只做 DOM 渲染、事件绑定、订阅 ViewModel
  js/app.js         组合根：创建 model / viewmodel / view，挂到 window.MVVM
```

单向数据流：`View --(DOM 事件)--> ViewModel --(调用)--> Model --(ApiGateway)--> window.api --> 主进程`，
数据回流：`ViewModel 状态变化 → View 通过 Binder/订阅重新渲染`。

强制约束（`node tools/check-architecture.js` 自动检查）：

- `ui/js/model/**`：只有 `ApiGateway.js` 允许出现 `window.api`；Model 禁止接触 `document`、`window.App/MVVM/CMTheme/CM6`。
- `ui/js/viewmodel/**`：禁止 `window.api`，禁止 `document.getElementById/querySelector` 等 DOM 查询，禁止直接操作 DOM。
- `ui/js/view/**`：禁止 `window.api`；不得包含业务规则，只负责渲染与转发事件。
- `ui/js/core/**`：禁止 `window.api`。
- 新增界面的标准链路：
  1. `model/XxxModel.js` 封装 IPC（经 `ApiGateway` 调用 `window.api.xxx`）。
  2. `viewmodel/XxxViewModel.js` 暴露 Observable 状态与动作，注册到 `ui/js/app.js` 的 `viewModels` 与 `services`。
  3. `view/XxxView.js` 用 `Binder` / 订阅渲染 DOM；在 `ui/js/view` 对应视图绑定事件并 `showView`。
  4. `ui/index.html` 按 `core → model → view → viewmodel` 顺序引入新脚本。
  5. 用户可见文案一律写中文原文，由 `I18n.js` 词典/规则自动翻译（新增文案需同步在 `ui/js/core/I18n.js` 补英文）。
- 修改后必须运行 `node tools/check-architecture.js`，0 违规才可提交。

## 3. Git 版本管理规则（强制）

- 仓库：`E:/原型设计/mini-mrs3`（已配置本地钩子 `tools/git-hooks/`，`core.hooksPath`）。
- **AI 每次完成一处改动后必须立即创建一次提交**，禁止累积多次改动不提交，禁止使用 `--no-verify` 跳过检查。
- `.gitignore` 之外的所有源码/配置/脚本改动都在版本管理内；`vendor/`、`node_modules/`、`build/`、`dist/`、打包产物和 E2E 结果不入库。
- 提交信息必须说明**改了什么功能**以及**涉及的文件新增/修改/删除**，模板固定：

```
<type>(<scope>): <一句话摘要>

## 功能变更
- 功能点 1（为什么/改了什么）
- 功能点 2

## 文件变更
### 新增 (N)
- path/to/new.js
### 修改 (N)
- path/to/changed.js
### 删除 (N)
- path/to/removed.js（无则写「无」）
```

- `type` 取值：`feat` 新功能、`fix` 修复、`refactor` 重构、`docs` 文档、`test` 测试、`chore` 杂项、`style` 样式、`perf` 性能、`build` 构建、`revert` 回滚。
- 推荐用提交助手自动汇总文件变更（默认 `git add -A`，也可 `--staged` 只提交暂存区）：

```bash
node tools/git-commit.js -t feat -s lsp -m "clangd 支持悬停文档" -f "新增悬停 Tooltip 渲染" -f "I18n 补充英文词条"
```

- 提交前钩子 `pre-commit` 会自动执行架构守护与改动文件语法检查，失败会阻止提交；`commit-msg` 会校验上述模板。
- 提交后可在日志中确认：`git log --stat -1`。

## 4. 改完必做的验证

1. `node tools/check-architecture.js`（DDD + MVVM 分层约束）
2. 对改动的 JS 执行 `node --check <file>`（pre-commit 也会做）
3. 涉及界面/主进程联动的改动，运行 E2E：`env -u ELECTRON_RUN_AS_NODE "<minielectron.exe>" . --e2e`，结果看 `tools/e2e-result.json`（`errors` 为空）。
4. 涉及交付物时重新打包：`cmd /c build-dir.bat` 与 `cmd /c build-exe.bat`（产物位于 `RTTForGigadeviceStudio-portable/` 与 `RTTForGigadeviceStudio.exe`，不入库）。
