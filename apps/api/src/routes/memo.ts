import { Hono } from "hono";
import type { AppEnv } from "../env";
import { requireRole } from "../lib/auth";
import { HttpError, requireDate } from "../lib/http";
import { MemoError } from "../lib/memo";
import { engineOf, readSheet } from "../lib/sheets";
import { getFile } from "../lib/files";
import type { Context } from "hono";
import { z } from "zod";

const KEY_RE = /^\d{4}-\d{2}-\d{2}\/[a-z_]+-[0-9a-f]{16}\.(jpg|png|webp)$/;
const MEDIA = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" } as const;
/** A Claude read costs money, so a day's sheets can be read a few times at most. Workers AI reads are free but still capped. */
const MAX_READS_PER_DAY = { claude: 6, ai: 20 } as const;

export const memo = new Hono<AppEnv>();
memo.use("*", requireRole("owner", "manager"));

/** Phone reads are free, but still cap them so a stuck button can't fill the table. */
const MAX_PHONE_SAVES_PER_DAY = 30;

/**
 * Memo reading always works. The server reads it with Claude when it has an Anthropic key, otherwise with
 * Workers AI (free). Without either, the phone reads it with free OCR (Tesseract) and sends the numbers here to keep.
 */
memo.get("/status", (c) => c.json({ available: true, engine: engineOf(c.env) }));

const Paise = z.number().int().min(0).max(1_000_000_000).nullable();
const PhoneRead = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  total: Paise,
  cash: Paise,
  online: Paise,
  expenses_total: Paise,
  lines: z.array(z.object({ label: z.string().max(80), amount: z.number().int().min(0).max(1_000_000_000) })).max(60),
  unsure: z.array(z.enum(["date", "total", "cash", "online", "expenses_total", "lines"])).max(6),
  note: z.string().max(300).nullable(),
});

/** Keeps a read the phone made with free OCR, so the day shows it later like a Claude read. */
memo.post("/save", async (c) => {
  const b = await c.req.json<{ business_date?: string; photo_key?: string; kind?: string; result?: unknown }>();
  const date = requireDate(b.business_date);
  const key = b.photo_key ?? "";
  if (!KEY_RE.test(key)) throw new HttpError(422, "invalid", { field: "photo_key" });
  const parsed = PhoneRead.safeParse(b.result);
  if (!parsed.success) throw new HttpError(422, "invalid", { field: "result" });
  const used = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM memo_reads WHERE business_date = ? AND model = 'phone-ocr'")
    .bind(date)
    .first<{ n: number }>();
  if ((used?.n ?? 0) >= MAX_PHONE_SAVES_PER_DAY) throw new HttpError(429, "too_many_reads");
  const kind = b.kind === "monthly" ? "monthly" : "daily";
  const ins = await c.env.DB.prepare(
    "INSERT INTO memo_reads (business_date, kind, photo_key, model, status, result, created_by) VALUES (?, ?, ?, 'phone-ocr', 'ok', ?, ?)",
  )
    .bind(date, kind, key, JSON.stringify(parsed.data), c.get("user").id)
    .run();
  return c.json({ id: ins.meta.last_row_id, result: parsed.data });
});

/** The latest successful read for a day, if any. */
memo.get("/:date", async (c) => {
  const date = requireDate(c.req.param("date"));
  const row = await c.env.DB.prepare(
    "SELECT id, photo_key, model, result, created_at FROM memo_reads WHERE business_date = ? AND status = 'ok' AND kind != 'veg' ORDER BY id DESC LIMIT 1",
  )
    .bind(date)
    .first<{ id: number; photo_key: string; model: string | null; result: string; created_at: string }>();
  return c.json({ read: row ? { ...row, result: JSON.parse(row.result) } : null });
});

/** Reads a photo on the server and keeps the read. kind: daily or monthly memo, or veg (the morning vegetable sheet). */
async function serverRead(c: Context<AppEnv>, sheet: "memo" | "veg") {
  const b = await c.req.json<{ business_date?: string; photo_key?: string; kind?: string }>();
  const date = requireDate(b.business_date);
  const key = b.photo_key ?? "";
  if (!KEY_RE.test(key)) throw new HttpError(422, "invalid", { field: "photo_key" });
  const engine = engineOf(c.env);
  if (engine === "phone") throw new HttpError(409, "memo_unavailable");

  const used = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM memo_reads WHERE business_date = ? AND model IS NOT 'phone-ocr'").bind(date).first<{ n: number }>();
  if ((used?.n ?? 0) >= MAX_READS_PER_DAY[engine]) throw new HttpError(429, "too_many_reads");

  const obj = await getFile(c.env, key);
  if (!obj) throw new HttpError(404, "not_found");
  const ext = key.split(".").pop() as keyof typeof MEDIA;
  const kind = sheet === "veg" ? "veg" : b.kind === "monthly" ? "monthly" : "daily";
  const userId = c.get("user").id;

  try {
    const read = await readSheet(c.env, sheet, { data: obj.body, mediaType: MEDIA[ext] });
    const stored = { ...read.result, checks: read.checks };
    const ins = await c.env.DB.prepare(
      "INSERT INTO memo_reads (business_date, kind, photo_key, model, status, result, created_by) VALUES (?, ?, ?, ?, 'ok', ?, ?)",
    )
      .bind(date, kind, key, read.model, JSON.stringify(stored), userId)
      .run();
    return c.json({ id: ins.meta.last_row_id, result: read.result, checks: read.checks, model: read.model });
  } catch (err) {
    const reason = err instanceof MemoError ? err.message : err instanceof Error ? err.message.slice(0, 200) : "unknown";
    console.error("sheet read failed", sheet, reason);
    await c.env.DB.prepare("INSERT INTO memo_reads (business_date, kind, photo_key, model, status, error, created_by) VALUES (?, ?, ?, ?, 'failed', ?, ?)")
      .bind(date, kind, key, engine, reason, userId)
      .run();
    throw new HttpError(502, "memo_failed");
  }
}

memo.post("/read", (c) => serverRead(c, "memo"));
/** The morning vegetable sheet: its lines become the shopping trip's bills, after the manager checks them. */
memo.post("/veg/read", (c) => serverRead(c, "veg"));
