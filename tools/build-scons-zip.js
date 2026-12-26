#!/usr/bin/env node
/* 将 vendor/scons 打成离线压缩包 tools/scons-4.9.1.zip，随应用打包，用于外部 vendor/scons 缺失时首次按需解压 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'vendor', 'scons');
const OUT = path.join(__dirname, 'scons-4.9.1.zip');

if (!fs.existsSync(path.join(SRC, 'SCons', '__main__.py'))) {
  console.error(`缺少内置 SCons 源码: ${SRC}`);
  process.exit(1);
}

const py = [
  'import os, sys, zipfile',
  'src, out = sys.argv[1], sys.argv[2]',
  'with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:',
  '    for root, dirs, files in os.walk(src):',
  '        for f in sorted(files):',
  '            p = os.path.join(root, f)',
  '            z.write(p, os.path.relpath(p, os.path.dirname(src)).replace(os.sep, "/"))'
].join('\n');

const res = spawnSync('python', ['-c', py, SRC, OUT], { encoding: 'utf8', windowsHide: true });
if (res.status !== 0) {
  console.error('生成 SCons 离线包失败:', res.stderr || res.stdout || res.error);
  process.exit(1);
}
console.log(`SCons 离线包已生成: ${OUT} (${(fs.statSync(OUT).size / 1024 / 1024).toFixed(2)} MB)`);
