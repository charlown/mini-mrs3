#!/usr/bin/env node
/* Git commit-msg 钩子：校验提交信息是否符合 AGENTS.md 的「功能变更 + 文件变更」模板 */
'use strict';

const fs = require('fs');

const file = process.argv[2];
if (!file) { console.error('用法: node tools/check-commit-msg.js <COMMIT_EDITMSG>'); process.exit(1); }

const msg = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').trim();

if (!msg) { console.error('提交信息为空'); process.exit(1); }
if (/^Merge (branch|remote-tracking)/.test(msg)) process.exit(0);

const errors = [];
const lines = msg.split('\n');
const subject = lines[0];

const SUBJECT_RE = /^(feat|fix|refactor|docs|test|chore|style|perf|build|revert)\([a-z0-9][a-z0-9_\-/]*\): .{4,}$/i;
if (!SUBJECT_RE.test(subject)) {
  errors.push('首行必须为 `<type>(<scope>): <摘要>`（摘要至少 4 字符），type 取值: feat/fix/refactor/docs/test/chore/style/perf/build/revert');
}

function sectionHeading(re) {
  return lines.some(l => re.test(l.trim()));
}
function countBulletsBetween(startRe, endRe) {
  let inside = false;
  let n = 0;
  for (const l of lines) {
    const t = l.trim();
    if (startRe.test(t)) { inside = true; continue; }
    if (inside && endRe && endRe.test(t)) break;
    if (inside) {
      if (/^#{1,3}\s/.test(t)) break;
      if (/^-\s+\S/.test(t)) n++;
    }
  }
  return n;
}

if (!sectionHeading(/^##\s*功能变更\s*$/)) {
  errors.push('缺少「## 功能变更」小节');
} else if (countBulletsBetween(/^##\s*功能变更\s*$/, /^##\s/) < 1) {
  errors.push('「## 功能变更」下至少需要一条 `- 功能点`');
}

if (!sectionHeading(/^##\s*文件变更\s*$/)) {
  errors.push('缺少「## 文件变更」小节');
} else {
  for (const name of ['新增', '修改', '删除']) {
    if (!sectionHeading(new RegExp(`^###\\s*${name}\\s*(\\(\\d+\\))?\\s*$`))) {
      errors.push(`「## 文件变更」缺少「### ${name} (N)」小节（无变更时写「- 无」）`);
    }
  }
}

if (errors.length) {
  console.error('提交信息不符合 AGENTS.md 规范:');
  for (const e of errors) console.error('  - ' + e);
  console.error('\n推荐使用: node tools/git-commit.js -t <type> -s <scope> -m "<摘要>" -f "<功能点>"');
  process.exit(1);
}
