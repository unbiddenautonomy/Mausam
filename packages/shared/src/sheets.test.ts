import { describe, expect, it } from "vitest";
import type { MemoReadResult } from "./memoText";
import { checkMemo, checksPass, checkVegSheet, vegItemFor, VEG_SHEET_ROWS, type VegSheetResult } from "./sheets";
import { MORNING_ITEMS } from "./shopping";

const R = (rupees: number) => rupees * 100;

// Real sheets from the restaurant (Dec 2026), as written. [row, qty, rate, amount] in rupees.
type Row = [string, number | null, number | null, number];
const veg = (date: string, rows: Row[], labour: number, total: number): VegSheetResult => ({
  date,
  lines: rows.map(([row, qty, rate, amount]) => ({ row, item: vegItemFor(row), qty, rate: rate === null ? null : R(rate), amount: R(amount) })),
  labour: R(labour),
  total: R(total),
  unsure: [],
  note: null,
});
const DEC6 = veg("2026-12-06", [
  ["Batata", 1, null, 850], ["Kanda", 1, null, 2900], ["Dhaniya", 15, 80, 1200], ["Hara Lasan", 25, 120, 3000], ["Hara Kanda", 18, 130, 2340],
  ["Kobi", 2, 600, 1200], ["Flower", 5, 40, 200], ["Tameta", 3, 950, 2850], ["Simla Mirch", 10, null, 500], ["Hari Mirch", 5, 60, 300],
  ["Limbu", 5, 60, 300], ["Palak", 5, 80, 400], ["Gajar", 5, 60, 300],
], 200, 16540);
const DEC5 = veg("2026-12-05", [
  ["Batata", 3, 900, 2700], ["Kanda", 1, 3000, 3000], ["Dhaniya", 10, 80, 800], ["Hara Lasan", 25, 100, 2500], ["Hara Kanda", 10, 100, 1000],
  ["Kobi", 4, 400, 1600], ["Flower", 5, 40, 200], ["Tameta", 3, 800, 2400], ["Simla Mirch", 20, 60, 1200], ["Adrak", 10, 90, 900],
  ["Staff Bhaji", 3, null, 200], ["Sing", 2, null, 200], ["Palak", 5, 60, 300], ["Gajar", 10, 50, 500],
], 200, 17700);
const DEC4 = veg("2026-12-04", [
  ["Batata", 2, null, 1800], ["Dhaniya", 10, 80, 800], ["Hara Lasan", 15, 100, 1500], ["Hara Kanda", 10, 100, 1000], ["Kobi", 2, null, 1010],
  ["Flower", 5, 40, 200], ["Tameta", 2, null, 1800], ["Simla Mirch", 10, null, 700], ["Beet", 5, 40, 200], ["Limbu", 5, 70, 350],
  ["Palak", 6, 80, 480], ["Gajar", 5, 60, 300],
], 200, 10340);
const DEC3 = veg("2026-12-03", [
  ["Kanda", 1, null, 3000], ["Dhaniya", 8, 70, 560], ["Hara Lasan", 20, 110, 2200], ["Hara Kanda", 8, 100, 800], ["Tameta", 2, null, 1800],
  ["Adrak", 5, 100, 500], ["Hari Mirch", 5, 60, 300], ["Palak", 5, 60, 300],
], 200, 9660);

describe("vegetable sheet", () => {
  it("every printed row is a morning-list item (except Koda, which isn't known yet)", () => {
    for (const r of VEG_SHEET_ROWS) if (r.item !== "Koda") expect(MORNING_ITEMS.map((i) => i.name)).toContain(r.item);
    expect(MORNING_ITEMS.map((i) => i.name)).toContain("Majuri / Labour");
  });
  it("maps row names however they come back", () => {
    expect(vegItemFor("हरा लसन")).toBe("Lilo Lasan / Green Garlic");
    expect(vegItemFor("hara lasan")).toBe("Lilo Lasan / Green Garlic");
    expect(vegItemFor("Green Onion")).toBe("Lilo Kando / Green Onion");
    expect(vegItemFor("Flower")).toBe("Gobi / Cauliflower");
    expect(vegItemFor("Batata")).toBe("Aloo / Potato");
    expect(vegItemFor("Mushroom")).toBe("Mushroom");
  });
  it("all four real sheets pass their own sums", () => {
    for (const s of [DEC6, DEC5, DEC4, DEC3]) {
      const { checks } = checkVegSheet(s);
      expect(checks).toEqual({ sums_ok: true, lines_ok: true, bad_lines: [], fixes: [] });
      expect(checksPass(checks)).toBe(true);
    }
  });
  it("fixes an amount that disagrees with quantity × rate when that makes the total add up", () => {
    const bad = structuredClone(DEC6);
    bad.lines[3].amount = R(8000); // 3000 misread as 8000
    const { result, checks } = checkVegSheet(bad);
    expect(result.lines[3].amount).toBe(R(3000));
    expect(checks.fixes).toEqual([{ field: "line:3", from: R(8000), to: R(3000), why: "qty_rate" }]);
    expect(checks.sums_ok).toBe(true);
    expect(result.unsure).toContain("lines");
  });
  it("fixes a tick mark read as an extra 0", () => {
    const bad = structuredClone(DEC4);
    bad.lines[0].amount = R(18000); // "1800✓" read as 18000; no rate written on this line
    const { result, checks } = checkVegSheet(bad);
    expect(result.lines[0].amount).toBe(R(1800));
    expect(checks.fixes[0]).toMatchObject({ field: "line:0", why: "extra_zero" });
  });
  it("flags, and doesn't guess, when nothing clear fixes it", () => {
    const bad = structuredClone(DEC3);
    bad.lines[0].amount = R(3100);
    const { result, checks } = checkVegSheet(bad);
    expect(checks.sums_ok).toBe(false);
    expect(checks.fixes).toEqual([]);
    expect(result.unsure).toContain("total");
  });
  it("flags a line whose quantity × rate is off even when the total holds", () => {
    const bad = structuredClone(DEC5);
    bad.lines[2].qty = 18; // "10" misread; amount still right
    const { checks } = checkVegSheet(bad);
    expect(checks.sums_ok).toBe(true);
    expect(checks.bad_lines).toEqual([2]);
    expect(checksPass(checks)).toBe(false);
  });
});

