/* MVVM View：主界面 —— GD32 RT-Thread 环境总览与 BSP 浏览（渲染到编辑区 #welcome） */
'use strict';

class RttView {
  constructor(app) {
    this.app = app;
    this.vm = app.services.rtt;
    this.host = document.getElementById('welcome');
    this.vm.env.subscribe(() => this.render());
    this.vm.bsps.subscribe(() => this.renderList());
    this.vm.selectedBspId.subscribe(() => { this.renderList(); this.renderDetail(); });
    this.vm.busy.subscribe(() => this.renderDetail());
    this.vm.task.subscribe(() => this.renderDetail());
    this.vm.debugSession.subscribe(() => this.renderDetail());
    this.vm.downloadTask.subscribe(() => this.renderDetail());
    // 工作区管理面板与输入框联动
    this.vm.wsPanelOpen.subscribe(() => this.renderWsPanel());
    this.vm.workspaces.subscribe(() => this.renderWsPanel());
    this.vm.activeRoot.subscribe(() => this.renderWsPanel());
    this.vm.editingPath.subscribe(() => this.renderWsPanel());
    this.vm.wsBusy.subscribe(() => this.renderWsPanel());
    this.vm.wsError.subscribe(() => this.renderWsMsg());
    this.vm.wsDraft.subscribe(v => { const inp = document.getElementById('gh-ws-input'); if (inp) inp.value = v; });
    this.render();
  }

