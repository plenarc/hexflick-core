// Shared test vectors (vectors/*.json, format: vectors/README.md): the
// strokes test/engine.test.ts drives and the layout they run on, written
// out so another port (Kotlin) can replay them with no TypeScript.
import { compute, createState, DEFAULT_CONFIG, type Cell, type ComputeResult, type Config } from "../src/engine";
import { DIRS, H, HR, HX, HY, OFF } from "../src/geometry";
import { HINT, ROWS, type Row, type RowKey } from "../src/layout";

export const FORMAT = 1;

export interface CellOut {
    key: string;
    ch: string;
    lab: string;
    kind: Cell["kind"];
    shiftType?: Cell["shiftType"];
}

export interface Outcome {
    char: string;
    cancel: boolean;
    sel: CellOut;
    // Sorted by key (compute() returns them in its own order).
    cells: CellOut[];
}

// A stroke whose last point sits exactly as far from two cells keeps only
// cancel: which cell is nearest then depends on the platform's rounding.
export type Expect = Outcome | { cancel: boolean };

export interface StrokeCase {
    id: string;
    row: RowKey;
    // The waypoint keys the points were interpolated through (absent for
    // a case built from raw points; `note` says how).
    keys?: string[];
    steps?: number;
    note?: string;
    config: Required<Config>;
    center: [number, number];
    // Every compute() call in order, the touch-down first.
    points: [number, number][];
    expect: Expect;
}

export interface StrokesFile {
    format: number;
    cases: StrokeCase[];
}

export interface LayoutFile {
    format: number;
    geometry: { HR: number; H: number; HX: number; HY: number; OFF: typeof OFF; DIRS: typeof DIRS };
    hint: typeof HINT;
    defaultConfig: Config;
    rows: Record<RowKey, Row>;
}

function cellOut(c: Cell): CellOut {
    const o: CellOut = { key: c.key, ch: c.ch, lab: c.lab, kind: c.kind };
    if (c.shiftType) o.shiftType = c.shiftType;
    return o;
}

export function outcome(r: ComputeResult): Outcome {
    return {
        char: r.char,
        cancel: r.cancel,
        sel: cellOut(r.selCell),
        cells: r.cells.map(cellOut).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)),
    };
}

export function fullConfig(cfg: Config = DEFAULT_CONFIG): Required<Config> {
    return { th: cfg.th, cancel: cfg.cancel, hr: cfg.hr ?? HR };
}

// Runs a case from the JSON alone, the way a port would: the row comes
// from layout.json, the input from the case.
export function replay(c: StrokeCase, layout: LayoutFile): Expect {
    const state = createState(layout.rows[c.row], c.center[0], c.center[1]);
    let r: ComputeResult | null = null;
    for (const [x, y] of c.points) r = compute(state, x, y, c.config);
    if (!r) throw new Error(c.id + ": no points");
    return "char" in c.expect ? outcome(r) : { cancel: r.cancel };
}

// One line per field (points and cells stay on one line each) so a diff
// shows which case and which part of it changed.
export function formatStrokes(cases: StrokeCase[]): string {
    const one = (c: StrokeCase): string => {
        const fields = Object.entries(c).map(([k, v]) => {
            if (k !== "expect") return `      ${JSON.stringify(k)}: ${JSON.stringify(v)}`;
            const e = Object.entries(v as Expect).map(([ek, ev]) => `        ${JSON.stringify(ek)}: ${JSON.stringify(ev)}`);
            return `      "expect": {\n${e.join(",\n")}\n      }`;
        });
        return `    {\n${fields.join(",\n")}\n    }`;
    };
    return `{\n  "format": ${FORMAT},\n  "cases": [\n${cases.map(one).join(",\n")}\n  ]\n}\n`;
}

export function layoutFile(): LayoutFile {
    return {
        format: FORMAT,
        geometry: { HR, H, HX, HY, OFF, DIRS },
        hint: HINT,
        defaultConfig: DEFAULT_CONFIG,
        rows: ROWS,
    };
}

export function formatLayout(): string {
    return JSON.stringify(layoutFile(), null, 2) + "\n";
}
