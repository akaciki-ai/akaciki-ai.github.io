#!/usr/bin/env node
// 博客辅助工具：写文章 + 一键更新上线
// 用法：node tools/blog.mjs <命令> [参数]   （不带参数 = 交互菜单）
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const HEXO = join(ROOT, 'node_modules', 'hexo', 'bin', 'hexo');
const POSTS = join(ROOT, 'source', '_posts');
const CONFIG = join(ROOT, '_config.yml');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (n) => String(n).padStart(2, '0');
function now() {
  const d = new Date();
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`,
  };
}

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq !== -1) flags[a.slice(2, eq)] = a.slice(eq + 1);
      else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) flags[a.slice(2)] = argv[++i];
      else flags[a.slice(2)] = true;
    } else positional.push(a);
  }
  return { positional, flags };
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit', ...opts });
  if (r.error) {
    console.error(`无法执行 ${cmd}: ${r.error.message}`);
    process.exit(1);
  }
  return r.status ?? 0;
}

function capture(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8' });
  return { ok: r.status === 0, out: ((r.stdout || '') + (r.stderr || '')).trim() };
}

function hexo(args) {
  if (!existsSync(HEXO)) {
    console.error('找不到 Hexo，请先在 my-blog 目录执行 npm install');
    process.exit(1);
  }
  return run(process.execPath, [HEXO, ...args]);
}

function siteUrl() {
  try {
    const m = readFileSync(CONFIG, 'utf8').match(/^url:\s*(.+)$/m);
    if (m) return m[1].trim().replace(/^["']|["']$/g, '').replace(/\/$/, '');
  } catch {}
  return '';
}

function repoInfo() {
  const r = capture('git', ['remote', 'get-url', 'origin']);
  if (!r.ok) return null;
  const m = r.out.match(/github\.com[:/]([^/\s]+)\/([^\s/]+?)(?:\.git)?$/);
  if (!m) return null;
  return { owner: m[1], repo: m[2] };
}

function listPosts() {
  if (!existsSync(POSTS)) return [];
  return readdirSync(POSTS)
    .filter((f) => f.endsWith('.md'))
    .map((f) => {
      let title = f.replace(/\.md$/, '');
      try {
        const m = readFileSync(join(POSTS, f), 'utf8').match(/^title:\s*(.+)$/m);
        if (m) title = m[1].trim().replace(/^["']|["']$/g, '');
      } catch {}
      return { file: f, title };
    })
    .sort((a, b) => a.file.localeCompare(b.file));
}

// ---------------- 命令 ----------------

function cmdNew({ positional, flags }) {
  let title = positional.join(' ').trim();
  if (!title) {
    console.error('用法: blog new "文章标题" [--tags 标签1,标签2] [--categories 分类]');
    process.exit(1);
  }
  mkdirSync(POSTS, { recursive: true });
  const { date, time } = now();
  const slug = title
    .trim()
    .toLowerCase()
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || 'post';
  const file = join(POSTS, `${date}-${slug}.md`);
  if (existsSync(file)) {
    console.error(`已存在: ${file}`);
    process.exit(1);
  }
  const tags = typeof flags.tags === 'string' ? flags.tags.split(',').map((s) => s.trim()).filter(Boolean) : [];
  const cats = typeof flags.categories === 'string' ? flags.categories.split(',').map((s) => s.trim()).filter(Boolean) : [];
  const fm = [
    '---',
    `title: ${title}`,
    `date: ${time}`,
    tags.length ? `tags:\n${tags.map((t) => `  - ${t}`).join('\n')}` : 'tags: []',
    cats.length ? `categories:\n${cats.map((t) => `  - ${t}`).join('\n')}` : null,
    '---',
    '',
    '',
  ]
    .filter((l) => l !== null)
    .join('\n');
  writeFileSync(file, fm, 'utf8');
  console.log(`已创建: ${file}`);
  console.log('写完后执行: blog update');
}

function cmdDev({ positional }) {
  console.log('本地预览: http://localhost:4000   （Ctrl+C 停止）');
  process.exit(hexo(['server', ...positional]));
}

function cmdList() {
  const posts = listPosts();
  if (!posts.length) return console.log('（还没有文章）');
  console.log(`共 ${posts.length} 篇：`);
  for (const p of posts) console.log(`  ${p.file}   ${p.title}`);
}

function cmdStatus() {
  console.log('项目目录:', ROOT);
  const st = capture('git', ['-c', 'core.quotepath=false', 'status', '--short']);
  console.log('\n[未提交改动]\n' + (st.out || '(无)'));
  const br = capture('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
  console.log('\n[当前分支]', br.ok ? br.out : '(非 git 仓库)');
  const rm = capture('git', ['remote', '-v']);
  console.log('\n[远程]\n' + (rm.out || '(未配置)'));
  const cm = capture('git', ['log', '-1', '--oneline']);
  console.log('\n[最新提交]', cm.ok ? cm.out : '(无)');
  const up = capture('git', ['rev-list', '--count', '@{u}..HEAD']);
  if (up.ok) console.log('[待推送提交数]', up.out);
  console.log('\n[文章]');
  for (const p of listPosts()) console.log('  ' + p.file + '   ' + p.title);
}

function autoMessage(statusOut) {
  const add = [];
  const mod = [];
  const del = [];
  for (const line of statusOut.split('\n').filter(Boolean)) {
    const code = line.slice(0, 2);
    let p = line.slice(3);
    if (p.includes(' -> ')) p = p.split(' -> ').pop();
    const name = basename(p).replace(/\.md$/, '');
    if (code.includes('?') || code.includes('A')) add.push(name);
    else if (code.includes('D')) del.push(name);
    else mod.push(name);
  }
  const parts = [];
  if (add.length) parts.push('新增 ' + add.join('、'));
  if (mod.length) parts.push('修改 ' + mod.join('、'));
  if (del.length) parts.push('删除 ' + del.join('、'));
  const msg = '更新博客：' + parts.join('；');
  return msg.length > 80 ? msg.slice(0, 80) + '…' : msg;
}

async function waitDeploy(sha) {
  const info = repoInfo();
  const url = siteUrl();
  if (!info) {
    console.log('\n未识别 GitHub 仓库，无法查询部署状态。');
    if (url) console.log('稍后可访问: ' + url + '/');
    return;
  }
  const base = `https://api.github.com/repos/${info.owner}/${info.repo}`;
  const H = { 'User-Agent': 'pi-blog', Accept: 'application/vnd.github+json' };
  const actionsUrl = `https://github.com/${info.owner}/${info.repo}/actions`;

  console.log('\n④ 查询 GitHub Actions 部署状态…');
  let w = null;
  for (let i = 0; i < 15; i++) {
    try {
      const j = await (await fetch(`${base}/actions/runs?head_sha=${sha}&per_page=1`, { headers: H })).json();
      if (j.workflow_runs && j.workflow_runs.length) {
        w = j.workflow_runs[0];
        break;
      }
    } catch {}
    await sleep(4000);
  }
  if (!w) {
    console.log('查不到本次 Actions 运行记录（可能还在排队）。');
    console.log('部署记录: ' + actionsUrl);
    return;
  }

  let last = '';
  for (let i = 0; i < 40; i++) {
    const s = `${w.status}/${w.conclusion ?? ''}`;
    if (s !== last) {
      console.log('  ' + s);
      last = s;
    }
    if (w.status === 'completed') break;
    await sleep(8000);
    try {
      w = await (await fetch(`${base}/actions/runs/${w.id}`, { headers: H })).json();
    } catch {}
  }

  if (w.conclusion === 'success') {
    console.log('\n✅ 部署成功，已上线：' + (url || actionsUrl));
  } else if (w.conclusion === 'failure' || w.conclusion === 'timed_out' || w.conclusion === 'cancelled') {
    console.log('\n❌ 部署失败，查看日志: ' + (w.html_url || actionsUrl));
  } else {
    console.log('\n⏳ 仍在部署中，稍后刷新页面或看: ' + actionsUrl);
  }
}

