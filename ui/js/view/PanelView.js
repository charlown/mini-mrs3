/* MVVM View：底部面板（构建输出/问题/调试控制台/终端/串口） */
'use strict';

class PanelView {
  constructor(app) {
    this.app = app;
    this._bindBuildOutput();
    this._bindProblems();
    this._bindDebugConsole();
    this._bindTerminal();
    this._bindSerial();
  }

  _appendIncremental(list, host, makeSpan) {
    let rendered = Number(host.dataset.rendered || 0);
    const items = list();
    if (rendered > items.length) { host.innerHTML = ''; rendered = 0; }
    for (let i = rendered; i < items.length; i++) host.appendChild(makeSpan(items[i]));
    host.dataset.rendered = String(items.length);
    host.scrollTop = host.scrollHeight;
  }

  _bindBuildOutput() {
    const host = document.getElementById('build-content');
    const lines = this.app.services.build.lines;
    lines.subscribe(() => this._appendIncremental(lines, host, item => {
      const span = document.createElement('span');
      if (item.cls) span.className = item.cls;
      span.textContent = item.text;
      return span;
    }));

    // 下载时在构建面板顶部展示真实字节百分比进度条（与 GD32 RT-Thread 视图同步）
    const rtt = this.app.services.rtt;
    if (rtt && rtt.downloadTask && host && host.parentNode) {
      const barHost = document.createElement('div');
      barHost.id = 'build-dlbar-host';
      barHost.style.margin = '0 0 8px';
      host.parentNode.insertBefore(barHost, host);
      rtt.downloadTask.subscribe(dl => {
        if (!dl || !dl.status) { barHost.innerHTML = ''; return; }
        const pct = dl.status === 'success' ? 100 : Math.max(0, Math.min(100, Number(dl.progress) || 0));
        const cls = dl.status === 'success' ? 'is-ok' : dl.status === 'failed' ? 'is-bad'
          : dl.status === 'cancelled' ? 'is-muted' : '';
        barHost.innerHTML = `<div class="gh-dlbar ${cls}" id="build-dlbar" data-status="${U.esc(dl.status)}">
          <div class="gh-dlbar-top">
            <span class="gh-dlbar-title">${U.icon('download', 13)}<span>${U.esc(dl.stage || '正在下载固件…')}</span><em>${U.esc(dl.bspName || '')}</em></span>
            <span class="gh-dlbar-pct">${pct}%</span>
          </div>
          <div class="gh-dlbar-track"><i style="width:${pct}%"></i></div>
        </div>`;
      });
    }
  }

  _bindProblems() {
    const vm = this.app.services.problems;
    const host = document.getElementById('problems-content');
    const badge = document.getElementById('badge-problems');
    vm.count.subscribe(v => { badge.textContent = v; });
    vm.badgeClass.subscribe(v => { badge.className = v; });
    const render = () => {
      const problems = vm.items();
      if (!problems.length) { host.innerHTML = '<div class="problems-empty">未发现问题</div>'; return; }
      host.innerHTML = problems.map((p, i) => {
        const iconName = p.kind === 'error' ? 'error' : (p.kind === 'warning' ? 'warning' : 'info');
        const src = p.origin === 'clangd' ? '<span class="pb-src">clangd</span>' : '';
        return `
        <div class="problem-row ${p.kind}" data-idx="${i}">
          <span class="pb-icon">${U.icon(iconName, 14)}</span>
          <span class="pb-loc">${U.esc(p.file || '链接器')}${p.line ? ':' + p.line + (p.col ? ':' + p.col : '') : ''}</span>
          ${src}
          <span class="pb-msg">${U.esc(p.message)}</span>
        </div>`;
      }).join('');
      host.querySelectorAll('.problem-row').forEach(row => {
        row.onclick = () => vm.open(problems[Number(row.dataset.idx)]);
      });
    };
    vm.items.subscribe(render);
    render();
  }

  _bindDebugConsole() {
    const host = document.getElementById('debugconsole-content');
    const lines = this.app.services.debug.debugLines;
    lines.subscribe(() => this._appendIncremental(lines, host, item => {
      const span = document.createElement('span');
      if (item.cls) span.className = item.cls;
      span.textContent = item.text;
      return span;
    }));
  }

  _bindTerminal() {
    const vm = this.app.services.terminal;
    const host = document.getElementById('term-output');
    const input = document.getElementById('term-input');
    vm.lines.subscribe(() => this._appendIncremental(vm.lines, host, item => {
      const span = document.createElement('span');
      span.className = 'term-' + item.cls;
      span.textContent = item.text;
      return span;
    }));
    document.getElementById('term-run').onclick = () => vm.run();
    document.getElementById('term-stop').onclick = () => vm.kill();
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') vm.run();
    });
  }

  _bindSerial() {
    const vm = this.app.services.serial;
    const host = document.getElementById('serial-content');
    const selPort = document.getElementById('serial-port');
    const selBaud = document.getElementById('serial-baud');
    const inp = document.getElementById('serial-input');

    // 串口声明式绑定由 LayoutView 对 #app 统一执行（上下文为 AppViewModel）

    vm.ports.subscribe(ports => {
      selPort.innerHTML = ports.length
        ? ports.map(p => `<option value="${U.esc(p)}">${U.esc(p)}</option>`).join('')
        : '<option value="">未检测到 COM 口</option>';
      if (vm.port() && ports.includes(vm.port())) selPort.value = vm.port();
    });
    vm.port.subscribe(p => { if (p) selPort.value = p; });
    selBaud.addEventListener('change', () => vm.baudrate.set(selBaud.value));
    document.getElementById('serial-refresh').onclick = () => vm.refreshPorts();
    document.getElementById('serial-toggle').onclick = () => vm.toggle();
    document.getElementById('serial-clear').onclick = () => vm.clear();
    document.getElementById('serial-send').onclick = () => vm.send(inp.value);
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') vm.send(inp.value); });
    vm.text.subscribe(text => { host.textContent = text; host.scrollTop = host.scrollHeight; });
  }
}

window.PanelView = PanelView;
