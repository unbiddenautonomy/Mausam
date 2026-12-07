// Checks the numbers read off the two handwritten sheets (the closing memo and the morning vegetable sheet)
// against the sums written on them, and fixes the one common misread when the sums prove it.
// Readers (Claude, Workers AI or phone OCR) all make mistakes on handwriting; the sums on the paper catch most of them.
import type { MemoField, MemoReadResult } from "./memoText";
import { MORNING_ITEMS } from "./shopping";

/** One change made to a read so its sums hold. Amounts are paise. */
export interface SheetFix {
  /** "total", "cash", "online", "expenses_total", "labour", or "line:<index>". */
  field: string;
  from: number;
  to: number;
  /** extra_zero: a tick mark after the number was read as a 0. qty_rate: the amount didn't match quantity × rate. lines_sum: the lines and the header agreed on a different expense total. */
  why: "extra_zero" | "missing_zero" | "qty_rate" | "lines_sum";
}

export interface SheetChecks {
  /** Memo: cash + online + expenses = total. Vegetable sheet: lines + labour = total. null when a number is missing. */
  sums_ok: boolean | null;
  /** Memo: the lines add up to the expense total. Vegetable sheet: every line's quantity × rate = amount. */
  lines_ok: boolean | null;
  /** Lines whose numbers don't agree (vegetable sheet: quantity × rate ≠ amount). */
  bad_lines: number[];
  fixes: SheetFix[];
}

/** True when every check that could run passed, so the read can be trusted more. */
export function checksPass(c: SheetChecks): boolean {
  return c.sums_ok !== false && c.lines_ok !== false && c.bad_lines.length === 0 && (c.sums_ok !== null || c.lines_ok !== null);
}

/** Higher is better; used to pick between two readers' answers for the same photo. */
export function checksScore(c: SheetChecks, unsure: number): number {
  return (c.sums_ok ? 4 : c.sums_ok === null ? 1 : 0) + (c.lines_ok ? 2 : c.lines_ok === null ? 1 : 0) - c.bad_lines.length - c.fixes.length * 0.5 - unsure * 0.1;
}

// ---------------- Closing memo ----------------

const MEMO_FIELDS = ["total", "cash", "online", "expenses_total"] as const;

function memoSums(m: MemoReadResult) {
  const { total, cash, online, expenses_total } = m;
  const sums_ok = total !== null && cash !== null && online !== null && expenses_total !== null ? cash + online + expenses_total === total : null;
  const linesSum = m.lines.reduce((s, l) => s + l.amount, 0);
  const lines_ok = m.lines.length && expenses_total !== null ? linesSum === expenses_total : null;
  return { sums_ok, lines_ok, linesSum };
}

/** A tick mark ("1000L") read as a 0 makes a number ten times too big; a dropped 0 makes it ten times too small. */
function tenfold(v: number): { to: number; why: SheetFix["why"] }[] {
  const out: { to: number; why: SheetFix["why"] }[] = [];
  if (v % 1000 === 0 && v >= 1000) out.push({ to: v / 10, why: "extra_zero" });
  out.push({ to: v * 10, why: "missing_zero" });
  return out;
}

/** Checks a memo read and, when exactly one change makes every sum hold, makes it and lists it. */
export function checkMemo(read: MemoReadResult): { result: MemoReadResult; checks: SheetChecks } {
  const m: MemoReadResult = { ...read, lines: read.lines.map((l) => ({ ...l })), unsure: [...read.unsure] };
  const first = memoSums(m);
  const fixes: SheetFix[] = [];
  if (first.sums_ok === false || first.lines_ok === false) {
    type Cand = { fix: SheetFix; apply: (x: MemoReadResult) => void };
    const cands: Cand[] = [];
    for (const f of MEMO_FIELDS) {
      const v = m[f];
      if (v === null) continue;
      for (const c of tenfold(v)) cands.push({ fix: { field: f, from: v, to: c.to, why: c.why }, apply: (x) => void (x[f] = c.to) });
    }
    m.lines.forEach((l, i) => {
      for (const c of tenfold(l.amount)) cands.push({ fix: { field: `line:${i}`, from: l.amount, to: c.to, why: c.why }, apply: (x) => void (x.lines[i].amount = c.to) });
    });
    // The lines and the header (total − cash − online) agree with each other, only the written expense total doesn't.
    if (m.expenses_total !== null && m.lines.length && first.linesSum !== m.expenses_total) {
      const to = first.linesSum;
      cands.push({ fix: { field: "expenses_total", from: m.expenses_total, to, why: "lines_sum" }, apply: (x) => void (x.expenses_total = to) });
    }
    const works = cands.filter((c) => {
      const x: MemoReadResult = { ...m, lines: m.lines.map((l) => ({ ...l })) };
      c.apply(x);
      const s = memoSums(x);
      // Every check that can run must pass, and at least the one that failed must now run.
      return s.sums_ok !== false && s.lines_ok !== false && (s.sums_ok === true || s.lines_ok === true);
    });
    // Only fix when the answer is clear: one change, not several that would each "work".
    if (works.length === 1) {
      works[0].apply(m);
      fixes.push(works[0].fix);
    }
  }
  const after = memoSums(m);
  const unsure = new Set<MemoField>(m.unsure);
  for (const f of fixes) unsure.add(f.field.startsWith("line:") ? "lines" : (f.field as MemoField));
  if (after.sums_ok === false) for (const f of MEMO_FIELDS) unsure.add(f);
  if (after.lines_ok === false) {
    unsure.add("lines");
    unsure.add("expenses_total");
  }
  m.unsure = (["date", "total", "cash", "online", "expenses_total", "lines"] as const).filter((f) => unsure.has(f));
  return { result: m, checks: { sums_ok: after.sums_ok, lines_ok: after.lines_ok, bad_lines: [], fixes } };
}

