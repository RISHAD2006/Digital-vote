# Phase 1 status (accurate)

**Verification level:** JavaScript files pass `node --check`; every element ID and base function the new JS depends on was cross-checked against `index.html`. The SQL has been read through but **never executed** (no PostgreSQL or Supabase was available), and the UI was **never run in a browser**. Expect to fix some bugs on first run. The full workflow in the brief (create election ... students view results) is **untested**; `tests/test-cases.md` is the script to run it.

## Comparison with the original README requirements
| Requirement | State |
|---|---|
| Email OTP login, student + admin, sessions | Written (`dv-backend.js`). Code is typed into the old password field. |
| One person one vote (DB) | `voter_status` primary key + `cast_vote`. |
| Secret ballot | `ballots` has no voter column, no policy, no grants; audit entry for a vote has no actor. |
| Hash chain, `verify_chain`, receipt, `verify_receipt` | Written; Chain Check admin page and Verify Receipt student page added. |
| Time window, eligibility, results locked | In `cast_vote` / `get_results`. |
| NOTA | Trigger adds it to every position. |
| Nominations + approve/reject | `nominations` table, `submit_nomination`, `review_nomination` (creates candidate), student page, admin panel. |
| Election calendar | Date columns, edit dialog, Calendar page (list view, not a graphic timeline). |
| Suspicious login detection | `login_attempts`, `log_login_attempt`, admin Security panel. |
| Admin: election/position/candidate CRUD, photo upload, CSV import, student mgmt | Written and wired. Admin election "view" icon replaced by Positions. |
| Live turnout | Voting Monitor, polling every 10 s (no Realtime). |
| Results dashboard, charts, winner, % , turnout, publish, CSV export | Written (Chart.js, real data). |
| Audit logs | Triggers + `get_audit_logs`. |
| Profile management | Name, student ID, department, year saved to `profiles`. |
| `id_verified` | Column exists, defaults true; Phase 2 will drive it. |

## Known gaps and limitations
- Untested (see above).
- The 5-failures lock is only reported to the user and the admin list; **the login form does not block a locked email** (Supabase's own OTP rate limits apply). Failures are logged by the browser, so a determined attacker can skip logging.
- Profile photo upload is still local to the page (not saved). The bell icon and Settings page are still prototype-only.
- Landing page hero counters/"About" figures are still static marketing text. Student-facing "vote history" shows what the session just voted; it is not reloaded after a refresh (the secret ballot design does not store it by voter; use the receipt page).
- Per-department turnout chart replaced by per-election charts (department data is optional in the import).
- Receipt codes reveal the choices to anyone who holds the code and is logged in.
- Positions/candidates are locked once any ballot exists (by design).
- Free Supabase mail is rate limited; see README.
- Phase 2 items are all pending (`docs/phase2-pending.md`).

## Changes to the requested structure
`assets/js/config.js` (placeholder keys, safe to commit), `assets/js/dv-backend.js`, `assets/js/dv-admin.js`, `docs/original-spec.md` (your README) were added; `assets/css` is empty (the CSS stays inside `index.html`).