// Real closing memos. [label, amount] in rupees.
const memo = (date: string, total: number, cash: number, online: number, exp: number, lines: [string, number][]): MemoReadResult => ({
  date,
  total: R(total),
  cash: R(cash),
  online: R(online),
  expenses_total: R(exp),
  lines: lines.map(([label, a]) => ({ label, amount: R(a) })),
  unsure: [],
  note: null,
});
const NOV19 = memo("2026-11-19", 134240, 44900, 17370, 71970, [
  ["Kaka", 1000], ["Pava", 2600], ["Sie", 8000], ["Mori", 3100], ["Lasun", 1950], ["Mix", 980], ["Market", 15500], ["P/Thal", 5700], ["Chane", 2100], ["Gas", 11040], ["Upendra A/D", 20000],
]);
const NOV20 = memo("2026-11-20", 122050, 26100, 39620, 56330, [
  ["Bidgi Mirchi", 9000], ["Pav", 2600], ["Lasun", 1040], ["Mix", 810], ["Mori", 3100], ["Chass", 1580], ["Plastics", 4000], ["Market", 13000], ["Thums Up", 5200], ["OT", 1000], ["Falguni Dosa A/D", 15000],
]);
const DEC2 = memo("2026-12-02", 72190, 25300, 22500, 24390, [
  ["Pava", 1500], ["Bhel mix", 2800], ["Lasun", 880], ["Mori", 2700], ["Chaas", 1260], ["Market", 12550], ["P/Thal", 2200], ["Saroj A/D", 500],
]);
const DEC4M = memo("2026-12-04", 78550, 7500, 17590, 53460, [
  ["Light vala", 1750], ["Pava", 1800], ["Lasun", 880], ["Mix", 480], ["Chaas", 1470], ["Mori", 2300], ["Market", 10340], ["P/Thal", 4440], ["Vicky A/D", 15000], ["Govind A/D", 5000], ["Saroj A/D", 10000],
]);

describe("closing memo", () => {
  it("real memos pass both sums", () => {
    for (const m of [NOV19, NOV20, DEC2, DEC4M]) {
      const { checks } = checkMemo(m);
      expect(checks).toMatchObject({ sums_ok: true, lines_ok: true, fixes: [] });
    }
  });
  it("fixes the 1000L tick read as 10000", () => {
    const bad = structuredClone(NOV19);
    bad.lines[0].amount = R(10000);
    const { result, checks } = checkMemo(bad);
    expect(result.lines[0].amount).toBe(R(1000));
    expect(checks.fixes).toEqual([{ field: "line:0", from: R(10000), to: R(1000), why: "extra_zero" }]);
    expect(result.unsure).toEqual(["lines"]);
  });
  it("fixes a misread expense total when the lines and the header agree", () => {
    const bad = structuredClone(DEC2);
    bad.expenses_total = R(24890); // 24390 misread; the header then doesn't add up, and the lines show the real one
    const { result, checks } = checkMemo(bad);
    expect(result.expenses_total).toBe(R(24390));
    expect(checks.fixes[0]).toMatchObject({ field: "expenses_total", why: "lines_sum" });
    expect(checks.sums_ok).toBe(true);
  });
  it("flags every header number when the header doesn't add up and nothing clear fixes it", () => {
    const bad = structuredClone(DEC4M);
    bad.cash = R(7800);
    const { result, checks } = checkMemo(bad);
    expect(checks.sums_ok).toBe(false);
    expect(result.unsure).toEqual(expect.arrayContaining(["total", "cash", "online", "expenses_total"]));
  });
});
