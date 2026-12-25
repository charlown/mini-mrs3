/* 将 CodeMirror 6 及语言包打成单文件 IIFE：ui/vendor/cm6.js */
'use strict';
const esbuild = require('esbuild');
const path = require('path');

esbuild.build({
  entryPoints: [path.join(__dirname, 'cm6-entry.js')],
  bundle: true,
  format: 'iife',
  globalName: 'CM6',
  outfile: path.join(__dirname, '..', 'ui', 'vendor', 'cm6.js'),
  minify: true,
  target: 'es2020',
  charset: 'utf8'
}).then(() => {
  console.log('CM6 bundle 已生成: ui/vendor/cm6.js');
}).catch(err => {
  console.error(err);
  process.exit(1);
});