async function cmdUpdate({ positional }) {
  console.log('① 清理并生成静态页面…');
  if (hexo(['clean']) !== 0) process.exit(1);
  if (hexo(['generate']) !== 0) process.exit(1);

  if (!capture('git', ['rev-parse', '--is-inside-work-tree']).ok) {
    console.error('当前目录不是 git 仓库，请先运行: git init -b main');
    process.exit(1);
  }
  if (!capture('git', ['remote']).out) {
    console.error('还没有配置远程仓库。请执行:');
    console.error('  git remote add origin git@github.com:<用户名>/<用户名>.github.io.git');
    process.exit(1);
  }

  run('git', ['add', '-A']);
  const st = capture('git', ['-c', 'core.quotepath=false', 'status', '--porcelain']);
  if (!st.out) {
    console.log('\n没有可提交的改动，无需部署。');
    return;
  }

  const msg = positional.join(' ').trim() || autoMessage(st.out);
  console.log('\n② 提交: ' + msg);
  if (run('git', ['commit', '-m', msg]) !== 0) process.exit(1);

  const branch = capture('git', ['rev-parse', '--abbrev-ref', 'HEAD']).out || 'main';
  console.log('③ 推送到 GitHub…');
  if (run('git', ['push', '-u', 'origin', branch]) !== 0) {
    console.error('推送失败：检查网络 / SSH 密钥是否已加到 GitHub。');
    process.exit(1);
  }

  const sha = capture('git', ['rev-parse', 'HEAD']).out;
  await waitDeploy(sha);
}

