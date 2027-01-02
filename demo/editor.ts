// Text editing around the caret, and what a stroke on the ⌫ / 空白 keys
// means. Pure.

// The text, split at the caret.
export interface Doc {
    before: string;
    after: string;
}

// One "character" is a code point, so an emoji is never cut in half.
export function insert(d: Doc, ch: string): Doc {
    return { before: d.before + ch, after: d.after };
}
export function deleteLeft(d: Doc): Doc {
    return { before: Array.from(d.before).slice(0, -1).join(""), after: d.after };
}
export function deleteRight(d: Doc): Doc {
    return { before: d.before, after: Array.from(d.after).slice(1).join("") };
}
export function moveLeft(d: Doc): Doc {
    const ch = Array.from(d.before).pop() ?? "";
    return { before: d.before.slice(0, d.before.length - ch.length), after: ch + d.after };
}
export function moveRight(d: Doc): Doc {
    const ch = Array.from(d.after)[0] ?? "";
    return { before: d.before + ch, after: d.after.slice(ch.length) };
}

// dx / dy: from where the finger went down to where it was released.
// Only a tap and an up flick mean something; any other direction is null,
// so sliding off the key takes the press back.
export function resolveUpFlick(dx: number, dy: number, th: number): "tap" | "up" | null {
    if (Math.hypot(dx, dy) < th) return "tap";
    return -dy > Math.abs(dx) ? "up" : null;
}
