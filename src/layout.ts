// Character table (ROWS) and its type definitions. No DOM, no side effects.
// Ported from docs/hexflick-prototype.html.
import type { Dir } from "./geometry";

// Entry: a plain string, a {c, sub?} character with a second-layer flick
// map, or a {shift} trigger: a shift hex (base layer's u/d) or a handaku
// hex inside a sub map (see HS below).
export type ShiftType = "daku" | "handaku" | "small";

// A sub map's keys are normally a single Dir, but may chain directions
// (e.g. "d.dr") to place a cell multiple hops from the parent while still
// revealing it alongside the parent's other, single-hop children — see
// uo below, which must sit past ue's position without requiring ue
// itself to be visited first.
export type SubMap = Partial<Record<string, Entry>>;

export type Entry =
    | string
    // hint: true means `lab` is a placeholder (e.g. the daku mark) shown
    // until this cell is actually selected, at which point compute() swaps
    // in `c` as the label too — mirroring the shift hex's hover reveal.
    // solo: true hides this cell's siblings while it is visited, so its own
    // children can take their places (hi > bi hides hya / hyu / hyo).
    | { c: string; lab?: string; hint?: boolean; solo?: boolean; sub?: SubMap }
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
// Youon (small-kana digraph) layout: counter-clockwise from bottom-left.
const Y = (c: string, ya: Entry, yu: Entry, yo: Entry): Entry => ({
    c,
    sub: { dl: ya, ul: yu, u: yo },
});

// Fu and its gairaion: fu shows only fa at its ul; fi/fe/fo appear around
// fa (u / ul / dl) once fa is visited. This leaves fu's dl free (for bu's
// handaku hex) and keeps fo off the down shift hex.
const F = (c: string, a: string, i: string, e: string, o: string, extra: SubMap = {}): Entry => ({
    c,
    sub: { ul: { c: a, sub: { u: i, ul: e, dl: o } }, ...extra },
});

export const HINT: Record<ShiftType, string> = {
    daku: "゛",
    handaku: "゜",
    small: "小",
};

// A daku shortcut: reaching the voiced kana directly from its unvoiced
// consonant cell, without a detour through the shift hex. Hidden behind
// HINT.daku until selected (see Entry.hint), matching the shift hex's look.
const D = (c: string): Entry => ({ c, lab: HINT.daku, hint: true });

// Hi and its voiced chars: bi sits at hi's ur (the up shift hex's position,
// masked behind HINT.daku like D). Landing on bi hides hya / hyu / hyo and
// shows bya at its ul and pi's handaku hex (masked behind HINT.handaku) at
// its u. bya relays byu / byo; pi shows pya / pyu / pyo directly. bya and
// pi hide each other.
const HI: Entry = {
    c: "ひ",
    sub: {
        dl: "ひゃ",
        ul: "ひゅ",
        u: "ひょ",
        ur: {
            c: "び",
            lab: HINT.daku,
            hint: true,
            solo: true,
            sub: {
                ul: { c: "びゃ", solo: true, sub: { ul: "びゅ", u: "びょ" } },
                u: {
                    c: "ぴ",
                    lab: HINT.handaku,
                    hint: true,
                    solo: true,
                    sub: { ul: "ぴゃ", u: "ぴゅ", ur: "ぴょ" },
                },
            },
        },
    },
};

export const ROWS: Record<RowKey, Row> = {
    a: {
        base: {
            c: "あ",
            ul: "い",
            dl: {
                c: "う",
                sub: {
                    ul: "ヴァ",
                    dl: { c: "うぃ", sub: { d: "ヴィ" } },
                    d: { c: "うぇ", sub: { d: "ヴェ" } },
                    // uo sits at ue's dr (2 hops from u), but reveals as
                    // soon as u itself is visited — same moment as ue and
                    // its other direct children — instead of requiring a
                    // separate visit to ue first. A direct u.dr placement
                    // isn't usable here: that coordinate collides with the
                    // small-shift hex at the base row's "d" position.
                    "d.dr": { c: "うぉ", sub: { d: "ヴォ" } },
                },
            },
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
            ul: Y("き", "きゃ", "きゅ", "きょ"),
            dl: { c: "く", sub: { dr: D("ぐ") } },
            ur: "け",
            dr: "こ",
            u: SH("daku"),
            d: SH("daku"),
        },
        daku: {
            c: "が",
            ul: Y("ぎ", "ぎゃ", "ぎゅ", "ぎょ"),
            dl: "ぐ",
            ur: "げ",
            dr: "ご",
        },
    },
    sa: {
        base: {
            c: "さ",
            ul: Y("し", "しゃ", "しゅ", "しょ"),
            dl: { c: "す", sub: { dr: D("ず") } },
            ur: "せ",
            dr: "そ",
            u: SH("daku"),
            d: SH("daku"),
        },
        daku: {
            c: "ざ",
            ul: Y("じ", "じゃ", "じゅ", "じょ"),
            dl: "ず",
            ur: "ぜ",
            dr: "ぞ",
        },
    },
    ta: {
        base: {
            c: "た",
            ul: Y("ち", "ちゃ", "ちゅ", "ちょ"),
            dl: { c: "つ", sub: { dl: "つぁ", d: "っ" } },
            ur: { c: "て", sub: { u: "てぃ" } },
            dr: { c: "と", sub: { ur: "とぅ" } },
            u: SH("daku"),
            d: SH("daku"),
        },
        daku: {
            c: "だ",
            ul: Y("ぢ", "ぢゃ", "ぢゅ", "ぢょ"),
            dl: { c: "づ", sub: { dl: "ヅァ" } },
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
            ul: HI,
            dl: F("ふ", "ふぁ", "ふぃ", "ふぇ", "ふぉ"),
            ur: "へ",
            dr: "ほ",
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
            ul: Y("び", "びゃ", "びゅ", "びょ"),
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

// Structural param (not engine.ts's State) to avoid a circular import.
export const layerOf = (st: { row: Row; shift: ShiftType | null }): Layer =>
    st.shift ? (st.row[st.shift] as Layer) : st.row.base;
