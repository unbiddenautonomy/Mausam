// Item Master's choice pairs: tick Half / Full, Oil / Butter or Regular / Jain on an item, and the POS asks for each
// ticked pair as a row of two buttons. They're kept as the item's variations (one per mix, each with its own price),
// so billing, reports and the bill check work exactly as for any other variation.

/** A variation: its name and its price in paise (it replaces the item's price). */
export interface PairOption { name: string; price: number }

/** Which pairs an item has. Full, Oil and Regular cost the item's price; Half and Butter have their own (paise). */
export interface ChoicePairs {
  /** Half's price, or null for no Half / Full. */
  half: number | null;
  /** Butter's price, or null for no Oil / Butter. */
  butter: number | null;
  /** Regular / Jain, at the same price. */
  jain: boolean;
}

export const NO_PAIRS: ChoicePairs = { half: null, butter: null, jain: false };

export const hasPairs = (p: ChoicePairs) => p.half !== null || p.butter !== null || p.jain;

/**
 * The variations for the ticked pairs: every mix, the plain one (Full, Oil, Regular) first at the item's price.
 * Half and Butter add up: Half Butter is Half's price plus what Butter adds to Full. Null when nothing is ticked.
 */
export function pairVariations(price: number, p: ChoicePairs): PairOption[] | null {
  if (!hasPairs(p)) return null;
  const sizes = p.half !== null ? [["Full", 0], ["Half", p.half - price]] as const : [["", 0]] as const;
  const fats = p.butter !== null ? [["Oil", 0], ["Butter", p.butter - price]] as const : [["", 0]] as const;
  // Regular / Jain on its own says "Regular"; mixed with another pair, the plain one just leaves Jain out.
  const alone = p.half === null && p.butter === null;
  const kinds = p.jain ? [[alone ? "Regular" : "", 0], ["Jain", 0]] as const : [["", 0]] as const;
  const out: PairOption[] = [];
  for (const [k] of kinds) for (const [f, fx] of fats) for (const [s, sx] of sizes) {
    out.push({ name: [s, f, k].filter(Boolean).join(" "), price: Math.max(0, price + sx + fx) });
  }
  return out;
}

/** A variation's name as a set of words, ignoring case, order and "Regular" (e.g. "Jain Oil" = "Oil Jain"). */
const key = (name: string) => name.toLowerCase().split(/\s+/).filter((w) => w && w !== "regular").sort().join(" ");

/**
 * Reads an item's variations back as ticked pairs, for the Item Master form. NO_PAIRS for none; null when they're
 * something else (e.g. "1 pc" / "2 pcs", or Jain at a different price), so the form keeps them as typed choices.
 */
export function pairsOf(price: number, variations: PairOption[] | null | undefined): ChoicePairs | null {
  if (!variations?.length) return NO_PAIRS;
  const have = new Map(variations.map((v) => [key(v.name), v.price]));
  if (have.size !== variations.length) return null;
  for (const half of [false, true]) for (const butter of [false, true]) for (const jain of [false, true]) {
    const halfP = half ? have.get(key("Half")) ?? have.get(key("Half Oil")) : null;
    const butterP = butter ? have.get(key("Butter")) ?? have.get(key("Full Butter")) : null;
    if (halfP === undefined || butterP === undefined) continue;
    const p: ChoicePairs = { half: halfP, butter: butterP, jain };
    const want = pairVariations(price, p);
    if (want && want.length === have.size && want.every((w) => have.get(key(w.name)) === w.price)) return p;
  }
  return null;
}
