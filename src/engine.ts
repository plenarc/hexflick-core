// Selection-resolution engine (compute / buildCells / createState). Pure.
// Ported from docs/hexflick-prototype.html.
import { DIRS, type Dir, pos } from "./geometry";
import {
    echar,
    elabel,
    HINT,
    isShift,
    layerOf,
    shiftMark,
    subOf,
    type Entry,
    type Row,
    type ShiftType,
} from "./layout";

export interface Config {
    th: number;
    cancel: number;
    hr?: number;
    // ms the finger must rest on the center per shift-mark step (゛ <-> ゜).
    hold: number;
}

// Provisional tuning values carried over from the prototype; expect to be
// overridden once real-device testing settles on final numbers.
export const DEFAULT_CONFIG: Config = { th: 26, cancel: 48, hold: 300 };

// One stroke = one State.
export interface State {
    row: Row;
    cx: number;
    cy: number;
    shift: ShiftType | null;
    shiftDir: Dir | null;
    rootDir: Dir | null;
    visited: Set<string>;
    lastSel: string | null;
    // Hold steps taken so far; picks the shift hexes' mark (layout.shiftMark).
    holdStep: number;
    // Time the current rest on the center counts from (null = not resting
    // there, or no `now` given). Backdated by holdStep * hold on entry so a
    // second rest continues from the current mark.
    holdSince: number | null;
}

export function createState(row: Row, cx: number, cy: number): State {
    return {
        row,
        cx,
        cy,
        shift: null,
        shiftDir: null,
        rootDir: null,
        visited: new Set(),
        lastSel: null,
        holdStep: 0,
        holdSince: null,
    };
}

export interface Cell {
    key: string;
    x: number;
    y: number;
    ch: string;
    lab: string;
    kind: "center" | "base" | "shift" | "sub";
    dir?: Dir;
    shiftType?: ShiftType;
}

// Internal working shape: carries the source Entry (for sub-tree lookups)
// and parent key (for bloom traversal), neither of which is part of the
// public Cell contract.
interface WorkingCell extends Cell {
    entry?: Entry;
    parent?: string;
}

// Reveals root's sub-tree onto `cells`, recursively, stopping at any node
// that hasn't been visited yet (root itself must already be visited). A
// sub key may chain multiple directions (e.g. "d.dr") to place a cell
// several hops out from `parent` while still revealing it at the same
// time as parent's other, single-hop children (e.g. uo needs to sit past
// ue's position without requiring ue itself to be visited first).
function expandBloom(cells: WorkingCell[], root: WorkingCell, visited: Set<string>): void {
    const stack: WorkingCell[] = [root];
    while (stack.length) {
        const parent = stack.pop()!;
        const sm = subOf(parent.entry);
        if (!sm || !visited.has(parent.key)) continue;
        for (const sd of Object.keys(sm)) {
            const e = sm[sd]!;
            // Sub entries are never shift triggers by construction.
            if (isShift(e)) continue;
            let p = { x: parent.x, y: parent.y };
            for (const dir of sd.split(".") as Dir[]) p = pos(p.x, p.y, dir);
            const key = parent.key + "." + sd;
            const c: WorkingCell = {
                key,
                ch: echar(e),
                lab: elabel(e),
                x: p.x,
                y: p.y,
                kind: "sub",
                entry: e,
                parent: parent.key,
            };
            cells.push(c);
            stack.push(c);
        }
    }
}

function curRoot(st: State): string {
    const layer = layerOf(st);
    if (st.rootDir) {
        const e = layer[st.rootDir];
        if (e && !isShift(e)) return echar(e);
    }
    return layer.c;
}

// Rules:
//  - every cell has an absolute position on the hex grid; the cell nearest
//    the finger is selected
//  - sub (youon / gairaion) cells only appear/select once their parent
//    cell has actually been visited
//  - the shift hexes (center's u/d) are permanent; landing on one toggles
//    the layer (re-shift) to the hex's current mark, and that instant's
//    selection is "current root char after the shift" (e.g. shi -> ji)
//  - resting on the center steps the marks (ha: daku <-> handaku) every
//    Config.hold ms; rows with a single mark never change
//  - moving CANCEL px+ away from the selected cell (= not over any cell)
//    means releasing commits nothing
function buildCells(st: State): WorkingCell[] {
    const layer = layerOf(st);
    const base = st.row.base;
    const cells: WorkingCell[] = [];

    cells.push({
        key: "c",
        ch: layer.c,
        lab: layer.lab || layer.c,
        x: st.cx,
        y: st.cy,
        kind: "center",
    });

    for (const dir of DIRS) {
        const e = layer[dir];
        if (e && !isShift(e)) {
            const p = pos(st.cx, st.cy, dir);
            cells.push({
                key: dir,
                ch: echar(e),
                lab: elabel(e),
                x: p.x,
                y: p.y,
                kind: "base",
                dir,
                entry: e,
            });
        }
    }

    // Shift hexes (permanent toggle). Label is the current mark; compute()
    // swaps in the resolved character only while the finger is on it.
    for (const dir of ["u", "d"] as const) {
        const e = base[dir];
        if (isShift(e)) {
            const p = pos(st.cx, st.cy, dir);
            const mark = shiftMark(e, st.holdStep);
            cells.push({
                key: "sh:" + dir,
                x: p.x,
                y: p.y,
                kind: "shift",
                dir,
                shiftType: mark,
                ch: HINT[mark],
                lab: HINT[mark],
            });
        }
    }

    // Bloom: the root's sub-tree. Only children of already-visited nodes
    // are expanded.
    if (st.rootDir) {
        const root = cells.find((c) => c.key === st.rootDir);
        if (root && subOf(root.entry)) expandBloom(cells, root, st.visited);
    }

    // Same-coordinate collisions favor the bloom (e.g. fuo lands on the
    // shift hex's position).
    const seen: Record<string, number> = {};
    const out: WorkingCell[] = [];
    for (const c of cells) {
        const k = Math.round(c.x) + "," + Math.round(c.y);
        if (seen[k] != null) {
            if (c.kind !== "shift" && c.kind !== "center") out[seen[k]] = c;
            continue;
        }
        seen[k] = out.length;
        out.push(c);
    }
    return out;
}

