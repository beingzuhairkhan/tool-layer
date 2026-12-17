# Alcovia Tools

Run `npm install && npm run start:dev` (build once with `npm run build`; production: `npm run start:prod`). Test with `npm test`. The API uses `process.env.PORT || 3000`; open the tester at `http://localhost:3000/`.

## What I found in the data

- Student IDs are consistent as `ST001`-`ST015`, except progress uses `st003` once. Student `ST011` has a leading/trailing-spaced name. Parent and coach links agree across `students.json`, `parents.json`, and `coaches.json`.
- Roadmaps contain 14 of 15 students; `ST015` has no roadmap. Sessions contain a duplicate `S057` and statuses `scheduled`, `completed`, and `cancelled`. `S006` is scheduled but starts before `meta.now`, so it is past.
- Progress has mixed ISO and `DD/MM/YYYY` dates (for example `17/12/2026`) and one lowercase `st003` record. Lowercase student IDs are matched to canonical uppercase IDs; mixed dates are parsed and returned in ISO format for consistent filtering/sorting.
- FAQs contain duplicate/contradictory reschedule and refund entries; the most recently updated copy is preferred. No overlapping future sessions are obvious in the seed data.

## Assumptions

- Authorization intersects `students.json` with parent/coach link files, not union, for the safest result. Teen identity is exact `ST###`. Existing-but-unlinked students are `forbidden`; unknown student IDs are `not_found`.
- Session `past` means `cancelled`, `completed`, or start before `meta.now`; otherwise a scheduled/future session is `upcoming`. Past is descending and upcoming is ascending. Duplicate session IDs use the first record.
- FAQ relevance uses keywords and a strict threshold, never a nearest unrelated match. Internal FAQs are coach-only. Extra args are ignored consistently.
- Rescheduling requires a future scheduled session, at least 12 hours’ notice, a future ISO 8601 timezone datetime, and no student/mentor conflict. The FAQ/data also identifies the winter-break dates (30 Dec–3 Jan); those dates are refused. Failed actions create no log entry.
- Progress accepts strict ISO `YYYY-MM-DD` boundaries, is inclusive, and sorts chronologically. Unparseable data dates are excluded rather than guessed.
- Centralized privacy is in `AuthzService`; every tool dispatch validates it. `meta.now` is the only business clock.
