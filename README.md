# dsh-plugin-prompt-optimize

> **dsh 插件家族**：23 个插件同一目录 **[dsh-plugin-family](https://github.com/121212165/dsh-plugin-family)**。

**EN** — Prompt reviewer/rewriter, zero-token by default: 8 local rules (missing role / task verb / output format / bounds / vague quantifiers / stacked negations / unstructured wall / mixed goals) produce an issue list with a shape score; the rewriter re-shuffles the original text into a 5-section skeleton (role / task / constraints / output format / example slot) preserving its factual details. `/opt`, `prompt_review`, `prompt_rewrite`; history FIFO'd into `~\.dsh\prompt-optimize\history.jsonl`. Handles review & rewrite only — storage/injection belongs to prompt-vault.

**中文** —— 提示词"审与改"：8 条本地正则规则零 token 出问题清单和形状分；改写按"角色 / 任务 / 约束 / 输出格式 / 示例留白"五段骨架重排，原文事实细节保留。`/opt <prompt>` 审查、`/opt rewrite <prompt>` 出改写稿、`/opt history` 看最近记录；`prompt_review` / `prompt_rewrite` 工具供 Agent 判断"这段 prompt 该不该先修再发"。存档与注入归 prompt-vault，本插件不重复存。

## 功能与用法

- `/opt <prompt>`：运行 8 条本地规则，输出问题位置、说明与 0–100 形状分。
- `/opt rewrite <prompt>`：重排为角色、任务、约束、输出格式、示例；必要时另附背景与细节。
- `/opt history`：倒序查看最近 10 条审查或改写记录。
- `prompt_review` / `prompt_rewrite`：Agent 工具，均接收必填字符串参数 `prompt`。
- `/opt save <prompt>`：仅回显文案和 prompt-vault 文件位置，不实际写入 vault。
- 审查和改写会记录原文、命中规则、时间，以及最多 120 字符的改写预览。

## 源码安装与接入

1. 使用 Node.js `>=22.18`；本包是 ESM，宿主需提供 Cordis `>=4.0.0`。
2. 在本仓目录运行 `npm install`，安装开发依赖；`prepare` 会自动执行构建。
3. 运行 `npm run check`，依次执行类型检查、Node 测试和 TypeScript 构建。
4. 将本包加入 dsh/Cordis 宿主可解析的插件依赖，按宿主的 patch 加载方式接入 `cordis.patch.yml`。
5. patch 注册名为 `dsh-plugin-prompt-optimize`；宿主必须先提供 `commands` 与 `tools` 服务。
6. 入口为 `lib/index.js`，类型入口为 `lib/types/index.d.ts`；配置项见下表。

以上是源码接入要求，不代表本次已验证宿主安装流程或 UI。

## 规则（rules.ts）

1. **缺角色** —— 开头 120 字内没有身份设定
2. **缺任务动词** —— 首句没有明确动作词
3. **缺输出格式** —— 30+ 字无输出形态约定
4. **缺边界/约束** —— 60+ 字无禁区/范围
5. **含糊量词** —— 「一些/尽量/若干」无数值锚点
6. **反向指令堆叠** —— 连续"不要…不要…"（正说更稳）
7. **无结构长文本** —— 280+ 字单块无分点
8. **目标混杂** —— 多目标任务塞一条（拆开）

## 配置

| 字段 | 默认 | 说明 |
|---|---|---|
| `enabled` | `true` | 为 false 时不注册命令和工具 |
| `dataDir` | 未设置时为 `~/.dsh/prompt-optimize` | history.jsonl 所在目录；开头的 `~` 展开为当前用户主目录 |
| `useLLM` | `false` | 预留开关；true 也仍输出本地稿 |
| `maxHistory` | `2000` | FIFO 上限；存储层取整且至少保留 1 行 |
| `order` | `780` | 配置保留字段，当前未用于注册排序 |

## 验证状态

- 本次维护在 Windows（`win32`）、Node.js `v25.7.0` 下运行 `npm run check` 成功。
- 真实测试输出：`tests 18`、`pass 18`、`fail 0`；`tsc --noEmit` 与构建均通过。
- 用例覆盖规则、模板改写、历史 FIFO / 坏 JSON 行跳过，以及 mock 命令和工具装配。
- 路径测试使用 `isAbsolute`，并精确核对 `~/` 子目录、裸 `~`、默认目录和非前缀 `~` 的语义。
- 仓内 dist-guard 配置为 Ubuntu / Node 25；本次未运行或核验实际 Linux CI。
- 未做真实 dsh 宿主安装、UI 点击、工具卡片展示或端到端验收；mock 测试不等于 UI 已验证。

## 已知边界

- 规则审的是“形状”（角色/动词/格式/约束有无），不判语义对错；主要匹配中文关键词。
- 改写属于模板重排，会补默认角色与约束，不保证语义等价，使用前需人工复核。
- `useLLM=true` 的二稿润色目前为预留；即使输出提示建议开启，也不会实际调用 LLM。
- history 是本地明文 JSONL，包含提示词原文；敏感内容需自行避免或管理。
- 写入采用同步读写和 FIFO 截断，没有并发锁；解析失败的 JSON 行会跳过，但不验证行字段结构。
- 本插件不管理 vault 存档或注入；`save` 只是回显，不执行跨插件保存。
