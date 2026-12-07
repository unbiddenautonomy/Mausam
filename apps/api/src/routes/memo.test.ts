import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { businessDate } from "@mausam/shared";
import { startApp, type TestApp } from "../test/harness";
import { putFile } from "../lib/files";

let app: TestApp;
let manager: string;
const date = businessDate();
const memoKey = `${date}/memo-0123456789abcdef.jpg`;
const vegKey = `${date}/veg_sheet-0123456789abcdef.jpg`;

/** A stand-in for Workers AI: each model answers with what the test gives it, as text like the real ones. */
function fakeAi(answers: Record<string, unknown>) {
  const calls: { model: string; input: any }[] = [];
  const ai = {
    async run(model: string, input: any) {
      calls.push({ model, input });
      if (!(model in answers)) throw new Error("no such model");
      const a = answers[model];
      if (a instanceof Error) throw a;
      return { response: `Here is the sheet:\n\`\`\`json\n${JSON.stringify(a)}\n\`\`\`` };
    },
  };
  return { ai: ai as unknown as Ai, calls };
}

const SCOUT = "@cf/meta/llama-4-scout-17b-16e-instruct";
const MISTRAL = "@cf/mistralai/mistral-small-3.1-24b-instruct";

// The 3 Dec vegetable sheet, as written.
const DEC3 = {
  date: "2026-12-03",
  lines: [
    { row: "Kanda", qty: 1, rate: null, amount: 3000 },
    { row: "Dhaniya", qty: 8, rate: 70, amount: 560 },
    { row: "Hara Lasan", qty: 20, rate: 110, amount: 2200 },
    { row: "Hara Kanda", qty: 8, rate: 100, amount: 800 },
    { row: "Tameta", qty: 2, rate: null, amount: "1,800" },
    { row: "Adrak", qty: 5, rate: 100, amount: 500 },
    { row: "Hari Mirch", qty: 5, rate: 60, amount: 300 },
    { row: "Palak", qty: 5, rate: 60, amount: 300 },
  ],
  labour: 200,
  total: 9660,
  unsure: [],
  note: null,
};

beforeAll(async () => {
  app = await startApp();
  manager = (await app.user("manager", "Vikram")).token;
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).buffer;
  await putFile(app.env, memoKey, jpeg, "image/jpeg");
  await putFile(app.env, vegKey, jpeg, "image/jpeg");
}, 60_000);
afterAll(() => app?.dispose());

describe("reading sheets on the server", () => {
  it("falls back to the phone when the server has no reader", async () => {
    app.env.AI = undefined;
    expect((await app.call(manager, "GET", "/memo/status")).json).toEqual({ available: true, engine: "phone" });
    const r = await app.call(manager, "POST", "/memo/veg/read", { business_date: date, photo_key: vegKey });
    expect(r.status).toBe(409);
  });

  it("reads the vegetable sheet with Workers AI, sending the photo and the printed rows", async () => {
    const { ai, calls } = fakeAi({ [SCOUT]: DEC3 });
    app.env.AI = ai;
    expect((await app.call(manager, "GET", "/memo/status")).json.engine).toBe("ai");
    const r = await app.call(manager, "POST", "/memo/veg/read", { business_date: date, photo_key: vegKey });
    expect(r.status).toBe(200);
    expect(r.json.model).toBe(SCOUT);
    expect(r.json.checks).toEqual({ sums_ok: true, lines_ok: true, bad_lines: [], fixes: [] });
    expect(r.json.result.total).toBe(966000);
    expect(r.json.result.lines[4]).toEqual({ row: "Tameta", item: "Tomato", qty: 2, rate: null, amount: 180000 });
    expect(r.json.result.lines[2].item).toBe("Lilo Lasan / Green Garlic");
    // One model was enough: its sums held.
    expect(calls.map((c) => c.model)).toEqual([SCOUT]);
    const content = calls[0].input.messages[1].content;
    expect(content[0].text).toContain("हरा लसन (Hara Lasan)");
    expect(content[1].image_url.url).toMatch(/^data:image\/jpeg;base64,/);
    // A vegetable sheet is not the day's memo.
    expect((await app.call(manager, "GET", `/memo/${date}`)).json.read).toBeNull();
  });

  it("asks the second model when the first one's sums don't hold, and keeps the better answer", async () => {
    const wrong = structuredClone(DEC3);
    wrong.lines[0].amount = 3600; // misread, and no single fix explains it
    const { ai, calls } = fakeAi({ [SCOUT]: wrong, [MISTRAL]: DEC3 });
    app.env.AI = ai;
    const r = await app.call(manager, "POST", "/memo/veg/read", { business_date: date, photo_key: vegKey });
    expect(calls.map((c) => c.model)).toEqual([SCOUT, MISTRAL]);
    expect(r.json.model).toBe(MISTRAL);
    expect(r.json.checks.sums_ok).toBe(true);
  });

  it("fixes a tick mark read as a 0 on the closing memo, and keeps the read for the day", async () => {
    const { ai } = fakeAi({
      [SCOUT]: {
        date: "2026-11-19", total: 134240, cash: 44900, online: 17370, expenses_total: 71970,
        lines: [
          { label: "Kaka", amount: 10000 }, { label: "Pava", amount: 2600 }, { label: "Sie", amount: 8000 }, { label: "Mori", amount: 3100 },
          { label: "Lasun", amount: 1950 }, { label: "Mix", amount: 980 }, { label: "Market", amount: 15500 }, { label: "P/Thal", amount: 5700 },
          { label: "Chane", amount: 2100 }, { label: "Gas", amount: 11040 }, { label: "Upendra A/D", amount: 20000 },
        ],
        unsure: [], note: null,
      },
    });
    app.env.AI = ai;
    const r = await app.call(manager, "POST", "/memo/read", { business_date: date, photo_key: memoKey });
    expect(r.status).toBe(200);
    expect(r.json.result.lines[0]).toEqual({ label: "Kaka", amount: 100000 });
    expect(r.json.checks.fixes).toEqual([{ field: "line:0", from: 1000000, to: 100000, why: "extra_zero" }]);
    expect(r.json.result.unsure).toEqual(["lines"]);
    const day = await app.call(manager, "GET", `/memo/${date}`);
    expect(day.json.read).toMatchObject({ model: SCOUT, result: { total: 13424000 } });
  });

  it("says it failed when no model can read the photo", async () => {
    const { ai } = fakeAi({ [SCOUT]: new Error("bad image"), [MISTRAL]: { lines: [], unsure: [] } });
    app.env.AI = ai;
    const r = await app.call(manager, "POST", "/memo/veg/read", { business_date: date, photo_key: vegKey });
    expect(r.status).toBe(502);
    expect(r.json.error).toBe("memo_failed");
  });
});
