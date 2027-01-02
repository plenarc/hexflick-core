import { beforeEach, describe, expect, it } from "vitest";
import type { Dir } from "../src/geometry";
import { HR, pos } from "../src/geometry";
import { ROWS, type RowKey } from "../src/layout";
import { compute, createState, DEFAULT_CONFIG, type ComputeResult, type Config } from "../src/engine";
import { formatLayout, formatStrokes, fullConfig, outcome, type StrokeCase } from "./vectors";

// Test-only helpers matching spec §5: each case is driven as "row -> a
// sequence of waypoint keys", interpolated in ~8 steps per leg like a real
// finger drag, checking the final char/cancel. A "key" is the same address
// scheme buildCells() uses internally: "c" for center, "sh:<dir>" for a
// shift hex, and a dot-separated Dir path (e.g. "ul.dl") for a base cell
// or one of its nested sub cells. Its absolute position is always
// center + the sum of OFF[dir] along that path, regardless of which
// character ends up occupying the slot at drive time.
function keyPos(key: string, hr = HR): { x: number; y: number } {
    if (key === "c") return { x: 0, y: 0 };
    const dirPath = (key.startsWith("sh:") ? key.slice(3) : key).split(".") as Dir[];
    let p = { x: 0, y: 0 };
    for (const dir of dirPath) p = pos(p.x, p.y, dir, hr);
    return p;
}

function interpolate(
    a: { x: number; y: number },
    b: { x: number; y: number },
    steps: number,
): { x: number; y: number }[] {
    const pts: { x: number; y: number }[] = [];
    for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        pts.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
    return pts;
}

// Every stroke run here is recorded and, at the end of this file, checked
// against vectors/strokes.json (the shared test vectors for other ports).
// `bun run vectors` rewrites the file.
const strokes = new Map<string, StrokeCase>();
// Strokes ending exactly as far from two cells (sa > up hex > ul.u is H
// from both shi and the up hex): Math.hypot rounds that tie differently on
// Windows and Linux, so only cancel goes into the JSON (see Expect).
const TIES = new Set(["sa:sh:u>ul.u", "sa:sh:u>ul.u hr=27"]);
let anyFailed = false;
beforeEach(({ onTestFailed }) => {
    onTestFailed(() => {
        anyFailed = true;
    });
});

function stroke(
    id: string,
    rowKey: RowKey,
    points: { x: number; y: number }[],
    cfg: Config,
    how: Pick<StrokeCase, "keys" | "steps" | "note">,
): ComputeResult {
    const state = createState(ROWS[rowKey], 0, 0);
    let result: ComputeResult | null = null;
    for (const p of points) result = compute(state, p.x, p.y, cfg);
    if (!result) throw new Error("a stroke needs at least the touch-down point");
    if (!strokes.has(id)) {
        strokes.set(id, {
            id,
            row: rowKey,
            ...how,
            config: fullConfig(cfg),
            center: [0, 0],
            points: points.map((p) => [p.x, p.y]),
            expect: TIES.has(id) ? { cancel: result.cancel } : outcome(result),
        });
    }
    return result;
}

function drive(rowKey: RowKey, keys: string[], cfg: Config = DEFAULT_CONFIG, steps = 8) {
    const hr = cfg.hr ?? HR;
    const points = [{ x: 0, y: 0 }]; // initial tap (finger down at center)
    let current = { x: 0, y: 0 };
    for (const key of keys) {
        const target = keyPos(key, hr);
        points.push(...interpolate(current, target, steps));
        current = target;
    }
    let id = rowKey + ":" + (keys.length ? keys.join(">") : "tap");
    if (hr !== HR) id += " hr=" + hr;
    if (steps !== 8) id += " steps=" + steps;
    return stroke(id, rowKey, points, cfg, { keys, steps });
}

describe("shift hex toggle (sa row)", () => {
    it("さ>し stays base until the shift hex is actually hit", () => {
        expect(drive("sa", ["ul"]).char).toBe("し");
    });
    it("さ>し>右上(HEX) resolves to じ", () => {
        expect(drive("sa", ["ul", "sh:u"]).char).toBe("じ");
    });
    it("さ>し>右上>左下(じの位置)", () => {
        expect(drive("sa", ["ul", "sh:u", "ul"]).char).toBe("じ");
    });
    it("さ>し>右上(じ)>右上もう一度 toggles back to し", () => {
        expect(drive("sa", ["ul", "sh:u", "ul", "sh:u"]).char).toBe("し");
    });
    it("さ>し>右上>右上 reaches じょ directly (no ゃ relay)", () => {
        expect(drive("sa", ["ul", "sh:u", "sh:u.ur"]).char).toBe("じょ");
    });
});

describe("visit gating (sa row)", () => {
    it("さ>上>左下(じの位置)", () => {
        expect(drive("sa", ["sh:u", "ul"]).char).toBe("じ");
    });
    it("さ>上>左上 aims at an unvisited sub cell and cancels", () => {
        const r = drive("sa", ["sh:u", "ul.u"]);
        expect(r.cancel).toBe(true);
    });
    it("さ>し>しゃ(上)", () => {
        expect(drive("sa", ["ul", "ul.u"]).char).toBe("しゃ");
    });
    it("さ>し>しゃ>しゅ(左上)", () => {
        expect(drive("sa", ["ul", "ul.u", "ul.u.ul"]).char).toBe("しゅ");
    });
    it("さ>し>しゃ>しょ(右上)", () => {
        expect(drive("sa", ["ul", "ul.u", "ul.u.ur"]).char).toBe("しょ");
    });
    it("さ>上>じ>じゃ", () => {
        expect(drive("sa", ["sh:u", "ul", "ul.u"]).char).toBe("じゃ");
    });
});

describe("mid-gesture re-shift (sa row)", () => {
    it("し>しゃ>し(通過)>右上HEX", () => {
        expect(drive("sa", ["ul", "ul.u", "ul", "sh:u"]).char).toBe("じ");
    });
    it("し>しゃ>し>右上HEX>上", () => {
        expect(drive("sa", ["ul", "ul.u", "ul", "sh:u", "sh:u.u"]).char).toBe("じゃ");
    });
});

