/**
 * 改写：五段式骨架（角色→任务→约束→输出格式→示例留白），保留原文的事实细节。
 * 本地重排（默认）；useLLM 二稿仍为预留，不在此调用模型。
 */

import type { Review } from './rules.ts';

export interface RewriteResult {
  text: string;
  used: string[]; // 迁移进去的原文句子（去重）
}

const ROLE_DEFAULT = '一位对该任务领域熟练的专业执行者';
const ROLE_LINE = /^(?:你是|作为|扮演|请你以|role\s*[:：])/iu;
const CONSTRAINT_LINE = /(不要|禁止|避免|必须|以内|不超过|只用|仅|范围|边界)/u;
const FORMAT_LINE = /(格式|表格|分点|列表|json|markdown|md|字段|字数|输出)/iu;

export function rewrite(prompt: string, review?: Review): RewriteResult {
  const text = prompt.trim();
  if (!text) return { text: '', used: [] };
  const segments = text.split(/[\n；;。]+/u).map((line) => line.trim()).filter(Boolean);
  const roleLine = segments.find((line) => ROLE_LINE.test(line));
  const taskIndex = segments.findIndex((line) => !ROLE_LINE.test(line));
  const taskLine = taskIndex >= 0 ? segments[taskIndex]! : (roleLine ?? text);

  const constraintLines: string[] = [];
  const formatLines: string[] = [];
  const rest: string[] = [];
  segments.forEach((line, index) => {
    if (ROLE_LINE.test(line) || index === taskIndex) return;
    if (FORMAT_LINE.test(line)) formatLines.push(line);
    else if (CONSTRAINT_LINE.test(line)) constraintLines.push(line);
    else rest.push(line);
  });

  const role = review?.issues.some((issue) => issue.rule === '缺角色')
    ? ROLE_DEFAULT
    : extractRole(roleLine ?? text) ?? ROLE_DEFAULT;

  const out = [
    `# 角色\n${role}`,
    `# 任务\n${taskLine}`,
    `# 约束\n- ${constraintLines.length ? constraintLines.join('\n- ') : '只处理上面任务范围内的内容；不确定的信息先确认再动笔。'}`,
    `# 输出格式\n${formatLines.length ? formatLines.join('；') : '分点输出；总长度与信息密度以够用为准，不注水。'}`,
    rest.length ? `# 背景与细节\n${rest.join('\n')}` : '',
    '# 示例\n（可选：贴 1 个理想输出的片段，模型对齐更快）\n',
  ].filter(Boolean);
  const used = [...new Set([roleLine, taskLine, ...constraintLines, ...formatLines, ...rest].filter((line): line is string => Boolean(line)))];
  return { text: out.join('\n\n'), used };
}

function extractRole(text: string): string | undefined {
  const match = /(?:你是|作为|扮演)\s*(?:一位|一名|一个)?([^，。,\n]{2,20})/u.exec(text);
  if (!match) return undefined;
  const role = match[1]!.trim().replace(/^(?:这位|那名|位|名|个)\s*/u, '');
  return role ? `一位${role}` : undefined;
}

export function renderRewrite(result: RewriteResult, issues: number): string {
  if (!result.text) return '空输入：先把要改写的提示词给出来。';
  const head = `改写稿（命中 ${issues} 条问题 → 五段式骨架重排，原文细节已保留）：`;
  return `${head}\n\n${result.text}\n\n—— 直接复制使用；本地模板重排不保证语义等价，请人工复核事实与语气。`;
}