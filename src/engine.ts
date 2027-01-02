// Selection-resolution engine (compute / buildCells / createState). Pure.
import { DIRS, type Dir, HR, pos } from "./geometry";
import {
    echar,
    elabel,
    HINT,
    hexOf,
    isShift,
    layerOf,
    subOf,
    type Entry,
    type Row,
    type ShiftType,
} from "./layout";

export interface Config {
    th: number;
    cancel: number;
    // Hexagon size (center to vertex, px); HR when omitted. th and cancel are
    // distances at HR and scale with it, so a smaller hr shrinks the whole
    // gesture (display.ts fitHr() picks one that fits the screen).
    hr?: number;
}

// Provisional tuning values carried over from the prototype; expect to be
// overridden once real-device testing settles on final numbers.
export const DEFAULT_CONFIG: Config = { th: 26, cancel: 48 };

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
    // Where the one handaku hex shows: true = outside the shift hex that
    // shifted (last landed on a shift hex), false = outside the root char
    // (last landed on a base or sub cell).
    handakuOnHex: boolean;
    visited: Set<string>;
    lastSel: string | null;
}

export function createState(row: Row, cx: number, cy: number): State {
    return {
        row,
        cx,
        cy,
        shift: null,
        shiftDir: null,
        rootDir: null,
        handakuOnHex: false,
        visited: new Set(),
        lastSel: null,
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
// time as parent's other, single-hop children (uo used this to sit past
// ue's position; unused while uo is removed from the layout).
function expandBloom(cells: WorkingCell[], root: WorkingCell, st: State, hr: number): void {
    const stack: WorkingCell[] = [root];
    while (stack.length) {
        const parent = stack.pop()!;
        const sm = subOf(parent.entry);
        // In an open row (layout Row.open) the base cells need no visit.
        if (!sm || !(st.visited.has(parent.key) || (st.row.open && parent.kind === "base"))) continue;
        // A visited solo child (layout Entry.solo) shows without its
        // siblings (hi > bi hides hya / hyu / hyo).
        const sds = Object.keys(sm);
        const solo = sds.find((sd) => {
            const e = sm[sd];
            return typeof e === "object" && "solo" in e && e.solo && st.visited.has(parent.key + "." + sd);
        });
        for (const sd of solo ? [solo] : sds) {
            const e = sm[sd]!;
            let p = { x: parent.x, y: parent.y };
            for (const dir of sd.split(".") as Dir[]) p = pos(p.x, p.y, dir, hr);
            const key = parent.key + "." + sd;
            // A handaku hex (layout HS): a shift cell with no dir, so
            // landing on it leaves shiftDir alone. Hidden while the shift
            // hex's own handaku hex is the one shown.
            if (isShift(e)) {
                if (!st.handakuOnHex) cells.push(shiftCell(key, p, e.shift));
                continue;
            }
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

function shiftCell(key: string, p: { x: number; y: number }, t: ShiftType, dir?: Dir): WorkingCell {
    return { key, x: p.x, y: p.y, kind: "shift", dir, shiftType: t, ch: HINT[t], lab: HINT[t] };
}

// The root char's hex sub map (layout Entry.hex), if it is the one to
// show: the up hex was landed on from that char (visited "sh:u").
function hexTree(st: State): ReturnType<typeof hexOf> {
    if (!st.rootDir || !st.visited.has("sh:u")) return null;
    return hexOf(layerOf(st)[st.rootDir]);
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
//    cell has actually been visited; in an open row (layout Row.open) the
//    base cells' sub cells are there from the start
//  - the shift hexes (center's u/d) are permanent; landing on one toggles
//    the layer (re-shift), and that instant's selection is "current root
//    char after the shift" (e.g. shi -> ji, ke -> ge)
//  - while a hex with an `outer` layer is the one that shifted, a handaku
//    hex appears just outside it; voiced chars may carry their own handaku
//    hex in their sub map. Landing on one switches to its layer (ba -> pa).
//    Only one shows at a time: that of whichever was landed on last, the
//    shift hex or the char (handakuOnHex)
//  - moving CANCEL px+ away from the selected cell (= not over any cell)
//    means releasing commits nothing
function buildCells(st: State, hr: number): WorkingCell[] {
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
            const p = pos(st.cx, st.cy, dir, hr);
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

    // Shift hexes (permanent toggle). Label is a hint mark; compute()
    // swaps in the resolved character only while the finger is on it.
    for (const dir of ["u", "d"] as const) {
        const e = base[dir];
        if (isShift(e)) {
            const p = pos(st.cx, st.cy, dir, hr);
            cells.push(shiftCell("sh:" + dir, p, e.shift, dir));
            // The hex tree takes the handaku hex's place (hi > up hex: pi).
            if (e.outer && st.shift && st.shiftDir === dir && st.handakuOnHex && !(dir === "u" && hexTree(st))) {
                cells.push(shiftCell("sh:" + dir + "." + dir, pos(p.x, p.y, dir, hr), e.outer));
            }
        }
    }

    // Bloom: the root's sub-tree, or the hex tree around the up hex in its
    // place. Only children of already-visited nodes are expanded.
    const hex = hexTree(st);
    if (hex) {
        const h = cells.find((c) => c.key === "sh:u")!;
        expandBloom(cells, { ...h, entry: { c: h.ch, sub: hex } }, st, hr);
    } else {
        const roots = cells.filter((c) => c.kind === "base" && (st.row.open || c.key === st.rootDir));
        for (const root of roots) expandBloom(cells, root, st, hr);
    }

    // Same-coordinate collisions favor the bloom over a shift hex or the
    // center.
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

export interface ComputeResult {
    char: string;
    cells: Cell[];
    selCell: Cell;
    cancel: boolean;
}

export function compute(
    state: State,
    x: number,
    y: number,
    cfg: Config = DEFAULT_CONFIG,
): ComputeResult {
    const hr = cfg.hr ?? HR;
    const th = (cfg.th * hr) / HR;
    const cancel = (cfg.cancel * hr) / HR;
    let cells = buildCells(state, hr);

    // Center dead zone: counts as landing on the center (see below), so a
    // fast finger that jumps straight into it still drops the bloom.
    let best: WorkingCell | null = null;
    let bd = Infinity;
    if (Math.hypot(x - state.cx, y - state.cy) < th) {
        best = cells.find((c) => c.kind === "center") ?? null;
        bd = 0;
    }

    // Nearest cell.
    if (!best) {
        for (const c of cells) {
            const d = Math.hypot(x - c.x, y - c.y);
            if (d < bd) {
                bd = d;
                best = c;
            }
        }
    }
    if (!best) throw new Error("buildCells() must return at least the center cell");

    if (best.kind === "shift") {
        // Toggle: landing on the hex newly flips base<->shift; staying on
        // it does not re-toggle (edge-detected via lastSel).
        if (state.lastSel !== best.key) {
            state.shift = state.shift === best.shiftType ? null : (best.shiftType ?? null);
            // A handaku hex has no dir: it keeps the hex that shifted (and
            // so that hex's handaku hex) unless the shift is turned off.
            if (best.dir) {
                state.shiftDir = state.shift ? best.dir : null;
                state.handakuOnHex = true;
                // Landing on the up hex from a char starts its hex tree
                // (layout Entry.hex) afresh; any shift hex forgets the last
                // one. From the center (route 1) there is none.
                for (const k of state.visited) if (k.startsWith("sh:")) state.visited.delete(k);
                if (best.dir === "u" && state.rootDir) state.visited.add(best.key);
            } else if (!state.shift) state.shiftDir = null;
            cells = buildCells(state, hr);
            best = cells.find((c) => c.key === best!.key) || best;
        }
        best.ch = curRoot(state);
        best.lab = best.ch; // While held, show/commit the resolved char (ji / shi).
        state.lastSel = best.key;
        return { char: best.ch, cells, selCell: best, cancel: bd > cancel };
    }

    // Regular cell: record visit and update root. Landing on a cell also
    // forgets visits below it, so returning to a parent (kya -> ki) hides
    // the panels its child revealed (kyu / kyo) until revisited. The
    // center and the base cells sit above every other visit, so landing on
    // one forgets all of them (ki -> ka hides kya; ki > kya > ka > ki does
    // not bring kyu back without kya).
    if (best.kind === "center" || best.kind === "base") state.visited.clear();
    const below = best.key + ".";
    for (const k of state.visited) if (k.startsWith(below)) state.visited.delete(k);
    state.visited.add(best.key);
    if (best.kind === "base" || best.kind === "sub") state.handakuOnHex = false;
    if (best.kind === "base") state.rootDir = best.key as Dir;
    if (best.kind === "center") state.rootDir = null;
    // Re-expand: visiting may reveal a new bloom.
    cells = buildCells(state, hr);
    best = cells.find((c) => c.key === best!.key) || best;
    // Hint cells (e.g. a daku shortcut) stay masked behind their hint mark
    // until actually selected, then reveal their real char — same look as
    // the shift hex's hover reveal.
    if (best.entry && typeof best.entry === "object" && "hint" in best.entry && best.entry.hint) {
        best.lab = best.ch;
    }
    state.lastSel = best.key;
    return { char: best.ch, cells, selCell: best, cancel: bd > cancel };
}