describe("daku / handaku / small and reverting", () => {
    it("か>上>中心", () => {
        expect(drive("ka", ["sh:u", "c"]).char).toBe("が");
    });
    it("か>上>中心>上(戻し)", () => {
        expect(drive("ka", ["sh:u", "c", "sh:u"]).char).toBe("か");
    });
    it("は>下>中心", () => {
        expect(drive("ha", ["sh:d", "c"]).char).toBe("ば");
    });
    it("あ>上>中心", () => {
        expect(drive("a", ["sh:u", "c"]).char).toBe("ぁ");
    });
    it("あ>下>中心", () => {
        expect(drive("a", ["sh:d", "c"]).char).toBe("ぁ");
    });
    it("は>ひ>ひゃ>ひゅ>中心(戻り)", () => {
        expect(drive("ha", ["ul", "ul.u", "ul.u.ul", "ul", "c"]).char).toBe("は");
    });
    it("う訪問後もdシフト(小)が機能する", () => {
        expect(drive("a", ["dl", "sh:d", "c"]).char).toBe("ぁ");
    });
});

// Route 2 to a daku char: the char, then the cell straight out from the
// center past it (ku > dl = gu). It shows HINT.daku until landed on, and
// hides the char's other children once visited.
describe("route 2: char > straight out = daku char", () => {
    const chs = (row: RowKey, keys: string[]) =>
        drive(row, keys)
            .cells.filter((c) => c.kind === "sub")
            .map((c) => c.ch)
            .sort();
    it.each([
        ["ka", "dl", "ぐ"],
        ["ka", "ur", "げ"],
        ["ka", "dr", "ご"],
        ["ka", "ul", "ぎ"],
        ["sa", "dl", "ず"],
        ["sa", "ur", "ぜ"],
        ["sa", "dr", "ぞ"],
        ["sa", "ul", "じ"],
        ["ta", "dl", "づ"],
        ["ta", "ur", "で"],
        ["ta", "dr", "ど"],
        ["ta", "ul", "ぢ"],
        ["ha", "dl", "ぶ"],
        ["ha", "ur", "べ"],
        ["ha", "dr", "ぼ"],
        ["ha", "ul", "び"],
    ] as [RowKey, Dir, string][])("%s>%s>(まっすぐ外) is %s, shown as ゛ until landed on", (row, dir, want) => {
        const out = dir + "." + dir;
        const cell = drive(row, [dir]).cells.find((c) => c.key === out);
        expect(cell?.lab).toBe("゛");
        expect(cell?.ch).toBe(want);
        const r = drive(row, [dir, out]);
        expect(r.char).toBe(want);
        expect(r.selCell.lab).toBe(want);
        expect(r.cancel).toBe(false);
    });
    it.each([
        ["ka", "dl"],
        ["ka", "ur"],
        ["ka", "dr"],
        ["ka", "ul"],
        ["ha", "ur"],
    ] as [RowKey, Dir][])("%s>%s>(まっすぐ外) in one straight line still passes the char", (row, dir) => {
        const out = dir + "." + dir;
        expect(drive(row, [out]).char).toBe(drive(row, [dir, out]).char);
    });
    it("ぐ no longer sits on the down hex: か>く>下HEX is ぐ via the shift", () => {
        expect(drive("ka", ["dl"]).cells.some((c) => c.key === "dl.dr")).toBe(false);
        expect(drive("ka", ["dl", "sh:d"]).char).toBe("ぐ");
    });
    it.each([
        // route 2's gya / gyu / gyo and ja / ju / jo sit directly around
        // gi / ji (no relay)
        ["ka", ["ul", "ul.ul", "ul.ul.u"], "ぎゃ"],
        ["ka", ["ul", "ul.ul", "ul.ul.ul"], "ぎゅ"],
        ["ka", ["ul", "ul.ul", "ul.ul.ur"], "ぎょ"],
        ["sa", ["ul", "ul.ul", "ul.ul.u"], "じゃ"],
        ["sa", ["ul", "ul.ul", "ul.ul.ul"], "じゅ"],
        ["sa", ["ul", "ul.ul", "ul.ul.ur"], "じょ"],
        ["ta", ["ul", "ul.ul", "ul.ul.u"], "ぢゃ"],
        // dya keeps dyu at its u (ta is in the leftmost column)
        ["ta", ["ul", "ul.ul", "ul.ul.u", "ul.ul.u.u"], "ぢゅ"],
        ["ta", ["ul", "ul.ul", "ul.ul.u", "ul.ul.u.ur"], "ぢょ"],
        ["ta", ["ur", "ur.ur", "ur.ur.u"], "でぃ"],
        ["ta", ["dr", "dr.dr", "dr.dr.ur"], "どぅ"],
    ] as [RowKey, string[], string][])("route 2 keeps route 1's children: %s %j is %s", (row, keys, want) => {
        const r = drive(row, keys);
        expect(r.char).toBe(want);
        expect(r.cancel).toBe(false);
    });
    // pe / po sit above be / below bo: be's ur and bo's dr run off the screen.
    it.each([
        ["ur", "u", "ぺ"],
        ["dr", "d", "ぽ"],
        ["dl", "dl", "ぷ"],
    ] as [Dir, Dir, string][])("は>%s>(まっすぐ外)>%s is %s, shown as ゜ until landed on", (dir, next, want) => {
        const out = dir + "." + dir;
        const far = out + "." + next;
        expect(drive("ha", [dir]).cells.some((c) => c.key === far)).toBe(false);
        expect(drive("ha", [dir, out]).cells.find((c) => c.key === far)?.lab).toBe("゜");
        const r = drive("ha", [dir, out, far]);
        expect(r.char).toBe(want);
        expect(r.selCell.lab).toBe(want);
        expect(r.cancel).toBe(false);
    });
    it.each([
        ["ka", "ぎ", "ぎゃ", "ぎゅ", "ぎょ", "きゃ"],
        ["sa", "じ", "じゃ", "じゅ", "じょ", "しゃ"],
    ] as [RowKey, string, string, string, string, string][])("%s>左上>%s shows %s・%s・%s directly; the yo takes %s's place", (row, c, ya, yu, yo) => {
        const r = drive(row, ["ul", "ul.ul"]);
        const subs = r.cells.filter((x) => x.kind === "sub").map((x) => x.key + ":" + x.ch);
        expect(subs.sort()).toEqual(["ul.ul:" + c, "ul.ul.u:" + ya, "ul.ul.ul:" + yu, "ul.ul.ur:" + yo].sort());
        const yoCell = r.cells.find((x) => x.key === "ul.ul.ur")!;
        const kya = drive(row, ["ul"]).cells.find((x) => x.key === "ul.u")!;
        expect([Math.round(yoCell.x), Math.round(yoCell.y)]).toEqual([Math.round(kya.x), Math.round(kya.y)]);
    });
    it("ぎゃ is a plain cell: か>き>ぎ>ぎゃ keeps ぎゅ・ぎょ", () => {
        expect(chs("ka", ["ul", "ul.ul", "ul.ul.u"])).toEqual(["ぎ", "ぎゃ", "ぎゅ", "ぎょ"].sort());
    });
    it("ふ>ぶ>ぷ has no children (ぷぁ etc. are removed)", () => {
        expect(chs("ha", ["dl", "dl.dl", "dl.dl.dl"])).toEqual(["ぶ", "ぷ"].sort());
    });
    it("route 2 ぺ>べ gives べ again (ぺ is a plain cell, not the handaku hex)", () => {
        expect(drive("ha", ["ur", "ur.ur", "ur.ur.u", "ur.ur"]).char).toBe("べ");
    });
    it("route 2 べ / ぼ show nothing at their ur / dr", () => {
        expect(drive("ha", ["ur", "ur.ur"]).cells.some((c) => c.key === "ur.ur.ur")).toBe(false);
        expect(drive("ha", ["dr", "dr.dr"]).cells.some((c) => c.key === "dr.dr.dr")).toBe(false);
    });
    it("ち>ぢ hides ちゃ, ち>ちゃ hides ぢ", () => {
        expect(chs("ta", ["ul"])).toEqual(["ちゃ", "ぢ"].sort());
        expect(chs("ta", ["ul", "ul.ul"])).toEqual(["ぢ", "ぢゃ"].sort());
        expect(chs("ta", ["ul", "ul.u"])).toEqual(["ちゃ", "ちゅ", "ちょ"].sort());
    });
    it("と>ど hides とぅ, ど>と brings it back", () => {
        expect(chs("ta", ["dr"])).toEqual(["とぅ", "ど"].sort());
        expect(chs("ta", ["dr", "dr.dr"])).toEqual(["ど", "どぅ"].sort());
        expect(chs("ta", ["dr", "dr.dr", "dr"])).toEqual(["とぅ", "ど"].sort());
    });
});

