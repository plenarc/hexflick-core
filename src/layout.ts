// Character table (ROWS) and its type definitions. No DOM, no side effects.
// Ported from docs/hexflick-prototype.html.
import type { Dir } from "./geometry";

// Entry: a plain string, a {c, sub?} character with a second-layer flick
// map, or a {shift} trigger: a shift hex (base layer's u/d) or a handaku
// hex inside a sub map (see HS below).
export type ShiftType = "daku" | "handaku" | "small";

// A sub map's keys are normally a single Dir, but may chain directions
// (e.g. "d.dr") to place a cell multiple hops from the parent while still
// revealing it alongside the parent's other, single-hop children (uo
// used this to sit past ue's position; unused while uo is removed).
export type SubMap = Partial<Record<string, Entry>>;

export type Entry =
    | string
    // hint: true means `lab` is a placeholder (e.g. the daku mark) shown
    // until this cell is actually selected, at which point compute() swaps
    // in `c` as the label too — mirroring the shift hex's hover reveal.
    // solo: true hides this cell's siblings while it is visited, so its own
    // children can take their places (hi > bi hides hya / hyu / hyo).
    // hex: on a base cell, a sub map shown around the up shift hex instead
    // of this char's own sub map, while that hex has just switched this
    // char's layer (shi > up hex = ji shows ja above the hex).
    | { c: string; lab?: string; hint?: boolean; solo?: boolean; sub?: SubMap; hex?: SubMap }
    // outer: on a shift hex, the layer of the handaku hex that appears just
    // outside it while that hex's shift is on (ha: ba -> pa above it).
    | { shift: ShiftType; outer?: ShiftType };

export interface Layer {
    c: string;
    lab?: string;
    u?: Entry;
    d?: Entry;
    ul?: Entry;
    ur?: Entry;
    dl?: Entry;
    dr?: Entry;
}

export interface Row {
    base: Layer;
    daku?: Layer;
    handaku?: Layer;
    small?: Layer;
}

export type RowKey =
    | "a"
    | "ka"
    | "sa"
    | "ta"
    | "na"
    | "ha"
    | "ma"
    | "ya"
    | "ra"
    | "wa"
    | "pn"
    | "space";

const SH = (s: ShiftType, outer?: ShiftType): Entry => (outer ? { shift: s, outer } : { shift: s });
// Handaku hex: placed in a voiced char's sub map, it appears once that
// char is visited and switches to the handaku layer (be -> pe).
const HS: Entry = { shift: "handaku" };
// Youon (small-kana digraph) layout, matching the ya key's own flicks:
// ya is a relay at the char's u, with yu at ya's ul and yo at its ur.
// ya is solo, so it hides the char's other children (e.g. the daku char
// straight out from ki). extra adds those other children.
const YA = (ya: string, yu: string, yo: string): Entry => ({ c: ya, solo: true, sub: { ul: yu, ur: yo } });
const Y = (c: string, ya: string, yu: string, yo: string, extra: SubMap = {}): Extract<Entry, { c: string }> => ({
    c,
    sub: { u: YA(ya, yu, yo), ...extra },
});

// Fu and its gairaion: fu shows only fa at its ul; fi/fe/fo appear around
// fa (u / ul / dl) once fa is visited. This leaves fu's dl free (for the
// daku / handaku char straight out) and keeps fo off the down shift hex.
const FA = (a: string, i: string, e: string, o: string): SubMap => ({ ul: { c: a, sub: { u: i, ul: e, dl: o } } });
const F = (c: string, a: string, i: string, e: string, o: string, extra: SubMap = {}): Entry => ({
    c,
    sub: { ...FA(a, i, e, o), ...extra },
});

export const HINT: Record<ShiftType, string> = {
    daku: "゛",
    handaku: "゜",
    small: "小",
};

// A daku shortcut (route 2): reaching the voiced kana directly from its
// unvoiced char, at the cell straight out from the center past that char
// (ku > dl = gu, ke > ur = ge), so the finger keeps moving in one line.
// Hidden behind HINT.daku until selected (see Entry.hint), matching the
// shift hex's look. solo hides the char's other children once visited;
// sub carries the same children the voiced char has in the daku layer.
const D = (c: string, sub?: SubMap): Entry => ({ c, lab: HINT.daku, hint: true, solo: true, ...(sub ? { sub } : {}) });
// The handaku counterpart of D (bi > ul = pi), hidden behind HINT.handaku.
const P = (c: string, sub?: SubMap): Entry => ({ c, lab: HINT.handaku, hint: true, solo: true, ...(sub ? { sub } : {}) });


