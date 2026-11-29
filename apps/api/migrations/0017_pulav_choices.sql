-- Pulav is just "Pulav" on the old POS, with the choices asked at the counter (29-11-2026): Oil or Butter, Full or Half.
-- Butter is the old Pulav (Amul Butter)'s price (₹370); Half is ₹100 less than Full for now (the owner sets the real
-- price in Item Master). Past bills keep the name they were billed under.
UPDATE menu_items SET name = 'Pulav', name_hi = 'पुलाव', name_kn = 'ಪುಲಾವ್', updated_at = datetime('now')
WHERE name = 'Pulav (Oil)' AND NOT EXISTS (SELECT 1 FROM menu_items WHERE name = 'Pulav');

UPDATE menu_items SET
  variations = json_array(
    json_object('name', 'Full Oil', 'price', price),
    json_object('name', 'Half Oil', 'price', max(price - 10000, 0)),
    json_object('name', 'Full Butter', 'price', COALESCE((SELECT price FROM menu_items WHERE name = 'Pulav (Amul Butter)'), price + 7000)),
    json_object('name', 'Half Butter', 'price', max(COALESCE((SELECT price FROM menu_items WHERE name = 'Pulav (Amul Butter)'), price + 7000) - 10000, 0))),
  updated_at = datetime('now')
WHERE name = 'Pulav' AND variations IS NULL;
