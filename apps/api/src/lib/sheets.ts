// Reads a photo of either handwritten sheet (the closing memo or the morning vegetable sheet) on the server.
// Free by default: Cloudflare Workers AI vision models, on the Worker's AI binding (no key, free daily allowance).
// With an Anthropic key it asks Claude first, which reads handwriting better.
// Every answer goes through the sheet's own sums (shared/sheets.ts); the first answer whose sums hold wins,
// otherwise the best-scoring one is returned with the doubtful fields marked, for the manager to check.
import { z } from "zod";
import {
  checkMemo,
  checksPass,
  checksScore,
  checkVegSheet,
  vegItemFor,
  type MemoField,
  type MemoReadResult,
  type SheetChecks,
  type VegField,
  type VegSheetResult,
} from "@mausam/shared";
import type { Env } from "../env";
import { MemoError, MemoSchema, promptFor, readWithClaude, toBase64, VegSchema, type SheetImage, type SheetKind } from "./memo";

/** Vision models on Workers AI, best first. Override with the AI_MODELS variable (comma-separated). */
export const DEFAULT_AI_MODELS = ["@cf/meta/llama-4-scout-17b-16e-instruct", "@cf/mistralai/mistral-small-3.1-24b-instruct"];

export type Engine = "claude" | "ai" | "phone";
export function engineOf(env: Env): Engine {
  return env.ANTHROPIC_API_KEY ? "claude" : env.AI ? "ai" : "phone";
}

// ---------- Turning a reader's answer (rupees, sometimes as text) into the app's shape (paise) ----------

