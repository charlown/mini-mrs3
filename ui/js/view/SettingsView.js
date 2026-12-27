/* MVVM View：编辑器设置、clangd 插件、GD32 RT-Thread 环境与关于信息 */
'use strict';

class SettingsView {
  constructor(app) {
    this.app = app;
    this.vm = app.services.settings;
    this.lsp = app.services.lsp || null;
    this.host = document.getElementById('view-settings');
    this.app.config.subscribe(() => this.render());
    if (this.app.services.rtt && this.app.services.rtt.env) {
      this.app.services.rtt.env.subscribe(() => this.render());
    }
    if (this.lsp) {
      const rerender = () => this.render();
      for (const key of ['plugin', 'enabled', 'serverState', 'serverMessage', 'installing', 'compileDb', 'activeStatus']) {
        const obs = this.lsp[key];
        if (obs && typeof obs.subscribe === 'function') obs.subscribe(rerender);
      }
      for (const key of ['installInfo', 'progress']) {
        const obs = this.lsp[key];
        if (obs && typeof obs.subscribe === 'function') obs.subscribe(() => this._updateProgress());
      }
    }
    this.render();
  }

  _progressText() {
    if (!this.lsp) return '';
    const inst = this.lsp.installInfo();
    if (inst) return `${inst.message || ''}${inst.percent !== null && inst.percent !== undefined ? ' (' + inst.percent + '%)' : ''}`;
    const p = this.lsp.progress();
    if (p && p.active) return `索引中${p.title ? ': ' + p.title : ''}${p.percentage !== null && p.percentage !== undefined ? ' ' + p.percentage + '%' : ''}`;
    return '';
  }

  _updateProgress() {
    const el = document.getElementById('lsp-progress');
    if (el) el.textContent = this._progressText();
  }

  _lspHtml(c) {
    const lsp = this.lsp;
    if (!lsp) return '';
    const p = lsp.plugin();
    const st = lsp.serverState();
    const db = lsp.compileDb();
    const enabled = c.clangdEnabled !== false;
    const stateText = { running: '运行中', starting: '启动中…', stopped: '已停止', error: '错误' }[st] || st;
    const stateCls = st === 'running' ? 'ok' : (st === 'error' ? 'bad' : '');
    const pluginCls = p.found ? 'ok' : 'bad';
    const dbText = db && db.entries
      ? `${db.entries} 条编译命令${db.generated ? '（本次生成）' : '（缓存复用）'}`
      : (db && db.error ? '生成失败: ' + db.error : '未生成（打开 BSP 内 C/C++ 文件后自动生成）');
    const rows = [];
    rows.push(`<div class="settings-plugin-row">
        <label class="settings-chk"><input type="checkbox" id="lsp-enabled"${enabled ? ' checked' : ''}> 启用 clangd 插件</label>
        <span class="settings-tc-state ${pluginCls}">${p.found ? '已找到 clangd' : '未找到 clangd'}</span>
        <span class="settings-tc-state ${stateCls}">${U.esc(stateText)}</span>
      </div>`);
    rows.push(`<div class="settings-plugin-row"><span class="settings-plugin-key">可执行文件</span><code>${U.esc(p.exe || '未找到')}</code></div>`);
    rows.push(`<div class="settings-plugin-row"><span class="settings-plugin-key">版本 / 来源</span><span>${U.esc(p.version || '-')} · ${U.esc(p.source || '-')}</span></div>`);
    rows.push(`<div class="settings-plugin-row"><span class="settings-plugin-key">编译数据库</span><span>${U.esc(dbText)}</span></div>`);
    if (db && db.dir) rows.push(`<div class="settings-plugin-path">缓存目录: ${U.esc(db.dir)}</div>`);
    if (lsp.serverMessage()) rows.push(`<div class="settings-plugin-row"><span class="settings-plugin-key">服务状态</span><span>${U.esc(lsp.serverMessage())}</span></div>`);
    if (lsp.activeStatus()) rows.push(`<div class="settings-plugin-row"><span class="settings-plugin-key">当前文件</span><span>${U.esc(lsp.activeStatus())}</span></div>`);
    rows.push(`<div class="settings-plugin-row">
        <label class="settings-plugin-key" for="lsp-path">自定义路径</label>
        <input type="text" id="lsp-path" class="settings-input" value="${U.esc(c.clangdPath || '')}" placeholder="clangd.exe 或包含 bin/clangd.exe 的目录；留空自动探测" spellcheck="false">
      </div>`);
    rows.push(`<div class="settings-plugin-actions">
        <button class="btn" id="lsp-install"${lsp.installing() ? ' disabled' : ''}>${lsp.installing() ? '安装中…' : '安装 / 更新 clangd'}</button>
        <button class="btn" id="lsp-restart">重启语言服务</button>
        <button class="btn" id="lsp-stop">停止</button>
        <button class="btn" id="lsp-refresh">重新检测</button>
      </div>`);
    rows.push(`<div class="lsp-progress" id="lsp-progress">${U.esc(this._progressText())}</div>`);
    rows.push(`<div class="settings-plugin-path">插件目录: ${U.esc(p.dir || p.installDir || '-')}</div>`);
    rows.push(`<div class="dim">clangd 为 C/C++ 提供补全、诊断（问题面板 + 波浪线）、悬停文档、转到定义 (F12 / Ctrl+Click)、查找引用 (Shift+F12)、格式化 (Shift+Alt+F) 与重命名 (F2)。</div>`);
    return `
      <div class="settings-header">插件 · clangd (C/C++ 语言服务)</div>
      <div class="settings-plugin">${rows.join('')}</div>`;
  }