// Fu has no gairaion: fa / fi / fe / fo (and the bu / pu ones) are gone.
// Fu only shows the route 2 bu at its dl.
describe("fu has no gairaion", () => {
    it("ふ shows only the route 2 ぶ (dl)", () => {
        const keys = drive("ha", ["dl"]).cells.map((c) => c.key);
        expect(keys.filter((k) => k.startsWith("dl."))).toEqual(["dl.dl"]);
    });
    it("ふ>左上 is not ふぁ (nothing sits there)", () => {
        expect(drive("ha", ["dl"]).cells.some((c) => c.key === "dl.ul")).toBe(false);
        expect(drive("ha", ["dl", "dl.ul"]).char).not.toBe("ふぁ");
    });
    it("ふ>下HEX is ぶ", () => {
        expect(drive("ha", ["dl", "sh:d"]).char).toBe("ぶ");
    });
    it.each([
        ["は>上>ぶ", ["sh:u", "dl"]],
        ["は>上>ぶ>半濁点HEX(ぷ)", ["sh:u", "dl", "dl.dl"]],
    ] as [string, string[]][])("%s shows no ぁ panels", (_name, keys) => {
        const ks = drive("ha", keys).cells.map((c) => c.key);
        expect(ks.filter((k) => k.startsWith("dl.ul"))).toEqual([]);
    });
});

// Returning to the parent cell hides the panels its child revealed;
// landing on the child again shows them again.
describe("returning to the parent hides the child's panels", () => {
    const below = (keys: string[], prefix: string) =>
        keys.filter((k) => k.startsWith(prefix + "."));
    it("た>つ>つぁ>つ で つぁ の先の づぁ が消え、つ が選ばれる", () => {
        const r = drive("ta", ["dl", "dl.ul", "dl"]);
        expect(r.char).toBe("つ");
        const keys = r.cells.map((c) => c.key);
        expect(keys).toContain("dl.ul");
        expect(below(keys, "dl.ul")).toEqual([]);
    });
    it("た>つ>つぁ>つ>つぁ で づぁ がまた出る", () => {
        const keys = drive("ta", ["dl", "dl.ul", "dl", "dl.ul"]).cells.map((c) => c.key);
        expect(below(keys, "dl.ul")).toEqual(["dl.ul.u"]);
        expect(drive("ta", ["dl", "dl.ul", "dl", "dl.ul", "dl.ul.u"]).char).toBe("づぁ");
    });
    it("た>つ>つぁ>つ>(づぁ の位置へ) is not づぁ", () => {
        expect(drive("ta", ["dl", "dl.ul", "dl", "dl.ul.u"]).char).not.toBe("づぁ");
    });
});

// Returning to the center hides the youon. A real finger moves fast, so
// the last leg is also tried as a single jump straight into the center's
// dead zone (no in-between pointer events).
describe("returning to the center hides the youon", () => {
    const YOUON_ROWS: [RowKey, string][] = [
        ["ka", "か"],
        ["sa", "さ"],
        ["ta", "た"],
        ["na", "な"],
        ["ha", "は"],
        ["ma", "ま"],
        ["ra", "ら"],
    ];
    const subs = (r: { cells: { kind: string }[] }) => r.cells.filter((c) => c.kind === "sub");
    // ki etc. also show their route 2 daku char, so count only the youon.
    const youon = (r: { cells: { kind: string; ch: string }[] }) =>
        r.cells.filter((c) => c.kind === "sub" && /[ゃゅょ]$/.test(c.ch));
    it.each(YOUON_ROWS)("%s行: 左上>中心 で拗音が消える", (row, want) => {
        const r = drive(row, ["ul", "c"]);
        expect(r.char).toBe(want);
        expect(subs(r)).toEqual([]);
    });
    it.each(YOUON_ROWS)("%s行: 左上>中心へ一気に戻っても拗音が消える", (row, want) => {
        const p = keyPos("ul");
        const toUl = [{ x: 0, y: 0 }, ...interpolate({ x: 0, y: 0 }, p, 8), p];
        const held = stroke(row + ":ul (held)", row, toUl, DEFAULT_CONFIG, { note: "ul in 8 steps, then ul once more" });
        expect(youon(held).length).toBe(1);
        const r = stroke(row + ":ul>c (jump)", row, [...toUl, { x: 0, y: 0 }], DEFAULT_CONFIG, {
            note: "ul in 8 steps, ul once more, then one jump to the center",
        });
        expect(r.char).toBe(want);
        expect(subs(r)).toEqual([]);
    });
    // ya -> center in a straight line runs exactly as far from the char as
    // from the up hex (a tie the float rounding decides), so go back via
    // the char.
    it.each(YOUON_ROWS)("%s行: 左上>ゃ(上)>左上>中心 でも拗音が消える", (row, want) => {
        const r = drive(row, ["ul", "ul.u", "ul", "c"]);
        expect(r.char).toBe(want);
        expect(subs(r)).toEqual([]);
    });
    it.each(YOUON_ROWS)("%s行: 左上>中心>左上 で ゃ がまた出る", (row) => {
        expect(youon(drive(row, ["ul", "c", "ul"])).length).toBe(1);
    });
    it("か>き>く(左下へ隣接移動) で きゃ などが消える", () => {
        const r = drive("ka", ["ul", "dl"]);
        expect(r.char).toBe("く");
        expect(r.cells.some((c) => c.key.startsWith("ul."))).toBe(false);
    });
    it("か>き>きゃ>き では きゃ と ぎ に戻り、きゅ・きょ は消える", () => {
        const keys = drive("ka", ["ul", "ul.u", "ul"]).cells.filter((c) => c.kind === "sub").map((c) => c.key);
        expect(keys.sort()).toEqual(["ul.u", "ul.ul"]);
    });
    it("さ>し>しゃ>右上HEX では しゃ の先が消え、上HEX のまわりに じゅ・じゃ・じょ が出る", () => {
        const keys = drive("sa", ["ul", "ul.u", "sh:u"]).cells.filter((c) => c.kind === "sub").map((c) => c.key);
        expect(keys.sort()).toEqual(["sh:u.u", "sh:u.ul", "sh:u.ur"]);
    });
    it("つ>つぁ>ち>つ では つぁ を踏み直すまで づぁ が出ない", () => {
        const keys = drive("ta", ["dl", "dl.ul", "ul", "dl"]).cells.map((c) => c.key);
        expect(keys).toContain("dl.ul");
        expect(keys.filter((k) => k.startsWith("dl.ul."))).toEqual([]);
    });
    it("つ>つぁ>中心>つ では つぁ を踏み直すまで づぁ が出ない", () => {
        const keys = drive("ta", ["dl", "dl.ul", "c", "dl"]).cells.map((c) => c.key);
        expect(keys.filter((k) => k.startsWith("dl.ul."))).toEqual([]);
    });
});