/** A number from a reader: 1200, "1,200", "₹1200/-". */
function num(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const s = v.replace(/\/-\s*$/, "").replace(/[^\d.]/g, "");
  if (!/\d/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
function paise(v: unknown): number | null {
  const n = num(v);
  return n === null || n < 0 || n >= 10_000_000 ? null : Math.round(n * 100);
}
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const date = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
function pick<T extends string>(v: unknown, allowed: readonly T[]): T[] {
  return arr(v).filter((x): x is T => typeof x === "string" && (allowed as readonly string[]).includes(x));
}

export function memoFromRaw(raw: unknown): MemoReadResult {
  const r = obj(raw);
  return {
    date: date(r.date),
    total: paise(r.total),
    cash: paise(r.cash),
    online: paise(r.online),
    expenses_total: paise(r.expenses_total),
    lines: arr(r.lines).slice(0, 60).flatMap((l) => {
      const o = obj(l);
      const amount = paise(o.amount);
      const label = text(o.label, 80);
      return amount === null || !label ? [] : [{ label, amount }];
    }),
    unsure: pick<MemoField>(r.unsure, ["date", "total", "cash", "online", "expenses_total", "lines"]),
    note: text(r.note, 300) || null,
  };
}

export function vegFromRaw(raw: unknown): VegSheetResult {
  const r = obj(raw);
  return {
    date: date(r.date),
    lines: arr(r.lines).slice(0, 40).flatMap((l) => {
      const o = obj(l);
      const amount = paise(o.amount);
      const row = text(o.row ?? o.item ?? o.label, 60);
      if (amount === null || amount === 0 || !row) return [];
      const qty = num(o.qty);
      return [{ row, item: vegItemFor(row), qty: qty !== null && qty > 0 && qty < 100_000 ? qty : null, rate: paise(o.rate) || null, amount }];
    }),
    labour: paise(r.labour),
    total: paise(r.total),
    unsure: pick<VegField>(r.unsure, ["date", "lines", "labour", "total"]),
    note: text(r.note, 300) || null,
  };
}

/** Workers AI may answer with an object, or with text around the JSON. */
export function jsonFrom(response: unknown): unknown {
  if (response && typeof response === "object") return response;
  if (typeof response !== "string") throw new MemoError("no_output");
  const t = response.replace(/```(?:json)?/g, "");
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a < 0 || b <= a) throw new MemoError("unparsed");
  try {
    return JSON.parse(t.slice(a, b + 1));
  } catch {
    throw new MemoError("unparsed");
  }
}

type AiRunner = { run(model: string, input: object): Promise<{ response?: unknown } | null> };

/** One Workers AI read. The image goes as a data URI, the shape the vision models take. */
export async function readWithWorkersAI(ai: Ai, model: string, image: SheetImage, kind: SheetKind): Promise<unknown> {
  const schema = z.toJSONSchema(kind === "memo" ? MemoSchema : VegSchema);
  const messages = [
    { role: "system", content: "You read handwritten restaurant sheets from photos. Answer with one JSON object only, no other text." },
    {
      role: "user",
      content: [
        { type: "text", text: `${promptFor(kind)}\n\nAnswer with only a JSON object matching this JSON schema. Amounts are in rupees.\n${JSON.stringify(schema)}` },
        { type: "image_url", image_url: { url: `data:${image.mediaType};base64,${toBase64(image.data)}` } },
      ],
    },
  ];
  const runner = ai as unknown as AiRunner;
  const base = { messages, max_tokens: 2048, temperature: 0 };
  let out: { response?: unknown } | null;
  try {
    out = await runner.run(model, { ...base, response_format: { type: "json_schema", json_schema: schema } });
  } catch (err) {
    // Some models refuse a JSON schema; the prompt already asks for JSON, so ask again without it.
    console.warn("workers ai json mode failed, retrying plain", model, err instanceof Error ? err.message : err);
    out = await runner.run(model, base);
  }
  return jsonFrom(out?.response);
}

// ---------- Reading with every engine there is, and keeping the answer whose sums hold ----------

export type SheetResult<K extends SheetKind> = K extends "memo" ? MemoReadResult : VegSheetResult;
export interface SheetRead<K extends SheetKind> {
  result: SheetResult<K>;
  checks: SheetChecks;
  /** The model whose answer was kept. */
  model: string;
  /** Every model asked, in order. */
  tried: string[];
}

export interface ReadDeps {
  fetch?: typeof fetch; // tests only: stands in for Anthropic
}

/** Most readers asked for one photo. Each Workers AI read is free; a Claude read costs a little. */
const MAX_ATTEMPTS = 3;

export async function readSheet<K extends SheetKind>(env: Env, kind: K, image: SheetImage, deps: ReadDeps = {}): Promise<SheetRead<K>> {
  const attempts: { model: string; read: () => Promise<unknown> }[] = [];
  if (env.ANTHROPIC_API_KEY) {
    const key = env.ANTHROPIC_API_KEY;
    const model = env.MEMO_MODEL || "claude-opus-5-5";
    attempts.push({ model, read: async () => (await readWithClaude(key, model, image, kind, deps.fetch)).read });
  }
  if (env.AI) {
    const ai = env.AI;
    const models = (env.AI_MODELS ?? "").split(",").map((m) => m.trim()).filter(Boolean);
    for (const model of models.length ? models : DEFAULT_AI_MODELS) attempts.push({ model, read: () => readWithWorkersAI(ai, model, image, kind) });
  }
  if (!attempts.length) throw new MemoError("no_reader");

  let best: (SheetRead<K> & { score: number }) | null = null;
  const tried: string[] = [];
  const errors: string[] = [];
  for (const a of attempts.slice(0, MAX_ATTEMPTS)) {
    tried.push(a.model);
    let checked: { result: MemoReadResult | VegSheetResult; checks: SheetChecks };
    try {
      const raw = await a.read();
      checked = kind === "memo" ? checkMemo(memoFromRaw(raw)) : checkVegSheet(vegFromRaw(raw));
    } catch (err) {
      errors.push(`${a.model}: ${err instanceof Error ? err.message.slice(0, 120) : "failed"}`);
      continue;
    }
    const empty =
      kind === "memo"
        ? (() => {
            const m = checked.result as MemoReadResult;
            return m.total === null && m.cash === null && m.online === null && m.expenses_total === null && !m.lines.length;
          })()
        : !(checked.result as VegSheetResult).lines.length;
    if (empty) {
      errors.push(`${a.model}: empty`);
      continue;
    }
    const score = checksScore(checked.checks, checked.result.unsure.length);
    if (!best || score > best.score) best = { result: checked.result as SheetResult<K>, checks: checked.checks, model: a.model, tried, score };
    // The paper's own sums hold: no need to ask another reader.
    if (checksPass(checked.checks) && checked.checks.fixes.length === 0) break;
  }
  if (!best) throw new MemoError(errors.join("; ").slice(0, 300) || "failed");
  const { score: _score, ...out } = best;
  return { ...out, tried };
}