// ---------------- Morning vegetable sheet ----------------

/**
 * The rows printed on the vegetable shop's sheet, top to bottom, as the shop prints them (Devanagari),
 * how they are said, and the morning-list item each one is. Labour (मजूरी) and the total come after them.
 */
export const VEG_SHEET_ROWS: { printed: string; says: string; item: string }[] = [
  { printed: "बटाका", says: "Batata", item: "Aloo / Potato" },
  { printed: "कांदा", says: "Kanda", item: "Kanda / Onion" },
  { printed: "धनीया", says: "Dhaniya", item: "Dhaniya / Coriander" },
  { printed: "हरा लसन", says: "Hara Lasan", item: "Lilo Lasan / Green Garlic" },
  { printed: "सुका लसन", says: "Suka Lasan", item: "Lasan / Garlic" },
  { printed: "हरा कांदा", says: "Hara Kanda", item: "Lilo Kando / Green Onion" },
  { printed: "कोबी", says: "Kobi", item: "Kobis / Cabbage" },
  { printed: "फलावर", says: "Flower", item: "Gobi / Cauliflower" },
  { printed: "टामेटा", says: "Tameta", item: "Tomato" },
  { printed: "सिमला मिर्च", says: "Simla Mirch", item: "Simla Mirch / Capsicum" },
  { printed: "अदरक", says: "Adrak", item: "Adrak / Ginger" },
  { printed: "हरी मिर्च", says: "Hari Mirch", item: "Hari Mirch / Green Chilli" },
  { printed: "काकडी", says: "Kakdi", item: "Kakdi / Cucumber" },
  { printed: "बीट", says: "Beet", item: "Beet / Beetroot" },
  { printed: "स्टाफ भाजी", says: "Staff Bhaji", item: "Staff Bhaji / Staff Vegetables" },
  { printed: "दुधी", says: "Dudhi", item: "Dudhi / Gourd" },
  { printed: "सिंग", says: "Sing", item: "Singdana / Peanuts" },
  { printed: "लींबु", says: "Limbu", item: "Limbu / Lemon" },
  { printed: "कढीपत्ता", says: "Kadhi Patta", item: "Kadhi Patta / Curry Leaves" },
  { printed: "मेती", says: "Methi", item: "Methi / Fenugreek" },
  { printed: "कोडा", says: "Koda", item: "Koda" },
  { printed: "पालक", says: "Palak", item: "Palak / Spinach" },
  { printed: "गाजर", says: "Gajar", item: "Gajar / Carrot" },
  { printed: "बीन्स", says: "Beans", item: "Beans" },
];
export const LABOUR_ITEM = "Majuri / Labour";

const norm = (s: string) => s.toLowerCase().normalize("NFC").replace(/[^\p{L}\p{N}]/gu, "");

/** The morning-list item for a row name as a reader gave it ("Hara lasan", "हरा लसन", "Green Garlic", "Lilo Lasan / Green Garlic"). */
export function vegItemFor(row: string): string {
  const n = norm(row);
  if (!n) return "Others";
  for (const r of VEG_SHEET_ROWS) if (norm(r.says) === n || norm(r.printed) === n || norm(r.item) === n) return r.item;
  for (const i of MORNING_ITEMS) if (i.name.split("/").some((part) => norm(part) === n)) return i.name;
  // Common other spellings.
  const alias: Record<string, string> = {
    aloo: "Aloo / Potato", bataka: "Aloo / Potato", onion: "Kanda / Onion", kando: "Kanda / Onion", dhania: "Dhaniya / Coriander",
    kothmir: "Dhaniya / Coriander", haralasun: "Lilo Lasan / Green Garlic", sukalasun: "Lasan / Garlic", lasan: "Lasan / Garlic", lasun: "Lasan / Garlic",
    harakando: "Lilo Kando / Green Onion", kobis: "Kobis / Cabbage", cabbage: "Kobis / Cabbage", flowar: "Gobi / Cauliflower", phool: "Gobi / Cauliflower",
    tamatar: "Tomato", tamato: "Tomato", simla: "Simla Mirch / Capsicum", shimlamirch: "Simla Mirch / Capsicum", capsicum: "Simla Mirch / Capsicum",
    adu: "Adrak / Ginger", ginger: "Adrak / Ginger", mirchi: "Hari Mirch / Green Chilli", harimirchi: "Hari Mirch / Green Chilli", kakdi: "Kakdi / Cucumber",
    singdana: "Singdana / Peanuts", peanuts: "Singdana / Peanuts", limbu: "Limbu / Lemon", lemon: "Limbu / Lemon", nimbu: "Limbu / Lemon",
    kadipatta: "Kadhi Patta / Curry Leaves", kadhipatta: "Kadhi Patta / Curry Leaves", meti: "Methi / Fenugreek", methi: "Methi / Fenugreek",
    carrot: "Gajar / Carrot", staff: "Staff Bhaji / Staff Vegetables", staffbhaji: "Staff Bhaji / Staff Vegetables", majuri: LABOUR_ITEM, labour: LABOUR_ITEM,
  };
  if (alias[n]) return alias[n];
  // Anything else stays as the reader wrote it, and is saved under Others.
  return row.trim().slice(0, 60);
}

