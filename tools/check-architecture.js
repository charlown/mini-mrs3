// -*- coding: utf-8 -*-
/* 架构守护：校验 DDD 分层依赖方向与 MVVM 单向依赖约束 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const violations = [];
const stats = {};

function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) walk(full, out);
    else if (name.endsWith('.js')) out.push(full);
  }
  return out;
}

function checkLayer(name, files, rules) {
  stats[name] = { files: files.length, lines: 0 };
  for (const file of files) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    const code = fs.readFileSync(file, 'utf8');
    stats[name].lines += code.split('\n').length;
    for (const rule of rules) {
      if (rule.forbidden.test(code)) violations.push(`${rel}: ${rule.message}`);
    }
  }
}

// DDD 分层
checkLayer('domain', walk(path.join(ROOT, 'src/domain')), [
  { forbidden: /require\(['"]electron['"]\)/, message: '领域层不得依赖 Electron' },
  { forbidden: /require\(['"](fs|path|child_process|os)['"]\)/, message: '领域层不得依赖 Node 基础设施模块' },
  { forbidden: /require\(['"][^'"]*(infrastructure|application|vendor)['"]\)/, message: '领域层不得依赖外部工具或外层' }
]);
checkLayer('application', walk(path.join(ROOT, 'src/application')), [
  { forbidden: /require\(['"]electron['"]\)/, message: '应用层不得直接依赖 Electron' },
  { forbidden: /require\(['"][^'"]*infrastructure\//, message: '应用层应通过接口注入，不得直接依赖基础设施实现' }
]);
checkLayer('infrastructure', walk(path.join(ROOT, 'src/infrastructure')), []);

// MVVM 分层
checkLayer('model', walk(path.join(ROOT, 'ui/js/model')), [
  { forbidden: /\bdocument\.|\bwindow\.(App|MVVM|CMTheme|CM6)\b/, message: 'Model 层不得接触视图或全局 UI' }
]);
for (const file of walk(path.join(ROOT, 'ui/js/model'))) {
  if (path.basename(file) !== 'ApiGateway.js' && /window\.api/.test(fs.readFileSync(file, 'utf8'))) {
    violations.push(path.relative(ROOT, file) + ': 仅 ApiGateway 可直接接触 window.api');
  }
}
checkLayer('viewmodel', walk(path.join(ROOT, 'ui/js/viewmodel')), [
  { forbidden: /window\.api/, message: 'ViewModel 不得直接访问 IPC 桥接' },
  { forbidden: /document\.getElementById|document\.querySelector/, message: 'ViewModel 不得直接查询 DOM 节点' }
]);
checkLayer('view', walk(path.join(ROOT, 'ui/js/view')), [
  { forbidden: /window\.api/, message: 'View 不得直接访问 IPC 桥接' }
]);
checkLayer('core', walk(path.join(ROOT, 'ui/js/core')), [
  { forbidden: /window\.api/, message: 'Core 不得访问 IPC 桥接' }
]);

console.log('架构分层统计:');
for (const [layer, info] of Object.entries(stats)) {
  console.log(`  ${layer.padEnd(16)} ${String(info.files).padStart(2)} 文件  ${String(info.lines).padStart(5)} 行`);
}
if (violations.length) {
  console.error('\n架构约束违规:');
  for (const v of violations) console.error('  - ' + v);
  process.exit(1);
}
console.log('\n架构守护通过：0 处分层依赖违规');
