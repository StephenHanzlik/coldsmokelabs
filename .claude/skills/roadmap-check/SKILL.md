---
name: roadmap-check
description: Check a change or a plan in the companion repo against docs/roadmap.md — its filter (the product's principles), the current phase and its gates, and its "What not to do" list. Reports findings and changes nothing. Use when the user types /roadmap-check, before a PR that touches the architecture, the path model, Buddy Check, or a screen's design, or when asked whether work fits the roadmap.
---

# /roadmap-check: does this work fit the roadmap?

A review, not an edit. Read, compare, and report. Change no files.

## 1. Read the sources, fresh each time

Never answer from memory of these files; they change.

- `docs/roadmap.md`, whole.
- `PRODUCT.md`'s Product Principles.
- The docs the roadmap points to for the area in question
  (`docs/avalanche-path-model.md`, `docs/com4flowpy-plan.md`,
  `docs/buddy-check.md`, `docs/buddy-check-compute-plan.md`, or
  `docs/mobile-app-plan.md`).

## 2. Find what to check

In this order, take the first that applies:

1. What the user names (a PR number, a branch, a file, or a plan in the
   conversation).
2. The current branch's diff against `origin/main`
   (`git diff origin/main...HEAD`, plus uncommitted changes).
3. If there is nothing to check, ask what to check.

For a PR number, read it with `gh pr diff <number>` and `gh pr view`.

## 3. Answer five questions

1. **Which part and phase is it?** The app or the model, and the roadmap
   phase it belongs to. Say if the roadmap has no place for it.
2. **Does it pass the filter?** Go through each principle in the
   roadmap's "The soul" section and PRODUCT.md's principles. Name only the
   ones the change touches, and say how.
3. **Does it skip a gate?** Work from a later phase before an earlier
   phase's gate is met. Examples: changing `DefaultModel` before a
   held-back score exists; showing a model output in the public app
   before Phase 4; calibrating before the Known issue (two slope methods)
   is fixed.
4. **Does it hit "What not to do"?** Quote the line it hits.
5. **Is design time going where the roadmap says?** Use the roadmap's
   surface table: which surface, its mode, and whether the effort is in
   the "Invest" or "Hold back" column.

Also check, where the change touches them:

- Accuracy or safety claims in UI copy, docs, or marketing (none may be
  invented; PRODUCT.md, Evidence on Hand).
- Model changes without a `runout.ModelVersion` bump, or defaults changed
  in one of `backend/internal/runout/model.go` and
  `flowpy-service/app/model.py` but not the other.
- A citation added to a technical note or doc: it names a primary source,
  and anything written from memory is marked to confirm.

## 4. Report

Write in Simplified Technical English (CLAUDE.md). Lead with the verdict
in one line: **Fits**, **Fits with notes**, or **Conflicts**. Then a
table, one row per finding:

| Finding | Roadmap section | What to do |
|---|---|---|

Order the rows by severity: gate skips and "What not to do" hits first,
then filter conflicts, then notes. Keep each row short and cite the
section by its heading.

If the change is right and the roadmap is out of date (the user decided
something new), say so as its own row, and offer to update
`docs/roadmap.md` (and PRODUCT.md, if a principle changed) in the same
PR. Don't update them unasked.