  render() {
    if (!this.host) return;
    const ov = this.vm.overview();
    const c = this.vm.counts();
    const arch = this.vm.archFilter();
    const keyword = this.vm.keyword();
    const scrollTop = this.host.scrollTop || 0;
    const stateOk = ov.allReady;

    const toolCards = ov.toolchains.length
      ? ov.toolchains.map(t => `
        <article class="gh-card gh-tool ${t.ready ? '' : 'is-bad'}" data-key="${U.esc(t.key)}">
          <div class="gh-card-top">
            <span class="gh-ic">${U.icon('gear', 16)}</span>
            <span class="gh-badge ${t.ready ? 'ok' : 'bad'}">${U.icon(t.ready ? 'check' : 'close', 11)}<span>${t.ready ? '已找到' : '未找到'}</span></span>
          </div>
          <div class="gh-card-name">${U.esc(t.title)}</div>
          <div class="gh-tags"><span class="gh-ver">${U.esc(t.version)}</span><span class="gh-arch">${U.esc(t.arch)}</span></div>
          <div class="gh-path" title="${U.esc(t.fullPath)}">${U.esc(t.path)}</div>
        </article>`).join('')
      : '<div class="gh-empty gh-empty-wide">未找到工具链</div>';

    const debuggerCards = ov.debuggers.length
      ? ov.debuggers.map(d => `
        <article class="gh-card gh-tool gh-dbg ${d.available ? '' : 'is-bad'}" data-key="${U.esc(d.key)}">
          <div class="gh-card-top">
            <span class="gh-ic">${U.icon('terminal', 16)}</span>
            <span class="gh-badge ${d.available ? 'ok' : 'bad'}">${U.icon(d.available ? 'check' : 'close', 11)}<span>${d.available ? '已找到' : '未找到'}</span></span>
          </div>
          <div class="gh-card-name">${U.esc(d.name)}</div>
          <div class="gh-path gh-path-solo" title="${U.esc(d.fullPath)}">${U.esc(d.path)}</div>
        </article>`).join('')
      : '<div class="gh-empty gh-empty-wide">未找到调试器</div>';

    this.host.innerHTML = `
      <div class="gh-page">
        <div class="gh-wrap">
          <section class="gh-hero ${stateOk ? '' : 'is-warn'}">
            <div class="gh-hero-main">
              <div class="gh-state ${stateOk ? 'ok' : 'warn'}"><span class="gh-dot"></span><span>${stateOk ? '组件齐全' : '组件待补全'}</span></div>
              <h1 class="gh-title">${stateOk ? 'GD32 / RT-Thread 开发组件已齐备' : 'GD32 / RT-Thread 开发组件待补全'}</h1>
              <p class="gh-sub">已找到 ${ov.tcOk} 套工具链、${ov.dgOk} 个调试器与 ${ov.bspCount} 个 GD32 BSP。环境盘点为只读；编译、清理、下载与调试仅针对所选 BSP。</p>
              <div class="gh-hero-tools">
                <button class="gh-root ${this.vm.wsPanelOpen() ? 'open' : ''}" id="gh-ws-toggle" title="当前 GD32 工作区（点击添加、切换或修改工作区）">${U.icon('folder', 13)}<span>${U.esc(ov.rootText)}</span>${U.icon('chevronDown', 12)}</button>
                <button class="gh-refresh" id="gh-refresh" title="重新扫描当前工作区">${U.icon('refresh', 13)}</button>
              </div>
            </div>
            <div class="gh-stats">
              <div class="gh-stat"><b>${ov.tcOk}/${ov.tcTotal}</b><span>工具链</span></div>
              <div class="gh-stat"><b>${ov.dgOk}/${ov.dgTotal}</b><span>调试器</span></div>
              <div class="gh-stat"><b>${U.esc(ov.rttVersion)}</b><span>RT-Thread 版本</span></div>
              <div class="gh-stat"><b>${ov.bspCount}</b><span>GD32 BSP</span></div>
            </div>
          </section>

          <div id="gh-ws-host"></div>

          <section class="gh-sec">
            <header class="gh-sec-head">
              <h2>${U.icon('gear', 15)}<span>工具链</span></h2>
              <span class="gh-meta">${ov.tcOk}/${ov.tcTotal} 已找到</span>
            </header>
            <div class="gh-grid-3">${toolCards}</div>
          </section>

          <section class="gh-sec">
            <header class="gh-sec-head">
              <h2>${U.icon('terminal', 15)}<span>调试器</span></h2>
              <span class="gh-meta">${ov.dgOk}/${ov.dgTotal} 已找到</span>
            </header>
            <p class="gh-desc">编译器与 GDB 取自当前工作区 toolchain/，OpenOCD 等调试器取自 debugger/；固件下载（F8）使用 OpenOCD 标准 CMSIS-DAP 协议（无需 GD-Link 原厂 DLL / CLI），并兼容 GD-Link GDB Server / GDLink_CLI 回退；当前调试会话使用 OpenOCD + GD-Link / CMSIS-DAP，其余调试器仅盘点。</p>
            <div class="gh-grid-3">${debuggerCards}</div>
          </section>

          <section class="gh-panel">
            <div class="gh-block">
              <header class="gh-sec-head">
                <h2>${U.icon('layers', 15)}<span>RT-Thread 与开发板支持包</span></h2>
                <span class="gh-meta">${c.all} 个 BSP</span>
              </header>
              <p class="gh-desc">源码版本与可用的 GD32 BSP。</p>
              <div class="gh-rt-card">
                <span class="gh-rt-badge">RT</span>
                <div class="gh-rt-info">
                  <div class="gh-rt-line">
                    <strong>RT-Thread</strong>
                    <span class="gh-ver">${ov.rttVersion === '-' ? '-' : 'v' + U.esc(ov.rttVersion)}</span>
                    <span class="gh-badge ${ov.rttReady ? 'ok' : 'bad'}">${U.icon(ov.rttReady ? 'check' : 'close', 11)}<span>${ov.rttReady ? '已找到' : '未找到'}</span></span>
                  </div>
                  <div class="gh-path" title="${U.esc(ov.rttRootText)}">${U.esc(ov.rttRootText)}</div>
                </div>
              </div>
            </div>

            <div class="gh-block gh-bsp-block">
              <h2 class="gh-bsp-title">GD32 BSP 浏览</h2>
              <p class="gh-desc">选择一块开发板，查看路径，并在下方编译、清理或启动调试。</p>
              <div class="gh-filter">
                <div class="gh-tabs">
                  <button class="gh-tab ${arch === 'all' ? 'active' : ''}" data-arch="all">全部 <em>${c.all}</em></button>
                  <button class="gh-tab ${arch === 'arm' ? 'active' : ''}" data-arch="arm">Arm <em>${c.arm}</em></button>
                  <button class="gh-tab ${arch === 'risc-v' ? 'active' : ''}" data-arch="risc-v">RISC-V <em>${c.riscV}</em></button>
                </div>
                <label class="gh-search">${U.icon('search', 12)}<input id="gh-search" type="text" placeholder="搜索开发板或标题" spellcheck="false" value="${U.esc(keyword)}"></label>
              </div>
              <div id="gh-bsp-grid" class="gh-bsp-grid"></div>
            </div>
          </section>

          <div id="gh-detail"></div>
        </div>
      </div>`;

    const refresh = document.getElementById('gh-refresh');
    if (refresh) {
      refresh.onclick = async () => {
        refresh.classList.add('spin');
        try {
          await this.vm.refresh();
          this.app.overlay.toast('已重新扫描当前 GD32 工作区', 'info', 1500);
        } finally { refresh.classList.remove('spin'); }
      };
    }
    const wsToggle = document.getElementById('gh-ws-toggle');
    if (wsToggle) wsToggle.onclick = () => this.vm.toggleWorkspaces();
    this.host.querySelectorAll('.gh-tab').forEach(btn => {
      btn.onclick = () => {
        this.vm.setArchFilter(btn.dataset.arch);
        this.host.querySelectorAll('.gh-tab').forEach(b => b.classList.toggle('active', b === btn));
        this.renderList();
      };
    });
    const search = document.getElementById('gh-search');
    if (search) {
      search.oninput = () => { this.vm.setKeyword(search.value); this.renderList(); };
    }

    this.renderList();
    this.renderDetail();
    this.renderWsPanel();
    this.host.scrollTop = scrollTop;
  }

