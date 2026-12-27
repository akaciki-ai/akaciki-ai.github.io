#!/usr/bin/env node
// 博客辅助工具：只管写文章 + 一键构建发布
// 用法：node tools/blog.mjs <命令> [参数]
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const HEXO = join(ROOT, 'node_modules', 'hexo', 'bin', 'hexo');
const POSTS = join(ROOT, 'source', '_posts');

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

function slugify(s) {
  return s
    .trim()
    .toLowerCase()
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function cmdNew({ positional, flags }) {
  const title = positional.join(' ').trim();
  if (!title) {
    console.error('用法: blog new "文章标题" [--tags 标签1,标签2] [--categories 分类]');
    process.exit(1);
  }
  mkdirSync(POSTS, { recursive: true });
  const { date, time } = now();
  const slug = slugify(title) || 'post';
  let file = join(POSTS, `${date}-${slug}.md`);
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
    .filter((line) => line !== null)
    .join('\n');
  writeFileSync(file, fm, 'utf8');
  console.log(`已创建: ${file}`);
  console.log('写完后执行: blog publish');
}

function cmdDev({ positional }) {
  // 透传参数，例如 blog dev -p 4001
  process.exit(hexo(['server', ...positional]));
}

function cmdBuild() {
  if (hexo(['clean']) !== 0) process.exit(1);
  if (hexo(['generate']) !== 0) process.exit(1);
}

function cmdPublish({ positional }) {
  if (hexo(['clean']) !== 0) process.exit(1);
  if (hexo(['generate']) !== 0) process.exit(1);

  if (!capture('git', ['rev-parse', '--is-inside-work-tree']).ok) {
    console.error('当前目录不是 git 仓库，请先运行: git init -b main');
    process.exit(1);
  }
  const remote = capture('git', ['remote']);
  if (!remote.ok || !remote.out) {
    console.error('还没有配置远程仓库。请在 GitHub 建仓库后执行:');
    console.error('  git remote add origin git@github.com:<用户名>/<用户名>.github.io.git');
    process.exit(1);
  }

  run('git', ['add', '-A']);
  const st = capture('git', ['status', '--porcelain']);
  if (!st.out) {
    console.log('没有需要提交的改动（可能已推送过）。');
  } else {
    const msg = positional.join(' ').trim() || `更新博客 ${now().time}`;
    if (run('git', ['commit', '-m', msg]) !== 0) process.exit(1);
  }

  const branch = capture('git', ['rev-parse', '--abbrev-ref', 'HEAD']).out || 'main';
  if (run('git', ['push', '-u', 'origin', branch]) !== 0) {
    console.error('推送失败：检查远程地址、SSH 公钥是否已加到 GitHub。');
    process.exit(1);
  }
  console.log('已推送！等 GitHub Actions 构建完成（约 1-2 分钟）即可访问。');
}

function cmdStatus() {
  console.log('目录:', ROOT);
  const st = capture('git', ['status', '--short']);
  console.log('\n[未提交改动]\n' + (st.out || '(无)'));
  const br = capture('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
  console.log('\n[当前分支]', br.ok ? br.out : '(非 git 仓库)');
  const rm = capture('git', ['remote', '-v']);
  console.log('\n[远程]\n' + (rm.out || '(未配置)'));
  const cm = capture('git', ['log', '-1', '--oneline']);
  console.log('\n[最新提交]', cm.ok ? cm.out : '(无)');
  const posts = capture('git', ['ls-files', 'source/_posts']);
  console.log('\n[文章]\n' + (posts.out || '(无)'));
}

function help() {
  console.log(`博客工具

  node tools/blog.mjs new "标题" [--tags a,b] [--categories x]   新建文章
  node tools/blog.mjs dev [hexo server 参数]                    本地预览
  node tools/blog.mjs build                                     清理并生成静态文件到 public/
  node tools/blog.mjs publish ["提交说明"]                       构建 + 提交 + 推送（触发自动部署）
  node tools/blog.mjs status                                    查看状态

Windows 下可直接用 blog.cmd，例如: blog new "我的文章"`);
}

const { positional, flags } = parseArgs(process.argv.slice(3));
const cmd = process.argv[2];

if (!cmd || cmd === 'help' || cmd === '-h' || cmd === '--help') {
  help();
} else if (cmd === 'new') cmdNew({ positional, flags });
else if (cmd === 'dev' || cmd === 'server' || cmd === 's') cmdDev({ positional });
else if (cmd === 'build' || cmd === 'g') cmdBuild();
else if (cmd === 'publish' || cmd === 'p') cmdPublish({ positional });
else if (cmd === 'status') cmdStatus();
else {
  console.error(`未知命令: ${cmd}\n`);
  help();
  process.exit(1);
}
