import { describe, expect, it } from "vitest";
import { clampLift, DEFAULT_LIFT } from "../src/display";
import { compute, createState } from "../src/engine";
import { H, HY } from "../src/geometry";
import { ROWS } from "../src/layout";

describe("clampLift", () => {
    it("keeps the full lift when there is room above", () => {
        const { cells } = compute(createState(ROWS.ka, 200, 600), 200, 600);
        expect(clampLift(cells, DEFAULT_LIFT)).toBe(DEFAULT_LIFT);
    });
    it("reduces the lift so the topmost hex stays on screen", () => {
        const cy = 120;
        const { cells } = compute(createState(ROWS.ka, 200, cy), 200, cy);
        const lift = clampLift(cells, DEFAULT_LIFT);
        // The u hex is the topmost one: its top edge lands exactly on 0.
        expect(lift).toBeCloseTo(cy - H - HY);
        expect(Math.min(...cells.map((c) => c.y - lift - HY))).toBeCloseTo(0);
    });
    it("respects a custom top edge", () => {
        const { cells } = compute(createState(ROWS.ka, 200, 600), 200, 600);
        expect(clampLift(cells, 500, 100)).toBeCloseTo(600 - H - HY - 100);
    });
    it("never goes negative (never draws below the touch point)", () => {
        const { cells } = compute(createState(ROWS.ka, 200, 10), 200, 10);
        expect(clampLift(cells, DEFAULT_LIFT)).toBe(0);
    });
    it("does not move the cells themselves", () => {
        // Selection keeps using the cells' real positions; the lift is
        // applied only when drawing.
        const { cells } = compute(createState(ROWS.ka, 200, 600), 200, 600);
        const ys = cells.map((c) => c.y);
        clampLift(cells, DEFAULT_LIFT);
        expect(cells.map((c) => c.y)).toEqual(ys);
    });
});
