/** Round 3 audit regressions for prompt-optimize. Each test targets one confirmed
 * defect; the suite is written before the fix and must fail on the snapshot.
 * @module test/regressions */
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { apply } from '../src/plugin.ts';
import { rewrite, renderRewrite } from '../src/rewrite.ts';
import { review } from '../src/rules.ts';
import { History, type HistoryRow } from '../src/store.ts';

interface Command { name: string; handler: (args: { rawInput?: string }) => { kind: string; text: string } }
interface Tool { name: string; execute: (args: Record<string, unknown>) => Promise<string> }

const ROW: HistoryRow = { input: '旧记录', outputPreview: '', issues: [], at: '2026-12-23T02:00:00.000Z' };

function makeHarness(dataDir: string) {
  const commands: Command[] = [];
  const tools: Tool[] = [];
  apply({
    logger: () => ({ info() {}, warn() {} }),
    commands: { register(definition: unknown) { commands.push(definition as Command); } },
    tools: { register(definition: unknown) { tools.push(definition as Tool); } },
  } as never, { enabled: true, dataDir, useLLM: false, maxHistory: 100, order: 780 });
  const opt = (rawInput: string) => commands.find((entry) => entry.name === 'opt')!.handler({ rawInput });
  const tool = (name: string) => tools.find((entry) => entry.name === name)!;
  return { opt, tool };
}

test('PO-REG-01 History expands only bare ~, ~/… and ~\\…; ~foo stays literal', () => {
  assert.equal(new History('~/.dsh/po', 100).path, join(homedir(), '.dsh', 'po', 'history.jsonl'));
  assert.equal(new History('~', 100).path, join(homedir(), 'history.jsonl'));
  assert.equal(new History('~\\po', 100).path, join(homedir(), 'po', 'history.jsonl'));
  assert.equal(new History('~foo', 100).path, join('~foo', 'history.jsonl'));
  assert.equal(new History('~foo/bar', 100).path, join('~foo', 'bar', 'history.jsonl'));
});

