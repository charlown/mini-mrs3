/* MVVM View：CodeMirror 6 编辑器视图适配端口（供 EditorViewModel 调用） */
'use strict';

/** 调试暂停时的当前执行行高亮（装饰由 StateField 维护，停止调试时清空） */
const DebugLineExt = (() => {
  const CM = window.CM6;
  if (!CM || !CM.StateEffect || !CM.StateField || !CM.Decoration || !CM.EditorView || !CM.EditorView.decorations) return null;
  const setLine = CM.StateEffect.define();
  const field = CM.StateField.define({
    create() { return CM.Decoration.none; },
    update(deco, tr) {
      deco = deco.map(tr.changes);
      for (const e of tr.effects) {
        if (!e.is(setLine)) continue;
        const lineNo = Number(e.value);
        if (!lineNo || !Number.isFinite(lineNo)) return CM.Decoration.none;
        const ln = tr.state.doc.line(Math.max(1, Math.min(Math.round(lineNo), tr.state.doc.lines)));
        return CM.Decoration.set([CM.Decoration.line({ class: 'cm-debugLine' }).range(ln.from)]);
      }
      return deco;
    },
    provide: f => CM.EditorView.decorations.from(f)
  });
  return { setLine, field };
})();

class EditorPort {
  constructor(app) {
    this.app = app;
    this.panes = document.getElementById('editor-panes');
    this.tabsEl = document.getElementById('tabs');
    this.breadcrumbsEl = document.getElementById('breadcrumbs');
    this.welcomeEl = document.getElementById('welcome');
    this.homeShowing = false;
    this.gutterObserver = null;
    this.onGutterMutation = null;
  }

  createEditor(tab, callbacks) {
    const CM = window.CM6;
    const pane = document.createElement('div');
    pane.className = 'editor-pane';
    pane.dataset.path = tab.path;
    this.panes.appendChild(pane);

    const langInfo = CM.languageFor(tab.name) || { name: 'Plain Text', support: null };
    tab.languageName = langInfo.name;
    tab.langComp = new CM.Compartment();
    tab.lspComp = new CM.Compartment();
    tab._callbacks = callbacks;

    const state = CM.EditorState.create({
      doc: tab.content,
      extensions: [
        ...CMTheme.baseExtensions(),
        ...CMTheme.dynamicExtensions(),
        ...(DebugLineExt ? [DebugLineExt.field] : []),
        tab.langComp.of(langInfo.support || []),
        tab.lspComp.of(callbacks.lspExtensions ? callbacks.lspExtensions(tab) : []),
        CM.EditorView.updateListener.of(update => {
          if (update.docChanged) callbacks.onDocChanged(update.state.doc.toString());
          if (update.selectionSet || update.docChanged) callbacks.onSelectionChanged();
        })
      ]
    });
    tab.view = new CM.EditorView({ state, parent: pane });
    tab.pane = pane;
    return tab.view;
  }

  setActive(tab) {
    for (const t of this.app.services.editor.tabs()) {
      if (t.pane) t.pane.classList.toggle('active', t === tab);
    }
    this.homeShowing = false;
    this.welcomeEl.style.display = 'none';
    this.panes.style.display = 'block';
    if (tab && tab.view) requestAnimationFrame(() => { try { tab.view.requestMeasure(); } catch (_) {} });
    this.renderTabs();
    this.renderBreadcrumbs();
  }

  /** 显示主界面（GD32 RT-Thread 环境页）；首页 DOM 由 RttView 渲染到 #welcome */
  showWelcome() {
    for (const t of this.app.services.editor.tabs()) {
      if (t.pane) t.pane.classList.remove('active');
    }
    this.homeShowing = true;
    this.panes.style.display = 'none';
    this.welcomeEl.style.display = 'flex';
    this.welcomeEl.scrollTop = this.welcomeEl.scrollTop || 0;
    this.breadcrumbsEl.innerHTML = '';
    this.renderTabs();
  }

  setPath(tab) {
    if (tab.pane) tab.pane.dataset.path = tab.path;
  }

