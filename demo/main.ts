// DOM wiring only (draw / start / move / end / abort / PointerEvents).
// No input-resolution logic here -- that lives in ../src (flicks) and
// ./editor (text editing, the ⌫ / 空白 keys).
import { clampLift, DEFAULT_LIFT, fitHr } from "../src/display";
import { compute, createState, DEFAULT_CONFIG, type Config, type ComputeResult, type State } from "../src/engine";
import { elabel, isShift, ROWS, type Row, type RowKey } from "../src/layout";
import { deleteLeft, deleteRight, insert, moveLeft, moveRight, resolveUpFlick, type Doc } from "./editor";

// ===== output =====
const outEl = document.getElementById("output")!;
const pathBar = document.getElementById("path-bar")!;
let doc: Doc = { before: "", after: "" };

function render() {
    outEl.textContent = doc.before;
    const caret = document.createElement("span");
    caret.className = "caret";
    outEl.append(caret, doc.after);
    caret.scrollIntoView({ block: "nearest" });
}
function edit(next: Doc) {
    doc = next;
    render();
}
function commit(ch: string) {
    edit(insert(doc, ch));
}
render();

// ===== tuning =====
// th:26 / cancel:48 are the prototype's provisional defaults; the sliders
// let real-device testing override them without touching core.
let cfg: Config = { ...DEFAULT_CONFIG };
const thEl = document.getElementById("th") as HTMLInputElement;
const crEl = document.getElementById("cr") as HTMLInputElement;
const thVal = document.getElementById("th-val")!;
const crVal = document.getElementById("cr-val")!;
thEl.oninput = () => {
    cfg = { ...cfg, th: +thEl.value };
    thVal.textContent = cfg.th + "px";
};
crEl.oninput = () => {
    cfg = { ...cfg, cancel: +crEl.value };
    crVal.textContent = cfg.cancel + "px";
};
// Display-only: compute() keeps judging from the finger position.
let lift = DEFAULT_LIFT;
const liftEl = document.getElementById("lift") as HTMLInputElement;
const liftVal = document.getElementById("lift-val")!;
liftEl.value = String(lift);
liftVal.textContent = lift + "px";
liftEl.oninput = () => {
    lift = +liftEl.value;
    liftVal.textContent = lift + "px";
};

// The hexes shrink on narrow screens so that no flick leaves the screen.
// One size for every key, measured per stroke (the window may be resized).
function fitCells() {
    const w = document.documentElement.clientWidth;
    const rooms = [...kb.querySelectorAll<HTMLElement>("[data-row]")].map((k) => {
        const r = k.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        return Math.min(cx, w - cx);
    });
    cfg = { ...cfg, hr: fitHr(Math.min(...rooms)) };
    popup.style.setProperty("--hr", cfg.hr + "px");
}

// ===== drawing =====
const kb = document.getElementById("keyboard")!;
const popup = document.getElementById("popup")!;
function addCell(ch: string, x: number, y: number, cls: string) {
    const d = document.createElement("div");
    d.className = "pcell" + (cls ? " " + cls : "") + (Array.from(ch).length >= 2 ? " two" : "");
    d.textContent = ch;
    d.style.left = x + "px";
    d.style.top = y + "px";
    popup.appendChild(d);
}
function draw(state: State, info: ComputeResult) {
    popup.querySelectorAll(".pcell").forEach((e) => e.remove());
    popup.style.display = "block";
    const dy = clampLift(info.cells, lift, 0, cfg.hr);
    for (const c of info.cells) {
        let cls = "";
        if (c.kind === "shift") {
            // A handaku hex has no dir; it lights up while its layer is on.
            if (state.shift === c.shiftType && (!c.dir || state.shiftDir === c.dir)) cls = "shifton";
            else if (!state.rootDir) cls = "hint"; // mid-drill: show as a plain cell, no background
        }
        if (info.selCell === c) cls = "sel";
        addCell(c.lab != null ? c.lab : c.ch, c.x, c.y - dy, cls);
    }
}

// ===== stroke wiring =====
interface Stroke {
    state: State;
    keyEl: HTMLElement;
    info: ComputeResult;
}
let stroke: Stroke | null = null;

const SHIFT_TAG: Record<string, string> = { daku: "゛", handaku: "゜", small: "小" };

function start(keyEl: HTMLElement, row: Row, cx: number, cy: number) {
    fitCells();
    const state = createState(row, cx, cy);
    keyEl.classList.add("pressed");
    const info = compute(state, cx, cy, cfg);
    stroke = { state, keyEl, info };
    draw(state, info);
    pathBar.textContent = info.char;
}
function move(x: number, y: number) {
    if (!stroke) return;
    const info = compute(stroke.state, x, y, cfg);
    stroke.info = info;
    popup.classList.toggle("cancel", info.cancel);
    draw(stroke.state, info);
    const tag = stroke.state.shift ? SHIFT_TAG[stroke.state.shift] + " " : "";
    pathBar.textContent = tag + (info.cancel ? "—" : info.char);
}
function end() {
    if (!stroke) return;
    if (!stroke.info.cancel) commit(stroke.info.char);
    stroke.keyEl.classList.remove("pressed");
    popup.style.display = "none";
    popup.classList.remove("cancel");
    stroke = null;
    setTimeout(() => {
        if (!stroke) pathBar.innerHTML = "&nbsp;";
    }, 700);
}
function abort() {
    if (!stroke) return;
    stroke.keyEl.classList.remove("pressed");
    popup.style.display = "none";
    popup.classList.remove("cancel");
    stroke = null;
    pathBar.innerHTML = "&nbsp;";
}

