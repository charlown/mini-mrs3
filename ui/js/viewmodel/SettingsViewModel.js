/* MVVM ViewModel：编辑器设置、clangd 插件配置与关于信息 */
'use strict';

class SettingsViewModel extends ViewModel {
  constructor({ app }) {
    super('SettingsViewModel');
    this.app = app;
    this.ABOUT = new Computed(() => ({
      version: app.appInfo().version || '1.0.0',
      electron: app.appInfo().electron || '-',
      node: app.appInfo().node || '-',
      userData: app.appInfo().userData || '',
      toolchainDir: app.appInfo().toolchainDir || '未检测到'
    }), [app.appInfo]);
  }

  update(key, value) {
    if (key === 'clangdEnabled' || key === 'clangdPath') {
      const lsp = this.app.services.lsp;
      if (lsp) return lsp.configure({ [key]: value });
    }
    const patch = {};
    patch[key] = value;
    return this.app.setConfig(patch);
  }
}

window.SettingsViewModel = SettingsViewModel;