  /* ---------------- 工作区选择器与管理面板 ---------------- */

  wsKey(p) { return String(p || '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase(); }

  wsBaseName(p) { return String(p || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop() || String(p || ''); }

  /** 展开/收起工作区管理面板（只更新面板与芯片状态，不重建整页） */
  renderWsPanel() {
    const host = document.getElementById('gh-ws-host');
    if (!host) return;
    const open = !!this.vm.wsPanelOpen();
    const toggle = document.getElementById('gh-ws-toggle');
    if (toggle) toggle.classList.toggle('open', open);
    if (!open) { host.innerHTML = ''; return; }
    const list = this.vm.workspaces();
    const activeKey = this.wsKey(this.vm.activeRoot());
    const editing = this.vm.editingPath();
    const busy = !!this.vm.wsBusy();

    const rows = list.map(p => {
      const isActive = this.wsKey(p) === activeKey;
      if (editing && editing === p) {
        return `<li class="gh-ws-item is-editing" data-path="${U.esc(p)}">
          <span class="gh-ws-ic">${U.icon('folder', 15)}</span>
          <div class="gh-ws-editwrap">
            <input class="gh-ws-input" id="gh-ws-edit-input" type="text" spellcheck="false" placeholder="工作区目录，如 D:\\gd32-workspace" value="${U.esc(this.vm.editDraft() || p)}">
            <div class="gh-ws-editops">
              <button class="gh-btn primary" id="gh-ws-edit-save" ${busy ? 'disabled' : ''}>${U.icon('save', 12)}<span>保存</span></button>
              <button class="gh-btn" id="gh-ws-edit-cancel" ${busy ? 'disabled' : ''}>取消</button>
            </div>
          </div>
        </li>`;
      }
      return `<li class="gh-ws-item ${isActive ? 'is-active' : ''}" data-path="${U.esc(p)}">
        <span class="gh-ws-ic">${U.icon('folder', 15)}</span>
        <div class="gh-ws-info">
          <div class="gh-ws-line">
            <span class="gh-ws-name" title="${U.esc(p)}">${U.esc(this.wsBaseName(p))}</span>
            ${isActive ? `<span class="gh-badge ok">${U.icon('check', 10)}<span>当前</span></span>` : ''}
          </div>
          <div class="gh-path" title="${U.esc(ghWin(p))}">${U.esc(ghWin(p))}</div>
        </div>
        <div class="gh-ws-ops">
          ${isActive ? '' : `<button class="gh-btn" data-ws-act="switch" ${busy ? 'disabled' : ''}>${U.icon('check', 12)}<span>切换</span></button>`}
          <button class="gh-btn" data-ws-act="edit" ${busy ? 'disabled' : ''}>${U.icon('edit', 12)}<span>修改</span></button>
          <button class="gh-btn" data-ws-act="remove" ${busy || list.length <= 1 ? 'disabled' : ''} title="${list.length <= 1 ? '至少保留一个工作区' : '移除工作区'}">${U.icon('trash', 12)}<span>移除</span></button>
        </div>
      </li>`;
    }).join('');

    host.innerHTML = `
      <section class="gh-ws-panel" id="gh-ws-panel">
        <div class="gh-ws-head">
          <div>
            <h2 class="gh-ws-title">${U.icon('folderOpen', 15)}<span>GD32 工作区</span><span class="gh-meta">${list.length} 个</span></h2>
            <p class="gh-desc">工作区是包含 <code>rtt/</code> 源码与 <code>debugger/</code> 的 GD32 开发目录。可以添加多个工作区并随时切换；环境盘点、编译与调试均作用于当前工作区。</p>
          </div>
          <button class="gh-iconbtn" id="gh-ws-close" title="收起工作区管理">${U.icon('close', 13)}</button>
        </div>
        <ul class="gh-ws-list">${rows || '<li class="gh-ws-empty">尚未登记工作区，请在下方添加</li>'}</ul>
        <div class="gh-ws-add">
          <div class="gh-ws-add-label">添加工作区</div>
          <div class="gh-ws-add-row">
            <input class="gh-ws-input" id="gh-ws-input" type="text" spellcheck="false" placeholder="输入或粘贴工作区路径，如 D:\\gd32-workspace" value="${U.esc(this.vm.wsDraft())}">
            <button class="gh-btn" id="gh-ws-browse" ${busy ? 'disabled' : ''}>${U.icon('folderOpen', 12)}<span>浏览…</span></button>
            <button class="gh-btn primary" id="gh-ws-add-btn" ${busy ? 'disabled' : ''}>${U.icon('plus', 12)}<span>添加并切换</span></button>
          </div>
          <div class="gh-ws-msg" id="gh-ws-msg"></div>
        </div>
      </section>`;
    this.bindWsPanel();
    this.renderWsMsg();
  }

  renderWsMsg() {
    const el = document.getElementById('gh-ws-msg');
    if (!el) return;
    const err = this.vm.wsError();
    el.className = 'gh-ws-msg' + (err ? ' is-error' : '');
    el.textContent = err || (this.vm.wsBusy()
      ? '正在校验并扫描工作区…'
      : '支持选择工作区根目录、其 rtt 子目录或任一 GD32 BSP 目录，会自动定位到工作区根。');
  }

  bindWsPanel() {
    const vm = this.vm;
    const click = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };

    click('gh-ws-close', () => vm.closeWorkspaces());
    click('gh-ws-browse', async () => {
      const picked = await vm.pickWorkspaceFolder();
      if (picked) { const inp = document.getElementById('gh-ws-input'); if (inp) { inp.value = picked; inp.focus(); } }
    });

    const doAdd = async () => {
      const inp = document.getElementById('gh-ws-input');
      const val = inp ? inp.value : '';
      vm.setWsDraft(val);
      await vm.addWorkspace(val);
    };
    click('gh-ws-add-btn', doAdd);
    const addInput = document.getElementById('gh-ws-input');
    if (addInput) {
      addInput.onkeydown = e => {
        if (e.key === 'Enter') { e.preventDefault(); doAdd(); }
        else if (e.key === 'Escape') vm.closeWorkspaces();
      };
    }

    const host = document.getElementById('gh-ws-host');
    if (host) {
      host.querySelectorAll('.gh-ws-item').forEach(li => {
        const p = li.dataset.path;
        li.querySelectorAll('[data-ws-act]').forEach(btn => {
          btn.onclick = () => {
            const act = btn.dataset.wsAct;
            if (act === 'switch') vm.switchWorkspace(p);
            else if (act === 'edit') vm.beginEditWorkspace(p);
            else if (act === 'remove') vm.removeWorkspace(p);
          };
        });
        const editInput = li.querySelector('#gh-ws-edit-input');
        if (editInput) {
          const saveEdit = async () => {
            const old = vm.editingPath();
            const val = editInput.value;
            vm.setEditDraft(val);
            await vm.updateWorkspace(old, val);
          };
          const saveBtn = li.querySelector('#gh-ws-edit-save');
          if (saveBtn) saveBtn.onclick = saveEdit;
          const cancelBtn = li.querySelector('#gh-ws-edit-cancel');
          if (cancelBtn) cancelBtn.onclick = () => vm.cancelEditWorkspace();
          editInput.onkeydown = e => {
            if (e.key === 'Enter') { e.preventDefault(); saveEdit(); }
            else if (e.key === 'Escape') vm.cancelEditWorkspace();
          };
          editInput.oninput = () => vm.setEditDraft(editInput.value);
          editInput.focus();
          editInput.select();
        }
      });
    }
  }

  /** 固件下载/烧录进度条（主界面所选 BSP 详情内） */
  renderDownloadBar(dl) {
    const status = dl.status || 'running';
    const pct = status === 'success' ? 100 : Math.max(0, Math.min(100, Number(dl.progress) || 0));
    const cls = status === 'success' ? 'is-ok' : status === 'failed' ? 'is-bad'
      : status === 'cancelled' ? 'is-muted' : '';
    const title = status === 'running' ? (dl.stage || '正在下载固件…')
      : status === 'success' ? '下载完成，目标已复位'
      : status === 'cancelled' ? '下载已取消' : '下载失败';
    const dur = dl.durationMs !== null && dl.durationMs !== undefined ? ` · ${dl.durationMs} ms` : '';
    const meta = status === 'running' ? `正在烧录 ${dl.bspName || ''}` : `${dl.bspName || ''}${dur}`;
    return `<div class="gh-dlbar ${cls}" id="gh-dlbar" data-status="${U.esc(status)}">
      <div class="gh-dlbar-top">
        <span class="gh-dlbar-title">${U.icon('download', 13)}<span>${U.esc(title)}</span><em>${U.esc(meta)}</em></span>
        <span class="gh-dlbar-pct">${pct}%</span>
      </div>
      <div class="gh-dlbar-track"><i style="width:${pct}%"></i></div>
      ${dl.error && status !== 'cancelled' ? `<div class="gh-dlbar-err">${U.esc(dl.error)}</div>` : ''}
    </div>`;
  }

  renderList() {
    const host = document.getElementById('gh-bsp-grid');
    if (!host) return;
    const list = this.vm.bsps();
    const selected = this.vm.selectedBspId();
    if (!list.length) {
      host.innerHTML = '<div class="gh-empty gh-empty-wide">没有匹配的 GD32 BSP</div>';
      return;
    }
    host.innerHTML = list.map(b => {
      const sel = b.id === selected;
      return `<button class="gh-bsp ${sel ? 'sel' : ''}" data-id="${U.esc(b.id)}" title="${U.esc(b.path)}">
        <span class="gh-bsp-check ${sel ? 'on' : ''}">${U.icon('check', 13)}</span>
        <span class="gh-bsp-name">${U.esc(b.name)}</span>
        <span class="gh-bsp-arch">${U.esc(b.architecture)}</span>
      </button>`;
    }).join('');
    host.querySelectorAll('.gh-bsp').forEach(btn => {
      btn.onclick = () => this.vm.selectBsp(btn.dataset.id);
    });
  }

  renderDetail() {
    const host = document.getElementById('gh-detail');
    if (!host) return;
    const b = this.vm.selectedBsp();
    if (!b) { host.innerHTML = ''; return; }
    const tc = this.vm.selectedToolchainCard();
    const task = this.vm.task();
    const sess = this.vm.debugSession();
    const elf = b.artifacts && b.artifacts.elf;
    const series = b.series || b.soc || '';
    const dl = this.vm.downloadTask();
    const dlBusy = !!(dl && dl.status === 'running');
    const showDl = !!(dl && (dlBusy || dl.bspId === b.id));
    const running = !!(task && task.status === 'running') || !!this.vm.busy();
    const dbgActive = !!(sess && ['starting', 'running', 'paused'].includes(sess.status));
    const locked = running || dbgActive || dlBusy;

    host.innerHTML = `
      <section class="gh-card gh-detail">
        <div class="gh-detail-head">
          <div class="gh-detail-id">
            <div class="gh-detail-name">
              <span>${U.esc(b.name)}</span>
              <span class="gh-arch">${U.esc(b.architecture)}</span>
              ${series ? `<span class="gh-arch">${U.esc(series)}</span>` : ''}
            </div>
            <div class="gh-path" title="${U.esc(ghWin(b.path))}">${U.esc(ghWin(b.path))}</div>
          </div>
          <div class="gh-detail-flags">
            <span class="gh-badge ${b.packagesReady ? 'ok' : 'bad'}">${U.icon(b.packagesReady ? 'check' : 'close', 11)}<span>${b.packagesReady ? '驱动包已就绪' : '驱动包缺失'}</span></span>
            <span class="gh-badge neutral">${elf ? `rtthread.elf ${Math.round(elf.size / 1024)} KB` : '尚未编译'}</span>
          </div>
        </div>
        <div class="gh-kv-grid">
          <div class="gh-kv"><span>工具链</span><b title="${U.esc(tc ? tc.title + ' ' + tc.version : '')}">${U.esc(tc ? tc.title : '-')}</b></div>
          <div class="gh-kv"><span>编译器</span><code title="${U.esc(tc ? tc.compiler : '')}">${U.esc(tc ? tc.compilerName : '-')}</code></div>
          <div class="gh-kv"><span>调试器 GDB</span><code title="${U.esc(tc ? tc.gdb : '')}">${U.esc(tc ? tc.gdbName : '-')}</code></div>
          <div class="gh-kv"><span>OpenOCD 目标</span><code>${U.esc(this.vm.openocdTargetName())}</code></div>
        </div>
        <div class="gh-detail-actions">
          <button class="gh-btn primary" id="gh-build" ${locked ? 'disabled' : ''}>${U.icon('build', 13)}<span>编译 (SCons)</span></button>
          <button class="gh-btn accent" id="gh-build-download" ${locked ? 'disabled' : ''} title="编译指定 BSP 并将其 rtthread.elf 烧录到 GD32 Flash (Ctrl+F8)">${U.icon('download', 13)}<span>编译并下载</span></button>
          <button class="gh-btn accent" id="gh-download" ${locked || !elf ? 'disabled' : ''} title="使用 OpenOCD 标准 CMSIS-DAP 将固件烧录到 GD32 Flash 并复位（兼容原厂 GDB Server / CLI 回退）(F8)">${U.icon('download', 13)}<span>${dlBusy ? '下载中…' : '下载 (F8)'}</span></button>
          ${dlBusy ? `<button class="gh-btn" id="gh-download-cancel">${U.icon('stop', 13)}<span>取消下载</span></button>` : ''}
          <button class="gh-btn" id="gh-clean" ${locked ? 'disabled' : ''}>${U.icon('trash', 13)}<span>清理</span></button>
          ${running ? `<button class="gh-btn" id="gh-cancel">${U.icon('stop', 13)}<span>取消任务</span></button>` : ''}
          <button class="gh-btn accent" id="gh-debug" ${locked || !elf ? 'disabled' : ''}>${U.icon('bug', 13)}<span>启动 GD-Link 调试</span></button>
          ${dbgActive ? `<button class="gh-btn" id="gh-debug-stop">${U.icon('stop', 13)}<span>停止调试</span></button>` : ''}
          <button class="gh-btn" id="gh-open">${U.icon('external', 13)}<span>打开工程源码</span></button>
          <span class="gh-status" id="gh-status">${U.esc(this.vm.statusText())}</span>
        </div>
        ${showDl ? this.renderDownloadBar(dl) : ''}
        ${dbgActive ? `<div class="gh-debugbar">
          <span class="gh-debugbar-label">调试控制</span>
          <button class="gh-btn" id="gh-dbg-cont" title="继续运行 (F5)">${U.icon('play', 12)}<span>继续</span></button>
          <button class="gh-btn" id="gh-dbg-pause" title="暂停 (F6)">${U.icon('pause', 12)}<span>暂停</span></button>
          <button class="gh-btn" id="gh-dbg-over" title="单步跳过 (F10)">${U.icon('stepOver', 12)}<span>单步跳过</span></button>
          <button class="gh-btn" id="gh-dbg-into" title="单步进入 (Shift+F10)">${U.icon('stepIn', 12)}<span>单步进入</span></button>
          <button class="gh-btn" id="gh-dbg-out" title="单步跳出 (Ctrl+F10)">${U.icon('stepOut', 12)}<span>单步跳出</span></button>
        </div>` : ''}
        ${task ? `<div class="gh-task">最近任务：${U.esc(task.action)} · ${U.esc(task.status)} · 退出码 ${task.exitCode === null || task.exitCode === undefined ? '-' : task.exitCode}${task.durationMs !== null && task.durationMs !== undefined ? ` · ${task.durationMs} ms` : ''}</div>` : ''}
        ${sess && sess.error ? `<div class="gh-task gh-task-bad">调试错误：${U.esc(sess.error)}</div>` : ''}
      </section>`;

    const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
    on('gh-build', () => this.vm.build('build'));
    on('gh-build-download', () => this.vm.buildAndDownload());
    on('gh-download', () => this.vm.download());
    on('gh-download-cancel', () => this.vm.cancelDownload());
    on('gh-clean', () => this.vm.build('clean'));
    on('gh-cancel', () => this.vm.cancel());
    on('gh-open', () => this.vm.openBsp());
    on('gh-debug', () => this.app.runCommand('debugStart'));
    on('gh-debug-stop', () => this.vm.debugStop());
    on('gh-dbg-cont', () => this.vm.debugAction('continue'));
    on('gh-dbg-pause', () => this.vm.debugAction('interrupt'));
    on('gh-dbg-over', () => this.vm.debugAction('step-over'));
    on('gh-dbg-into', () => this.vm.debugAction('step-into'));
    on('gh-dbg-out', () => this.vm.debugAction('step-out'));
  }
}

window.RttView = RttView;