// A voiced char shows a handaku hex on its outer side; landing on it gives
// handaku.
describe("handaku hex", () => {
    it("は>上:ば>上:半濁点HEX is ぱ", () => {
        expect(drive("ha", ["sh:u", "sh:u.u"]).char).toBe("ぱ");
    });
    it("は>下:ば>下:半濁点HEX is ぱ", () => {
        expect(drive("ha", ["sh:d", "sh:d.d"]).char).toBe("ぱ");
    });
    it("は>へ>上HEX:べ>上:半濁点HEX is ぺ", () => {
        expect(drive("ha", ["ur", "sh:u", "sh:u.u"]).char).toBe("ぺ");
    });
    it("は>上:ば>右下:べ>右上:半濁点HEX is ぺ", () => {
        expect(drive("ha", ["sh:u", "ur", "ur.ur"]).char).toBe("ぺ");
    });
    it("は>上:ば>ぼ>右下:半濁点HEX is ぽ", () => {
        expect(drive("ha", ["sh:u", "dr", "dr.dr"]).char).toBe("ぽ");
    });
    it("は>上:ば>ぶ>左下:半濁点HEX is ぷ", () => {
        expect(drive("ha", ["sh:u", "dl", "dl.dl"]).char).toBe("ぷ");
    });
    it("ふ>下HEX:ぶ>下:半濁点HEX is ぷ", () => {
        expect(drive("ha", ["dl", "sh:d", "sh:d.d"]).char).toBe("ぷ");
    });
    it("leaving a char's handaku hex keeps handaku: は>上>べ>半濁点HEX>べ is ぺ", () => {
        expect(drive("ha", ["sh:u", "ur", "ur.ur", "ur"]).char).toBe("ぺ");
    });
    it("returning from the shift hex's handaku hex crosses the shift hex, which toggles back: は>上>半濁点HEX>中心 is ば", () => {
        expect(drive("ha", ["sh:u", "sh:u.u", "c"]).char).toBe("ば");
    });
    it("no handaku hex before shifting: は shows none, は>へ shows none (only the route 2 べ)", () => {
        expect(drive("ha", []).cells.some((c) => c.shiftType === "handaku")).toBe(false);
        expect(drive("ha", ["ur"]).cells.some((c) => c.shiftType === "handaku")).toBe(false);
    });
    it("the handaku hex shows ゜ until landed on", () => {
        const star = drive("ha", ["sh:u"]).cells.find((c) => c.key === "sh:u.u");
        expect(star?.lab).toBe("゜");
    });
    it("only the shift hex that shifted gets the outer handaku hex", () => {
        const keys = drive("ha", ["sh:u"]).cells.map((c) => c.key);
        expect(keys).toContain("sh:u.u");
        expect(keys).not.toContain("sh:d.d");
    });
    it("か/さ/た/あ/や rows have no handaku hex", () => {
        for (const row of ["ka", "sa", "ta", "a", "ya"] as const) {
            const r = drive(row, ["sh:d", "c"]);
            expect(r.cells.some((c) => c.shiftType === "handaku")).toBe(false);
        }
    });
});

