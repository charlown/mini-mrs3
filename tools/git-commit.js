#!/usr/bin/env node
/* 提交助手：自动汇总暂存区文件变更（新增/修改/删除），生成符合 AGENTS.md 规范的提交信息并执行 git commit */
'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TYPES = ['feat', 'fix', 'refactor', 'docs', 'test', 'chore', 'style', 'perf', 'build', 'revert'];

function usage(exitCode) {
  const text = `用法: node tools/git-commit.js -t <type> -s <scope> -m "<摘要>" -f "<功能点>" [-f ...] [选项]

必填:
  -t, --type <type>      ${TYPES.join(' | ')}
  -s, --scope <scope>    变更范围（如 lsp / editor / i18n / git）
  -m, --summary <text>   一句话摘要
  -f, --feature <text>   功能变更要点，可重复

选项:
  --body <text>          附加说明（可选，多个用 \\n 分段）
  --staged               只提交已暂存内容（默认会 git add -A 暂存全部改动）
  -n, --dry-run          只打印提交信息，不执行提交
  -h, --help             显示帮助
`;
  (exitCode ? process.stderr : process.stdout).write(text);
  process.exit(exitCode);
}

function parseArgs(argv) {
  const o = { features: [], type: '', scope: '', summary: '', body: '', all: true, dry: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) { console.error(`缺少参数值: ${a}`); process.exit(1); }
      return argv[++i];
    };
    if (a === '-h' || a === '--help') usage(0);
    else if (a === '-t' || a === '--type') o.type = next();
    else if (a === '-s' || a === '--scope') o.scope = next();
    else if (a === '-m' || a === '--summary') o.summary = next();
    else if (a === '-f' || a === '--feature') o.features.push(next());
    else if (a === '--body') o.body = next();
    else if (a === '--staged') o.all = false;
    else if (a === '-n' || a === '--dry-run') o.dry = true;
    else { console.error(`未知参数: ${a}`); usage(1); }
  }
  return o;
}

function git(args, opts = {}) {
  return execFileSync('git', args, Object.assign({ cwd: ROOT, encoding: 'utf8' }, opts));
}

function main() {
  const o = parseArgs(process.argv.slice(2));
  if (!o.type || !TYPES.includes(o.type)) { console.error(`type 必填且必须是: ${TYPES.join(' / ')}`); usage(1); }
  if (!o.scope.trim()) { console.error('scope 必填（变更范围）'); usage(1); }
  if (o.summary.trim().length < 4) { console.error('summary 必填（至少 4 个字符）'); usage(1); }
  if (!o.features.length) { console.error('至少提供一个 -f/--feature 功能变更要点'); usage(1); }

  // 校验当前位于仓库根目录对应仓库
  const top = git(['rev-parse', '--show-toplevel']).trim();
  if (path.resolve(top).toLowerCase() !== ROOT.toLowerCase()) {
    console.error(`当前仓库根目录异常: ${top}`);
    process.exit(1);
  }

  if (o.all) git(['add', '-A']);

  const status = git(['diff', '--cached', '--name-status', '-M']).split(/\r?\n/).filter(Boolean);
  if (!status.length) {
    console.error('暂存区没有变更，无需提交');
    process.exit(1);
  }

  const added = [];
  const modified = [];
  const deleted = [];
  for (const line of status) {
    const parts = line.split('\t');
    const code = parts[0];
    if (code[0] === 'A') added.push(parts[1]);
    else if (code[0] === 'D') deleted.push(parts[1]);
    else if (code[0] === 'R') { deleted.push(parts[1]); added.push(parts[2]); }
    else modified.push(parts[1]);
  }

  const scope = o.scope.trim().replace(/[()]/g, '');
  const subject = `${o.type}(${scope}): ${o.summary.trim()}`;
  const lines = [subject, '', '## 功能变更'];
  for (const f of o.features) lines.push('- ' + f.trim());
  if (o.body && o.body.trim()) {
    lines.push('', '## 补充说明');
    for (const b of o.body.split(/\r?\n|\\n/)) if (b.trim()) lines.push('- ' + b.trim());
  }
  lines.push('', '## 文件变更');
  const sec = (title, arr) => {
    lines.push(`### ${title} (${arr.length})`);
    if (!arr.length) lines.push('- 无');
    else for (const p of arr) lines.push('- ' + p);
  };
  sec('新增', added);
  sec('修改', modified);
  sec('删除', deleted);

  const message = lines.join('\n') + '\n';
  console.log('----- 提交信息预览 -----');
  console.log(message);
  console.log('------------------------');
  if (o.dry) return;

  const tmp = path.join(os.tmpdir(), `gigadevice-commit-${process.pid}.txt`);
  fs.writeFileSync(tmp, message, 'utf8');
  try {
    const out = git(['commit', '-F', tmp, '--cleanup=verbatim'], { stdio: ['ignore', 'pipe', 'pipe'] });
    const head = git(['rev-parse', '--short', 'HEAD']).trim();
    console.log(`提交完成: ${head}`);
    console.log(String(out).split(/\r?\n/).slice(0, 6).join('\n'));
  } catch (err) {
    console.error('提交失败:');
    console.error(String(err.stderr || err.stdout || err.message || err));
    process.exit(1);
  } finally {
    try { fs.unlinkSync(tmp); } catch (_) { /* ignore */ }
  }
}

main();
