/**
 * 改写历史：~\.dsh\prompt-optimize\history.jsonl，上限 FIFO 淘汰。
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export interface HistoryRow {
  input: string;
  outputPreview: string;
  issues: string[];
  at: string;
}

export class History {
  readonly path: string;
  readonly maxRows: number;

  constructor(dataDir: string | undefined, maxRows: number) {
    this.path = dataDir?.startsWith('~')
      ? join(homedir(), dataDir.slice(1), 'history.jsonl')
      : dataDir
        ? join(dataDir, 'history.jsonl')
        : join(homedir(), '.dsh', 'prompt-optimize', 'history.jsonl');
    this.maxRows = Math.max(1, Math.floor(maxRows) || 1);
  }

  append(row: HistoryRow): void {
    mkdirSync(join(this.path, '..'), { recursive: true });
    const lines = existsSync(this.path) ? readFileSync(this.path, 'utf8').split(/\r?\n/).filter(Boolean) : [];
    lines.push(JSON.stringify(row));
    const tmp = `${this.path}.${process.pid}.tmp`;
    writeFileSync(tmp, `${lines.slice(-this.maxRows).join('\n')}\n`, 'utf8');
    renameSync(tmp, this.path);
  }

  readAll(): HistoryRow[] {
    if (!existsSync(this.path)) return [];
    const rows: HistoryRow[] = [];
    for (const line of readFileSync(this.path, 'utf8').split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        rows.push(JSON.parse(line) as HistoryRow);
      } catch {
        // 坏行丢弃
      }
    }
    return rows;
  }
}