  reconfigureLanguage(tab) {
    const info = window.CM6.languageFor(tab.name) || { name: 'Plain Text', support: null };
    tab.languageName = info.name;
    if (tab.view) {
      const effects = [tab.langComp.reconfigure(info.support || [])];
      if (tab.lspComp && tab._callbacks && tab._callbacks.lspExtensions) {
        effects.push(tab.lspComp.reconfigure(tab._callbacks.lspExtensions(tab)));
      }
      tab.view.dispatch({ effects });
    }
  }

  /** 把 clangd 诊断转换为 CM6 lint 诊断（波浪线 + 问题定位栏）并应用 */
  setDiagnostics(tab, diagnostics) {
    if (!tab || !tab.view || !window.CM6 || typeof window.CM6.setDiagnostics !== 'function') return;
    try { tab.view.dispatch(window.CM6.setDiagnostics(tab.view.state, diagnostics || [])); }
    catch (err) { console.error('setDiagnostics 失败', err); }
  }

  setLanguage(tab, langName) {
    const map = {
      'C/C++': 'a.c', 'JavaScript': 'a.js', 'TypeScript': 'a.ts', 'Python': 'a.py',
      'JSON': 'a.json', 'HTML': 'a.html', 'CSS': 'a.css', 'Markdown': 'a.md',
      'XML': 'a.xml', 'Java': 'a.java', 'Rust': 'a.rs', 'SQL': 'a.sql',
      'Shell': 'a.sh', 'Plain Text': 'a.txt'
    };
    const info = window.CM6.languageFor(map[langName] || 'a.txt') || { name: 'Plain Text', support: null };
    tab.languageName = info.name;
    const effects = [tab.langComp.reconfigure(info.support || [])];
    if (tab.lspComp && tab._callbacks && tab._callbacks.lspExtensions) {
      effects.push(tab.lspComp.reconfigure(tab._callbacks.lspExtensions(tab)));
    }
    tab.view.dispatch({ effects });
  }

  destroyEditor(tab) {
    if (tab.view) tab.view.destroy();
    if (tab.pane) tab.pane.remove();
    tab.view = null;
    tab.pane = null;
  }

  reloadContent(tab, content) {
    if (tab.view) tab.view.dispatch({ changes: { from: 0, to: tab.view.state.doc.length, insert: content } });
  }

  revealLine(view, line, col, focus = true, length = 0) {
    if (!view) return;
    const doc = view.state.doc;
    const l = Math.max(1, Math.min(line || 1, doc.lines));
    const lineObj = doc.line(l);
    const pos = Math.min(lineObj.to, lineObj.from + Math.max(0, (col || 1) - 1));
    const end = length > 0 ? Math.min(lineObj.to, pos + length) : pos;
    view.dispatch({
      selection: length > 0 ? { anchor: pos, head: end } : { anchor: pos },
      effects: window.CM6.EditorView.scrollIntoView(pos, { y: 'center' })
    });
    if (focus !== false) view.focus();
  }

  getSelectedText(tab) {
    if (!tab || !tab.view) return '';
    const sel = tab.view.state.selection.main;
    if (sel.empty) return '';
    return tab.view.state.sliceDoc(sel.from, sel.to) || '';
  }

  /** 高亮调试暂停所在的执行行；line 为空时清除 */
  setDebugLine(tab, line) {
    if (!tab || !tab.view || !DebugLineExt) return;
    tab.debugLine = line ? Number(line) : null;
    try { tab.view.dispatch({ effects: DebugLineExt.setLine.of(tab.debugLine || null) }); } catch (_) {}
  }

  getCursor(view) {
    if (!view) return { line: 1, col: 1, sel: 0 };
    const sel = view.state.selection.main;
    const line = view.state.doc.lineAt(sel.head);
    return { line: line.number, col: sel.head - line.from + 1, sel: Math.abs(sel.to - sel.from) };
  }

  getLines(view) { return view ? view.state.doc.lines : 0; }
  focus(view) { if (view) view.focus(); }

