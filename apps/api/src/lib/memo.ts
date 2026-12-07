// Reads a photo of the handwritten closing memo with Claude and returns the numbers on it.
// The result is only a suggestion: the manager's typed numbers stay the record.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { VEG_SHEET_ROWS } from "@mausam/shared";

const Amount = z.number().nullable().describe("Amount in rupees as written, or null if it isn't on the memo or can't be read");

export const MemoSchema = z.object({
  date: z.string().nullable().describe("Date written on the memo as YYYY-MM-DD, or null"),
  total: Amount.describe("Total counter / total sale for the day, in rupees, or null"),
  cash: Amount.describe("Cash left in the counter at closing, in rupees, or null"),
  online: Amount.describe("Online / UPI / card payments, in rupees, or null"),
  expenses_total: Amount.describe("Total of expenses paid from the counter, in rupees, or null"),
  lines: z
    .array(z.object({ label: z.string().describe("What the expense was for, transliterated into English letters"), amount: z.number().describe("Rupees") }))
    .describe("Each expense line written on the memo, in order"),
  unsure: z.array(z.enum(["date", "total", "cash", "online", "expenses_total", "lines"])).describe("Fields you could not read with confidence"),
  note: z.string().nullable().describe("One short sentence about anything unclear, or null"),
});
export type MemoRead = z.infer<typeof MemoSchema>;

export const VegSchema = z.object({
  date: z.string().nullable().describe("Date written at the top as YYYY-MM-DD, or null"),
  lines: z
    .array(
      z.object({
        row: z.string().describe("The printed row's name, as given in the list (for example Hara Lasan)"),
        qty: z.number().nullable().describe("Quantity written in the first column, or null"),
        rate: z.number().nullable().describe("Rate in rupees written in the middle column, or null"),
        amount: z.number().describe("Amount in rupees in the last column"),
      }),
    )
    .describe("Every row with handwriting, top to bottom"),
  labour: Amount.describe("मजूरी (labour) amount in rupees, or null"),
  total: Amount.describe("टोटल (total) in rupees, or null"),
  unsure: z.array(z.enum(["date", "lines", "labour", "total"])).describe("Fields you could not read with confidence"),
  note: z.string().nullable().describe("One short sentence about anything unclear, or null"),
});
export type VegRead = z.infer<typeof VegSchema>;

export type SheetKind = "memo" | "veg";

// What both sheets look like, learned from the restaurant's real photos. Shared by every reader (Claude and Workers AI).
const HANDWRITING = `Handwriting notes for this restaurant's managers:
- A tick or "L"-shaped mark right after a number (like "1000L" or "1800✓") is a check mark, not a digit. Never read it as 0, 1 or 6.
- The digit 4 is often written like "H" or "ч". 1 may have a long flag at the top and look like 7; 7 usually has no cross bar.
- "/-" after a number just ends it. Commas are thousands (Indian style, 1,34,240 = 134240).
- Handwriting often sits half a row above or below the printed line it belongs to. Match each number to the nearest printed label and use the sums below to check.
- Ignore struck-out figures; read the number written over or next to them.
- Write every number exactly as written. Never make up a number that isn't on the paper; use null instead. If a digit is unclear, give your best reading and list the field in "unsure".`;

export const MEMO_PROMPT = `This is a photo of the handwritten end-of-day closing memo from an Indian restaurant (a printed "CASH MEMO" form filled in by hand).
At the top the manager writes the day's cash, online (UPI, card, Paytm, PhonePe, GPay) and KK or kharcha (expenses paid from the counter),
and the day's total, often circled. Their rule is: cash + online + expenses = total.
Below, the expenses are listed one per line as a name and an amount (for example Pava, Lasun, Mori, Mix, Chaas, Market, P/Thal, Gas).
"A/D" after a person's name is a staff advance: include it as a line, labelled like "Govind A/D". The lines add up to the expense total.
Words may be in English, Hindi, Gujarati or Kannada, or a mix; give labels in English letters as they are said.
The date is written day first (3/12/26 is 2026-12-03).

${HANDWRITING}`;

export const VEG_PROMPT = `This is a photo of a printed sheet from the vegetable shop (heading "अक्षर पांउभाजी"), filled in by hand for a restaurant's morning vegetables.
The printed rows, top to bottom, are (name to give in brackets):
{ROWS}
After them come मजूरी (labour) and टोटल (total).
Each row's handwriting has up to three numbers, left to right: quantity (kilos, bunches or bags), rate in rupees, and amount in rupees.
Often only the quantity and the amount are written. When both quantity and rate are written, quantity × rate = amount.
All the amounts plus labour add up to the total.
List only rows that have handwriting, using the name in brackets. The date at the top is written day first (6/12/26 is 2026-12-06).

${HANDWRITING}`;

export class MemoError extends Error {}

export type SheetImage = { data: ArrayBuffer; mediaType: "image/jpeg" | "image/png" | "image/webp" };

/** Sends one image to Claude and returns the parsed memo, plus the model that answered. */
export async function readMemo(apiKey: string, model: string, image: SheetImage, fetchImpl?: typeof fetch): Promise<{ read: MemoRead; model: string }> {
  const r = await readWithClaude(apiKey, model, image, "memo", fetchImpl);
  return { read: r.read as MemoRead, model: r.model };
}

/** Sends one image of either sheet to Claude. */
export async function readWithClaude(
  apiKey: string,
  model: string,
  image: SheetImage,
  kind: SheetKind,
  fetchImpl?: typeof fetch, // tests only
): Promise<{ read: MemoRead | VegRead; model: string }> {
  const client = new Anthropic({ apiKey, maxRetries: 2, timeout: 90_000, ...(fetchImpl ? { fetch: fetchImpl } : {}) });
  const response = await client.beta.messages.parse({
    model,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: kind === "memo" ? betaZodOutputFormat(MemoSchema) : betaZodOutputFormat(VegSchema) },
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: image.mediaType, data: toBase64(image.data) } },
          { type: "text", text: promptFor(kind) },
        ],
      },
    ],
  });
  if (response.stop_reason === "refusal") throw new MemoError("refused");
  if (response.stop_reason === "max_tokens") throw new MemoError("truncated");
  if (!response.parsed_output) throw new MemoError("unparsed");
  return { read: response.parsed_output as MemoRead | VegRead, model: response.model };
}

export function promptFor(kind: SheetKind): string {
  if (kind === "memo") return MEMO_PROMPT;
  return VEG_PROMPT.replace("{ROWS}", VEG_SHEET_ROWS.map((r) => `${r.printed} (${r.says})`).join(", "));
}

export function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Converts the model's rupee amounts to paise, as everything else in the app uses. */
export function memoToPaise(r: MemoRead) {
  const p = (v: number | null) => (v === null || !Number.isFinite(v) ? null : Math.round(v * 100));
  return {
    date: r.date && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : null,
    total: p(r.total),
    cash: p(r.cash),
    online: p(r.online),
    expenses_total: p(r.expenses_total),
    lines: r.lines.map((l) => ({ label: l.label, amount: p(l.amount) ?? 0 })),
    unsure: r.unsure,
    note: r.note,
  };
}
