/* MVVM View：调试控制条、断点/调用栈/变量与断点槽 */
'use strict';

class DebugView {
  constructor(app) {
    this.app = app;
    this.vm = app.services.debug;
    this._bindBreakpoints();
    this._bindStackAndVars();
    this._bindGutter();
    this._bindEvents();
  }

  _bindBreakpoints() {
    const host = document.getElementById('dbg-breakpoints');
    const render = () => {
      const list = this.vm.breakpoints();
      document.getElementById('dbg-bp-count').textContent = String(list.length);
      host.innerHTML = list.length
        ? list.map((b, i) => `<div class="dbg-row" data-idx="${i}">
            <span class="dbg-key">● ${U.esc(U.basename(b.file))}:${b.line}</span>
            <span class="dbg-del" data-del="1">✕</span></div>`).join('')
        : '<div class="dbg-empty">F9 在当前行设置断点</div>';
      host.querySelectorAll('.dbg-row').forEach(r => {
        r.onclick = e => {
          const b = list[Number(r.dataset.idx)];
          if (!b) return;
          if (e.target.dataset.del) this.vm.removeBreakpoint(b.file, b.line);
          else this.app.openFile(b.file, { line: b.line });
        };
      });
    };
    this.vm.breakpoints.subscribe(render);
    render();
  }

  _bindStackAndVars() {
    const stack = document.getElementById('dbg-stack');
    const varHost = document.getElementById('dbg-variables');
    this.vm.frames.subscribe(frames => {
      stack.innerHTML = frames.length
        ? frames.map((f, i) => `<div class="dbg-row dbg-frame" data-idx="${i}" title="点击跳转到源码"><span>#${i} ${U.esc(f.func || '??')}</span><span class="dbg-val">${U.esc(U.basename(f.file || ''))}${f.line ? ':' + f.line : ''}</span></div>`).join('')
        : '<div class="dbg-empty">启动调试并暂停后显示调用栈</div>';
      stack.querySelectorAll('.dbg-frame').forEach(r => {
        r.onclick = () => {
          const f = frames[Number(r.dataset.idx)];
          if (f && (f.fullname || f.file)) this.app.openFile(f.fullname || f.file, { line: f.line || 1 });
        };
      });
    });
    this.vm.variables.subscribe(vars => {
      varHost.innerHTML = vars.length
        ? vars.map(v => `<div class="dbg-row"><span class="dbg-key">${U.esc(v.name || '')}</span><span class="dbg-val">${U.esc(v.value || '')}</span></div>`).join('')
        : '<div class="dbg-empty">暂停时显示局部变量</div>';
    });
  }

  _bindGutter() {
    const panes = document.getElementById('editor-panes');
    panes.addEventListener('mousedown', e => {
      const g = e.target.closest('.cm-gutterElement');
      if (!g) return;
      const lineNo = Number(g.textContent.trim());
      if (!lineNo) return;
      const pane = e.target.closest('.editor-pane');
      const tab = pane && this.app.services.editor.tabs().find(t => t.pane === pane);
      if (tab) { e.preventDefault(); this.vm.toggleBreakpoint(tab.path, lineNo); }
    });
    let pending = false;
    const obs = new MutationObserver(() => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => { pending = false; this.vm.syncBreakpointMarkers(); });
    });
    obs.observe(panes, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  }

  _bindEvents() {
    window.addEventListener('beforeunload', () => this.app.saveStateNow());
  }
}

window.DebugView = DebugView;
