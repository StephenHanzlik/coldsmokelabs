-- The Plan form no longer asks for each member's phone number or emergency
-- contact (frontend/src/api/planForm.ts), so remove the ones already saved in
-- plan drafts rather than leave them in the database. Names stay. The
-- checklists the form dropped are left to the browser, which moves their
-- notes into the new notes fields when it next loads each draft.
UPDATE plans
SET draft = jsonb_set(draft, '{group}', (
    SELECT coalesce(jsonb_agg(
        CASE WHEN jsonb_typeof(m) = 'object' THEN m - 'contact' - 'emergency_contact' ELSE m END
        ORDER BY ord
    ), '[]'::jsonb)
    FROM jsonb_array_elements(draft -> 'group') WITH ORDINALITY AS g(m, ord)
))
WHERE jsonb_typeof(draft -> 'group') = 'array'
  AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(draft -> 'group') AS g(m)
    WHERE jsonb_typeof(m) = 'object' AND (m ? 'contact' OR m ? 'emergency_contact')
  );
