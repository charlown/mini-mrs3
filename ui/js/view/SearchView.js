/* MVVM View：本项目查找与替换面板 */
'use strict';

class SearchView {
  constructor(app) {
    this.app = app;
    this.vm = app.services.search;
    this.container = document.getElementById('view-search');
    this._build();
  }

  _build() {
    this.container.innerHTML = `
      <div class="search-form">
        <div class="search-input-row">
          <span class="search-toggle" id="gs-replace-toggle" title="切换替换">${U.icon('chevronRight', 14)}</span>
          <div class="input-wrap"><input type="text" id="gs-query" placeholder="搜索（Enter 执行）" spellcheck="false"></div>
        </div>
        <div class="search-input-row" id="gs-replace-row" hidden>
          <span class="search-toggle"></span>
          <div class="input-wrap"><input type="text" id="gs-replace" placeholder="替换" spellcheck="false"></div>
          <button class="mini-btn" id="gs-replace-all" title="全部替换">全部替换</button>
        </div>
        <div class="search-scope">
          <span class="scope-label">范围</span>
          <select id="gs-scope" title="查找范围"></select>
          <span class="scope-root" id="gs-scope-root"></span>
        </div>
        <div class="search-options">
          <label class="opt-chip" title="区分大小写"><input type="checkbox" id="gs-case"> Aa</label>
          <label class="opt-chip" title="使用正则表达式"><input type="checkbox" id="gs-regex"> .*</label>
          <label class="opt-chip" title="全词匹配"><input type="checkbox" id="gs-word"> ab</label>
          <input type="text" id="gs-include" class="include-input" placeholder="文件过滤，如 *.c, *.h" spellcheck="false">
        </div>
        <div class="search-summary" id="gs-summary">输入关键词开始查找</div>
      </div>
      <div class="search-results" id="gs-results"></div>`;
    const q = this.container.querySelector('#gs-query');
    this._scopeEl = this.container.querySelector('#gs-scope');
    this._scopeRootEl = this.container.querySelector('#gs-scope-root');
    let timer = null;
    const run = () => this.vm.run();
    q.addEventListener('input', () => {
      this.vm.query.set(q.value);
      clearTimeout(timer); timer = setTimeout(run, 260);
    });
    q.addEventListener('keydown', e => { if (e.key === 'Enter') { clearTimeout(timer); run(); } });
    this.container.querySelector('#gs-include').addEventListener('input', e => this.vm.include.set(e.target.value));
    this.container.querySelector('#gs-include').addEventListener('keydown', e => { if (e.key === 'Enter') run(); });
    this.container.querySelector('#gs-replace').addEventListener('input', e => this.vm.replaceText.set(e.target.value));
    this._scopeEl.addEventListener('change', e => this.vm.setScope(e.target.value));
    ['gs-case', 'gs-regex', 'gs-word'].forEach((id, i) => {
      const key = ['caseSensitive', 'regex', 'wholeWord'][i];
      this.container.querySelector('#' + id).addEventListener('change', e => {
        this.vm[key].set(e.target.checked);
        run();
      });
    });
    this.container.querySelector('#gs-replace-toggle').onclick = () => {
      this.vm.toggleReplace();
      const row = this.container.querySelector('#gs-replace-row');
      row.hidden = !this.vm.showReplace();
      this.container.querySelector('#gs-replace-toggle').innerHTML =
        U.icon(row.hidden ? 'chevronRight' : 'chevronDown', 14);
    };
    this.container.querySelector('#gs-replace-all').onclick = () => this.vm.replaceAll();
    this.vm.query.subscribe(v => { if (q.value !== v) q.value = v || ''; });
    this.vm.summary.subscribe(s => { this.container.querySelector('#gs-summary').textContent = s; });
    this.vm.groups.subscribe(() => this._renderResults());
    this.vm.scopeOptions.subscribe(() => this._renderScopes());
    this.vm.scope.subscribe(() => this._renderScopes());
    this._renderScopes();
    this.container.querySelector('#gs-summary').textContent = this.vm.summary();
    this._renderResults();
  }

  _renderScopes() {
    const opts = this.vm.scopeOptions();
    const sel = this._scopeEl;
    sel.innerHTML = '';
    for (const o of opts) {
      const el = document.createElement('option');
      el.value = o.id;
      el.textContent = o.label;
      sel.appendChild(el);
    }
    sel.value = this.vm.scope();
    sel.disabled = opts.length <= 1;
    const active = this.vm.activeScope();
    this._scopeRootEl.textContent = active ? active.detail : '';
    this._scopeRootEl.title = active ? active.root : '';
  }

  focus() {
    const q = this.container.querySelector('#gs-query');
    q.focus(); q.select();
  }

  _renderResults() {
    const el = this.container.querySelector('#gs-results');
    el.innerHTML = '';
    const root = this.vm.resultRoot();
    for (const group of this.vm.groups()) {
      const div = document.createElement('div');
      div.className = 'search-group';
      const head = document.createElement('div');
      head.className = 'search-group-head';
      head.innerHTML = `${U.icon('chevronDown', 13)} <span class="file-badge">${U.esc(U.extname(group.path) || '•')}</span> ` +
        `<span class="sg-name" title="${U.esc(group.path)}">${U.esc(U.basename(group.path))}</span>` +
        `<span class="sg-dir">${U.esc(U.relative(U.dirname(group.path), root))}</span>` +
        `<span class="sg-count">${group.items.length}</span>`;
      const body = document.createElement('div');
      body.className = 'search-group-body';
      head.onclick = () => {
        body.hidden = !body.hidden;
        head.querySelector('.icon').innerHTML = body.hidden
          ? '<path d="M9 6l6 6-6 6"/>' : '<path d="M6 9l6 6 6-6"/>';
      };
      for (const r of group.items) {
        const row = document.createElement('div');
        row.className = 'search-hit';
        row.dataset.path = r.path;
        row.dataset.line = r.line;
        const pre = r.text.slice(0, Math.max(0, r.col - 1));
        const mid = r.text.slice(r.col - 1, r.col - 1 + r.length);
        const post = r.text.slice(r.col - 1 + r.length);
        row.innerHTML = `<span class="hit-line">${r.line}</span><span class="hit-text">${U.esc(pre)}<mark>${U.esc(mid)}</mark>${U.esc(post)}</span>`;
        row.onclick = () => this.app.openFile(r.path, { line: r.line, col: r.col, length: r.length });
        body.appendChild(row);
      }
      div.appendChild(head); div.appendChild(body);
      el.appendChild(div);
    }
  }
}

window.SearchView = SearchView;
