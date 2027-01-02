import { describe, expect, it } from "vitest";
import layoutText from "../vectors/layout.json?raw";
import strokesText from "../vectors/strokes.json?raw";
import { FORMAT, replay, type LayoutFile, type StrokesFile } from "./vectors";

// engine.test.ts checks vectors/layout.json and strokes.json against src/.
// Here every stroke is replayed from the two files alone, as a port would.
describe("vectors/strokes.json replays from the JSON alone", () => {
    const layout = JSON.parse(layoutText) as LayoutFile;
    const file = JSON.parse(strokesText) as StrokesFile;
    it("is the current format", () => {
        expect(file.format).toBe(FORMAT);
        expect(layout.format).toBe(FORMAT);
        expect(file.cases.length).toBeGreaterThan(0);
    });
    it.each(file.cases.map((c) => [c.id, c] as const))("%s", (_id, c) => {
        expect(replay(c, layout)).toEqual(c.expect);
    });
});