// Only one handaku hex shows: outside the shift hex if it was landed on
// last, otherwise outside the char landed on last. Ones passed earlier
// in the stroke are hidden.
describe("only the current char's handaku hex shows", () => {
    const handakuKeys = (keys: string[]) =>
        drive("ha", keys)
            .cells.filter((c) => c.shiftType === "handaku")
            .map((c) => c.key);
    it.each([
        ["は>上:ば>右下:べ shows only べ's", ["sh:u", "ur"], ["ur.ur"]],
        ["は>右上:へ>上HEX:べ shows only the up hex's", ["ur", "sh:u"], ["sh:u.u"]],
        ["は>右上:へ>上HEX:べ>上:ぺ keeps only the up hex's", ["ur", "sh:u", "sh:u.u"], ["sh:u.u"]],
        ["は>上:ば>ぼ shows only ぼ's", ["sh:u", "dr"], ["dr.dr"]],
        ["は>上:ば>ぶ shows only ぶ's", ["sh:u", "dl"], ["dl.dl"]],
        ["は>ほ>下HEX:ぼ shows only the down hex's", ["dr", "sh:d"], ["sh:d.d"]],
        ["は>ふ>下HEX:ぶ shows only the down hex's", ["dl", "sh:d"], ["sh:d.d"]],
        ["は>上:ば>び shows none (び has none)", ["sh:u", "ul"], []],
        ["は>ひ>び shows no shift hex's (び's own is the ぴ cell)", ["ul", "ul.ul"], []],
        ["は>上:ば>び>ぴ shows no shift hex's either", ["sh:u", "ul", "ul.ul"], []],
        ["は>へ>べ (route 2) shows none (its ぺ is a plain cell)", ["ur", "ur.ur"], []],
        ["は>上>べ>半濁点HEX keeps only べ's", ["sh:u", "ur", "ur.ur"], ["ur.ur"]],
        ["は>上>べ>半濁点HEX>ぺ keeps only ぺ's", ["sh:u", "ur", "ur.ur", "ur"], ["ur.ur"]],
        ["は>上>ぶ>半濁点HEX>ぷ keeps only ぷ's", ["sh:u", "dl", "dl.dl", "dl"], ["dl.dl"]],
        ["は>へ>上HEX>半濁点HEX>へ moves to べ's", ["ur", "sh:u", "sh:u.u", "ur"], ["ur.ur"]],
        ["は>上>べ>中心 shows none", ["sh:u", "ur", "c"], []],
    ])("%s", (_name, keys, expected) => {
        expect(handakuKeys(keys)).toEqual(expected);
    });
    it.each([
        ["は>上:ば>右下:べ>右上:半濁点HEX", "ぺ", ["sh:u", "ur", "ur.ur"]],
        ["は>右上:へ>上HEX:べ>上:半濁点HEX", "ぺ", ["ur", "sh:u", "sh:u.u"]],
        ["は>ほ>下HEX:ぼ>下:半濁点HEX", "ぽ", ["dr", "sh:d", "sh:d.d"]],
        ["は>へ>上HEX>半濁点HEX>上HEX (toggles back)", "べ", ["ur", "sh:u", "sh:u.u", "sh:u"]],
        ["は>ほ>下HEX>半濁点HEX>ほ (crosses the down hex, which toggles back)", "ぼ", ["dr", "sh:d", "sh:d.d", "dr"]],
    ])("%s is %s", (_name, ch, keys) => {
        const r = drive("ha", keys);
        expect(r.char).toBe(ch);
        expect(r.cancel).toBe(false);
    });
});

// Hi (owner's figure hi-route-v3): route 2 is hi > ul = bi (shown as ゛),
// with hya at hi's u. bi shows bya (u) and pi (ul, shown as ゜); pi shows
// pya (u). Each ya relays yu (ul) / yo (ur). Landing on a child hides its
// siblings. Route 1 (ba > bi) has the same tree under bi.
describe("hi > bi > bya / pi", () => {
    const chs = (keys: string[]) =>
        drive("ha", keys)
            .cells.filter((c) => c.kind === "sub")
            .map((c) => c.ch)
            .sort();
    it.each([
        ["ひ ルート2① ひ", ["ul"], ["ひゃ", "び"]],
        ["ひ ルート2② ひ>ひゃ", ["ul", "ul.u"], ["ひゃ", "ひゅ", "ひょ"]],
        ["ひ ルート2③ ひ>び", ["ul", "ul.ul"], ["び", "びゃ", "ぴ"]],
        ["ひ ルート2④ び>びゃ", ["ul", "ul.ul", "ul.ul.u"], ["び", "びゃ", "びゅ", "びょ"]],
        // route 2's pi shows pya / pyu / pyo directly (no relay)
        ["ひ ルート2⑤ び>ぴ", ["ul", "ul.ul", "ul.ul.ul"], ["び", "ぴ", "ぴゃ", "ぴゅ", "ぴょ"]],
        ["ひ ルート2⑥ ぴ>ぴゃ", ["ul", "ul.ul", "ul.ul.ul", "ul.ul.ul.u"], ["び", "ぴ", "ぴゃ", "ぴゅ", "ぴょ"]],
        // route 1's び is a base cell, so only its sub cells are listed
        ["ひ ルート1② ば>び", ["sh:u", "ul"], ["びゃ", "ぴ"]],
        ["ひ ルート1③ び>びゃ", ["sh:u", "ul", "ul.u"], ["びゃ", "びゅ", "びょ"]],
        // route 1's pi shows pya / pyu / pyo directly too
        ["ひ ルート1④ び>ぴ", ["sh:u", "ul", "ul.ul"], ["ぴ", "ぴゃ", "ぴゅ", "ぴょ"]],
        ["ひ ルート1⑤ ぴ>ぴゃ", ["sh:u", "ul", "ul.ul", "ul.ul.u"], ["ぴ", "ぴゃ", "ぴゅ", "ぴょ"]],
        ["び>ひ brings ひゃ back", ["ul", "ul.ul", "ul"], ["ひゃ", "び"]],
        ["びゃ>び brings ぴ back", ["ul", "ul.ul", "ul.ul.u", "ul.ul"], ["び", "びゃ", "ぴ"]],
        ["ぴ>び brings びゃ back", ["ul", "ul.ul", "ul.ul.ul", "ul.ul"], ["び", "びゃ", "ぴ"]],
    ] as [string, string[], string[]][])("%s shows %j", (_name, keys, want) => {
        expect(chs(keys)).toEqual([...want].sort());
    });
    it.each([
        ["は>ひ>ひゃ", "ひゃ", ["ul", "ul.u"]],
        ["は>ひ>ひゃ>ひゅ(左上)", "ひゅ", ["ul", "ul.u", "ul.u.ul"]],
        ["は>ひ>ひゃ>ひょ(右上)", "ひょ", ["ul", "ul.u", "ul.u.ur"]],
        ["は>ひ>び", "び", ["ul", "ul.ul"]],
        ["は>ひ>び>びゃ(上)", "びゃ", ["ul", "ul.ul", "ul.ul.u"]],
        ["は>ひ>び>びゃ>びゅ(左上)", "びゅ", ["ul", "ul.ul", "ul.ul.u", "ul.ul.u.ul"]],
        ["は>ひ>び>びゃ>びょ(右上)", "びょ", ["ul", "ul.ul", "ul.ul.u", "ul.ul.u.ur"]],
        ["は>ひ>び>ぴ(左上)", "ぴ", ["ul", "ul.ul", "ul.ul.ul"]],
        ["は>ひ>び>ぴ>ぴゃ(上)", "ぴゃ", ["ul", "ul.ul", "ul.ul.ul", "ul.ul.ul.u"]],
        ["は>ひ>び>ぴ>ぴゅ(左上)", "ぴゅ", ["ul", "ul.ul", "ul.ul.ul", "ul.ul.ul.ul"]],
        ["は>ひ>び>ぴ>ぴょ(右上)", "ぴょ", ["ul", "ul.ul", "ul.ul.ul", "ul.ul.ul.ur"]],
        ["は>上HEX:ば>び", "び", ["sh:u", "ul"]],
        ["は>上HEX:ば>び>びゃ", "びゃ", ["sh:u", "ul", "ul.u"]],
        ["は>上HEX:ば>び>びゃ>びゅ", "びゅ", ["sh:u", "ul", "ul.u", "ul.u.ul"]],
        ["は>上HEX:ば>び>びゃ>びょ", "びょ", ["sh:u", "ul", "ul.u", "ul.u.ur"]],
        ["は>上HEX:ば>び>ぴ", "ぴ", ["sh:u", "ul", "ul.ul"]],
        ["は>上HEX:ば>び>ぴ>ぴゃ", "ぴゃ", ["sh:u", "ul", "ul.ul", "ul.ul.u"]],
        ["は>上HEX:ば>び>ぴ>ぴゅ", "ぴゅ", ["sh:u", "ul", "ul.ul", "ul.ul.ul"]],
        ["は>上HEX:ば>び>ぴ>ぴょ", "ぴょ", ["sh:u", "ul", "ul.ul", "ul.ul.ur"]],
        ["は>下HEX:ば>び>びゃ", "びゃ", ["sh:d", "ul", "ul.u"]],
    ] as [string, string, string[]][])("%s is %s", (_name, ch, keys) => {
        const r = drive("ha", keys);
        expect(r.char).toBe(ch);
        expect(r.cancel).toBe(false);
    });
    it("び shows ゛ until landed on, ぴ shows ゜ until landed on", () => {
        expect(drive("ha", ["ul"]).cells.find((c) => c.key === "ul.ul")?.lab).toBe("゛");
        expect(drive("ha", ["ul", "ul.ul"]).cells.find((c) => c.key === "ul.ul.ul")?.lab).toBe("゜");
        expect(drive("ha", ["sh:u", "ul"]).cells.find((c) => c.key === "ul.ul")?.lab).toBe("゜");
        expect(drive("ha", ["ul", "ul.ul", "ul.ul.ul"]).selCell.lab).toBe("ぴ");
    });
    it("ひ no longer has び at its ur (the up hex stays the shift hex)", () => {
        expect(drive("ha", ["ul"]).cells.some((c) => c.key === "ul.ur")).toBe(false);
        expect(drive("ha", ["ul", "sh:u"]).char).toBe("び");
    });
    it("ひ>(び を通らず びゃ の位置へ) does not give びゃ", () => {
        expect(drive("ha", ["ul", "ul.ul.u"]).char).not.toBe("びゃ");
    });
});