export interface VegLine {
  /** The row name as read. */
  row: string;
  /** The morning-list item it is saved as. */
  item: string;
  /** Kilos, bunches or bags, as written. */
  qty: number | null;
  /** Paise per unit, when written. */
  rate: number | null;
  /** Paise. */
  amount: number;
}
export type VegField = "date" | "lines" | "labour" | "total";
export interface VegSheetResult {
  date: string | null;
  lines: VegLine[];
  /** मजूरी, paise. */
  labour: number | null;
  /** टोटल, paise. */
  total: number | null;
  unsure: VegField[];
  note: string | null;
}

/** Within a rupee: rates like 1.5 kg × 70 round. */
const qtyRateOk = (l: VegLine) => l.qty === null || l.rate === null || Math.abs(Math.round(l.qty * l.rate) - l.amount) <= 100;

function vegSums(s: VegSheetResult) {
  const sum = s.lines.reduce((a, l) => a + l.amount, 0) + (s.labour ?? 0);
  const sums_ok = s.total === null || !s.lines.length ? null : sum === s.total;
  const priced = s.lines.filter((l) => l.qty !== null && l.rate !== null);
  const bad_lines = s.lines.flatMap((l, i) => (qtyRateOk(l) ? [] : [i]));
  return { sums_ok, lines_ok: priced.length ? bad_lines.length === 0 : null, bad_lines };
}

/** Checks a vegetable sheet read: each line's quantity × rate, and the lines + labour against the total. */
export function checkVegSheet(read: VegSheetResult): { result: VegSheetResult; checks: SheetChecks } {
  const s: VegSheetResult = { ...read, lines: read.lines.map((l) => ({ ...l })), unsure: [...read.unsure] };
  const fixes: SheetFix[] = [];
  const first = vegSums(s);
  if (first.sums_ok === false) {
    type Cand = { fix: SheetFix; apply: (x: VegSheetResult) => void; strong: boolean };
    const cands: Cand[] = [];
    s.lines.forEach((l, i) => {
      // An amount that doesn't match its own quantity × rate is the first suspect.
      if (!qtyRateOk(l)) {
        const to = Math.round(l.qty! * l.rate!);
        cands.push({ fix: { field: `line:${i}`, from: l.amount, to, why: "qty_rate" }, apply: (x) => void (x.lines[i].amount = to), strong: true });
      }
      for (const c of tenfold(l.amount)) cands.push({ fix: { field: `line:${i}`, from: l.amount, to: c.to, why: c.why }, apply: (x) => void (x.lines[i].amount = c.to), strong: false });
    });
    for (const f of ["labour", "total"] as const) {
      const v = s[f];
      if (v === null) continue;
      for (const c of tenfold(v)) cands.push({ fix: { field: f, from: v, to: c.to, why: c.why }, apply: (x) => void (x[f] = c.to), strong: false });
    }
    const works = cands.filter((c) => {
      const x: VegSheetResult = { ...s, lines: s.lines.map((l) => ({ ...l })) };
      c.apply(x);
      return vegSums(x).sums_ok === true;
    });
    const strong = works.filter((c) => c.strong);
    const pick = strong.length === 1 ? strong[0] : works.length === 1 ? works[0] : null;
    if (pick) {
      pick.apply(s);
      fixes.push(pick.fix);
    }
  }
  const after = vegSums(s);
  const unsure = new Set<VegField>(s.unsure);
  for (const f of fixes) unsure.add(f.field.startsWith("line:") ? "lines" : (f.field as VegField));
  if (after.sums_ok === false) unsure.add("total");
  if (after.bad_lines.length) unsure.add("lines");
  s.unsure = (["date", "lines", "labour", "total"] as const).filter((f) => unsure.has(f));
  return { result: s, checks: { sums_ok: after.sums_ok, lines_ok: after.lines_ok, bad_lines: after.bad_lines, fixes } };
}