test('PO-REG-02 History validates row shape; /opt history skips bad rows and reports skipped count', () => {
  const dir = mkdtempSync(join(tmpdir(), 'po-reg-shape-'));
  try {
    const good: HistoryRow = { input: '好提示词', outputPreview: '', issues: ['缺角色'], at: '2026-12-23T02:00:00.000Z' };
    const lines = [
      JSON.stringify(good),
      '{broken',
      'null',
      '[]',
      JSON.stringify({ input: 5, outputPreview: '', issues: [], at: good.at }),
      JSON.stringify({ input: 'x', outputPreview: '', issues: [1], at: good.at }),
      JSON.stringify(good),
    ];
    writeFileSync(join(dir, 'history.jsonl'), lines.join('\n') + '\n', 'utf8');
    assert.equal(new History(dir, 100).readAll().length, 2, 'only structurally valid rows survive');
    const h = makeHarness(dir);
    const out = h.opt('history');
    assert.equal(out.kind, 'success', out.text);
    assert.ok(out.text.includes('⚠ 5 行损坏已跳过'), out.text);
    assert.ok(out.text.includes('好提示词'), out.text);
    assert.ok(!/undefined|NaN/.test(out.text), out.text);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('PO-REG-03 blocked dataDir / history.jsonl surface readable errors without raw fs codes', () => {
  const root = mkdtempSync(join(tmpdir(), 'po-reg-blocked-'));
  try {
    const asDir = join(root, 'as-dir');
    mkdirSync(join(asDir, 'history.jsonl'), { recursive: true });
    const hDir = makeHarness(asDir);
    const outDir = hDir.opt('history');
    assert.equal(outDir.kind, 'error', outDir.text);
    assert.ok(outDir.text.includes('不是文件'), outDir.text);
    assert.ok(!/EISDIR|EEXIST|ENOTDIR|EPERM/.test(outDir.text), outDir.text);

    const blocker = join(root, 'blocker');
    writeFileSync(blocker, 'occupied', 'utf8');
    const hFile = makeHarness(blocker);
    const outFile = hFile.opt('history');
    assert.equal(outFile.kind, 'error', outFile.text);
    assert.ok(outFile.text.includes('路径被文件占用'), outFile.text);
    assert.ok(!/EISDIR|EEXIST|ENOTDIR|EPERM/.test(outFile.text), outFile.text);

    const reviewOut = hFile.opt('帮我搞一下，一些就行');
    assert.equal(reviewOut.kind, 'success', 'review/rewrite stays usable when history is blocked');
    assert.match(reviewOut.text, /审查：/);
    assert.throws(() => new History(blocker, 10).append(ROW), /路径被文件占用/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('PO-REG-04 failed rename removes the temp file and leaves the original history intact', { skip: process.platform !== 'win32' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'po-reg-rename-'));
  const history = new History(dir, 10);
  try {
    history.append(ROW);
    chmodSync(history.path, 0o444);
    assert.throws(() => history.append({ ...ROW, input: 'second' }), /EPERM|EACCES|EBUSY/);
    const leftovers = readdirSync(dir).filter((name) => name.startsWith('history.jsonl') && name.endsWith('.tmp'));
    assert.deepEqual(leftovers, [], 'failed rename must not leak a temp file');
    assert.equal(history.readAll().length, 1, 'original file remains intact');
  } finally {
    try { chmodSync(history.path, 0o666); } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
});

test('PO-REG-05 rewrite preserves the real role and does not use the role sentence as the task', () => {
  const prompt = '你是资深技术编辑。请把下面这段文档改写为通顺、无歧义的中文。';
  const result = rewrite(prompt, review(prompt));
  assert.match(result.text, /# 角色\n一位资深技术编辑\n/, result.text);
  assert.ok(!result.text.includes('一位熟悉资深技术编辑'), result.text);
  assert.match(result.text, /# 任务\n请把下面这段文档改写为通顺、无歧义的中文/, result.text);

  const multi = '你是资深编辑\n请把下面的文章改写得更通顺，保留原意\n输出 Markdown 分点，300 字以内\n不要添加原文没有的事实';
  const m = rewrite(multi, review(multi));
  assert.match(m.text, /# 角色\n一位资深编辑\n/, m.text);
  assert.match(m.text, /# 任务\n请把下面的文章改写得更通顺，保留原意/, m.text);
  assert.ok(!/# 任务\n你是资深编辑/.test(m.text), m.text);

  const asRole = '作为编辑，请把这段文字改得更通顺。';
  assert.match(rewrite(asRole, review(asRole)).text, /# 角色\n一位编辑\n/);
});

test('PO-REG-06 rewrite classifies Markdown case-insensitively, avoids task duplication, and reports migrated lines uniquely', () => {
  const multi = '你是资深编辑\n请把下面的文章改写得更通顺，保留原意\n输出 Markdown 分点，300 字以内\n不要添加原文没有的事实';
  const m = rewrite(multi, review(multi));
  assert.match(m.text, /# 输出格式\n输出 Markdown 分点，300 字以内/, m.text);
  assert.ok(!m.text.includes('不注水'), m.text);
  assert.equal(m.text.split('不要添加原文没有的事实').length - 1, 1, 'constraint appears once');
  assert.ok(!m.text.includes('# 背景与细节'), m.text);
  assert.equal(new Set(m.used).size, m.used.length, 'used must be unique');
  for (const segment of ['请把下面的文章改写得更通顺，保留原意', '输出 Markdown 分点，300 字以内', '不要添加原文没有的事实']) {
    assert.ok(m.used.includes(segment), `used missing ${segment}: ${JSON.stringify(m.used)}`);
  }

  const single = '请改写下面这段话，输出 Markdown，200 字以内，不要加新事实。';
  const s = rewrite(single, review(single));
  assert.equal(s.text.split('请改写下面这段话').length - 1, 1, 'single-line task is not duplicated into every section');
  assert.equal(new Set(s.used).size, s.used.length, 'used must be unique');
});

test('PO-REG-07 /opt save points to prompt-vault library.jsonl truthfully; renderRewrite stops promising useLLM', () => {
  const dir = mkdtempSync(join(tmpdir(), 'po-reg-save-'));
  try {
    const h = makeHarness(dir);
    const save = h.opt('save 你是译员，翻译这段话');
    assert.equal(save.kind, 'success', save.text);
    assert.ok(save.text.includes('prompt-vault/library.jsonl'), save.text);
    assert.ok(!save.text.includes('prompts.jsonl'), save.text);
    assert.ok(save.text.includes('不写入') || save.text.includes('仅'), save.text);
    assert.equal(h.opt('save').kind, 'error');
    assert.equal(h.opt('save   ').kind, 'error');

    const footer = renderRewrite(rewrite('你是编辑，改写这段话'), 0);
    assert.ok(!footer.includes('useLLM'), footer);
    assert.match(footer, /人工复核/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('PO-REG-08 empty prompts from tools do not append history rows', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'po-reg-empty-'));
  try {
    const h = makeHarness(dir);
    const reviewText = await h.tool('prompt_review').execute({ prompt: '   ' });
    assert.match(reviewText, /空输入/);
    const rewriteText = await h.tool('prompt_rewrite').execute({ prompt: '' });
    assert.match(rewriteText, /空输入/);
    assert.equal(existsSync(join(dir, 'history.jsonl')), false, 'empty tool prompts must not create history');

    await h.tool('prompt_review').execute({ prompt: '写个东西，一些就行' });
    assert.equal(new History(dir, 100).readAll().length, 1, 'non-empty tool prompts still record');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});