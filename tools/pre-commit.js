#!/usr/bin/env node
/* Git pre-commit 钩子：提交前校验架构分层（DDD + MVVM）与改动 JS 语法 */
'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function run(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });
}

let failed = false;

// 1) 架构守护（DDD 分层 + MVVM 单向依赖）
try {
  const out = execFileSync(process.execPath, [path.join(ROOT, 'tools/check-architecture.js')], { encoding: 'utf8' });
  const lastLine = out.trim().split('\n').pop();
  console.log('[pre-commit] 架构守护: ' + lastLine);
} catch (err) {
  failed = true;
  console.error('[pre-commit] 架构约束违规：');
  console.error(String((err.stdout || '') + (err.stderr || '') || err.message).trim());
}

// 2) 暂存区中新增/修改的 JS 语法检查
const staged = run(['diff', '--cached', '--name-only', '--diff-filter=ACM']).split(/\r?\n/).filter(Boolean);
for (const rel of staged) {
  if (!/\.js$/.test(rel)) continue;
  const abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs)) continue;
  try {
    execFileSync(process.execPath, ['--check', abs], { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (err) {
    failed = true;
    console.error(`[pre-commit] 语法检查失败: ${rel}`);
    console.error(String(err.stderr || err.message || err).trim());
  }
}
const jsCount = staged.filter(f => /\.js$/.test(f)).length;
if (jsCount) console.log(`[pre-commit] JS 语法检查: ${jsCount} 个文件通过`);

if (failed) {
  console.error('[pre-commit] 提交被拦截，请修复后重试（禁止使用 --no-verify 绕过）');
  process.exit(1);
}