// ===== あ1 key =====
// Swaps the middle three columns between kana and numbers. A stroke already
// under way keeps the row it started on.
const charKeys = [...kb.querySelectorAll<HTMLElement>("[data-row]")].map((el) => ({
    el,
    kana: { row: el.dataset.row!, label: el.textContent },
    num: { row: el.dataset.num!, label: ROWS[el.dataset.num as RowKey].base.c },
}));
let mode: "kana" | "num" = "kana";
// Prints what the upward flicks give along the key's top edge (* and #).
function addFlicks(el: HTMLElement, row: Row) {
    const es = [row.base.ul, row.base.u, row.base.ur];
    if (!es.some(Boolean)) return;
    const box = document.createElement("div");
    box.className = "flicks";
    for (const e of es) {
        const s = document.createElement("span");
        if (e && !isShift(e)) s.textContent = elabel(e);
        box.append(s);
    }
    el.append(box);
}
function toggleMode() {
    mode = mode === "kana" ? "num" : "kana";
    for (const k of charKeys) {
        k.el.dataset.row = k[mode].row;
        k.el.textContent = k[mode].label;
        if (mode === "num") addFlicks(k.el, ROWS[k.num.row as RowKey]);
    }
    kb.querySelectorAll(".mode").forEach((e) => e.classList.toggle("on"));
}

// ===== ⌫ / 空白 keys =====
// Decided on release, to tell a tap from an up flick.
const UP_FLICK: Record<string, { tap: () => void; up: () => void }> = {
    bs: { tap: () => edit(deleteLeft(doc)), up: () => edit(deleteRight(doc)) },
    space: { tap: () => commit("　"), up: () => commit(" ") },
};
interface Press {
    id: number;
    act: string;
    keyEl: HTMLElement;
    guide: HTMLElement;
    x: number;
    y: number;
    side: "tap" | "up" | null;
}
let press: Press | null = null;

function startPress(keyEl: HTMLElement, act: string, id: number, x: number, y: number) {
    endPress(); // A second finger came down before the first was lifted.
    const guide = document.querySelector<HTMLElement>(`[data-guide="${act}"]`)!;
    press = { id, act, keyEl, guide, x, y, side: null };
    const r = keyEl.getBoundingClientRect();
    guide.style.left = r.left + "px";
    guide.style.top = r.top + "px";
    guide.style.width = r.width + "px";
    guide.style.display = "flex";
    movePress(x, y);
}
// Lights up what releasing here would do: the key, the guide or neither.
function movePress(x: number, y: number) {
    if (!press) return;
    press.side = resolveUpFlick(x - press.x, y - press.y, cfg.th);
    press.keyEl.classList.toggle("pressed", press.side === "tap");
    press.guide.classList.toggle("sel", press.side === "up");
}
function endPress() {
    if (press?.side) UP_FLICK[press.act]![press.side]();
    abortPress();
}
function abortPress() {
    if (!press) return;
    press.keyEl.classList.remove("pressed");
    press.guide.style.display = "none";
    press = null;
}

// ===== PointerEvents =====
kb.addEventListener("pointerdown", (e) => {
    const k = (e.target as HTMLElement).closest<HTMLElement>(".key");
    if (!k || k.classList.contains("disabled")) return;
    e.preventDefault();
    const act = k.dataset.action;
    if (act && UP_FLICK[act]) {
        kb.setPointerCapture(e.pointerId);
        startPress(k, act, e.pointerId, e.clientX, e.clientY);
        return;
    }
    if (act) {
        k.classList.add("pressed");
        setTimeout(() => k.classList.remove("pressed"), 120);
        if (act === "left") edit(moveLeft(doc));
        if (act === "right") edit(moveRight(doc));
        if (act === "mode") toggleMode();
        if (act === "enter") commit("\n");
        return;
    }
    const rowKey = k.dataset.row as RowKey | undefined;
    if (!rowKey || !ROWS[rowKey]) return;
    const r = k.getBoundingClientRect();
    kb.setPointerCapture(e.pointerId);
    start(k, ROWS[rowKey], r.left + r.width / 2, r.top + r.height / 2);
});
kb.addEventListener("pointermove", (e) => {
    if (e.pointerId === press?.id) {
        e.preventDefault();
        movePress(e.clientX, e.clientY);
        return;
    }
    if (!stroke) return;
    e.preventDefault();
    move(e.clientX, e.clientY);
});
kb.addEventListener("pointerup", (e) => {
    if (e.pointerId === press?.id) {
        e.preventDefault();
        movePress(e.clientX, e.clientY);
        endPress();
        return;
    }
    if (!stroke) return;
    e.preventDefault();
    end();
});
function abortAll() {
    abort();
    abortPress();
}
kb.addEventListener("pointercancel", abortAll);
window.addEventListener("blur", abortAll);
