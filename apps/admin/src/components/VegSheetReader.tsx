import { useEffect, useState } from "react";
import { formatINR, LABOUR_ITEM, MORNING_ITEMS, MORNING_OTHERS, rupeesToPaise, type SheetChecks, type VegSheetResult } from "@mausam/shared";
import { api, ApiError } from "../lib/api";
import { useApi } from "../lib/hooks";
import { useT } from "../lib/session";
import { Icon } from "./Icon";
import { FixNotes, memoEngine, type Engine } from "./MemoReader";
import { ErrorNote, MoneyInput, PhotoInput, Pill, useToast } from "./ui";

interface Row {
  item: string;
  qty: number | null;
  rate: number | null;
  /** Rupees as typed, so the manager can correct it. */
  amount: string;
  keep: boolean;
}

const emojiOf = (item: string) => (MORNING_ITEMS.find((i) => i.name === item) ?? MORNING_OTHERS).emoji;

/**
 * The morning vegetable sheet: a photo is read on the server (Workers AI or Claude), every line and the total are checked,
 * and the manager adds the checked lines to the shopping trip as bills in one go.
 */
export function VegSheetReader({ tripId, onAdded }: { tripId: number; onAdded: () => void }) {
  const t = useT();
  const toast = useToast();
  const cats = useApi<{ categories: { id: number; key: string }[] }>("/categories");
  const [engine, setEngine] = useState<Engine | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "reading" | "failed" | "limit" | "unavailable">("idle");
  const [read, setRead] = useState<{ result: VegSheetResult; checks: SheetChecks } | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => void memoEngine().then(setEngine), []);

  function pickPhoto(key: string | null) {
    setPhoto(key);
    setRead(null);
    setRows([]);
    setState("idle");
  }

  async function readSheet() {
    if (!photo) return;
    setState("reading");
    setError(null);
    try {
      const r = await api<{ result: VegSheetResult; checks: SheetChecks }>("/memo/veg/read", {
        method: "POST",
        json: { business_date: photo.slice(0, 10), photo_key: photo },
      });
      setRead(r);
      const lines: Row[] = r.result.lines.map((l) => ({ item: l.item, qty: l.qty, rate: l.rate, amount: String(l.amount / 100), keep: true }));
      if (r.result.labour) lines.push({ item: LABOUR_ITEM, qty: null, rate: null, amount: String(r.result.labour / 100), keep: true });
      setRows(lines);
      setState("idle");
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "";
      setState(code === "memo_unavailable" ? "unavailable" : code === "too_many_reads" ? "limit" : "failed");
    }
  }

  const kept = rows.map((r, i) => ({ ...r, i, paise: rupeesToPaise(r.amount) })).filter((r) => r.keep && r.paise);
  const sum = kept.reduce((s, r) => s + (r.paise ?? 0), 0);
  const total = read?.result.total ?? null;
  const vegCat = cats.data?.categories.find((c) => c.key === "vegetables") ?? cats.data?.categories[0];

  async function addAll() {
    if (!photo || !vegCat || !kept.length) return;
    setBusy(true);
    setError(null);
    try {
      // One at a time, each with its own client id: a retry after a dropped connection never adds a line twice.
      for (const r of kept) {
        await api("/expenses", {
          method: "POST",
          json: {
            amount: r.paise,
            category_id: vegCat.id,
            mode: "cash",
            trip_id: tripId,
            client_id: `veg-${photo}-${r.i}`.slice(0, 64),
            photo_key: photo,
            has_receipt: true,
            item: r.item,
            // A quantity only means kilos when a rate per kilo was written; a "1" alone is often a bag.
            qty: r.rate !== null && r.qty !== null ? r.qty : null,
            unit: r.rate !== null && r.qty !== null ? "kg" : null,
          },
        });
      }
      toast(t("veg.added", { n: kept.length }));
      pickPhoto(null);
      onAdded();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  const set = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const itemNames = MORNING_ITEMS.map((i) => i.name);

  return (
    <section className="card form">
      <h2>{t("veg.title")}</h2>
      <p className="muted small">{t("veg.help")}</p>
      {engine === "phone" ? (
        <p className="small muted">{t("veg.unavailable")}</p>
      ) : (
        <>
          <PhotoInput label={t("veg.photo")} kind="veg_sheet" value={photo} onChange={pickPhoto} />
          {photo && !read && (
            <button className="btn block" onClick={readSheet} disabled={state === "reading"}>
              <Icon name="sparkle" /> {state === "reading" ? t("veg.reading") : t("veg.read")}
            </button>
          )}
          {state === "failed" && <p className="small bad-text">{t("veg.failed")}</p>}
          {state === "unavailable" && <p className="small muted">{t("veg.unavailable")}</p>}
          {state === "limit" && <p className="small muted">{t("veg.limit")}</p>}
        </>
      )}

      {read && (
        <>
          <p className="small muted">{t("veg.check")}</p>
          <FixNotes
            checks={read.checks}
            label={(f) => (f.startsWith("line:") ? (read.result.lines[Number(f.slice(5))]?.row ?? f) : f === "labour" ? LABOUR_ITEM : t("close.total_counter"))}
          />
          <div className="list">
            {rows.map((r, i) => {
              const paise = rupeesToPaise(r.amount);
              const expected = r.qty !== null && r.rate !== null ? Math.round(r.qty * r.rate) : null;
              const off = expected !== null && paise !== null && Math.abs(expected - paise) > 100;
              return (
                <div className="row" key={i} style={{ alignItems: "flex-start", gap: 8, opacity: r.keep ? 1 : 0.5 }}>
                  <input type="checkbox" checked={r.keep} onChange={(e) => set(i, { keep: e.target.checked })} aria-label={r.item} style={{ marginTop: 14 }} />
                  <span className="grow" style={{ display: "grid", gap: 4, minWidth: 0 }}>
                    <select className="select" value={r.item} onChange={(e) => set(i, { item: e.target.value })} aria-label={t("shopping.what")}>
                      {!itemNames.includes(r.item) && <option value={r.item}>{MORNING_OTHERS.emoji} {r.item}</option>}
                      {itemNames.map((n) => (
                        <option key={n} value={n}>
                          {emojiOf(n)} {n}
                        </option>
                      ))}
                    </select>
                    {r.qty !== null && (
                      <span className="small muted">
                        {t("veg.qty")} {r.qty}
                        {r.rate !== null ? ` × ${formatINR(r.rate)}` : ""}
                      </span>
                    )}
                    {off && <Pill tone="warn">{t("veg.qty_rate", { qty: r.qty!, rate: formatINR(r.rate!), amount: formatINR(expected!) })}</Pill>}
                  </span>
                  <span style={{ width: 130, flex: "none" }}>
                    <MoneyInput value={r.amount} onChange={(v) => set(i, { amount: v })} />
                  </span>
                </div>
              );
            })}
          </div>
          {total === null ? (
            <div className="check warn"><Icon name="alert" /><span className="t">{t("veg.no_total", { sum: formatINR(sum) })}</span></div>
          ) : sum === total ? (
            <div className="check good"><Icon name="check" /><span className="t">{t("veg.total_ok", { total: formatINR(total) })}</span></div>
          ) : (
            <div className="check bad"><Icon name="alert" /><span className="t">{t("veg.total_off", { sum: formatINR(sum), total: formatINR(total) })}</span></div>
          )}
          {read.result.note && <p className="small muted">{read.result.note}</p>}
          <ErrorNote error={error} />
          <button className="btn primary block" onClick={addAll} disabled={busy || !kept.length || !vegCat}>
            <Icon name="plus" /> {t("veg.add", { n: kept.length, amount: formatINR(sum) })}
          </button>
        </>
      )}
    </section>
  );
}
