import { describe, expect, it } from "vitest";
import type { Dir } from "../src/geometry";
import { pos } from "../src/geometry";
import { ROWS, type RowKey } from "../src/layout";
import { compute, createState, DEFAULT_CONFIG, type Config } from "../src/engine";

// Test-only helpers matching spec §5: each case is driven as "row -> a
// sequence of waypoint keys", interpolated in ~8 steps per leg like a real
// finger drag, checking the final char/cancel. A "key" is the same address
// scheme buildCells() uses internally: "c" for center, "sh:<dir>" for a
// shift hex, and a dot-separated Dir path (e.g. "ul.dl") for a base cell
// or one of its nested sub cells. Its absolute position is always
// center + the sum of OFF[dir] along that path, regardless of which
// character ends up occupying the slot at drive time.
function keyPos(key: string): { x: number; y: number } {
    if (key === "c") return { x: 0, y: 0 };
    const dirPath = (key.startsWith("sh:") ? key.slice(3) : key).split(".") as Dir[];
    let p = { x: 0, y: 0 };
    for (const dir of dirPath) p = pos(p.x, p.y, dir);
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

function drive(rowKey: RowKey, keys: string[], cfg: Config = DEFAULT_CONFIG, steps = 8) {
    const state = createState(ROWS[rowKey], 0, 0);
    let result = compute(state, 0, 0, cfg); // initial tap (finger down at center)
    let current = { x: 0, y: 0 };
    for (const key of keys) {
        const target = keyPos(key);
        for (const p of interpolate(current, target, steps)) {
            result = compute(state, p.x, p.y, cfg);
        }
        current = target;
    }
    return result;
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
    it("さ>し>右上>左上 reaches じょ", () => {
        expect(drive("sa", ["ul", "sh:u", "ul.u"]).char).toBe("じょ");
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
    it("さ>し>しゃ(左下)", () => {
        expect(drive("sa", ["ul", "ul.dl"]).char).toBe("しゃ");
    });
    it("さ>し>しゅ(左上)", () => {
        expect(drive("sa", ["ul", "ul.ul"]).char).toBe("しゅ");
    });
    it("さ>し>しょ(上)", () => {
        expect(drive("sa", ["ul", "ul.u"]).char).toBe("しょ");
    });
    it("さ>上>じ>じゃ", () => {
        expect(drive("sa", ["sh:u", "ul", "ul.dl"]).char).toBe("じゃ");
    });
});

describe("mid-gesture re-shift (sa row)", () => {
    it("し>しゃ>し(通過)>右上HEX", () => {
        expect(drive("sa", ["ul", "ul.dl", "ul", "sh:u"]).char).toBe("じ");
    });
    it("し>しゃ>し>右上HEX>左下", () => {
        expect(drive("sa", ["ul", "ul.dl", "ul", "sh:u", "ul.dl"]).char).toBe("じゃ");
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
    it("は>ふ>ふぁ>ふぇ>中心(戻り)", () => {
        expect(drive("ha", ["dl", "dl.ul", "dl.ul.ul", "c"]).char).toBe("は");
    });
    it("か>く>ぐ(=下HEX位置と同座標。誤ってが[濁点トグル]にならない)", () => {
        expect(drive("ka", ["dl", "dl.dr"]).char).toBe("ぐ");
    });
    it("さ>す>ず(=下HEX位置と同座標。誤ってざ[濁点トグル]にならない)", () => {
        expect(drive("sa", ["dl", "dl.dr"]).char).toBe("ず");
    });
    it("う訪問後もdシフト(小)が機能する", () => {
        expect(drive("a", ["dl", "sh:d", "c"]).char).toBe("ぁ");
    });
    it("か>く: dr未選択の間は濁点ヒント(゛)のまま、ぐを先出ししない", () => {
        const r = drive("ka", ["dl"]);
        const sub = r.cells.find((c) => c.key === "dl.dr");
        expect(sub?.lab).toBe("゛");
        expect(sub?.ch).toBe("ぐ");
    });
    it("か>く>ぐ: 選択した瞬間はシフトHEXと同じく表示もぐになる", () => {
        expect(drive("ka", ["dl", "dl.dr"]).selCell.lab).toBe("ぐ");
    });
    it("さ>す: dr未選択の間は濁点ヒント(゛)のまま、ずを先出ししない", () => {
        const r = drive("sa", ["dl"]);
        const sub = r.cells.find((c) => c.key === "dl.dr");
        expect(sub?.lab).toBe("゛");
        expect(sub?.ch).toBe("ず");
    });
    it("さ>す>ず: 選択した瞬間はシフトHEXと同じく表示もずになる", () => {
        expect(drive("sa", ["dl", "dl.dr"]).selCell.lab).toBe("ず");
    });
});

// Fu shows only fa at its ul; fi/fe/fo appear around fa (u / ul / dl)
// once fa is visited.
describe("fu > fa > fi / fe / fo", () => {
    it("ふ: only ふぁ appears, nothing at ふ's dl, no fi/fe/fo yet", () => {
        const keys = drive("ha", ["dl"]).cells.map((c) => c.key);
        expect(keys).toContain("dl.ul");
        expect(keys).not.toContain("dl.dl");
        expect(keys.filter((k) => k.startsWith("dl.ul."))).toEqual([]);
    });
    it("ふ>ふぁ", () => {
        expect(drive("ha", ["dl", "dl.ul"]).char).toBe("ふぁ");
    });
    it.each([
        ["dl.ul.u", "ふぃ"],
        ["dl.ul.ul", "ふぇ"],
        ["dl.ul.dl", "ふぉ"],
    ])("ふ>ふぁ>%s is %s", (key, want) => {
        expect(drive("ha", ["dl", "dl.ul", key]).char).toBe(want);
    });
    it.each([
        ["dl.ul.ul", "ふぇ"],
        ["dl.ul.dl", "ふぉ"],
    ])("ふ>%s in a straight line still passes ふぁ and gives %s", (key, want) => {
        expect(drive("ha", ["dl", key]).char).toBe(want);
    });
    it("ふぃ only appears after ふぁ: ふ>(straight to ふぃ's spot) is not ふぃ", () => {
        expect(drive("ha", ["dl", "dl.ul.u"]).char).not.toBe("ふぃ");
    });
    it("ふ>下HEX is ぶ (fo no longer sits on the down hex)", () => {
        expect(drive("ha", ["dl", "sh:d"]).char).toBe("ぶ");
    });
    it.each([
        ["dl.ul", "ぶぁ"],
        ["dl.ul.u", "ぶぃ"],
        ["dl.ul.ul", "ぶぇ"],
        ["dl.ul.dl", "ぶぉ"],
    ])("は>上>ぶ>%s is %s", (key, want) => {
        const keys = key === "dl.ul" ? ["sh:u", "dl", key] : ["sh:u", "dl", "dl.ul", key];
        expect(drive("ha", keys).char).toBe(want);
    });
});

// Returning to the parent cell hides the panels its child revealed;
// landing on the child again shows them again.
describe("returning to the parent hides the child's panels", () => {
    const below = (keys: string[], prefix: string) =>
        keys.filter((k) => k.startsWith(prefix + "."));
    it.each([
        ["は>ふ>ふぁ>ふ", "ふ", []],
        ["は>上>ぶ>ぶぁ>ぶ", "ぶ", ["sh:u"]],
        ["は>上>ぶ>半濁点HEX>ぷぁ>ぷ", "ぷ", ["sh:u", "dl", "dl.dl"]],
    ] as [string, string, string[]][])("%s で ぁ の先のパネルが消え、%s が選ばれる", (_name, want, pre) => {
        const r = drive("ha", [...pre, "dl", "dl.ul", "dl"]);
        expect(r.char).toBe(want);
        const keys = r.cells.map((c) => c.key);
        expect(keys).toContain("dl.ul");
        expect(below(keys, "dl.ul")).toEqual([]);
    });
    it("ふ>ふぁ>ふ>ふぁ で ふぃ などがまた出る", () => {
        const keys = drive("ha", ["dl", "dl.ul", "dl", "dl.ul"]).cells.map((c) => c.key);
        expect(below(keys, "dl.ul").sort()).toEqual(["dl.ul.dl", "dl.ul.u", "dl.ul.ul"]);
    });
    it.each([
        ["dl.ul.u", "ふぃ"],
        ["dl.ul.ul", "ふぇ"],
        ["dl.ul.dl", "ふぉ"],
    ])("ふ>ふぁ>ふ>ふぁ>%s is %s", (key, want) => {
        expect(drive("ha", ["dl", "dl.ul", "dl", "dl.ul", key]).char).toBe(want);
    });
    it("ふ>ふぁ>ふ>(ふぃ の位置へ) is not ふぃ", () => {
        expect(drive("ha", ["dl", "dl.ul", "dl", "dl.ul.u"]).char).not.toBe("ふぃ");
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
    // ha also shows bi at hi's ur, so count only the youon.
    const youon = (r: { cells: { kind: string; ch: string }[] }) =>
        r.cells.filter((c) => c.kind === "sub" && /[ゃゅょ]$/.test(c.ch));
    it.each(YOUON_ROWS)("%s行: 左上>中心 で拗音が消える", (row, want) => {
        const r = drive(row, ["ul", "c"]);
        expect(r.char).toBe(want);
        expect(subs(r)).toEqual([]);
    });
    it.each(YOUON_ROWS)("%s行: 左上>中心へ一気に戻っても拗音が消える", (row, want) => {
        const state = createState(ROWS[row], 0, 0);
        compute(state, 0, 0);
        const p = keyPos("ul");
        for (const q of interpolate({ x: 0, y: 0 }, p, 8)) compute(state, q.x, q.y);
        expect(youon(compute(state, p.x, p.y)).length).toBe(3);
        const r = compute(state, 0, 0);
        expect(r.char).toBe(want);
        expect(subs(r)).toEqual([]);
    });
    it.each(YOUON_ROWS)("%s行: 左上>拗音(左下)>中心 でも拗音が消える", (row, want) => {
        const r = drive(row, ["ul", "ul.dl", "c"]);
        expect(r.char).toBe(want);
        expect(subs(r)).toEqual([]);
    });
    it.each(YOUON_ROWS)("%s行: 左上>中心>左上 で拗音がまた出る", (row) => {
        expect(youon(drive(row, ["ul", "c", "ul"])).length).toBe(3);
    });
    it("か>き>く(左下へ隣接移動) で きゃ などが消える", () => {
        const r = drive("ka", ["ul", "dl"]);
        expect(r.char).toBe("く");
        expect(r.cells.some((c) => c.key.startsWith("ul."))).toBe(false);
    });
    it("か>き>きゃ>き では きゃ などが出たまま(き の子なので)", () => {
        expect(subs(drive("ka", ["ul", "ul.dl", "ul"])).length).toBe(3);
    });
    it("さ>し>右上HEX>左上 は今までどおり じょ (シフトHEXでは消さない)", () => {
        expect(drive("sa", ["ul", "sh:u", "ul.u"]).char).toBe("じょ");
    });
    it("ふ>ふぁ>ひ>ふ では ふぁ を踏み直すまで ふぃ などが出ない", () => {
        const keys = drive("ha", ["dl", "dl.ul", "ul", "dl"]).cells.map((c) => c.key);
        expect(keys).toContain("dl.ul");
        expect(keys.filter((k) => k.startsWith("dl.ul."))).toEqual([]);
    });
    it("ふ>ふぁ>中心>ふ では ふぁ を踏み直すまで ふぃ などが出ない", () => {
        const keys = drive("ha", ["dl", "dl.ul", "c", "dl"]).cells.map((c) => c.key);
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
    it("no handaku hex before shifting: は shows none, は>へ shows none", () => {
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
        ["は>上:ば>ぶ>ぶぁ keeps ぶ's", ["sh:u", "dl", "dl.ul"], ["dl.dl"]],
        ["は>ほ>下HEX:ぼ shows only the down hex's", ["dr", "sh:d"], ["sh:d.d"]],
        ["は>ふ>下HEX:ぶ shows only the down hex's", ["dl", "sh:d"], ["sh:d.d"]],
        ["は>上:ば>び shows none (び has none)", ["sh:u", "ul"], []],
        ["は>ひ>右上:び shows no shift hex's (び's own is the ぴ cell)", ["ul", "ul.ur"], []],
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

// Hi: bi sits at hi's ur (the up hex's position). Landing on bi hides
// hya / hyu / hyo and shows bya (ul) and pi's handaku hex (u); bya and pi
// hide each other. Routes through the shift hexes are unchanged.
describe("hi > bi > bya / pi", () => {
    const keysOf = (keys: string[]) =>
        drive("ha", keys)
            .cells.filter((c) => c.kind === "sub")
            .map((c) => c.ch)
            .sort();
    it.each([
        ["は>ひ>ひゃ(左下)", "ひゃ", ["ul", "ul.dl"]],
        ["は>ひ>ひゅ(左上)", "ひゅ", ["ul", "ul.ul"]],
        ["は>ひ>ひょ(上)", "ひょ", ["ul", "ul.u"]],
        ["は>ひ>び(右上)", "び", ["ul", "ul.ur"]],
        ["は>ひ>び>びゃ(左上)", "びゃ", ["ul", "ul.ur", "ul.ur.ul"]],
        ["は>ひ>び>びゃ>びゅ(左上)", "びゅ", ["ul", "ul.ur", "ul.ur.ul", "ul.ur.ul.ul"]],
        ["は>ひ>び>びゃ>びょ(上)", "びょ", ["ul", "ul.ur", "ul.ur.ul", "ul.ur.ul.u"]],
        ["は>ひ>び>ぴ(上)", "ぴ", ["ul", "ul.ur", "ul.ur.u"]],
        ["は>ひ>び>ぴ>ぴゃ(左上)", "ぴゃ", ["ul", "ul.ur", "ul.ur.u", "ul.ur.u.ul"]],
        ["は>ひ>び>ぴ>ぴゅ(上)", "ぴゅ", ["ul", "ul.ur", "ul.ur.u", "ul.ur.u.u"]],
        ["は>ひ>び>ぴ>ぴょ(右上)", "ぴょ", ["ul", "ul.ur", "ul.ur.u", "ul.ur.u.ur"]],
    ])("%s is %s", (_name, ch, keys) => {
        const r = drive("ha", keys);
        expect(r.char).toBe(ch);
        expect(r.cancel).toBe(false);
    });
    it("ひ shows ひゃ ひゅ ひょ and び (masked as ゛ on the up hex's position)", () => {
        const r = drive("ha", ["ul"]);
        expect(keysOf(["ul"])).toEqual(["ひゃ", "ひゅ", "ひょ", "び"].sort());
        const bi = r.cells.find((c) => c.key === "ul.ur");
        expect(bi?.lab).toBe("゛");
        expect(r.cells.some((c) => c.key === "sh:u")).toBe(false);
    });
    it("び hides ひゃ ひゅ ひょ and shows びゃ and ぴ (masked as ゜)", () => {
        const r = drive("ha", ["ul", "ul.ur"]);
        expect(r.selCell.lab).toBe("び");
        expect(keysOf(["ul", "ul.ur"])).toEqual(["び", "びゃ", "ぴ"].sort());
        expect(r.cells.find((c) => c.key === "ul.ur.u")?.lab).toBe("゜");
    });
    it("びゃ shows びゅ びょ and hides ぴ", () => {
        expect(keysOf(["ul", "ul.ur", "ul.ur.ul"])).toEqual(["び", "びゃ", "びゅ", "びょ"].sort());
    });
    it("ぴ shows ぴゃ ぴゅ ぴょ and hides びゃ", () => {
        const r = drive("ha", ["ul", "ul.ur", "ul.ur.u"]);
        expect(r.selCell.lab).toBe("ぴ");
        expect(keysOf(["ul", "ul.ur", "ul.ur.u"])).toEqual(["び", "ぴ", "ぴゃ", "ぴゅ", "ぴょ"].sort());
    });
    it("びゃ>び brings ぴ back and hides びゅ びょ", () => {
        expect(keysOf(["ul", "ul.ur", "ul.ur.ul", "ul.ur"])).toEqual(["び", "びゃ", "ぴ"].sort());
    });
    it("ぴ>び brings びゃ back and hides ぴゃ ぴゅ ぴょ", () => {
        expect(keysOf(["ul", "ul.ur", "ul.ur.u", "ul.ur"])).toEqual(["び", "びゃ", "ぴ"].sort());
    });
    it("び>ひ brings ひゃ ひゅ ひょ back and hides びゃ ぴ", () => {
        expect(keysOf(["ul", "ul.ur", "ul"])).toEqual(["ひゃ", "ひゅ", "ひょ", "び"].sort());
    });
    it("ぴ>び>びゃ gives びゃ (ぴ's children are gone)", () => {
        expect(drive("ha", ["ul", "ul.ur", "ul.ur.u", "ul.ur", "ul.ur.ul"]).char).toBe("びゃ");
    });
    it("びゃ>び>ぴ gives ぴ (びゃ's children are gone)", () => {
        expect(drive("ha", ["ul", "ul.ur", "ul.ur.ul", "ul.ur", "ul.ur.u"]).char).toBe("ぴ");
    });
    it("ひ>(び を通らず びゃ の位置へ) does not give びゃ", () => {
        expect(drive("ha", ["ul", "ul.ur.ul"]).char).not.toBe("びゃ");
    });
    it("び>ぴゅ の位置へまっすぐ動かすと ぴ を通るので ぴゅ になる", () => {
        expect(drive("ha", ["ul", "ul.ur", "ul.ur.u.u"]).char).toBe("ぴゅ");
    });
    it.each([
        ["は>上HEX:ば>左上:び", "び", ["sh:u", "ul"]],
        ["は>上HEX:ば>び>びゃ", "びゃ", ["sh:u", "ul", "ul.dl"]],
        ["は>上HEX:ば>び>びゅ", "びゅ", ["sh:u", "ul", "ul.ul"]],
        ["は>上HEX:ば>び>びょ", "びょ", ["sh:u", "ul", "ul.u"]],
        ["は>下HEX:ば>び>びゃ", "びゃ", ["sh:d", "ul", "ul.dl"]],
    ])("unchanged route %s is %s", (_name, ch, keys) => {
        const r = drive("ha", keys);
        expect(r.char).toBe(ch);
        expect(r.cancel).toBe(false);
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
    it("は>濁>ぶ>ぶぁ", () => {
        expect(drive("ha", ["sh:u", "dl", "dl.ul"]).char).toBe("ぶぁ");
    });
    it("は>濁>ぶ>半濁点HEX>ぷぁ", () => {
        expect(drive("ha", ["sh:d", "dl", "dl.dl", "dl.ul"]).char).toBe("ぷぁ");
    });
    it("は>濁>ぶ>半濁点HEX>ぷぁ>ぷぉ", () => {
        expect(drive("ha", ["sh:d", "dl", "dl.dl", "dl.ul", "dl.ul.dl"]).char).toBe("ぷぉ");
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

describe("static checks", () => {
    it("wa / pn / space have no d / dl / dr on the base layer (bottom-row keys)", () => {
        for (const key of ["wa", "pn", "space"] as const) {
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
