/* MVVM View：标题栏窗口按钮与自绘菜单栏 */
'use strict';

class MenuView {
  constructor(app) {
    this.app = app;
    this.host = document.getElementById('menubar');
    this._bindTitlebar();
    this.render();
  }

  _bindTitlebar() {
    document.getElementById('win-minimize').onclick = () => this.app.workbenchModel.minimize();
    document.getElementById('win-maximize').onclick = async () => {
      const max = await this.app.workbenchModel.toggleMaximize();
      document.getElementById('win-maximize').innerHTML = U.icon(max ? 'restore' : 'maximize', 15);
    };
    document.getElementById('win-close').onclick = () => {
      this.app.saveStateNow();
      this.app.workbenchModel.close();
    };
    document.getElementById('titlebar').addEventListener('dblclick', e => {
      if (e.target.closest('.titlebar-btn') || e.target.closest('.command-center')) return;
      document.getElementById('win-maximize').click();
    });
    document.getElementById('command-center').onclick = () => this.app.overlay.openPalette('>');
  }

  render() {
    this.host.innerHTML = '';
    for (const m of this.app.menuDefs) {
      const wrap = document.createElement('div');
      wrap.className = 'menu-item';
      wrap.textContent = m.label;
      wrap.onclick = e => {
        e.stopPropagation();
        document.querySelectorAll('.menu-dropdown').forEach(d => d.remove());
        document.querySelectorAll('.menu-item.open').forEach(x => x.classList.remove('open'));
        if (wrap.querySelector('.menu-dropdown')) return;
        wrap.classList.add('open');
        const dd = document.createElement('div');
        dd.className = 'menu-dropdown';
        dd.innerHTML = m.items.map(it => it.type === 'separator'
          ? '<div class="menu-dropdown-sep"></div>'
          : `<div class="menu-dropdown-item" data-cmd="${it.cmd}"><span>${U.esc(it.label)}</span><kbd>${U.esc(it.key || '')}</kbd></div>`).join('');
        dd.querySelectorAll('.menu-dropdown-item').forEach(el => {
          el.onclick = ev => {
            ev.stopPropagation();
            dd.remove(); wrap.classList.remove('open');
            this.app.runCommand(el.dataset.cmd);
          };
        });
        wrap.appendChild(dd);
      };
      wrap.addEventListener('mouseenter', () => {
        if (document.querySelector('.menu-item.open') && !wrap.querySelector('.menu-dropdown')) wrap.click();
      });
      this.host.appendChild(wrap);
    }
    document.addEventListener('click', () => {
      document.querySelectorAll('.menu-dropdown').forEach(d => d.remove());
      document.querySelectorAll('.menu-item.open').forEach(x => x.classList.remove('open'));
    });
  }
}

window.MenuView = MenuView;
