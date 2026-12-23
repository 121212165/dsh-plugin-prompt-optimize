/**
 * 改写历史：~\.dsh\prompt-optimize\history.jsonl，上限 FIFO 淘汰。
 */
export interface HistoryRow {
    input: string;
    outputPreview: string;
    issues: string[];
    at: string;
}
/** Only bare ~, ~/… and ~\… belong to the home directory; ~foo stays literal. */
export declare function expandHome(input: string): string;
export declare class History {
    readonly path: string;
    readonly maxRows: number;
    constructor(dataDir: string | undefined, maxRows: number);
    private assertUsable;
    append(row: HistoryRow): void;
    /** Read valid rows and count malformed/broken lines that were skipped. */
    readWithStats(): {
        rows: HistoryRow[];
        skipped: number;
    };
    readAll(): HistoryRow[];
}
//# sourceMappingURL=store.d.ts.map