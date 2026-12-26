/* MVVM ViewModel：SCons 构建输出、诊断问题列表与构建结果展示 */
'use strict';

class BuildViewModel extends ViewModel {
  constructor({ rttModel, overlay, app }) {
    super('BuildViewModel');
    this.rttModel = rttModel;
    this.overlay = overlay;
    this.app = app;

    this.lines = new ObservableList([]);
    this.problems = new ObservableList([]);
    this.building = new Observable(false);
    this.badge = new Computed(() => String(this.problems().length), [this.problems]);
    this.badgeClass = new Computed(() => {
      const errs = this.problems().filter(p => p.kind === 'error').length;
      const warns = this.problems().filter(p => p.kind === 'warning').length;
      return 'tab-badge' + (errs ? ' has-err' : (warns ? ' has-warn' : ''));
    }, [this.problems]);
    this.lastResult = new Observable(null);
  }

  subscribeEvents() {
    this.track(this.rttModel.onDownloadEvent(ev => {
      if (ev.type === 'start') {
        this.appendLine(`\n=== 下载到芯片: ${ev.project} (${new Date().toLocaleTimeString()}) ===\n`, 'log-cmd');
      } else if (ev.type === 'output') {
        const clean = String(ev.text || '')
          .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
          .replace(/\r\n?/g, '\n');
        for (const line of clean.split('\n')) {
          if (!line.trim()) continue;
          const cls = /error|failed|assertion|unable to|no device/i.test(line) ? 'log-err'
            : /^\*\*/.test(line) ? 'log-ok' : '';
          this.appendLine(line + '\n', cls);
        }
      } else if (ev.type === 'done') {
        const res = ev.result || {};
        const t = res.task || {};
        const elapsed = t.durationMs !== null && t.durationMs !== undefined ? ` · 耗时 ${(t.durationMs / 1000).toFixed(2)}s` : '';
        if (res.ok) {
          // 使用实际烧录镜像大小（rtthread.bin / GDB load-size），而非含调试符号的 ELF 文件大小
          const bytes = t.flashSize || t.loadSize;
          const kb = bytes ? ` ${(bytes / 1024).toFixed(1)} KB (${bytes} B)` : '';
          const backend = t.backend === 'gdlink-cli' ? 'GDLink_CLI'
            : (t.backend === 'gdlink-gdb-server' ? 'GD-Link GDB Server' : 'OpenOCD');
          this.appendLine(`\n[下载完成] ${t.bspName || ''} · ${backend} -> Flash${kb}${elapsed} · 目标已复位\n`, 'log-ok');
        } else if (t.status === 'cancelled') {
          this.appendLine(`\n[下载已取消] ${t.bspName || ''}${elapsed}\n`, 'log-warn');
        } else {
          this.appendLine(`\n[下载失败] ${t.bspName || ''}${elapsed}${res.error ? ' · ' + res.error : ''}\n`, 'log-err');
        }
      }
    }));
    this.track(this.rttModel.onBuildEvent(ev => {
      if (ev.type === 'start') {
        this.building.set(true);
        this.problems.replace([]);
        const label = ev.mode === 'rtt-clean' ? '清理' : '编译';
        this.appendLine(`\n=== ${label} BSP: ${ev.project} (${new Date().toLocaleTimeString()}) ===\n`, 'log-cmd');
      } else if (ev.type === 'command') {
        this.appendLine(`$ ${ev.text}\n`, 'log-cmd');
      } else if (ev.type === 'output') {
        this.handleOutput(ev.text);
      } else if (ev.type === 'done') {
        this.handleDone(ev.result);
      }
    }));
  }

  appendLine(text, cls = '') { this.lines.add({ text, cls }); }

  handleOutput(text) {
    const clean = String(text || '')
      .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
      .replace(/\r\n?/g, '\n');
    for (const line of clean.split('\n')) {
      if (!line) { this.appendLine('\n'); continue; }
      const cls = /error:|fatal error:|Error \d|\*\*\* \[.*\] Error/i.test(line) ? 'log-err'
        : /warning:/i.test(line) ? 'log-warn' : '';
      this.appendLine(line + '\n', cls);
      const m = line.match(/^(.+?):(\d+):(?:(\d+):)?\s*(fatal error|error|warning):\s*(.*)$/i);
      if (!m) continue;
      const kind = /warning/i.test(m[4]) ? 'warning' : 'error';
      const file = m[1].replace(/\\/g, '/');
      const lineNo = Number(m[2]);
      const colNo = Number(m[3] || 0);
      const message = m[5];
      if (!this.problems().some(p => p.kind === kind && p.file === file && p.line === lineNo && p.message === message)) {
        this.problems.add({ kind, file, line: lineNo, col: colNo, message });
      }
    }
  }

  handleDone(result) {
    this.building.set(false);
    this.lastResult.set(result);
    const ok = !!(result && result.ok && result.task && result.task.status === 'success');
    const task = result && result.task;
    if (result && result.error) this.appendLine(`\n[异常] ${result.error}\n`, 'log-err');
    if (task) {
      const elapsed = task.durationMs !== null && task.durationMs !== undefined
        ? ` · 耗时 ${(task.durationMs / 1000).toFixed(2)}s` : '';
      if (task.action === 'clean' && ok) {
        this.appendLine(`\n[清理完成] 退出码 ${task.exitCode}${elapsed}\n`, 'log-ok');
      } else if (ok) {
        this.appendLine(`\n[构建成功] 退出码 ${task.exitCode}${elapsed} · 错误 ${this.problems().filter(p => p.kind === 'error').length} · 警告 ${this.problems().filter(p => p.kind === 'warning').length}\n`, 'log-ok');
        const elf = task.artifacts && task.artifacts.elf;
        const bin = task.artifacts && task.artifacts.bin;
        if (elf) this.appendLine(`  rtthread.elf (${elf.size} bytes)\n`);
        if (bin) this.appendLine(`  rtthread.bin (${bin.size} bytes)\n`);
        this.appendLine('\n提示: 点击「下载 (F8)」烧录固件到芯片；点击「启动 GD-Link 调试」可下载并调试\n', 'log-dim');
      } else {
        this.appendLine(`\n[构建失败] 退出码 ${task.exitCode === null ? '-' : task.exitCode}${elapsed}\n`, 'log-err');
      }
      this.overlay.toast(
        task.action === 'clean' ? (ok ? 'BSP 已清理' : '清理失败') : (ok ? '构建成功' : '构建失败'),
        ok ? 'info' : 'error');
    } else if (result && result.error) {
      this.overlay.toast(result.error, 'error');
    }
  }

  /** 兼容命令分发：编译/清理当前选中的 GD32 BSP */
  async runBuild(opts = {}) {
    const rtt = this.app.services.rtt;
    const action = opts.clean ? 'clean' : 'build';
    return rtt.build(action);
  }

  openProblem(problem) {
    if (!problem || !problem.file) return;
    let full = problem.file;
    if (!/^[A-Za-z]:[\\/]|^[/\\]/.test(full)) {
      full = (this.app.workspace() || '') + '/' + full.replace(/^\.\.?\//, '');
    }
    this.app.openFile(full, { line: problem.line || 1, col: problem.col || 1 });
  }
}

window.BuildViewModel = BuildViewModel;