// Pi and its youon, the same under hi > bi (route 2) and ba > bi (route 1).
const PI: Entry = P("ぴ", { u: YA("ぴゃ", "ぴゅ", "ぴょ") });

// The youon reached through the up shift hex from the char (shi > up hex
// = ji): ya / yu / yo sit directly above / ul / ur of the hex, with no
// relay (the same shape as pi under hi > up hex).
const HY = (ya: string, yu: string, yo: string): SubMap => ({ u: ya, ul: yu, ur: yo });

export const ROWS: Record<RowKey, Row> = {
    a: {
        base: {
            c: "あ",
            ul: "い",
            // u > dl = vu only. ui / ue / uo and va / vi / ve / vo are
            // removed for now: a sits at the left edge, so anything further
            // left of u runs off a phone screen (spec §5).
            dl: { c: "う", sub: { dl: "ヴ" } },
            ur: "え",
            dr: "お",
            u: SH("small"),
            d: SH("small"),
        },
        small: { c: "ぁ", ul: "ぃ", dl: "ぅ", ur: "ぇ", dr: "ぉ" },
    },
    ka: {
        base: {
            c: "か",
            ul: Y("き", "きゃ", "きゅ", "きょ", { ul: D("ぎ", { u: YA("ぎゃ", "ぎゅ", "ぎょ") }) }),
            dl: { c: "く", sub: { dl: D("ぐ") } },
            ur: { c: "け", sub: { ur: D("げ") } },
            dr: { c: "こ", sub: { dr: D("ご") } },
            u: SH("daku"),
            d: SH("daku"),
        },
        daku: {
            c: "が",
            ul: { ...Y("ぎ", "ぎゃ", "ぎゅ", "ぎょ"), hex: HY("ぎゃ", "ぎゅ", "ぎょ") },
            dl: "ぐ",
            ur: "げ",
            dr: "ご",
        },
    },
    sa: {
        base: {
            c: "さ",
            ul: Y("し", "しゃ", "しゅ", "しょ", { ul: D("じ", { u: YA("じゃ", "じゅ", "じょ") }) }),
            dl: { c: "す", sub: { dl: D("ず") } },
            ur: { c: "せ", sub: { ur: D("ぜ") } },
            dr: { c: "そ", sub: { dr: D("ぞ") } },
            u: SH("daku"),
            d: SH("daku"),
        },
        daku: {
            c: "ざ",
            ul: { ...Y("じ", "じゃ", "じゅ", "じょ"), hex: HY("じゃ", "じゅ", "じょ") },
            dl: "ず",
            ur: "ぜ",
            dr: "ぞ",
        },
    },
    ta: {
        base: {
            c: "た",
            // Route 2's dya keeps dyu at its u instead of ul: one more column
            // left of ta's leftmost key would run far off the screen.
            ul: Y("ち", "ちゃ", "ちゅ", "ちょ", {
                ul: D("ぢ", { u: { c: "ぢゃ", solo: true, sub: { u: "ぢゅ", ur: "ぢょ" } } }),
            }),
            // tsu > dl = du (daku hint until selected, like ku > gu);
            // tsu > ul = tsa, a relay whose u is dua.
            dl: { c: "つ", sub: { dl: D("づ"), ul: { c: "つぁ", sub: { u: "づぁ" } }, d: "っ" } },
            ur: { c: "て", sub: { u: "てぃ", ur: D("で", { u: "でぃ" }) } },
            dr: { c: "と", sub: { ur: "とぅ", dr: D("ど", { ur: "どぅ" }) } },
            u: SH("daku"),
            d: SH("daku"),
        },
        daku: {
            c: "だ",
            ul: { ...Y("ぢ", "ぢゃ", "ぢゅ", "ぢょ"), hex: HY("ぢゃ", "ぢゅ", "ぢょ") },
            dl: "づ",
            ur: { c: "で", sub: { u: "でぃ" } },
            dr: { c: "ど", sub: { ur: "どぅ" } },
        },
    },
    na: {
        base: {
            c: "な",
            ul: Y("に", "にゃ", "にゅ", "にょ"),
            dl: "ぬ",
            ur: "ね",
            dr: "の",
        },
    },
    ha: {
        base: {
            c: "は",
            ul: Y("ひ", "ひゃ", "ひゅ", "ひょ", { ul: D("び", { u: YA("びゃ", "びゅ", "びょ"), ul: PI }) }),
            dl: F("ふ", "ふぁ", "ふぃ", "ふぇ", "ふぉ", {
                dl: D("ぶ", { ...FA("ぶぁ", "ぶぃ", "ぶぇ", "ぶぉ"), dl: P("ぷ", FA("ぷぁ", "ぷぃ", "ぷぇ", "ぷぉ")) }),
            }),
            // Route 2's handaku sits one more cell out (he > be > pe). be's ur
            // and bo's dr run off the screen, so pe sits above be and po
            // below bo. It is a plain cell masked as ゜ (P), not a handaku
            // hex (HS): switching to the handaku layer would rebuild he's
            // position as route 1's pe and lose this tree.
            ur: { c: "へ", sub: { ur: D("べ", { u: P("ぺ") }) } },
            dr: { c: "ほ", sub: { dr: D("ぼ", { d: P("ぽ") }) } },
            // Both hexes shift to daku; a handaku hex then appears just
            // outside the hex that was used.
            u: SH("daku", "handaku"),
            d: SH("daku", "handaku"),
        },
        // Each voiced char outside the hexes carries a handaku hex on its
        // outer side. The handaku layer keeps the same handaku hexes so the
        // finger stays on one after switching.
        daku: {
            c: "ば",
            // hi > up hex = bi: pi above the hex (in place of pa's handaku
            // hex) shows pya / pyu / pyo directly; bya at the hex's ur.
            ul: {
                ...Y("び", "びゃ", "びゅ", "びょ", { ul: PI }),
                hex: {
                    u: P("ぴ", { u: "ぴゃ", ul: "ぴゅ", ur: "ぴょ" }),
                    ur: YA("びゃ", "びゅ", "びょ"),
                },
            },
            dl: F("ぶ", "ぶぁ", "ぶぃ", "ぶぇ", "ぶぉ", { dl: HS }),
            ur: { c: "べ", sub: { ur: HS } },
            dr: { c: "ぼ", sub: { dr: HS } },
        },
        handaku: {
            c: "ぱ",
            ul: Y("ぴ", "ぴゃ", "ぴゅ", "ぴょ"),
            dl: F("ぷ", "ぷぁ", "ぷぃ", "ぷぇ", "ぷぉ", { dl: HS }),
            ur: { c: "ぺ", sub: { ur: HS } },
            dr: { c: "ぽ", sub: { dr: HS } },
        },
    },
    ma: {
        base: {
            c: "ま",
            ul: Y("み", "みゃ", "みゅ", "みょ"),
            dl: "む",
            ur: "め",
            dr: "も",
        },
    },
    ya: {
        base: {
            c: "や",
            ul: { c: "(", sub: { dl: "「", ul: "<", u: "『" } },
            dl: "ゆ",
            ur: { c: ")", sub: { dr: "」", ur: ">", u: "』" } },
            dr: "よ",
            d: SH("small"),
        },
        small: { c: "ゃ", dl: "ゅ", dr: "ょ" },
    },
    ra: {
        base: {
            c: "ら",
            ul: Y("り", "りゃ", "りゅ", "りょ"),
            dl: "る",
            ur: "れ",
            dr: "ろ",
        },
    },
    wa: {
        base: {
            c: "わ",
            u: "ん",
            ul: "を",
            ur: { c: "－", sub: { u: "-" } },
        },
    },
    pn: {
        base: {
            c: "、",
            ul: "。",
            u: { c: "？", sub: { u: "?" } },
            ur: { c: "！", sub: { u: "!" } },
        },
    },
    space: {
        base: {
            c: "　",
            lab: "␣",
            u: { c: " ", lab: "␣" },
            ul: { c: "゛", sub: { u: "゜" } },
            ur: { c: "・", sub: { u: "･" } },
        },
    },
};

export type ShiftEntry = Extract<Entry, { shift: ShiftType }>;

export const isShift = (e: Entry | undefined): e is ShiftEntry =>
    e != null && typeof e === "object" && "shift" in e;

// Never called with a {shift} entry in practice: every call site guards
// with isShift() first.
type CharEntry = Exclude<Entry, ShiftEntry>;

export const echar = (e: CharEntry): string => (typeof e === "string" ? e : e.c);

export const elabel = (e: CharEntry): string =>
    typeof e === "object" && e.lab ? e.lab : echar(e);

export const subOf = (e: Entry | undefined): SubMap | null =>
    e != null && typeof e === "object" && "sub" in e && e.sub ? e.sub : null;

export const hexOf = (e: Entry | undefined): SubMap | null =>
    e != null && typeof e === "object" && "hex" in e && e.hex ? e.hex : null;

// Structural param (not engine.ts's State) to avoid a circular import.
export const layerOf = (st: { row: Row; shift: ShiftType | null }): Layer =>
    st.shift ? (st.row[st.shift] as Layer) : st.row.base;