// Char > up hex (shi > up hex = ji): the youon shows around the up hex
// instead of around the char (ju / ja / jo at its ul / u / ur directly,
// with no relay, like pi), and the char's own panels
// (sha) go away. hi > up hex = bi shows pi above the hex (in place of pa's
// handaku hex) and bya at its ur. From the center (route 1) nothing
// changes.
describe("char > up hex: youon around the hex", () => {
    const subs = (row: RowKey, keys: string[]) =>
        drive(row, keys)
            .cells.filter((c) => c.kind === "sub")
            .map((c) => c.key + ":" + c.ch)
            .sort();
    it.each([
        ["sa", "じ", "じゃ", "じゅ", "じょ"],
        ["ka", "ぎ", "ぎゃ", "ぎゅ", "ぎょ"],
        ["ta", "ぢ", "ぢゃ", "ぢゅ", "ぢょ"],
    ] as [RowKey, string, string, string, string][])("%s: 左上>上HEX = %s、上に %s、左上に %s、右上に %s", (row, c, ya, yu, yo) => {
        expect(drive(row, ["ul", "sh:u"]).char).toBe(c);
        expect(subs(row, ["ul", "sh:u"])).toEqual(["sh:u.u:" + ya, "sh:u.ul:" + yu, "sh:u.ur:" + yo].sort());
        expect(drive(row, ["ul", "sh:u", "sh:u.u"]).char).toBe(ya);
        expect(drive(row, ["ul", "sh:u", "sh:u.ul"]).char).toBe(yu);
        expect(drive(row, ["ul", "sh:u", "sh:u.ur"]).char).toBe(yo);
        // ya is a plain cell now: landing on it keeps its siblings and shows nothing past it.
        expect(subs(row, ["ul", "sh:u", "sh:u.u"])).toEqual(subs(row, ["ul", "sh:u"]));
        for (const k of ["sh:u.ul", "sh:u.u", "sh:u.ur"]) expect(drive(row, ["ul", "sh:u", k]).cancel).toBe(false);
    });
    it("ひ トグル② は>ひ>上HEX = び: 上に ぴ (゜)、右上に びゃ。ひゃ と ぱ の半濁点HEX は出ない", () => {
        const r = drive("ha", ["ul", "sh:u"]);
        expect(r.char).toBe("び");
        expect(subs("ha", ["ul", "sh:u"])).toEqual(["sh:u.u:ぴ", "sh:u.ur:びゃ"]);
        expect(r.cells.find((c) => c.key === "sh:u.u")?.lab).toBe("゜");
        expect(r.cells.some((c) => c.shiftType === "handaku")).toBe(false);
    });
    it.each([
        ["ぴ", ["sh:u.u"]],
        ["ぴゃ", ["sh:u.u", "sh:u.u.u"]],
        ["ぴゅ", ["sh:u.u", "sh:u.u.ul"]],
        ["ぴょ", ["sh:u.u", "sh:u.u.ur"]],
        ["びゃ", ["sh:u.ur"]],
        ["びゅ", ["sh:u.ur", "sh:u.ur.ul"]],
        ["びょ", ["sh:u.ur", "sh:u.ur.ur"]],
    ] as [string, string[]][])("は>ひ>上HEX(び)>… is %s", (want, keys) => {
        const r = drive("ha", ["ul", "sh:u", ...keys]);
        expect(r.char).toBe(want);
        expect(r.cancel).toBe(false);
    });
    it("ぴ shows ぴゃ ぴゅ ぴょ directly and hides びゃ; びゃ shows びゅ びょ and hides ぴ", () => {
        expect(subs("ha", ["ul", "sh:u", "sh:u.u"])).toEqual(
            ["sh:u.u:ぴ", "sh:u.u.u:ぴゃ", "sh:u.u.ul:ぴゅ", "sh:u.u.ur:ぴょ"].sort(),
        );
        expect(subs("ha", ["ul", "sh:u", "sh:u.ur"])).toEqual(
            ["sh:u.ur:びゃ", "sh:u.ur.ul:びゅ", "sh:u.ur.ur:びょ"].sort(),
        );
    });
    it("toggling back (し>上HEX>じ>上HEX) brings し's own youon back", () => {
        const r = drive("sa", ["ul", "sh:u", "ul", "sh:u"]);
        expect(r.char).toBe("し");
        expect(subs("sa", ["ul", "sh:u", "ul", "sh:u"])).toEqual(["ul.u:しゃ", "ul.ul:じ"].sort());
    });
    it("from the center (route 1) nothing changes: は>上HEX shows ぱ's handaku hex, は>上>び>上 = びゃ", () => {
        expect(drive("ha", ["sh:u"]).cells.some((c) => c.key === "sh:u.u" && c.shiftType === "handaku")).toBe(true);
        expect(drive("ha", ["sh:u", "ul", "ul.u"]).char).toBe("びゃ");
        expect(drive("sa", ["sh:u", "ul", "ul.u"]).char).toBe("じゃ");
    });
    it("the down hex keeps the char's own youon: さ>し>下HEX>上 = じゃ", () => {
        expect(drive("sa", ["ul", "sh:d", "ul.u"]).char).toBe("じゃ");
    });
});

