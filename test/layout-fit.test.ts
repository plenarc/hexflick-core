import { describe, expect, it } from "vitest";
import css from "../demo/style.css?raw";
import { clampLift, DEFAULT_LIFT, fitHr } from "../src/display";
import { compute, createState, DEFAULT_CONFIG } from "../src/engine";
import { HR, HY, pos } from "../src/geometry";
import { ROWS, type RowKey } from "../src/layout";

// issue #27: every hex a flick can show must stay inside the screen.
// Key positions are derived from demo/style.css (the same way the demo's
// getBoundingClientRect() would see them), the hexes are sized by fitHr()
// and lifted by clampLift() like the demo draws them, and every state
// reachable by sliding the finger onto shown hexes is explored with the
// real compute().

function cssPx(name: string): number {
    const m = css.match(new RegExp(`${name}:\\s*([\\d.]+)px`));
    if (!m?.[1]) throw new Error(`${name} not found in demo/style.css`);
    return +m[1];
}
const KB_PAD = cssPx("--kb-pad");
const KEY_GAP = cssPx("--key-gap");
// #kb-grid rows (52px), #keyboard bottom padding (10px, safe-area 0) and
// body max-width (480px).
const ROW_H = 52;
const PAD_BOTTOM = 10;
const BODY_MAX = 480;

const SCREENS: [number, number][] = [
    [320, 640],
    [360, 800],
    [390, 844],
    [412, 915],
    [430, 932],
];

// [rowKey, grid column 0..4, grid row 0..3]
const KEYS: [RowKey, number, number][] = [
    ["a", 1, 0],
    ["ka", 2, 0],
    ["sa", 3, 0],
    ["ta", 1, 1],
    ["na", 2, 1],
    ["ha", 3, 1],
    ["ma", 1, 2],
    ["ya", 2, 2],
    ["ra", 3, 2],
    ["space", 1, 3],
    ["wa", 2, 3],
    ["pn", 3, 3],
    ["n1", 1, 0],
    ["n2", 2, 0],
    ["n3", 3, 0],
    ["n4", 1, 1],
    ["n5", 2, 1],
    ["n6", 3, 1],
    ["n7", 1, 2],
    ["n8", 2, 2],
    ["n9", 3, 2],
    ["star", 1, 3],
    ["n0", 2, 3],
    ["hash", 3, 3],
];

type Pt = { x: number; y: number };

// Five equal columns filling the keyboard's width.
function keyCenter(W: number, H: number, col: number, row: number): Pt {
    const pitch = (Math.min(W, BODY_MAX) - 2 * KB_PAD + KEY_GAP) / 5;
    return {
        x: W / 2 + (col - 2) * pitch,
        y: H - PAD_BOTTOM - (3 - row) * (ROW_H + KEY_GAP) - ROW_H / 2,
    };
}
const hrFor = (W: number) => fitHr(keyCenter(W, 0, 1, 0).x);

// Drag the finger from the key center through `pts`, 8 steps per leg.
function drive(rowKey: RowKey, kc: Pt, pts: Pt[], hr: number) {
    const cfg = { ...DEFAULT_CONFIG, hr };
    const state = createState(ROWS[rowKey], kc.x, kc.y);
    let result = compute(state, kc.x, kc.y, cfg);
    let cur = kc;
    for (const t of pts) {
        for (let s = 1; s <= 8; s++) {
            result = compute(state, cur.x + ((t.x - cur.x) * s) / 8, cur.y + ((t.y - cur.y) * s) / 8, cfg);
        }
        cur = t;
    }
    return { state, result };
}

// Worst overflow (px, > 0 = off screen) of any drawn hex over every
// reachable state of the key.
function worstOverflow(rowKey: RowKey, W: number, H: number, kc: Pt, hr: number, maxDepth = 7): number {
    const clamp = (p: Pt) => ({ x: Math.min(W, Math.max(0, p.x)), y: Math.min(H, Math.max(0, p.y)) });
    const hy = (HY * hr) / HR;
    const seen = new Set<string>();
    const queue: Pt[][] = [[]];
    let worst = -Infinity;
    while (queue.length) {
        const pts = queue.shift()!;
        const { state, result } = drive(rowKey, kc, pts, hr);
        const sig =
            result.cells.map((c) => c.key + "=" + c.lab).sort().join("|") +
            `#${state.shift}${state.shiftDir}${state.handakuOnHex}${result.selCell.key}`;
        if (seen.has(sig)) continue;
        seen.add(sig);
        const dy = clampLift(result.cells, DEFAULT_LIFT, 0, hr);
        for (const c of result.cells) {
            const y = c.y - dy;
            worst = Math.max(worst, hr - c.x, c.x + hr - W, hy - y, y + hy - H);
        }
        if (pts.length >= maxDepth) continue;
        for (const c of result.cells) {
            if (c.key === result.selCell.key) continue;
            const t = clamp(c);
            // Only step onto a hex the finger actually selects there.
            if (drive(rowKey, kc, [...pts, t], hr).result.selCell.key !== c.key) continue;
            queue.push([...pts, t]);
        }
    }
    return worst;
}

describe("flick hexes fit the screen (issue #27)", () => {
    for (const [W, H] of SCREENS) {
        it(`no hex leaves a ${W}x${H} screen`, () => {
            for (const [rowKey, col, row] of KEYS) {
                const over = worstOverflow(rowKey, W, H, keyCenter(W, H, col, row), hrFor(W));
                expect(over, `${rowKey} at ${W}px`).toBeLessThanOrEqual(1e-6);
            }
        });
    }
    it("shrinks no more than needed at 360px", () => {
        // Full-size hexes, or ones 1px larger, push あ's う > ヴ off the edge.
        const kc = keyCenter(360, 800, 1, 0);
        expect(worstOverflow("a", 360, 800, kc, HR)).toBeGreaterThan(15);
        expect(worstOverflow("a", 360, 800, kc, hrFor(360) + 0.5)).toBeGreaterThan(0);
    });
    it("keeps the full size where it already fits", () => {
        expect(hrFor(430)).toBe(HR);
        expect(hrFor(480)).toBe(HR);
    });
});

describe("Config.hr", () => {
    const hr = HR / 2;
    it("scales the cells around the key center", () => {
        const { result } = drive("a", { x: 100, y: 200 }, [], hr);
        const ul = result.cells.find((c) => c.key === "ul")!;
        const full = pos(0, 0, "ul");
        expect(ul.x).toBeCloseTo(100 + full.x / 2);
        expect(ul.y).toBeCloseTo(200 + full.y / 2);
    });
    it("scales the dead zone and the cancel distance", () => {
        const at = (x: number, y: number, size?: number) =>
            compute(createState(ROWS.a, 0, 0), x, y, { ...DEFAULT_CONFIG, hr: size });
        // 20px toward う: inside the 26px dead zone at HR, outside it at half size.
        expect(at(-17.3, 10).char).toBe("あ");
        expect(at(-17.3, 10, hr).char).toBe("う");
        // 40px past the center of う: canceled only at half size.
        const p = pos(0, 0, "dl");
        const u = { x: p.x / Math.hypot(p.x, p.y), y: p.y / Math.hypot(p.x, p.y) };
        expect(at(p.x + u.x * 40, p.y + u.y * 40).cancel).toBe(false);
        expect(at(p.x / 2 + u.x * 40, p.y / 2 + u.y * 40, hr).cancel).toBe(true);
    });
});