function help() {
  console.log(`博客工具（在 my-blog 目录执行，或双击 博客管理.cmd）

  blog new "标题" [--tags a,b] [--categories x]   新建文章
  blog update ["提交说明"]                        构建 + 提交 + 推送 + 等上线（最常用）
  blog dev                                       本地预览 http://localhost:4000
  blog list                                      列出所有文章
  blog status                                    查看改动/分支/文章
  blog build                                     只生成静态文件到 public/，不发布

Windows 下可用 blog.cmd，例如:  .\\blog.cmd update
不带参数运行 = 交互菜单`);
}

// ---------------- 交互菜单 ----------------

async function menu() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (q) => new Promise((res) => rl.question(q, (a) => res((a || '').trim())));
  console.log('==============================================');
  console.log('  博客管理工具    ' + (siteUrl() || ''));
  console.log('==============================================');
  try {
    for (;;) {
      console.log('\n请选择操作：');
      console.log('  1. 新建文章');
      console.log('  2. 列出文章');
      console.log('  3. 本地预览（Ctrl+C 结束）');
      console.log('  4. 发布更新（构建 + 推送 + 等上线）');
      console.log('  5. 查看状态（有哪些改动）');
      console.log('  0. 退出');
      const a = await ask('输入数字 > ');
      if (a === '0' || a === 'q' || a === 'exit') return;
      if (a === '1') {
        const title = await ask('文章标题: ');
        if (!title) { console.log('已取消'); continue; }
        const tags = await ask('标签（多个用逗号分隔，可留空）: ');
        const cats = await ask('分类（可留空）: ');
        cmdNew({ positional: [title], flags: { tags, categories: cats } });
      } else if (a === '2') cmdList();
      else if (a === '3') { rl.close(); cmdDev({ positional: [] }); return; }
      else if (a === '4') await cmdUpdate({ positional: [] });
      else if (a === '5') cmdStatus();
      else console.log('无效选项');
    }
  } finally {
    rl.close();
  }
}

// ---------------- 入口 ----------------

const cmd = process.argv[2];
const { positional, flags } = parseArgs(process.argv.slice(3));

if (!cmd) {
  await menu();
} else if (cmd === 'help' || cmd === '-h' || cmd === '--help') help();
else if (cmd === 'new' || cmd === 'n') cmdNew({ positional, flags });
else if (cmd === 'dev' || cmd === 'server' || cmd === 's') cmdDev({ positional });
else if (cmd === 'update' || cmd === 'publish' || cmd === 'u' || cmd === 'p') await cmdUpdate({ positional });
else if (cmd === 'build' || cmd === 'g') {
  if (hexo(['clean']) !== 0) process.exit(1);
  process.exit(hexo(['generate']));
} else if (cmd === 'list' || cmd === 'ls') cmdList();
else if (cmd === 'status') cmdStatus();
else {
  console.error(`未知命令: ${cmd}\n`);
  help();
  process.exit(1);
}
