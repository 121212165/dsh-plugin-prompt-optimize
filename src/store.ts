/**
 * 改写历史：~\.dsh\prompt-optimize\history.jsonl，上限 FIFO 淘汰。
 */

import { existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export interface HistoryRow {
  input: string;
  outputPreview: string;
  issues: string[];
  at: string;
}

/** Only bare ~, ~/… and ~\… belong to the home directory; ~foo stays literal. */
export function expandHome(input: string): string {
  if (input === '~') return homedir();
  if (input.startsWith('~/') || input.startsWith('~\\')) return join(homedir(), input.slice(2));
  return input;
}

function parseRow(value: unknown): HistoryRow | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (typeof row.input !== 'string' || typeof row.outputPreview !== 'string' || typeof row.at !== 'string') return null;
  if (!Array.isArray(row.issues) || !row.issues.every((issue) => typeof issue === 'string')) return null;
  return { input: row.input, outputPreview: row.outputPreview, issues: [...row.issues], at: row.at };
}

export class History {
  readonly path: string;
  readonly maxRows: number;

  constructor(dataDir: string | undefined, maxRows: number) {
    const dir = dataDir ? expandHome(dataDir) : join(homedir(), '.dsh', 'prompt-optimize');
    this.path = join(dir, 'history.jsonl');
    this.maxRows = Math.max(1, Math.floor(maxRows) || 1);
  }

  private assertUsable(): void {
    const dir = dirname(this.path);
    if (existsSync(dir) && !statSync(dir).isDirectory()) {
      throw new Error(`history 路径被文件占用: ${dir}`);
    }
    if (existsSync(this.path) && !statSync(this.path).isFile()) {
      throw new Error(`history.jsonl 不是文件: ${this.path}`);
    }
  }

  append(row: HistoryRow): void {
    this.assertUsable();
    mkdirSync(dirname(this.path), { recursive: true });
    const lines = existsSync(this.path) ? readFileSync(this.path, 'utf8').split(/\r?\n/).filter((line) => line.trim()) : [];
    lines.push(JSON.stringify(row));
    const tmp = `${this.path}.${process.pid}.tmp`;
    try {
      writeFileSync(tmp, `${lines.slice(-this.maxRows).join('\n')}\n`, 'utf8');
      renameSync(tmp, this.path);
    } catch (error) {
      try {
        if (existsSync(tmp)) unlinkSync(tmp);
      } catch {
        // best effort cleanup; keep the original error
      }
      throw error;
    }
  }

  /** Read valid rows and count malformed/broken lines that were skipped. */
  readWithStats(): { rows: HistoryRow[]; skipped: number } {
    this.assertUsable();
    if (!existsSync(this.path)) return { rows: [], skipped: 0 };
    const rows: HistoryRow[] = [];
    let skipped = 0;
    for (const line of readFileSync(this.path, 'utf8').split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        const parsed = parseRow(JSON.parse(line));
        if (parsed) rows.push(parsed);
        else skipped++;
      } catch {
        skipped++;
      }
    }
    return { rows, skipped };
  }

  readAll(): HistoryRow[] {
    return this.readWithStats().rows;
  }
}