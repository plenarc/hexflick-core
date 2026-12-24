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
    const dirPath = (key.startsWith("sh:") ? [key.slice(3)] : key.split(".")) as Dir[];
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

// A "wait:<ms>" key rests the finger where it is for that long. Every
// interpolated step also advances the clock by STEP_MS, like a real drag.
const STEP_MS = 10;

// Labels of the shift hexes (u, d) after driving the given keys.
function hexLabels(rowKey: RowKey, keys: string[]): string[] {
    return drive(rowKey, keys)
        .cells.filter((c) => c.kind === "shift")
        .map((c) => c.lab);
}

function drive(rowKey: RowKey, keys: string[], cfg: Config = DEFAULT_CONFIG, steps = 8) {
    const state = createState(ROWS[rowKey], 0, 0);
    let t = 0;
    let result = compute(state, 0, 0, cfg, t); // initial tap (finger down at center)
    let current = { x: 0, y: 0 };
    for (const key of keys) {
        if (key.startsWith("wait:")) {
            t += Number(key.slice(5));
            result = compute(state, current.x, current.y, cfg, t);
            continue;
        }
        const target = keyPos(key);
        for (const p of interpolate(current, target, steps)) {
            t += STEP_MS;
            result = compute(state, p.x, p.y, cfg, t);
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
    it("は>ふ>ふぇ>中心(戻り)", () => {
        expect(drive("ha", ["dl", "dl.d", "c"]).char).toBe("は");
    });
    it("は>ふ>ふぉ(=下HEX位置と同座標)", () => {
        expect(drive("ha", ["dl", "dl.dr"]).char).toBe("ふぉ");
    });
    it("か>く>ぐ(=下HEX位置と同座標。誤ってが[濁点トグル]にならない)", () => {
        expect(drive("ka", ["dl", "dl.dr"]).char).toBe("ぐ");
    });
    it("さ>す>ず(=下HEX位置と同座標。誤ってざ[濁点トグル]にならない)", () => {
        expect(drive("sa", ["dl", "dl.dr"]).char).toBe("ず");
    });
    it("う訪問後もdシフト(小)がうぉに奪われず機能する", () => {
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

// Holding on the center flips every shift hex's mark each cfg.hold ms
// (ha: ゛ <-> ゜); rows with a single mark never change. Landing on a hex
// toggles base <-> the mark it shows at that moment.
describe("hold to switch the shift mark", () => {
    it("は>上 is ば", () => {
        expect(drive("ha", ["sh:u"]).char).toBe("ば");
    });
    it("は>下 is ば", () => {
        expect(drive("ha", ["sh:d"]).char).toBe("ば");
    });
    it("は>(300ms)>上 is ぱ", () => {
        expect(drive("ha", ["wait:300", "sh:u"]).char).toBe("ぱ");
    });
    it("は>(300ms)>下 is ぱ", () => {
        expect(drive("ha", ["wait:300", "sh:d"]).char).toBe("ぱ");
    });
    it("は>(200ms)>上 is still ば", () => {
        expect(drive("ha", ["wait:200", "sh:u"]).char).toBe("ば");
    });
    it("は>(600ms)>上 is ば again", () => {
        expect(drive("ha", ["wait:600", "sh:u"]).char).toBe("ば");
    });
    it("は>(900ms)>上 is ぱ", () => {
        expect(drive("ha", ["wait:900", "sh:u"]).char).toBe("ぱ");
    });
    it("は>(300ms)>下>左上 is ぴ", () => {
        expect(drive("ha", ["wait:300", "sh:d", "ul"]).char).toBe("ぴ");
    });
    it("ぶ: は>下>左下", () => {
        expect(drive("ha", ["sh:d", "dl"]).char).toBe("ぶ");
    });
    it("ぷ: は>(300ms)>下>左下", () => {
        expect(drive("ha", ["wait:300", "sh:d", "dl"]).char).toBe("ぷ");
    });
    it("holding keeps the center char: は>(300ms) is は", () => {
        expect(drive("ha", ["wait:300"]).char).toBe("は");
    });
    it("away from the center the hexes show the current mark: ひ shows ゛, (300ms)>ひ shows ゜", () => {
        expect(hexLabels("ha", ["ul"])).toEqual(["゛", "゛"]);
        expect(hexLabels("ha", ["wait:300", "ul"])).toEqual(["゜", "゜"]);
    });
    it("leaving the center freezes the mark: は>(300ms)>ひ>(300ms)>上 is ぴ", () => {
        expect(drive("ha", ["wait:300", "ul", "wait:300", "sh:u"]).char).toBe("ぴ");
    });
    it("a second rest continues from the current mark: は>(300ms)>ひ>中心>(300ms)>上 is ば", () => {
        expect(drive("ha", ["wait:300", "ul", "c", "wait:300", "sh:u"]).char).toBe("ば");
    });
    it("without a timestamp the mark never changes", () => {
        const state = createState(ROWS.ha, 0, 0);
        compute(state, 0, 0);
        compute(state, 0, 0);
        const p = keyPos("sh:u");
        expect(compute(state, p.x, p.y).char).toBe("ば");
    });
    it("cfg.hold sets the switch time: は>(150ms)>上 with hold 150 is ぱ", () => {
        expect(drive("ha", ["wait:150", "sh:u"], { ...DEFAULT_CONFIG, hold: 150 }).char).toBe("ぱ");
    });
    it("か>(300ms)>上 is が (single-mark rows never change)", () => {
        expect(drive("ka", ["wait:300", "sh:u"]).char).toBe("が");
    });
    it("あ>(300ms)>下 is ぁ", () => {
        expect(drive("a", ["wait:300", "sh:d"]).char).toBe("ぁ");
    });
});

// While resting on the center, the hexes show the char landing would give.
describe("shift hex preview and hold progress on the center", () => {
    it("は: the hexes show ば, then ぱ after 300ms, then ば after 600ms", () => {
        expect(hexLabels("ha", [])).toEqual(["ば", "ば"]);
        expect(hexLabels("ha", ["wait:300"])).toEqual(["ぱ", "ぱ"]);
        expect(hexLabels("ha", ["wait:600"])).toEqual(["ば", "ば"]);
    });
    it("か: single-mark hexes keep ゛ on the center (no が preview)", () => {
        expect(hexLabels("ka", [])).toEqual(["゛", "゛"]);
        expect(hexLabels("ka", ["wait:300"])).toEqual(["゛", "゛"]);
    });
    it("か>上: the hex shows が once landed on", () => {
        expect(drive("ka", ["sh:u"]).selCell.lab).toBe("が");
    });
    it("さ / た keep ゛, あ keeps 小 on the center", () => {
        expect(hexLabels("sa", [])).toEqual(["゛", "゛"]);
        expect(hexLabels("ta", [])).toEqual(["゛", "゛"]);
        expect(hexLabels("a", [])).toEqual(["小", "小"]);
    });
    it("は>上(ば)>中心: the hexes show は (landing toggles back)", () => {
        expect(hexLabels("ha", ["sh:u", "c"])).toEqual(["は", "は"]);
    });
    it("は>上(ば)>中心>(300ms): the hexes show ぱ (switches straight to ぱ)", () => {
        expect(hexLabels("ha", ["sh:u", "c", "wait:300"])).toEqual(["ぱ", "ぱ"]);
    });
    it("hold progress is the fraction to the next switch", () => {
        expect(drive("ha", []).hold).toBe(0);
        expect(drive("ha", ["wait:150"]).hold).toBeCloseTo(0.5);
        expect(drive("ha", ["wait:450"]).hold).toBeCloseTo(0.5);
    });
    it("hold progress is null off the center, without a timestamp, and for single-mark rows", () => {
        expect(drive("ha", ["ul"]).hold).toBeNull();
        expect(compute(createState(ROWS.ha, 0, 0), 0, 0).hold).toBeNull();
        expect(drive("ka", ["wait:150"]).hold).toBeNull();
    });
});

describe("landing on a shift hex while shifted (toggle, as before)", () => {
    it("は>上>下 returns to は", () => {
        expect(drive("ha", ["sh:u", "sh:d"]).char).toBe("は");
    });
    it("は>上>中心>上 returns to は", () => {
        expect(drive("ha", ["sh:u", "c", "sh:u"]).char).toBe("は");
    });
    it("は>上(ば)>中心>(300ms)>上 switches straight to ぱ", () => {
        expect(drive("ha", ["sh:u", "c", "wait:300", "sh:u"]).char).toBe("ぱ");
    });
    it("か>上>下 returns to か", () => {
        expect(drive("ka", ["sh:u", "sh:d"]).char).toBe("か");
    });
    it("あ>上>下 returns to あ", () => {
        expect(drive("a", ["sh:u", "sh:d"]).char).toBe("あ");
    });
});

describe("gairaion / nesting", () => {
    it("う訪問時点でうぇと同時にうぉも現れる(うぇを経由する必要はない)", () => {
        const r = drive("a", ["dl"]);
        expect(r.cells.some((c) => c.key === "dl.d.dr" && c.ch === "うぉ")).toBe(true);
    });
    it("う>うぉ", () => {
        expect(drive("a", ["dl", "dl.d", "dl.d.dr"]).char).toBe("うぉ");
    });
    it("う>うぉ>下", () => {
        expect(drive("a", ["dl", "dl.d", "dl.d.dr", "dl.d.dr.d"]).char).toBe("ヴォ");
    });
    it("う>うぃ>下", () => {
        expect(drive("a", ["dl", "dl.dl", "dl.dl.d"]).char).toBe("ヴィ");
    });
    it("う>うぇ>下", () => {
        expect(drive("a", ["dl", "dl.d", "dl.d.d"]).char).toBe("ヴェ");
    });
    it("う>左上", () => {
        expect(drive("a", ["dl", "dl.ul"]).char).toBe("ヴァ");
    });
    it("た>濁>づ>左下", () => {
        expect(drive("ta", ["sh:u", "dl", "dl.dl"]).char).toBe("ヅァ");
    });
    it("は>濁>ぶ>左上", () => {
        expect(drive("ha", ["sh:u", "dl", "dl.ul"]).char).toBe("ぶぁ");
    });
    it("は>(300ms)>下(半濁)>ぷ>左上", () => {
        expect(drive("ha", ["wait:300", "sh:d", "dl", "dl.ul"]).char).toBe("ぷぁ");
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