  render() {
    if (!this.host) return;
    const c = this.app.config();
    const info = this.vm.ABOUT();
    const env = (this.app.services.rtt && this.app.services.rtt.env()) || {};
    const tcs = env.toolchains || [];
    const bsps = env.bsps || [];
    const armCount = bsps.filter(b => b.arch === 'arm').length;
    const riscvCount = bsps.filter(b => b.arch === 'risc-v').length;
    const tcRows = tcs.length
      ? tcs.map(t => `<div class="settings-tc-row">
          <span class="settings-tc-name">${U.esc(t.label)}</span>
          <span class="settings-tc-state ${t.ready ? 'ok' : 'bad'}">${t.ready ? '可用' : '缺失'}</span>
          <div class="settings-tc-path">CC: ${U.esc(t.compiler || '-')}</div>
          <div class="settings-tc-path">GDB: ${U.esc(t.debugger || '-')}</div>
        </div>`).join('')
      : '<div class="dim">未发现当前工作区的 toolchain 工具链</div>';
    this.host.innerHTML = `
      <div class="settings-header">编辑器设置 <span class="settings-sub">更改立即生效并自动保存</span></div>
      <div class="settings-list">
        ${this._row('主题', `<select id="set-theme"><option value="dark"${c.theme !== 'light' ? ' selected' : ''}>深色 (Dark+)</option><option value="light"${c.theme === 'light' ? ' selected' : ''}>浅色 (Light+)</option></select>`)}
        ${this._row('界面语言', `<select id="set-language"><option value="zh-CN"${c.language !== 'en-US' ? ' selected' : ''}>简体中文</option><option value="en-US"${c.language === 'en-US' ? ' selected' : ''}>English</option></select>`)}
        ${this._row('字体大小', `<input type="number" id="set-fontSize" min="10" max="32" value="${c.fontSize || 14}">`)}
        ${this._row('Tab 宽度', `<input type="number" id="set-tabSize" min="1" max="8" value="${c.tabSize || 4}">`)}
        ${this._row('自动换行', `<input type="checkbox" id="set-wordWrap"${c.wordWrap ? ' checked' : ''}>`)}
        ${this._row('显示行号', `<input type="checkbox" id="set-showLineNumbers"${c.showLineNumbers !== false ? ' checked' : ''}>`)}
        ${this._row('自动保存', `<select id="set-autoSave"><option value="off"${c.autoSave === 'off' ? ' selected' : ''}>关闭</option><option value="afterDelay"${c.autoSave === 'afterDelay' ? ' selected' : ''}>延迟保存</option><option value="onFocusChange"${c.autoSave === 'onFocusChange' ? ' selected' : ''}>切换标签时保存</option></select>`)}
        ${this._row('自动保存延迟(ms)', `<input type="number" id="set-autoSaveDelay" min="300" step="100" value="${c.autoSaveDelay || 1000}">`)}
        ${this._row('下载后端', `<select id="set-downloadBackend"><option value="auto"${c.downloadBackend !== 'gdlink-cli' && c.downloadBackend !== 'gdlink' && c.downloadBackend !== 'openocd' ? ' selected' : ''}>自动（优先 OpenOCD / CMSIS-DAP）</option><option value="openocd"${c.downloadBackend === 'openocd' ? ' selected' : ''}>OpenOCD（标准 CMSIS-DAP）</option><option value="gdlink-cli"${c.downloadBackend === 'gdlink-cli' ? ' selected' : ''}>GDLink_CLI（原厂脚本烧录）</option><option value="gdlink"${c.downloadBackend === 'gdlink' ? ' selected' : ''}>GD-Link GDB Server</option></select>`)}
      </div>
      ${this._lspHtml(c)}
      <div class="settings-header">GD32 RT-Thread 环境</div>
      <div class="settings-about">
        <div>RT-Thread 源码: ${U.esc(env.rttRoot || '-')} ${env.rttVersion ? `<b>v${U.esc(env.rttVersion)}</b>` : ''}</div>
        <div>GD32 BSP: ${U.esc(String(bsps.length))} 个（Arm ${U.esc(String(armCount))} / RISC-V ${U.esc(String(riscvCount))}）</div>
        <div>SCons: ${env.scons && env.scons.ready ? `内置 v${U.esc(env.scons.version)}` : '未找到'}</div>
        <div>OpenOCD: ${U.esc((env.openocd && env.openocd.exe) || '-')}</div>
        <div>GD-Link GDB Server: ${U.esc((env.gdlinkGdbServer && env.gdlinkGdbServer.exe) || '-')}</div>
        <div>GDLink_CLI: ${U.esc((env.gdlinkCli && env.gdlinkCli.exe) || '-')}</div>
        <div>Python: ${U.esc(env.python || '-')}</div>
        <div class="settings-tc-title">编译器与调试器（取自当前工作区 toolchain/ 与 debugger/，不使用内置）</div>
        <div class="settings-tc-list">${tcRows}</div>
        <div class="dim">工具链目录: ${U.esc(env.toolchainDir || info.toolchainDir || '-')}</div>
      </div>
      <div class="settings-header">关于</div>
      <div class="settings-about">
        <div>RTTForGigadeviceStudio <b>${info.version}</b></div>
        <div>内核: minielectron-v34.5.8-win32-x64.exe</div>
        <div>定位: 仅支持 GD32 芯片 RT-Thread 开发（SCons 构建 · GD-Link/CMSIS-DAP 调试 · GDB/MI）</div>
        <div>Electron ${info.electron} · Node ${info.node}</div>
        <div>配置目录: ${U.esc(info.userData)}</div>
        <div>架构: DDD（领域驱动）+ MVVM（模型-视图-视图模型）</div>
        <button class="btn" id="set-shortcuts">查看快捷键</button>
      </div>`;
    const bind = (id, key, parse) => {
      const el = document.getElementById('set-' + id);
      if (!el) return;
      el.addEventListener('change', () => {
        this.vm.update(key, parse ? parse(el) : (el.type === 'checkbox' ? el.checked : el.value));
      });
    };
    bind('theme', 'theme');
    bind('language', 'language');
    bind('fontSize', 'fontSize', el => Math.max(10, Math.min(32, Number(el.value) || 14)));
    bind('tabSize', 'tabSize', el => Math.max(1, Math.min(8, Number(el.value) || 4)));
    bind('wordWrap', 'wordWrap');
    bind('showLineNumbers', 'showLineNumbers');
    bind('autoSave', 'autoSave');
    bind('autoSaveDelay', 'autoSaveDelay', el => Math.max(300, Number(el.value) || 1000));
    bind('downloadBackend', 'downloadBackend');
    const shortcutsBtn = document.getElementById('set-shortcuts');
    if (shortcutsBtn) shortcutsBtn.onclick = () => this.app.showShortcuts();
    this._bindLspControls();
  }

  _bindLspControls() {
    const lsp = this.lsp;
    if (!lsp) return;
    const chk = document.getElementById('lsp-enabled');
    if (chk) chk.addEventListener('change', () => this.vm.update('clangdEnabled', chk.checked));
    const pathInput = document.getElementById('lsp-path');
    if (pathInput) {
      pathInput.addEventListener('change', () => this.vm.update('clangdPath', pathInput.value.trim()));
      pathInput.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); pathInput.blur(); }
      });
    }
    const on = (id, fn) => {
      const el = document.getElementById(id);
      if (el) el.onclick = fn;
    };
    on('lsp-install', () => lsp.install());
    on('lsp-restart', () => lsp.restart());
    on('lsp-stop', () => lsp.stop());
    on('lsp-refresh', () => lsp.refreshStatus({ force: true }));
  }

  _row(label, control) {
    return `<div class="setting-row"><div class="setting-label">${label}</div><div class="setting-control">${control}</div></div>`;
  }
}

window.SettingsView = SettingsView;