// Advances holdStep while the finger rests on the center (the core has no
// clock: `now` is any monotonic ms timestamp from the caller; omit it and
// the marks never change). Returns whether the step changed.
function trackHold(st: State, atCenter: boolean, cfg: Config, now: number | undefined): boolean {
    if (!atCenter || now == null || !(cfg.hold > 0)) {
        st.holdSince = null;
        return false;
    }
    if (st.holdSince == null) st.holdSince = now - st.holdStep * cfg.hold;
    const step = Math.floor((now - st.holdSince) / cfg.hold);
    if (step === st.holdStep) return false;
    st.holdStep = step;
    return true;
}

// Fraction (0..1) of the way to the next mark switch while the finger
// rests on the center, or null when not counting or no shift hex has a
// second mark to switch to (e.g. ka).
function holdProgress(st: State, cfg: Config, now: number | undefined): number | null {
    if (st.holdSince == null || now == null) return null;
    const base = st.row.base;
    const cycles = [base.u, base.d].some((e) => isShift(e) && (e.cycle?.length ?? 1) > 1);
    if (!cycles) return null;
    return ((now - st.holdSince) % cfg.hold) / cfg.hold;
}

// While the finger rests on the center, a shift hex with more than one
// mark (ha) shows the char that landing on it would give (ba / pa) instead
// of its mark (゛ / ゜), so a hold-driven switch is visible as a change of
// the actual char. Single-mark hexes (ka's ゛, a's 小) and every hex away
// from the center keep the mark, so e.g. ka never previews ga.
function previewShift(cells: Cell[], st: State): void {
    for (const c of cells) {
        if (c.kind !== "shift" || !c.shiftType || !c.dir) continue;
        const e = st.row.base[c.dir];
        if (!isShift(e) || (e.cycle?.length ?? 1) < 2) continue;
        const shift = st.shift === c.shiftType ? null : c.shiftType;
        c.lab = curRoot({ ...st, shift });
    }
}

function centerResult(
    st: State,
    cells: Cell[],
    c: Cell,
    cancel: boolean,
    cfg: Config,
    now: number | undefined,
): ComputeResult {
    previewShift(cells, st);
    st.lastSel = c.key;
    return { char: c.ch, cells, selCell: c, cancel, hold: holdProgress(st, cfg, now) };
}

export interface ComputeResult {
    char: string;
    cells: Cell[];
    selCell: Cell;
    cancel: boolean;
    // See holdProgress(); demo-side progress display for the next switch.
    hold: number | null;
}

export function compute(
    state: State,
    x: number,
    y: number,
    cfg: Config = DEFAULT_CONFIG,
    now?: number,
): ComputeResult {
    let cells = buildCells(state);

    // Center dead zone.
    if (Math.hypot(x - state.cx, y - state.cy) < cfg.th) {
        if (trackHold(state, true, cfg, now)) cells = buildCells(state);
        const c = cells.find((c) => c.kind === "center");
        if (c) return centerResult(state, cells, c, false, cfg, now);
    }

    // Nearest cell.
    let best: WorkingCell | null = null;
    let bd = Infinity;
    for (const c of cells) {
        const d = Math.hypot(x - c.x, y - c.y);
        if (d < bd) {
            bd = d;
            best = c;
        }
    }
    if (!best) throw new Error("buildCells() must return at least the center cell");
    if (trackHold(state, best.kind === "center", cfg, now)) {
        cells = buildCells(state);
        best = cells.find((c) => c.key === best!.key) || best;
    }

    if (best.kind === "shift") {
        // Toggle: landing on the hex newly flips base<->its current mark (or
        // switches straight to the mark from another shift layer); staying
        // on it does not re-toggle (edge-detected via lastSel).
        if (state.lastSel !== best.key) {
            const mark = best.shiftType ?? null;
            state.shift = state.shift === mark ? null : mark;
            state.shiftDir = state.shift ? (best.dir ?? null) : null;
            cells = buildCells(state);
            best = cells.find((c) => c.key === best!.key) || best;
        }
        best.ch = curRoot(state);
        best.lab = best.ch; // While held, show/commit the resolved char (ji / shi).
        state.lastSel = best.key;
        return { char: best.ch, cells, selCell: best, cancel: bd > cfg.cancel, hold: null };
    }

    // Regular cell: record visit and update root.
    state.visited.add(best.key);
    if (best.kind === "base") state.rootDir = subOf(best.entry) ? (best.key as Dir) : null;
    if (best.kind === "center") state.rootDir = null;
    // Re-expand: visiting may reveal a new bloom.
    cells = buildCells(state);
    best = cells.find((c) => c.key === best!.key) || best;
    // Hint cells (e.g. a daku shortcut) stay masked behind their hint mark
    // until actually selected, then reveal their real char — same look as
    // the shift hex's hover reveal.
    if (best.entry && typeof best.entry === "object" && "hint" in best.entry && best.entry.hint) {
        best.lab = best.ch;
    }
    if (best.kind === "center") return centerResult(state, cells, best, bd > cfg.cancel, cfg, now);
    state.lastSel = best.key;
    return { char: best.ch, cells, selCell: best, cancel: bd > cfg.cancel, hold: null };
}
