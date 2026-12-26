// -*- coding: utf-8 -*-
/* 组合根：显式装配 DDD 各层依赖，唯一知道具体实现的地方（仅支持 GD32 RT-Thread 开发） */
'use strict';

const { DomainEventBus } = require('../domain/event/DomainEventBus');
const { Gd32ToolchainSelector } = require('../domain/service/Gd32ToolchainSelector');
const { Workbench } = require('../domain/model/Workbench');
const { SerialConnection } = require('../domain/model/SerialConnection');

const { NodeFileSystemRepository } = require('../infrastructure/fs/NodeFileSystemRepository');
const { JsonConfigurationRepository } = require('../infrastructure/fs/JsonConfigurationRepository');
const { PowershellSerialGateway } = require('../infrastructure/system/PowershellSerialGateway');
const { ProcessTerminalGateway } = require('../infrastructure/system/ProcessTerminalGateway');
const { Gd32RttRepository } = require('../infrastructure/rtt/Gd32RttRepository');
const { SconsBuildGateway } = require('../infrastructure/rtt/SconsBuildGateway');
const { RttDebugGateway } = require('../infrastructure/rtt/RttDebugGateway');
const { RttDownloadGateway } = require('../infrastructure/rtt/RttDownloadGateway');
const ToolchainEnvironment = require('../infrastructure/toolchain/ToolchainEnvironment');
const { ClangdGateway } = require('../infrastructure/lsp/ClangdGateway');
const { ClangdCompileDb } = require('../infrastructure/lsp/ClangdCompileDb');
const { ElectronShell } = require('../infrastructure/electron/ElectronShell');
const { IpcAdapter } = require('../infrastructure/electron/IpcAdapter');

const { WorkbenchApplicationService } = require('../application/WorkbenchApplicationService');
const { FileApplicationService } = require('../application/FileApplicationService');
const { SerialApplicationService } = require('../application/SerialApplicationService');
const { TerminalApplicationService } = require('../application/TerminalApplicationService');
const { Gd32RttApplicationService } = require('../application/Gd32RttApplicationService');
const { LspApplicationService } = require('../application/LspApplicationService');

class Container {
  constructor({ root, app, userDir }) {
    this.root = root;
    this.app = app;
    this.userDir = userDir;
    this.bus = new DomainEventBus();
    this._services = new Map();

    // 领域实体
    const configRepo = new JsonConfigurationRepository(userDir);
    this.workbench = new Workbench({ config: configRepo.loadConfig(), state: configRepo.loadState(), bus: this.bus });
    this.serialConnection = new SerialConnection({ bus: this.bus });

    // 基础设施适配器
    this._services.set('configRepo', configRepo);
    this._services.set('fsRepo', new NodeFileSystemRepository());
    this._services.set('serialGateway', new PowershellSerialGateway());
    this._services.set('terminalGateway', new ProcessTerminalGateway());

    const rttRepo = new Gd32RttRepository({ userDir });
    const selector = new Gd32ToolchainSelector();
    // 工具链目录随当前 GD32 工作区动态解析（编译器/调试器取自工作区，不用内置副本）
    const workbench = this.workbench;
    this._services.set('toolchainEnv', {
      get toolchainDir() {
        const active = (workbench.config && workbench.config.gd32ActiveWorkspace) || '';
        const root = rttRepo.normalizeRoots(active || rttRepo.defaultRoot()).root;
        return ToolchainEnvironment.discover(root).toolchainDir || '';
      }
    });
    this._services.set('rttRepo', rttRepo);
    this._services.set('sconsGateway', new SconsBuildGateway({ repo: rttRepo, onEvent: (ch, payload) => this.shell.send(ch, payload) }));
    this._services.set('rttDebugGateway', new RttDebugGateway({ repo: rttRepo, selector, onEvent: (ch, payload) => this.shell.send(ch, payload) }));
    this._services.set('rttDownloadGateway', new RttDownloadGateway({
      repo: rttRepo, selector, getConfig: () => this.workbench.config,
      onEvent: (ch, payload) => this.shell.send(ch, payload)
    }));
    // clangd 插件：二进制取自 vendor/clangd、工作区 toolchain/clangd 或用户插件目录；编译数据库缓存在 userDir
    this._services.set('clangdCompileDb', new ClangdCompileDb({ userDir }));
    this._services.set('lspGateway', new ClangdGateway({
      userDir, resolveAppRoot: () => ToolchainEnvironment.resolveAppRoot(),
      onEvent: payload => this.shell.send('lsp:event', payload)
    }));

    this.shell = new ElectronShell({ root, app, config: this.workbench.config });
    this._services.set('windowGateway', this.shell);
    this._services.set('dialogGateway', this.shell);

    // 应用服务
    this.workbenchApp = new WorkbenchApplicationService({ container: this });
    this.fileApp = new FileApplicationService({ container: this });
    this.serialApp = new SerialApplicationService({ container: this });
    this.terminalApp = new TerminalApplicationService({ container: this });
    this.rttApp = new Gd32RttApplicationService({ container: this });
    this.lspApp = new LspApplicationService({ container: this });

    this.ipc = new IpcAdapter({ container: this, shell: this.shell });
  }

  get(symbol) {
    if (!this._services.has(symbol)) throw new Error('未注册依赖: ' + String(symbol && symbol.description || symbol));
    return this._services.get(symbol);
  }

  boot() {
    this.workbenchApp.setStartupPaths(process.argv.slice(2));
    this.ipc.bindDomainEvents();
    this.ipc.register();
    this.shell.setTheme(this.workbench.config.theme);
    this.shell.onClosed(() => {
      this.get('serialGateway').close();
      this.get('terminalGateway').kill();
      this.get('sconsGateway').dispose();
      this.get('rttDebugGateway').dispose();
      this.get('rttDownloadGateway').dispose();
      this.get('lspGateway').dispose();
    });
    this.shell.onReady(() => {
      if (process.argv.includes('--e2e')) {
        require('./E2E').run(this);
      }
    });
    this.shell.createWindow();
  }
}

module.exports = { Container };
