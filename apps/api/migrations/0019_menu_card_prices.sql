-- Prices from the printed menu card (photo, 29-11-2026), where the POS differed. Everything else already matched.
-- * Special Pav Bhaji (Oil): ₹300 (was ₹270), Regular and Jain.
-- * Green Pav Bhaji's Butter choice: ₹380 (was ₹370), and the hidden Green Butter Pav Bhaji with it.
-- * Manchurian Half ₹200 and Chinese Bhel Half ₹210 (were ₹100 under Full; the card says ₹50).
-- * Masala Pav (Amul Butter), hidden: ₹370 (was ₹350).

UPDATE menu_items SET price = 30000,
  variations = CASE WHEN variations IS NULL THEN NULL ELSE json_array(json_object('name', 'Regular', 'price', 30000), json_object('name', 'Jain', 'price', 30000)) END,
  updated_at = datetime('now')
WHERE name = 'Special Pav Bhaji (Oil)' AND price = 27000;

UPDATE menu_items SET variations = json_array(
    json_object('name', 'Oil', 'price', price), json_object('name', 'Jain Oil', 'price', price),
    json_object('name', 'Butter', 'price', 38000), json_object('name', 'Jain Butter', 'price', 38000)),
  updated_at = datetime('now')
WHERE name = 'Green Pav Bhaji' AND json_extract(variations, '$[2].name') = 'Butter' AND json_extract(variations, '$[2].price') = 37000;

UPDATE menu_items SET price = 38000,
  variations = json_array(json_object('name', 'Regular', 'price', 38000), json_object('name', 'Jain', 'price', 38000)),
  updated_at = datetime('now')
WHERE name = 'Green Butter Pav Bhaji (Amul Butter)' AND price = 37000;

UPDATE menu_items SET variations = json_array(
    json_object('name', 'Full', 'price', price), json_object('name', 'Half', 'price', price - 5000),
    json_object('name', 'Full Jain', 'price', price), json_object('name', 'Half Jain', 'price', price - 5000)),
  updated_at = datetime('now')
WHERE name IN ('Manchurian', 'Chinese Bhel') AND json_extract(variations, '$[1].name') = 'Half'
  AND json_extract(variations, '$[1].price') = price - 10000;

UPDATE menu_items SET price = 37000, updated_at = datetime('now') WHERE name = 'Masala Pav (Amul Butter)' AND price = 35000;
