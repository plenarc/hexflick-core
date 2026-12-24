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
    // ms the finger must rest on a shift hex per step of its cycle (゛ <-> ゜).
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
    // Last base cell visited (any char, not only ones with a sub map); the
    // shift hexes re-shift this char (ke -> ge). null = the center.
    rootDir: Dir | null;
    visited: Set<string>;
    lastSel: string | null;
    // When the finger landed on the shift hex it is resting on, if that
    // hex cycles (ha) and the landing shifted; null otherwise or without
    // `now`.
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
//    the layer (re-shift), and that instant's selection is "current root
//    char after the shift" (e.g. shi -> ji, ke -> ge)
//  - resting on a cycling hex (ha) steps the layer daku <-> handaku every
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
            cells.push({
                key: "sh:" + dir,
                x: p.x,
                y: p.y,
                kind: "shift",
                dir,
                shiftType: e.shift,
                ch: HINT[e.shift],
                lab: HINT[e.shift],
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

// While the finger rests on a cycling shift hex (ha) it landed on with a
// shift, steps the layer along the hex's cycle every cfg.hold ms (the core
// has no clock: `now` is any monotonic ms timestamp from the caller; omit
// it and nothing cycles). Returns whether the layer changed.
function trackHold(st: State, hex: WorkingCell, landed: boolean, cfg: Config, now: number | undefined): boolean {
    const e = hex.dir ? st.row.base[hex.dir] : undefined;
    const cycles = isShift(e) && (e.cycle?.length ?? 1) > 1;
    if (landed) {
        st.holdSince = cycles && st.shift && now != null && cfg.hold > 0 ? now : null;
        return false;
    }
    if (st.holdSince == null || now == null || !isShift(e)) return false;
    const next = shiftMark(e, Math.floor((now - st.holdSince) / cfg.hold));
    if (next === st.shift) return false;
    st.shift = next;
    return true;
}

// Fraction (0..1) of the way to the next layer switch while resting on a
// cycling shift hex, or null when nothing is counting.
function holdProgress(st: State, cfg: Config, now: number | undefined): number | null {
    if (st.holdSince == null || now == null) return null;
    return ((now - st.holdSince) % cfg.hold) / cfg.hold;
}

export interface ComputeResult {
    char: string;
    cells: Cell[];
    selCell: Cell;
    cancel: boolean;
    // See holdProgress(); demo-side progress display for the next switch
    // on the shift hex under the finger.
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
        const c = cells.find((c) => c.kind === "center");
        if (c) {
            state.lastSel = c.key;
            state.holdSince = null;
            return { char: c.ch, cells, selCell: c, cancel: false, hold: null };
        }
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

    if (best.kind === "shift") {
        // Toggle: landing on the hex newly flips base<->its mark (or
        // switches straight to the mark from another shift layer); staying
        // on it does not re-toggle (edge-detected via lastSel), but may
        // step a cycling hex's layer (trackHold).
        const landed = state.lastSel !== best.key;
        if (landed) {
            const mark = best.shiftType ?? null;
            state.shift = state.shift === mark ? null : mark;
            state.shiftDir = state.shift ? (best.dir ?? null) : null;
        }
        if (trackHold(state, best, landed, cfg, now) || landed) {
            cells = buildCells(state);
            best = cells.find((c) => c.key === best!.key) || best;
        }
        best.ch = curRoot(state);
        best.lab = best.ch; // While held, show/commit the resolved char (ji / shi).
        state.lastSel = best.key;
        return {
            char: best.ch,
            cells,
            selCell: best,
            cancel: bd > cfg.cancel,
            hold: holdProgress(state, cfg, now),
        };
    }

    // Regular cell: record visit and update root.
    state.visited.add(best.key);
    if (best.kind === "base") state.rootDir = best.key as Dir;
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
    state.lastSel = best.key;
    state.holdSince = null;
    return { char: best.ch, cells, selCell: best, cancel: bd > cfg.cancel, hold: null };
}