// The same youon shape on every row: ya relays yu (ul) / yo (ur).
describe("youon: ya relays yu / yo", () => {
    it.each([
        ["na", "にゃ", "にゅ", "にょ"],
        ["ma", "みゃ", "みゅ", "みょ"],
        ["ra", "りゃ", "りゅ", "りょ"],
        ["ka", "きゃ", "きゅ", "きょ"],
        ["ta", "ちゃ", "ちゅ", "ちょ"],
    ] as [RowKey, string, string, string][])("%s: ゃ=%s ゅ=%s ょ=%s", (row, ya, yu, yo) => {
        expect(drive(row, ["ul", "ul.u"]).char).toBe(ya);
        expect(drive(row, ["ul", "ul.u", "ul.u.ul"]).char).toBe(yu);
        expect(drive(row, ["ul", "ul.u", "ul.u.ur"]).char).toBe(yo);
        expect(drive(row, ["ul"]).cells.some((c) => c.key === "ul.u.ul")).toBe(false);
    });
    it("the handaku layer's ぴ uses the same shape: ぴ>ぴゃ>ぴゅ / ぴょ", () => {
        const layer = ROWS.ha.handaku!;
        expect(layer.ul).toEqual({ c: "ぴ", sub: { u: { c: "ぴゃ", solo: true, sub: { ul: "ぴゅ", ur: "ぴょ" } } } });
    });
    it("route 1 ぢゃ uses the common shape (ぢゅ at ul)", () => {
        expect(drive("ta", ["sh:u", "ul", "ul.u", "ul.u.ul"]).char).toBe("ぢゅ");
        expect(drive("ta", ["sh:u", "ul", "ul.u", "ul.u.ur"]).char).toBe("ぢょ");
    });
});

// The shift hexes re-shift the last base char visited, whether or not it
// has a sub map (ki has youon, ke has none).
describe("child char > shift hex re-shifts that child", () => {
    it.each([
        ["ka", ["ul", "sh:u"], "ぎ"],
        ["ka", ["ur", "sh:u"], "げ"],
        ["ka", ["dr", "sh:d"], "ご"],
        ["sa", ["ur", "sh:u"], "ぜ"],
        ["sa", ["dr", "sh:d"], "ぞ"],
        ["ta", ["ur", "sh:u"], "で"],
        ["ta", ["dr", "sh:d"], "ど"],
        ["ha", ["ur", "sh:u"], "べ"],
        ["ha", ["dr", "sh:d"], "ぼ"],
        ["a", ["ur", "sh:u"], "ぇ"],
        ["a", ["dr", "sh:d"], "ぉ"],
        ["ya", ["dl", "sh:d"], "ゅ"],
        ["ya", ["dr", "sh:d"], "ょ"],
    ] as [RowKey, string[], string][])("%s > %j is %s", (row, keys, want) => {
        expect(drive(row, keys).char).toBe(want);
    });
});

describe("gairaion / nesting", () => {
    it("う>左下", () => {
        expect(drive("a", ["dl", "dl.dl"]).char).toBe("ヴ");
    });
    it("う に乗ると周りには ヴ だけが出る", () => {
        const keys = drive("a", ["dl"]).cells.map((c) => c.key);
        expect(keys.filter((k) => k.startsWith("dl."))).toEqual(["dl.dl"]);
    });
    it("ヴ の周りには何も出ない", () => {
        const keys = drive("a", ["dl", "dl.dl"]).cells.map((c) => c.key);
        expect(keys.filter((k) => k.startsWith("dl.dl."))).toEqual([]);
    });
    it("た>つ>左下 = づ(乗るまで濁点ヒント)", () => {
        expect(drive("ta", ["dl"]).cells.find((c) => c.key === "dl.dl")?.lab).toBe("゛");
        expect(drive("ta", ["dl", "dl.dl"]).char).toBe("づ");
    });
    it("た>つ>左上 = つぁ", () => {
        expect(drive("ta", ["dl", "dl.ul"]).char).toBe("つぁ");
    });
    it("た>つ>つぁ>上 = づぁ", () => {
        expect(drive("ta", ["dl", "dl.ul", "dl.ul.u"]).char).toBe("づぁ");
    });
    it("た>つ: づぁ は つぁ に乗るまで出ない", () => {
        expect(drive("ta", ["dl"]).cells.some((c) => c.key === "dl.ul.u")).toBe(false);
    });
    it("た>つ>つぁ: づ・っ は消えない", () => {
        const keys = drive("ta", ["dl", "dl.ul"]).cells.map((c) => c.key);
        expect(keys).toEqual(expect.arrayContaining(["dl.dl", "dl.d", "dl.ul.u"]));
    });
    it("た>つ>下 = っ(今までどおり)", () => {
        expect(drive("ta", ["dl", "dl.d"]).char).toBe("っ");
    });
    it("た>濁>づ には子が出ない(ヅァ は無くした)", () => {
        const keys = drive("ta", ["sh:u", "dl"]).cells.map((c) => c.key);
        expect(keys.filter((k) => k.startsWith("dl."))).toEqual([]);
    });
    it("て>上", () => {
        expect(drive("ta", ["ur", "ur.u"]).char).toBe("てぃ");
    });
    it("と>右上", () => {
        expect(drive("ta", ["dr", "dr.ur"]).char).toBe("とぅ");
    });
});

