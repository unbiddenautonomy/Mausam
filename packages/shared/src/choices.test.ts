import { describe, expect, it } from "vitest";
import { NO_PAIRS, pairsOf, pairVariations } from "./choices";

const show = (vs: { name: string; price: number }[] | null) => vs?.map((v) => `${v.name} ${v.price / 100}`);

describe("Item Master choice pairs", () => {
  it("makes every mix, the plain one first at the item's price", () => {
    expect(pairVariations(30000, NO_PAIRS)).toBeNull();
    expect(show(pairVariations(30000, { half: null, butter: null, jain: true }))).toEqual(["Regular 300", "Jain 300"]);
    expect(show(pairVariations(28000, { half: 18000, butter: null, jain: true }))).toEqual(["Full 280", "Half 180", "Full Jain 280", "Half Jain 180"]);
    // Pulav: Oil ₹300, Butter ₹370, Half ₹200 → Half Butter ₹270.
    expect(show(pairVariations(30000, { half: 20000, butter: 37000, jain: false }))).toEqual(["Full Oil 300", "Half Oil 200", "Full Butter 370", "Half Butter 270"]);
    expect(pairVariations(30000, { half: 20000, butter: 37000, jain: true })).toHaveLength(8);
  });

  it("reads the menu's variations back as ticked pairs", () => {
    expect(pairsOf(30000, null)).toEqual(NO_PAIRS);
    expect(pairsOf(28000, [{ name: "Full", price: 28000 }, { name: "Half", price: 18000 }, { name: "Full Jain", price: 28000 }, { name: "Half Jain", price: 18000 }]))
      .toEqual({ half: 18000, butter: null, jain: true });
    expect(pairsOf(33000, [{ name: "Oil", price: 33000 }, { name: "Jain Oil", price: 33000 }, { name: "Butter", price: 37000 }, { name: "Jain Butter", price: 37000 }]))
      .toEqual({ half: null, butter: 37000, jain: true });
    expect(pairsOf(30000, [{ name: "Regular", price: 30000 }, { name: "Jain", price: 30000 }])).toEqual({ half: null, butter: null, jain: true });
    const pulav = { half: 20000, butter: 37000, jain: true };
    expect(pairsOf(30000, pairVariations(30000, pulav))).toEqual(pulav);
  });

  it("leaves other choices as typed", () => {
    expect(pairsOf(500, [{ name: "1 pc", price: 500 }, { name: "2 pcs", price: 1000 }])).toBeNull();
    expect(pairsOf(30000, [{ name: "Regular", price: 30000 }, { name: "Jain", price: 32000 }])).toBeNull();
    expect(pairsOf(30000, [{ name: "Full", price: 28000 }, { name: "Half", price: 18000 }])).toBeNull();
  });
});
