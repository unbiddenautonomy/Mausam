-- Names as on the counter's old POS (29-11-2026): six items lose an "(Oil)" the old POS never showed. Its own
-- "1 Pav (Oil) (1 pc)" and "Special Pav Bhaji (Oil)" keep theirs. Hindi and Kannada lose the same word. Skipped if an
-- item with the new name already exists. Past bills keep the name they were billed under.
UPDATE menu_items SET name = trim(replace(name, ' (Oil)', '')),
  name_hi = trim(replace(name_hi, ' (तेल)', '')), name_kn = trim(replace(name_kn, ' (ಎಣ್ಣೆ)', '')), updated_at = datetime('now')
WHERE name IN ('Masala Pav (Oil)', 'Green Pav Bhaji (Oil)', 'Paneer Bhaji (Oil)', 'Mysore Dosa (Oil)', 'Paper (Oil)', 'Masala Dosa (Oil)')
  AND NOT EXISTS (SELECT 1 FROM menu_items m WHERE m.name = trim(replace(menu_items.name, ' (Oil)', '')));
