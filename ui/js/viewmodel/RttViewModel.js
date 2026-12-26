/* MVVM ViewModel：GD32 RT-Thread 环境、BSP 清单与 SCons 构建/调试（纯状态与用例） */
'use strict';

// 主界面展示用元数据：工具链展示名 / 版本 / 架构（顺序同设计稿）
const GH_TC_DISPLAY = {
  arm: { title: 'GD32 Arm GCC', version: 'v15.2.1', arch: 'Arm' },
  gcc15: { title: 'RISC-V GCC', version: 'v15.2.0', arch: 'RISC-V' },
  gcc10: { title: 'Nuclei GCC', version: 'v10.2.0', arch: 'RISC-V' }
};
const GH_TC_ORDER = ['arm', 'gcc15', 'gcc10'];
const ghNorm = p => String(p || '').replace(/\\/g, '/');
const ghWin = p => ghNorm(p).replace(/\//g, '\\');
function ghRel(base, p) {
  const b = ghNorm(base).replace(/\/+$/, '');
  const f = ghNorm(p);
  if (!b) return f;
  return f.toLowerCase().startsWith(b.toLowerCase() + '/') ? f.slice(b.length + 1) : f;
}
function ghBaseName(p) { return ghNorm(p).split('/').pop() || ''; }
// 工作区路径比较键：忽略斜杠方向、末尾斜杠与大小写
const wsKey = p => ghNorm(String(p || '').trim()).replace(/\/+$/, '').toLowerCase();
const wsIsAbs = p => /^(?:[a-zA-Z]:[\\/]|\\\\|\/)/.test(String(p || '').trim());

class RttViewModel extends ViewModel {
  constructor({ rttModel, app }) {
    super('RttViewModel');
    this.model = rttModel;
    this.app = app;

    this.env = new Observable(null);
    this.archFilter = new Observable('all');
    this.keyword = new Observable('');
    this.selectedBspId = new Observable(null);
    this.busy = new Observable(false);
    this.task = new Observable(null);
    this.debugSession = new Observable(null);
    this.downloadTask = new Observable(null);
    this.downloadBusy = new Computed(() => {
      const t = this.downloadTask();
      return !!(t && t.status === 'running');
    }, [this.downloadTask]);

    // 可添加 / 修改的 GD32 工作区（含 rtt/ 与 debugger/ 的目录）
    this.workspaces = new Observable([]);
    this.activeRoot = new Observable('');
    this.wsPanelOpen = new Observable(false);
    this.wsBusy = new Observable(false);
    this.wsError = new Observable('');
    this.wsDraft = new Observable('');
    this.editingPath = new Observable('');
    this.editDraft = new Observable('');

    this.bsps = new Computed(() => {
      const list = ((this.env() || {}).bsps || []).slice();
      const arch = this.archFilter();
      const kw = String(this.keyword() || '').trim().toLowerCase();
      return list.filter(b => {
        if (arch !== 'all' && b.arch !== arch) return false;
        if (!kw) return true;
        return [b.name, b.arch, b.architecture, b.series, b.soc, b.readmeTitle]
          .some(v => String(v || '').toLowerCase().includes(kw));
      });
    }, [this.env, this.archFilter, this.keyword]);

    this.selectedBsp = new Computed(() => {
      const id = this.selectedBspId();
      return ((this.env() || {}).bsps || []).find(b => b.id === id) || null;
    }, [this.env, this.selectedBspId]);

    this.selectedToolchain = new Computed(() => {
      const b = this.selectedBsp();
      if (!b) return null;
      return ((this.env() || {}).toolchains || []).find(t => t.key === b.toolchainKey) || null;
    }, [this.env, this.selectedBsp]);

    this.counts = new Computed(() => {
      const list = (this.env() || {}).bsps || [];
      return {
        all: list.length,
        arm: list.filter(b => b.arch === 'arm').length,
        riscV: list.filter(b => b.arch === 'risc-v').length
      };
    }, [this.env]);

    /** 主界面概览：工具链 / 调试器 / RT-Thread / BSP 的盘点卡片数据 */
    this.overview = new Computed(() => {
      const e = this.env() || {};
      const sorted = (e.toolchains || []).slice().sort((a, b) => {
        const ia = GH_TC_ORDER.indexOf(a.key), ib = GH_TC_ORDER.indexOf(b.key);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      });
      const tcParent = ghNorm(e.toolchainDir || '').replace(/\/[^/]+$/, '');
      const toolchains = sorted.map(t => {
        const d = GH_TC_DISPLAY[t.key] || {};
        const m = String(t.label || '').match(/(\d+(?:\.\d+)+)/);
        const ver = d.version || (m ? 'v' + m[1] : '');
        return {
          key: t.key,
          title: d.title || t.label || t.key,
          version: ver,
          arch: d.arch || (t.arch === 'arm' ? 'Arm' : 'RISC-V'),
          path: ghRel(tcParent, t.compiler),
          fullPath: ghNorm(t.compiler),
          ready: !!t.ready
        };
      });
      const debuggers = (e.debuggers || []).map(d => ({
        key: d.key,
        name: d.name,
        path: ghRel(e.root, d.path),
        fullPath: ghNorm(d.path),
        available: !!d.available
      }));
      const bsps = e.bsps || [];
      const tcOk = toolchains.filter(t => t.ready).length;
      const dgOk = debuggers.filter(d => d.available).length;
      return {
        rootText: e.root ? ghWin(e.root) : '未找到 GD32 工作区',
        rootFull: ghNorm(e.root || ''),
        rttRootText: ghWin(e.rttRoot || '-'),
        rttVersion: e.rttVersion || '-',
        rttReady: !!e.reachable,
        toolchains,
        debuggers,
        tcOk,
        tcTotal: toolchains.length,
        dgOk,
        dgTotal: debuggers.length,
        bspCount: bsps.length,
        allReady: toolchains.length > 0 && tcOk === toolchains.length
          && debuggers.length > 0 && dgOk === debuggers.length
          && !!e.reachable && bsps.length > 0
      };
    }, [this.env]);

    /** 所选 BSP 对应的工具链展示卡片（含编译器 / GDB 绝对路径） */
    this.selectedToolchainCard = new Computed(() => {
      const b = this.selectedBsp();
      const tc = this.selectedToolchain();
      const ov = this.overview();
      if (!b || !tc) return null;
      const card = ov.toolchains.find(t => t.key === tc.key) || null;
      return {
        title: card ? card.title : tc.label,
        version: card ? card.version : '',
        arch: card ? card.arch : '',
        compiler: ghNorm(tc.compiler),
        gdb: ghNorm(tc.debugger),
        compilerName: ghBaseName(tc.compiler),
        gdbName: ghBaseName(tc.debugger)
      };
    }, [this.selectedBsp, this.selectedToolchain, this.overview]);

    this.openocdTargetName = new Computed(() => {
      const b = this.selectedBsp();
      if (!b) return '-';
      let series = String(b.series || '').toLowerCase();
      if (series === 'gd32vf103v') series = 'gd32vf103';
      return series ? `openocd_gdlink_${series}.cfg` : '-';
    }, [this.selectedBsp]);

    this.statusText = new Computed(() => {
      const t = this.task();
      const dl = this.downloadTask();
      if (t && t.status === 'running') return `SCons ${t.action === 'clean' ? '清理' : '编译'}中: ${t.bspName}`;
      if (dl && dl.status === 'running') return `下载中: ${dl.bspName}${dl.stage ? ' · ' + dl.stage : ''}`;
      // 展示最近一次完成的动作（下载或 SCons 构建）
      const dlAt = dl ? (Date.parse(dl.finishedAt || dl.startedAt || 0) || 0) : 0;
      const tAt = t ? (Date.parse(t.finishedAt || t.startedAt || 0) || 0) : 0;
      if (dl && dlAt >= tAt) {
        if (dl.status === 'success') {
          return `下载完成: ${dl.bspName}${dl.durationMs !== null && dl.durationMs !== undefined ? ` (${dl.durationMs} ms)` : ''}`;
        }
        if (dl.status === 'failed') return `下载失败: ${dl.bspName}${dl.error ? ' · ' + dl.error : ''}`;
        if (dl.status === 'cancelled') return `下载已取消: ${dl.bspName}`;
      }
      if (t && t.status === 'success') return `编译成功: ${t.bspName} (${t.durationMs} ms)`;
      if (t && t.status === 'failed') return `构建失败: ${t.bspName}`;
      const s = this.debugSession();
      if (s && s.status === 'paused') {
        const loc = s.location;
        return `调试暂停: ${s.bspName}${loc && (loc.function || loc.line) ? ` · ${loc.function || ''}${loc.line ? ':' + loc.line : ''}` : ''}`;
      }
      if (s && s.status === 'starting') return `调试启动中: ${s.bspName}`;
      if (s && s.status === 'running') return `调试运行中: ${s.bspName}`;
      return 'RT-Thread 环境就绪';
    }, [this.task, this.downloadTask, this.debugSession]);

    // 工具栏与状态栏展示
    this.selectedName = new Computed(() => {
      const b = this.selectedBsp();
      return b ? b.name : '未选择 BSP';
    }, [this.selectedBsp]);
    this.architectureLabel = new Computed(() => {
      const b = this.selectedBsp();
      if (!b) return 'GD32 RT-Thread';
      return `${b.architecture} · ${b.series || b.soc || 'GD32'}`;
    }, [this.selectedBsp]);
    this.selectedToolchainLabel = new Computed(() => {
      const tc = this.selectedToolchain();
      if (!tc) return '未绑定工具链';
      const card = this.overview().toolchains.find(t => t.key === tc.key);
      return card ? card.title : tc.label;
    }, [this.selectedToolchain, this.overview]);
    this.toolbarLabel = new Computed(() => {
      const b = this.selectedBsp();
      if (!b) return 'GD32 RT-Thread';
      const tc = this.selectedToolchain();
      const card = tc ? this.overview().toolchains.find(t => t.key === tc.key) : null;
      return `${b.name}${tc ? ' · ' + (card ? card.title : tc.label) : ''}`;
    }, [this.selectedBsp, this.selectedToolchain, this.overview]);
  }

  async init() {
    const cfg = (this.app && this.app.config && this.app.config()) || {};
    const saved = [];
    for (const p of (Array.isArray(cfg.gd32Workspaces) ? cfg.gd32Workspaces : [])) {
      const s = String(p || '').trim();
      if (s && !saved.some(x => wsKey(x) === wsKey(s))) saved.push(s);
    }
    this.workspaces.set(saved);
    let active = String(cfg.gd32ActiveWorkspace || '').trim();
    if (!active && saved.length) active = saved[0];
    this.activeRoot.set(active);

    let env = await this.model.environment(active || undefined);
    // 已保存的当前工作区失效时，依次尝试列表内其他工作区
    if ((!env || !env.reachable) && saved.length > 1) {
      for (const p of saved) {
        if (wsKey(p) === wsKey(active)) continue;
        const e = await this.model.environment(p);
        if (e && e.reachable) { active = p; env = e; break; }
      }
    }
    // 所有已保存工作区均不可达时，回退到默认工作区（程序运行的当前目录）
    if (!env || !env.reachable) {
      const def = await this.model.environment(undefined);
      if (def && def.root && wsKey(def.root) !== wsKey((env && env.root) || '')) env = def;
    }
    this.setEnv(env);
    if (env && env.root) await this.syncWorkspaceRecord(active, env.root);
    this.subscribeEvents();
  }

  /** 扫描工作区（默认当前激活工作区）并刷新环境与 BSP 选择 */
  async refresh(root) {
    const target = root !== undefined ? root : (this.activeRoot() || undefined);
    const env = await this.model.environment(target);
    this.setEnv(env);
    if (env && env.root && wsKey(this.activeRoot()) !== wsKey(env.root)) this.activeRoot.set(env.root);
    return env;
  }

  setEnv(env) {
    this.env.set(env);
    const bsps = (env && env.bsps) || [];
    if (!this.selectedBspId() && bsps.length) {
      this.selectedBspId.set(bsps[0].id);
    } else if (this.selectedBspId() && !bsps.some(b => b.id === this.selectedBspId())) {
      this.selectedBspId.set(bsps.length ? bsps[0].id : null);
    }
  }

  /** 把规范化后的工作区根写回列表与当前项，并持久化到配置 */
  async syncWorkspaceRecord(prevRoot, canonicalRoot) {
    const list = this.workspaces().slice();
    const key = wsKey(canonicalRoot);
    let changed = false;
    if (!list.some(p => wsKey(p) === key)) {
      const idx = prevRoot ? list.findIndex(p => wsKey(p) === wsKey(prevRoot)) : -1;
      if (idx >= 0) list[idx] = canonicalRoot; else list.push(canonicalRoot);
      this.workspaces.set(list);
      changed = true;
    }
    if (wsKey(this.activeRoot()) !== key) { this.activeRoot.set(canonicalRoot); changed = true; }
    if (changed) await this.persist();
  }

  async persist() {
    await this.app.setConfig({
      gd32Workspaces: this.workspaces().slice(),
      gd32ActiveWorkspace: this.activeRoot() || ''
    });
  }

  /** 切换工作区 / 编译 / 调试的互斥检查 */
  canChangeWorkspace() {
    const t = this.task();
    if (this.busy() || (t && t.status === 'running')) {
      return '已有 SCons 任务正在执行，请先取消或等待完成再切换工作区';
    }
    if (this.downloadBusy()) {
      return '固件下载进行中，请等待完成或先取消下载再切换工作区';
    }
    const s = this.debugSession();
    if (s && ['starting', 'running', 'paused'].includes(s.status)) {
      return '调试会话进行中，请先停止调试再切换工作区';
    }
    return '';
  }

  /** 校验路径是否为可用 GD32 工作区（含 rtt/ 源码与 GD32 BSP） */
  async probeWorkspace(rawPath) {
    const p = String(rawPath || '').trim().replace(/^"+|"+$/g, '');
    if (!p) return { ok: false, error: '请输入工作区路径' };
    if (!wsIsAbs(p)) return { ok: false, error: '请输入绝对路径，如 D:\\gd32-workspace' };
    const env = await this.model.environment(p);
    if (!env || !env.reachable) {
      const detail = ((env && env.errors) || []).find(e => /不存在|源码/.test(e)) || '未找到 rtt/include/rtthread.h 与 rtt/src/thread.c';
      return { ok: false, error: `不是有效的 GD32 工作区：${detail}`, env };
    }
    if (!(env.bsps || []).length) {
      return { ok: false, error: `工作区中没有 GD32 BSP：${env.root}`, env };
    }
    return { ok: true, env, root: env.root };
  }

  openWorkspaces() { this.wsError.set(''); this.wsPanelOpen.set(true); }
  closeWorkspaces() { this.wsPanelOpen.set(false); this.editingPath.set(''); this.editDraft.set(''); this.wsError.set(''); }
  toggleWorkspaces() { if (this.wsPanelOpen()) this.closeWorkspaces(); else this.openWorkspaces(); }
  setWsDraft(v) { this.wsDraft.set(String(v || '')); if (this.wsError()) this.wsError.set(''); }

  async pickWorkspaceFolder() {
    const picked = await this.model.pickFolder(this.wsDraft() || this.activeRoot() || undefined);
    if (picked) { this.wsDraft.set(picked); this.wsError.set(''); }
    return picked;
  }

  /** 添加工作区并将其设为当前工作区（路径已存在则直接切换） */
  async addWorkspace(rawPath) {
    const raw = rawPath !== undefined ? rawPath : this.wsDraft();
    if (this.wsBusy()) return { ok: false, error: '正在处理工作区' };
    const block = this.canChangeWorkspace();
    if (block) { this.wsError.set(block); return { ok: false, error: block }; }
    this.wsBusy.set(true);
    try {
      const probe = await this.probeWorkspace(raw);
      if (!probe.ok) { this.wsError.set(probe.error); this.app.overlay.toast(probe.error, 'warning'); return probe; }
      const root = probe.root;
      const existed = this.workspaces().find(p => wsKey(p) === wsKey(root));
      const list = this.workspaces().slice();
      if (existed) list[list.indexOf(existed)] = root; else list.push(root);
      this.workspaces.set(list);
      this.activeRoot.set(root);
      this.editingPath.set('');
      this.editDraft.set('');
      this.wsError.set('');
      this.wsDraft.set('');
      this.setEnv(probe.env);
      await this.persist();
      this.app.overlay.toast(`${existed ? '已切换到工作区' : '已添加工作区'}: ${ghBaseName(root)}`, 'info', 1800);
      this.app.log(`[GD32 Workspace] 当前工作区: ${root} (${(probe.env.bsps || []).length} BSP)`);
      return { ok: true, root, duplicate: !!existed, env: probe.env };
    } finally { this.wsBusy.set(false); }
  }

  /** 切换当前工作区 */
  async switchWorkspace(root) {
    if (!root || this.wsBusy()) return { ok: false };
    if (wsKey(root) === wsKey(this.activeRoot()) && this.env() && this.env().root) {
      return { ok: true, same: true, root: this.env().root };
    }
    const block = this.canChangeWorkspace();
    if (block) { this.wsError.set(block); return { ok: false, error: block }; }
    this.wsBusy.set(true);
    try {
      const probe = await this.probeWorkspace(root);
      if (!probe.ok) { this.wsError.set(probe.error); this.app.overlay.toast(probe.error, 'warning'); return probe; }
      const canonical = probe.root;
      const list = this.workspaces().slice();
      const idx = list.findIndex(p => wsKey(p) === wsKey(root) || wsKey(p) === wsKey(canonical));
      if (idx >= 0) list[idx] = canonical; else list.push(canonical);
      this.workspaces.set(list);
      this.activeRoot.set(canonical);
      this.editingPath.set('');
      this.editDraft.set('');
      this.wsError.set('');
      this.setEnv(probe.env);
      await this.persist();
      this.app.overlay.toast(`已切换工作区: ${ghBaseName(canonical)}`, 'info', 1800);
      this.app.log(`[GD32 Workspace] 当前工作区: ${canonical} (${(probe.env.bsps || []).length} BSP)`);
      return { ok: true, root: canonical, env: probe.env };
    } finally { this.wsBusy.set(false); }
  }

  beginEditWorkspace(root) { this.editingPath.set(root); this.editDraft.set(root); this.wsError.set(''); }
  setEditDraft(v) { this.editDraft.set(String(v || '')); if (this.wsError()) this.wsError.set(''); }
  cancelEditWorkspace() { this.editingPath.set(''); this.editDraft.set(''); this.wsError.set(''); }

  /** 修改工作区路径（当前工作区被修改时同步重新盘点） */
  async updateWorkspace(oldRoot, newRawPath) {
    const raw = newRawPath !== undefined ? newRawPath : this.editDraft();
    if (this.wsBusy()) return { ok: false, error: '正在处理工作区' };
    const wasActive = wsKey(oldRoot) === wsKey(this.activeRoot());
    if (wasActive) {
      const block = this.canChangeWorkspace();
      if (block) { this.wsError.set(block); return { ok: false, error: block }; }
    }
    this.wsBusy.set(true);
    try {
      const probe = await this.probeWorkspace(raw);
      if (!probe.ok) { this.wsError.set(probe.error); return probe; }
      const canonical = probe.root;
      const list = this.workspaces().slice();
      const idx = list.findIndex(p => wsKey(p) === wsKey(oldRoot));
      if (list.some((p, i) => i !== idx && wsKey(p) === wsKey(canonical))) {
        const error = `工作区已存在: ${canonical}`;
        this.wsError.set(error);
        return { ok: false, error };
      }
      if (idx >= 0) list[idx] = canonical; else list.push(canonical);
      const dedup = [];
      for (const p of list) if (!dedup.some(x => wsKey(x) === wsKey(p))) dedup.push(p);
      this.workspaces.set(dedup);
      this.editingPath.set('');
      this.editDraft.set('');
      this.wsError.set('');
      if (wasActive) {
        this.activeRoot.set(canonical);
        this.setEnv(probe.env);
      }
      await this.persist();
      this.app.overlay.toast(`已修改工作区路径: ${canonical}`, 'info', 1800);
      this.app.log(`[GD32 Workspace] 修改工作区: ${oldRoot} -> ${canonical}`);
      return { ok: true, root: canonical, oldRoot, wasActive, env: probe.env };
    } finally { this.wsBusy.set(false); }
  }

  /** 移除工作区；移除当前工作区时自动切换到剩余列表中的可用项 */
  async removeWorkspace(root) {
    if (this.wsBusy()) return { ok: false, error: '正在处理工作区' };
    const list = this.workspaces().slice();
    const idx = list.findIndex(p => wsKey(p) === wsKey(root));
    if (idx < 0) return { ok: false, error: '工作区不存在' };
    if (list.length <= 1) {
      const error = '至少保留一个工作区';
      this.wsError.set(error);
      return { ok: false, error };
    }
    const wasActive = wsKey(root) === wsKey(this.activeRoot());
    if (wasActive) {
      const block = this.canChangeWorkspace();
      if (block) { this.wsError.set(block); return { ok: false, error: block }; }
    }
    this.wsBusy.set(true);
    try {
      list.splice(idx, 1);
      this.workspaces.set(list);
      if (this.editingPath() && wsKey(this.editingPath()) === wsKey(root)) { this.editingPath.set(''); this.editDraft.set(''); }
      this.wsError.set('');
      let nextEnv = null;
      if (wasActive) {
        for (const p of list) {
          const probe = await this.probeWorkspace(p);
          if (probe.ok) { this.activeRoot.set(probe.root); this.setEnv(probe.env); nextEnv = probe.env; break; }
        }
        if (!nextEnv) {
          const e = await this.model.environment(list[0]);
          this.activeRoot.set((e && e.root) || list[0]);
          this.setEnv(e);
          nextEnv = e;
        }
      }
      await this.persist();
      this.app.overlay.toast(`已移除工作区: ${ghBaseName(root)}`, 'info', 1800);
      return { ok: true, activeRoot: this.activeRoot(), env: nextEnv };
    } finally { this.wsBusy.set(false); }
  }

  subscribeEvents() {
    this.track(this.model.onBuildEvent(ev => {
      if (ev.type === 'start') { this.busy.set(true); this.app.openPanel('build'); }
      else if (ev.type === 'done') {
        this.busy.set(false);
        if (ev.result && ev.result.task) this.task.set(ev.result.task);
        else this.model.task().then(t => this.task.set(t));
        this.refresh();
      }
    }));
    this.track(this.model.onDebugEvent(ev => {
      if (ev.signal) this.debugSession.set(ev.signal);
      else if (ev.type === 'state') this.model.debugSnapshot().then(s => this.debugSession.set(s));
    }));
    this.track(this.model.onDownloadEvent(ev => {
      const t = ev.task || (ev.result && ev.result.task) || null;
      if (ev.type === 'start' || ev.type === 'stage') {
        if (t) this.downloadTask.set(t);
      } else if (ev.type === 'done') {
        const res = ev.result || {};
        const done = res.task || t;
        if (done) this.downloadTask.set(done);
        if (res.ok) {
          this.app.overlay.toast(`固件下载完成: ${done ? done.bspName : ''}`, 'info', 1800);
          this.app.log(`[GD32 RT-Thread] 下载完成: ${done && done.bspName}${done && done.durationMs !== null && done.durationMs !== undefined ? ` (${done.durationMs} ms)` : ''}`);
        } else if (done && done.status === 'cancelled') {
          this.app.overlay.toast('下载已取消', 'info', 1500);
          this.app.log('[GD32 RT-Thread] 下载已取消');
        } else {
          const err = res.error || (done && done.error) || '固件下载失败';
          this.app.overlay.toast(err, 'error');
          this.app.log(`[GD32 RT-Thread] 下载失败: ${done && done.bspName}: ${err}`);
        }
      }
    }));
  }

  selectBsp(id) { this.selectedBspId.set(id); }
  setArchFilter(arch) { this.archFilter.set(arch); }
  setKeyword(kw) { this.keyword.set(kw); }

  /** 打开文件夹时联动选中对应的 GD32 BSP */
  async attachWorkspace(folder) {
    if (!folder) return;
    if (!this.env()) await this.refresh();
    const norm = p => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
    const target = norm(folder);
    const hit = ((this.env() || {}).bsps || []).find(b => norm(b.path) === target);
    if (hit) this.selectedBspId.set(hit.id);
  }

  clearWorkspace() { /* BSP 选择保持，方便继续编译/调试 */ }

  async build(action = 'build', bspId = null) {
    const id = bspId || this.selectedBspId();
    if (!id) { this.app.overlay.toast('请先在 GD32 RT-Thread 面板选择一个 BSP', 'warning'); return null; }
    if (bspId) this.selectBsp(bspId);
    if (this.busy()) { this.app.overlay.toast('已有 SCons 任务正在执行', 'warning'); return null; }
    if (this.downloadBusy()) { this.app.overlay.toast('固件下载进行中，请等待完成或先取消下载', 'warning'); return null; }
    this.busy.set(true);
    this.app.openPanel('build');
    const bsp = this.selectedBsp();
    this.app.log(`[GD32 RT-Thread] ${action === 'clean' ? '清理' : '编译'} BSP: ${bsp.name} (${bsp.architecture})`);
    const r = await this.model.build({ bspId: id, action, root: this.activeRoot() || undefined });
    if (r && r.error) { this.app.overlay.toast(r.error, 'error'); this.busy.set(false); }
    if (r && r.task) this.task.set(r.task);
    else this.busy.set(false);
    return r;
  }

  async cancel() {
    const r = await this.model.cancel();
    if (r && r.task) this.task.set(r.task);
    return r;
  }

  async openBsp() {
    const id = this.selectedBspId();
    if (!id) return null;
    const r = await this.model.openBsp({ bspId: id, root: this.activeRoot() || undefined });
    if (r && r.ok) {
      await this.app.setWorkspace(r.path);
      this.app.showView('explorer');
      this.app.overlay.toast(`已打开 RT-Thread BSP: ${r.bsp.name}`, 'info', 1800);
      const mainPath = r.path.replace(/\\/g, '/') + '/applications/main.c';
      const st = await this.app.services.file.stat(mainPath);
      if (st.ok && st.isFile) await this.app.openFile(mainPath);
    }
    return r;
  }

  async debugStart() {
    const id = this.selectedBspId();
    if (!id) { this.app.overlay.toast('请先选择一个 GD32 BSP', 'warning'); return null; }
    if (this.downloadBusy()) { this.app.overlay.toast('固件下载进行中，请等待完成或先取消下载', 'warning'); return null; }
    const r = await this.model.debugStart({ bspId: id, root: this.activeRoot() || undefined });
    if (!r || !r.ok) this.app.overlay.toast((r && r.error) || '无法启动调试', 'error');
    else {
      this.debugSession.set(r.session);
      this.app.openPanel('debugconsole');
      this.app.log(`[GD32 RT-Thread] 调试已启动: ${r.session.bspName}`);
    }
    return r;
  }

  /** 下载（烧录）指定/所选 BSP 的 rtthread.elf 到 GD32 Flash（GD-Link GDB Server / OpenOCD） */
  async download(bspId = null) {
    const id = bspId || this.selectedBspId();
    if (!id) { this.app.overlay.toast('请先选择一个 GD32 BSP', 'warning'); return null; }
    if (bspId) this.selectBsp(bspId);
    let b = this.selectedBsp();
    if (!b) return null;
    if (!(b.artifacts && b.artifacts.elf)) {
      await this.refresh();
      b = this.selectedBsp();
    }
    if (!(b && b.artifacts && b.artifacts.elf)) {
      const error = '请先编译该 BSP 生成 rtthread.elf';
      this.app.overlay.toast(error, 'warning');
      return { ok: false, error };
    }
    if (this.downloadBusy()) {
      const error = '已有下载任务正在进行';
      this.app.overlay.toast(error, 'warning');
      return { ok: false, error };
    }
    const t = this.task();
    if (this.busy() || (t && t.status === 'running')) {
      this.app.overlay.toast('SCons 构建任务进行中，请稍候再下载', 'warning');
      return { ok: false, error: 'SCons 构建任务进行中' };
    }
    const s = this.debugSession();
    if (s && ['starting', 'running', 'paused'].includes(s.status)) {
      this.app.overlay.toast('调试会话进行中，请先停止调试再下载', 'warning');
      return { ok: false, error: '调试会话进行中' };
    }
    this.app.openPanel('build');
    this.app.log(`[GD32 RT-Thread] 下载固件: ${b.name} (${b.architecture}) -> rtthread.elf`);
    const r = await this.model.download({ bspId: id, root: this.activeRoot() || undefined });
    if (r && r.error) {
      if (r.task) this.downloadTask.set(r.task);
      this.app.overlay.toast(r.error, 'error');
    }
    return r;
  }

  /**
   * 指定 BSP「编译并下载」：先编译该 BSP，成功后仅下载该 BSP 刚产出的 rtthread.elf，
   * 避免编译与下载落在不同 BSP 或使用过期固件。
   */
  async buildAndDownload(bspId = null) {
    const pinned = bspId || this.selectedBspId();
    if (!pinned) { this.app.overlay.toast('请先选择一个 GD32 BSP', 'warning'); return null; }
    this.selectBsp(pinned);
    const b = this.selectedBsp();
    if (!b) return null;
    this.app.log(`[GD32 RT-Thread] 编译并下载指定 BSP: ${b.name} (${b.architecture})`);
    const built = await this.build('build', pinned);
    if (!built || built.error) {
      const err = (built && built.error) || '无法启动编译';
      this.app.overlay.toast(err, 'error');
      return { ok: false, error: err, build: built };
    }
    for (let i = 0; i < 300 && this.busy(); i++) {
      await new Promise(r => setTimeout(r, 200));
    }
    const t = this.task();
    if (this.busy() || !t || t.status !== 'success') {
      const err = (t && t.error) || '编译失败，已取消下载';
      this.app.overlay.toast(err, 'error');
      return { ok: false, error: err, build: built };
    }
    await new Promise(r => setTimeout(r, 120));
    await this.refresh();
    return this.download(pinned);
  }

  /** 取消正在进行的固件下载 */
  async cancelDownload() {
    const r = await this.model.downloadCancel();
    return r;
  }

  async debugAction(action, arg) {
    const r = await this.model.debugAction(action, arg || {});
    if (r && r.session) this.debugSession.set(r.session);
    if (r && r.error) this.app.overlay.toast(r.error, 'warning');
    return r;
  }

  async debugStop() {
    const r = await this.model.debugStop();
    if (r && r.session) this.debugSession.set(r.session);
    return r;
  }
}

window.RttViewModel = RttViewModel;