  exec(view, cmd) {
    if (!view) return false;
    const CM = window.CM6;
    const map = {
      undo: CM.undo, redo: CM.redo,
      indentMore: CM.indentMore, indentLess: CM.indentLess,
      toggleComment: CM.toggleComment, copyLineDown: CM.copyLineDown,
      deleteLine: CM.deleteLine, selectAll: CM.selectAll,
      moveLineUp: CM.moveLineUp, moveLineDown: CM.moveLineDown,
      find: () => { CM.openSearchPanel(view); const el = document.querySelector('.cm-panels input'); if (el) el.focus(); },
      replace: () => { CM.openSearchPanel(view); const el = document.querySelector('.cm-panels input'); if (el) el.focus(); },
      startCompletion: CM.startCompletion
    };
    const fn = map[cmd];
    if (typeof fn === 'function') { try { fn(view); return true; } catch (err) { console.error(err); return false; } }
    return false;
  }

  refreshAll(tabs) {
    for (const t of tabs) CMTheme.updateView(t.view);
    this.renderTabs();
  }

  markBreakpoints(tabs, map) {
    for (const tab of tabs) {
      if (!tab.pane) continue;
      const lines = map.get(tab.path);
      tab.pane.querySelectorAll('.cm-gutterElement').forEach(el => {
        const n = Number(el.textContent.trim());
        el.classList.toggle('bp-line', !!lines && n > 0 && lines.has(n));
      });
    }
  }

  renderTabs() {
    const vm = this.app.services.editor;
    const active = this.homeShowing ? null : vm.activeTab();
    this.tabsEl.innerHTML = '';
    for (const tab of vm.tabs()) {
      const el = document.createElement('div');
      el.className = 'tab' + (tab === active ? ' active' : '') + (tab.dirty ? ' dirty' : '');
      el.dataset.path = tab.path;
      el.innerHTML =
        `<span class="tab-icon">${U.fileBadge(tab.name)}</span>` +
        `<span class="tab-title" title="${U.esc(tab.path)}">${U.esc(tab.name)}</span>` +
        `<span class="tab-dirty-dot" title="未保存"></span>` +
        `<button class="tab-close" title="关闭 (Ctrl+W)">${U.icon('close', 13)}</button>`;
      el.addEventListener('mousedown', e => {
        if (e.button === 0 && !e.target.closest('.tab-close')) vm.setActive(tab.path);
      });
      el.querySelector('.tab-close').addEventListener('click', e => {
        e.stopPropagation(); vm.closeTab(tab.path);
      });
      el.addEventListener('contextmenu', e => {
        e.preventDefault(); e.stopPropagation();
        this.app.overlay.showContextMenu(e.clientX, e.clientY, [
          { label: '在项目中查找', icon: 'search', action: () => this.app.services.search.searchFromEditor() },
          { type: 'separator' },
          { label: '关闭', action: () => vm.closeTab(tab.path) },
          { label: '关闭其他', action: () => vm.closeOthers(tab.path) },
          { label: '关闭全部', action: () => vm.closeAll() },
          { type: 'separator' },
          { label: '在资源管理器中显示', disabled: tab.isUntitled, action: () => this.app.services.file.reveal(tab.path) },
          { label: '复制路径', action: () => U.copyToClipboard(tab.path) }
        ]);
      });
      this.tabsEl.appendChild(el);
    }
    if (active && active.view) {
      requestAnimationFrame(() => {
        const a = this.tabsEl.querySelector('.tab.active');
        if (a) a.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      });
    }
  }

  renderBreadcrumbs() {
    const tab = this.app.services.editor.activeTab();
    if (!tab) { this.breadcrumbsEl.innerHTML = ''; return; }
    const parts = tab.isUntitled ? [tab.name] :
      (this.app.workspace() ? U.relative(tab.path, this.app.workspace()).split('/') : [tab.path.replace(/\\/g, '/')]);
    this.breadcrumbsEl.innerHTML = parts.map((p, i) =>
      `<span class="crumb${i === parts.length - 1 ? ' last' : ''}">${U.esc(p)}</span>` +
      (i < parts.length - 1 ? `<span class="crumb-sep">${U.icon('chevronRight', 12)}</span>` : '')
    ).join('');
  }
}

window.EditorPort = EditorPort;
