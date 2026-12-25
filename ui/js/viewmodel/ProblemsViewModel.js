/* MVVM ViewModel：问题聚合（SCons 构建错误/警告 + clangd 语言服务诊断） */
'use strict';

class ProblemsViewModel extends ViewModel {
  constructor({ app, build, lsp }) {
    super('ProblemsViewModel');
    this.app = app;
    this.build = build;
    this.lsp = lsp;
    this.items = new ObservableList([]);
    this.count = new Computed(() => String(this.items().length), [this.items]);
    this.errorCount = new Computed(() => this.items().filter(p => p.kind === 'error').length, [this.items]);
    this.warningCount = new Computed(() => this.items().filter(p => p.kind === 'warning').length, [this.items]);
    this.badgeClass = new Computed(() => {
      const errs = this.errorCount();
      const warns = this.warningCount();
      return 'tab-badge' + (errs ? ' has-err' : (warns ? ' has-warn' : ''));
    }, [this.errorCount, this.warningCount]);

    this.track(build.problems.subscribe(() => this._rebuild()));
    this.track(lsp.problems.subscribe(() => this._rebuild()));
    this._rebuild();
  }

  _rebuild() {
    const merged = [];
    const seen = new Set();
    const push = p => {
      const key = `${p.origin || 'build'}|${p.file}|${p.line}|${p.col || 0}|${p.kind}|${p.message}`;
      if (seen.has(key)) return;
      seen.add(key);
      merged.push(p);
    };
    for (const p of this.build.problems()) {
      push({ ...p, origin: 'build', source: 'SCons' });
    }
    for (const p of this.lsp.problems()) {
      push(p);
    }
    this.items.replace(merged);
  }

  open(problem) {
    if (!problem || !problem.file) return;
    let full = String(problem.file).replace(/\\/g, '/');
    if (!/^[A-Za-z]:[\\/]|^[/\\]/.test(full)) {
      full = (this.app.workspace() || '') + '/' + full.replace(/^\.\.?\//, '');
    }
    this.app.openFile(full, { line: problem.line || 1, col: problem.col || 1 });
  }
}

window.ProblemsViewModel = ProblemsViewModel;
