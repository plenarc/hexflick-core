import { describe, expect, it } from "vitest";
import { deleteLeft, deleteRight, insert, moveLeft, moveRight, resolveUpFlick } from "../demo/editor";

// issue #36: every edit works at the caret.
const doc = (before: string, after: string) => ({ before, after });

describe("editing at the caret (issue #36)", () => {
    it("inserts a char or a newline before the caret", () => {
        expect(insert(doc("あ", "う"), "い")).toEqual(doc("あい", "う"));
        expect(insert(doc("あ", "う"), "\n")).toEqual(doc("あ\n", "う"));
    });
    it("deletes one char on either side", () => {
        expect(deleteLeft(doc("あい", "うえ"))).toEqual(doc("あ", "うえ"));
        expect(deleteRight(doc("あい", "うえ"))).toEqual(doc("あい", "え"));
    });
    it("moves one char left and right", () => {
        expect(moveLeft(doc("あい", "う"))).toEqual(doc("あ", "いう"));
        expect(moveRight(doc("あ", "いう"))).toEqual(doc("あい", "う"));
    });
    it("moves over and deletes a newline as one char", () => {
        expect(moveLeft(doc("あ\n", "い"))).toEqual(doc("あ", "\nい"));
        expect(deleteRight(doc("あ", "\nい"))).toEqual(doc("あ", "い"));
    });
    it("does nothing at the start and the end", () => {
        const start = doc("", "あ");
        expect(moveLeft(start)).toEqual(start);
        expect(deleteLeft(start)).toEqual(start);
        const end = doc("あ", "");
        expect(moveRight(end)).toEqual(end);
        expect(deleteRight(end)).toEqual(end);
    });
    it("never cuts a surrogate pair", () => {
        expect(moveLeft(doc("あ😀", ""))).toEqual(doc("あ", "😀"));
        expect(moveRight(doc("", "😀あ"))).toEqual(doc("😀", "あ"));
        expect(deleteLeft(doc("あ😀", ""))).toEqual(doc("あ", ""));
        expect(deleteRight(doc("", "😀あ"))).toEqual(doc("", "あ"));
    });
});

describe("⌫ / 空白 keys (issue #36)", () => {
    const th = 26;
    it("a short move is a tap", () => {
        expect(resolveUpFlick(0, 0, th)).toBe("tap");
        expect(resolveUpFlick(5, -25, th)).toBe("tap");
    });
    it("moving up is an up flick", () => {
        expect(resolveUpFlick(0, -26, th)).toBe("up");
        expect(resolveUpFlick(-30, -40, th)).toBe("up");
    });
    it("any other direction means nothing", () => {
        expect(resolveUpFlick(-40, 0, th)).toBeNull();
        expect(resolveUpFlick(0, 40, th)).toBeNull();
        expect(resolveUpFlick(-40, -30, th)).toBeNull();
    });
});