describe("ya brackets / wa / punctuation / space", () => {
    it("や>(>左下", () => {
        expect(drive("ya", ["ul", "ul.dl"]).char).toBe("「");
    });
    it("や>(>左上", () => {
        expect(drive("ya", ["ul", "ul.ul"]).char).toBe("<");
    });
    it("や>(>上", () => {
        expect(drive("ya", ["ul", "ul.u"]).char).toBe("『");
    });
    it("や>)>右下", () => {
        expect(drive("ya", ["ur", "ur.dr"]).char).toBe("」");
    });
    it("や>)>右上", () => {
        expect(drive("ya", ["ur", "ur.ur"]).char).toBe(">");
    });
    it("や>)>上", () => {
        expect(drive("ya", ["ur", "ur.u"]).char).toBe("』");
    });
    it("わ>左上", () => {
        expect(drive("wa", ["ul"]).char).toBe("を");
    });
    it("わ>上", () => {
        expect(drive("wa", ["u"]).char).toBe("ん");
    });
    it("わ>右上", () => {
        expect(drive("wa", ["ur"]).char).toBe("－");
    });
    it("わ>右上>上", () => {
        expect(drive("wa", ["ur", "ur.u"]).char).toBe("-");
    });
    it("空白(タップ)", () => {
        const r = drive("space", []);
        expect(r.char).toBe("　");
        expect(r.selCell.lab).toBe("␣");
    });
    it("空白>上", () => {
        const r = drive("space", ["u"]);
        expect(r.char).toBe(" ");
        expect(r.selCell.lab).toBe("␣");
    });
    it("空白>右上", () => {
        expect(drive("space", ["ur"]).char).toBe("・");
    });
    it("空白>右上>上", () => {
        expect(drive("space", ["ur", "ur.u"]).char).toBe("･");
    });
    it("空白>左上", () => {
        expect(drive("space", ["ul"]).char).toBe("゛");
    });
    it("空白>左上>上", () => {
        expect(drive("space", ["ul", "ul.u"]).char).toBe("゜");
    });
    it("？(pnの上)", () => {
        expect(drive("pn", ["u"]).char).toBe("？");
    });
    it("？>上", () => {
        expect(drive("pn", ["u", "u.u"]).char).toBe("?");
    });
    it("！(pnの右上)", () => {
        expect(drive("pn", ["ur"]).char).toBe("！");
    });
    it("！>上", () => {
        expect(drive("pn", ["ur", "ur.u"]).char).toBe("!");
    });
    it("。(pnの左上)", () => {
        expect(drive("pn", ["ul"]).char).toBe("。");
    });
    it("タップのみ resolves to each row's center char", () => {
        for (const key of Object.keys(ROWS) as RowKey[]) {
            expect(drive(key, []).char).toBe(ROWS[key].base.c);
        }
    });
});

describe("number keypad", () => {
    it.each(["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"])("%s is tap only", (d) => {
        const r = drive(("n" + d) as RowKey, []);
        expect(r.char).toBe(d);
        expect(r.cells.map((c) => c.key)).toEqual(["c"]);
    });
    it.each([
        ["star", [], "*"],
        ["star", ["ul"], "+"],
        ["star", ["u"], "-"],
        ["star", ["ur"], "/"],
    ] as [RowKey, string[], string][])("%s %j is %s", (row, keys, want) => {
        const r = drive(row, keys);
        expect(r.char).toBe(want);
        expect(r.cancel).toBe(false);
        expect(r.cells.map((c) => c.key).sort()).toEqual(["c", "u", "ul", "ur"]);
    });
    it.each([
        [[], "#"],
        [["ul"], "'"],
        [["ul", "ul.u"], '"'],
        [["u"], "."],
        [["u", "u.u"], ","],
        [["ur"], ":"],
        [["ur", "ur.u"], ";"],
        [["ul", "c"], "#"],
        // To a sub cell without passing its own char.
        [["ul", "ul.u", "u.u"], ","],
        [["ul", "ul.u", "u.u", "ur.u"], ";"],
    ] as [string[], string][])("hash %j is %s, with every cell shown", (keys, want) => {
        const r = drive("hash", keys);
        expect(r.char).toBe(want);
        expect(r.cancel).toBe(false);
        expect(r.cells.map((c) => c.ch).sort()).toEqual([..."#'\".,:;"].sort());
    });
    it("sliding far off a digit cancels", () => {
        expect(drive("n5", ["u"]).cancel).toBe(true);
    });
});

// display.ts fitHr() shrinks the hexes on a narrow screen; th and cancel
// shrink with them, so the same finger path scaled down gives the same char.
describe("smaller hexes (cfg.hr) scale the whole gesture", () => {
    const small: Config = { ...DEFAULT_CONFIG, hr: 27 };
    it.each([
        ["sa", ["ul", "sh:u"], "じ", false],
        ["sa", ["sh:u", "ul.u"], undefined, true],
        ["ka", ["sh:u", "c"], "が", false],
        ["ha", ["ul", "ul.ul", "ul.ul.ul"], "ぴ", false],
        ["ha", ["sh:u", "ur", "ur.ur"], "ぺ", false],
        ["ta", ["dl", "dl.ul", "dl.ul.u"], "づぁ", false],
    ] as [RowKey, string[], string | undefined, boolean][])("%s %j at hr 27", (row, keys, want, cancel) => {
        const r = drive(row, keys, small);
        if (want) expect(r.char).toBe(want);
        expect(r.cancel).toBe(cancel);
        expect(drive(row, keys).cancel).toBe(cancel);
    });
});

describe("static checks", () => {
    it("wa / pn / space / star / n0 / hash have no d / dl / dr on the base layer (bottom-row keys)", () => {
        for (const key of ["wa", "pn", "space", "star", "n0", "hash"] as const) {
            const base = ROWS[key].base;
            expect(base.d).toBeUndefined();
            expect(base.dl).toBeUndefined();
            expect(base.dr).toBeUndefined();
        }
    });

    it("compute() never throws and always yields cells for every row/shift layer", () => {
        for (const key of Object.keys(ROWS) as RowKey[]) {
            const row = ROWS[key];
            for (const layerName of ["base", "daku", "handaku", "small"] as const) {
                if (layerName !== "base" && !row[layerName]) continue;
                const state = createState(row, 0, 0);
                state.shift = layerName === "base" ? null : layerName;
                expect(() => compute(state, 0, 0)).not.toThrow();
                const result = compute(state, 5, 5);
                expect(result.cells.length).toBeGreaterThan(0);
            }
        }
    });
});

describe("vectors/*.json", () => {
    it("holds exactly the strokes driven above, with the same results", async () => {
        // A failed test stops before its later strokes, so `bun run vectors`
        // would write a file missing them.
        expect(anyFailed, "fix the failing tests first").toBe(false);
        await expect(formatStrokes([...strokes.values()])).toMatchFileSnapshot("../vectors/strokes.json");
    });
    it("layout.json holds the layout src/ runs on", async () => {
        await expect(formatLayout()).toMatchFileSnapshot("../vectors/layout.json");
    });
});
