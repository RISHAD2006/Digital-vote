# Digital Vote: Proctored Secure E-Voting System for Colleges

A web-based college election system with verified voters, secret ballots, a tamper-evident vote chain, vote receipts, and live camera/microphone proctoring. It is built entirely on free tools.

> Major project, final semester. Team of 6.

---

## 1. What we are building

| Area | What it does |
|---|---|
| Voter verification | Only students in the admin's uploaded CSV can vote. Login is by college email plus a one-time code (OTP). |
| Secret ballot | "Who voted" and "what was voted" are stored in two separate tables with no link between them. |
| One person, one vote | Enforced by the database (primary key) and by the voting function. |
| Tamper-evident votes | Every ballot stores a SHA-256 hash of the previous ballot (hash chain). Editing any vote breaks the chain. |
| Vote receipt | The voter gets a receipt code and can check later that their vote is in the chain. |
| Live proctoring | The camera and microphone must be on while voting. The system flags: no face, multiple faces, looking away, loud or second voice, tab switch, fullscreen exit. |
| Violation policy | 1st and 2nd violation: warning. 3rd: voting is blocked. The admin reviews the snapshots and either confirms the block or allows a re-vote. |
| Admin panel | Create elections, positions and candidates. Upload voter CSV. View live turnout, review violations, publish results, audit log. |
| Results | Hidden until the election has ended and the admin has published them. Charts plus an export. |
| Privacy | No audio is recorded (volume is measured only). Snapshots are deleted after the election. A consent page is shown first. |

**Honest limitation (say this in the viva):** browser-based proctoring cannot be 100% cheat-proof. The system flags violations and a human admin makes the final decision.

---

## 1b. Additional features (12) and priority

Build the core first (login, vote, hash chain, proctoring). Then take these in the order below. Half-finished features lose marks, so anything that does not make it goes into the report as **Future Work**.

| # | Feature | Priority | How we build it (free) | DB support |
|---|---|---|---|---|
| 12 | **ID verification (KYC-style)** | **Must** | At registration: student uploads ID-card photo + selfie. The browser reads the ID number (Tesseract.js OCR) and compares the selfie with the card photo (face-api.js). Admin sees the score and makes the final decision. At voting: live face is matched with the approved selfie, and a mismatch is flagged. `cast_vote` refuses anyone who is not `id_verified`. | `identity_verifications`, `review_identity()` |
| 7 | **NOTA** | **Must** | Every position automatically gets a "None of the Above" candidate (database trigger). Voting, hash chain and results work with no code change. Show it last on the ballot. | `candidates.is_nota`, trigger |
| 5 | **Online nomination** | **Must** | Student submits a nomination during the nomination window. Admin approves or rejects, and approval creates the candidate automatically. | `nominations`, `review_nomination()` |
| 6 | **Election calendar** | **Must** | Five dates per election (nomination, campaign, voting, result). Draw them as a timeline in the UI. | new columns on `elections` |
| 9 | **Notification center** | **Must** | Bell icon with unread count. Announcements for everyone, personal alerts (nomination result, ID review). Supabase Realtime makes it live. | `notifications`, `notification_reads` |
| 4 | **Candidate comparison** | Should | Pick 2 or 3 candidates and view manifestos side by side. Pure UI, no new table. | none |
| 10 | **Automatic PDF reports** | Should | jsPDF + autotable in the browser: result sheet, turnout, summary, certificate. | uses `get_results` |
| 2 | **Digital signature** | Should | A Supabase Edge Function signs the result fingerprint (ECDSA) with a private key kept in Supabase secrets. The public key and signature go in the PDF and in the table, so anyone can verify. | `result_signatures`, `results_digest()` |
| 3 | **Suspicious login detection** | Should | The login page reports every OTP try. 5 failures in 15 minutes locks that email. Admin sees a list of suspicious accounts. | `login_attempts`, `log_login_attempt()`, `get_suspicious_logins()` |
| 8 | **Accessibility mode** | Should | Font-size buttons, a high-contrast theme, visible focus outlines, `aria-label` on icon buttons, a "skip to content" link, full keyboard navigation. | none |
| 1 | **Multi-factor / trusted device** | Nice | The email OTP is already one factor. Add a trusted-device list: a new device triggers a notification and an extra confirmation. An authenticator-app (TOTP) factor goes to Future Work. | `trusted_devices` |
| 11 | **Premium UI** | Nice | Mostly done in `index.html` (navy theme, sidebar, dark mode, toasts, charts, responsive). Add loading skeletons and check every new screen in dark mode and on a phone. | none |

### ID verification flow

```
REGISTRATION                                        VOTING DAY
 student uploads ID card + selfie                    camera on -> live face
        |                                                   |
 browser: OCR reads ID number                        compare with approved selfie
 browser: selfie vs card-photo score                         |
        |                                            mismatch -> violation "face_mismatch"
 admin reviews both images + score                           |
        |                                            cast_vote checks id_verified = true
 approve -> profiles.id_verified = true              (server-side, cannot be skipped)
```

Rules for the ID images (they are sensitive):
- Store them in a **private** Storage bucket (`id-proofs`), readable only by the admin and the owner.
- Collect only what is needed, show a consent text, and **delete the images after the election**.
- The face score is advice for the admin. It is never an automatic accept or reject.

**Suggested split for the 4 non-core members (from Day 2):** one takes ID verification and NOTA, one takes nominations and the calendar, one takes notifications and suspicious login, one takes PDF reports, comparison and accessibility. The two core members add the signature function once voting works.

---

## 2. What is already done: `index.html`

The team already has a 6,900-line front-end prototype, **Digital Vote**. It has these pages:

- Landing, elections list, public results, about
- Student login, student dashboard, election detail
- Voting (step by step per position), vote review, vote success
- Results with Chart.js charts, profile
- Admin login and an admin panel (dashboard, elections, candidates, students, results, audit logs, settings)
- Dark mode, Excel/CSV import and export, a mobile layout

**But it is only a front-end.** Its data (`elections`, `candidates`, `students`, `auditLogs`) is hard-coded JavaScript arrays, and login, voting and the audit log are all simulated. It has no real backend, OTP, proctoring or hash chain.

**Decision: keep this UI, do not rebuild it.** This saves most of the UI/UX work and most of the AI credits. We only replace the fake data with real Supabase calls and add the missing features.

---

## 3. Tools (all free)

| Purpose | Tool | Notes |
|---|---|---|
| Code hosting | **GitHub** | Repo, issues, team commits. Students can also get the GitHub Student Pack. |
| Database, auth, storage, realtime | **Supabase** (free plan) | PostgreSQL, email OTP login, file storage for photos and snapshots, row-level security. |
| Hosting (live link) | **Vercel** (free Hobby plan) or **GitHub Pages** | Gives HTTPS, which browsers require for camera and microphone access. |
| Front-end | Existing `index.html` (plain HTML/CSS/JS) | Add `@supabase/supabase-js` through a CDN. No framework change needed. |
| Charts | Chart.js | Already used in the prototype. |
| Face detection | **face-api.js** (or MediaPipe Face Detection) | Runs in the browser. Free. Model files go in `/models`. |
| Microphone | Web Audio API (`AnalyserNode`) | Built into the browser. Measures volume only. |
| Camera / fullscreen / tab switch | `getUserMedia`, Fullscreen API, Page Visibility API | Built into the browser. |
| Email for OTP | Supabase built-in mail for testing, then a free SMTP such as **Brevo** or **Resend** | The built-in sender has a very low hourly limit, so use free SMTP for the real demo. |
| UI design / mockups | **Figma** (free) | Only if the teacher wants design documents. |
| Diagrams (ER, architecture) | **draw.io** or **Mermaid** | Free. Used in the report. |
| AI coding help | Claude, ChatGPT, Gemini, GitHub Copilot, Cursor (free tiers) | Use them in rotation to save credits. See section 8. |

**Is it really free?** Yes for development and a demo or pilot. Check the current free-plan limits on the Supabase and Vercel pricing pages before the real election. A free Supabase project pauses after about a week without activity, so open it once before the demo.

**Not free or not covered:** SMS OTP (use email OTP instead) and a custom domain (the free `*.vercel.app` link is fine).

---

## 4. Architecture

```
 Student / Admin browser (index.html on Vercel, HTTPS)
   |  - UI, camera/mic/face checks, tab and fullscreen detection
   |  - supabase-js
   v
 Supabase
   |- Auth: email OTP login
   |- Postgres tables + Row Level Security
   |- SQL functions: cast_vote, verify_receipt, verify_chain, get_results
   |- Storage: candidate photos, proctoring snapshots
   `- Realtime: live turnout
```

The security-critical logic (eligibility, one vote per person, hash chain, receipt, results lock) lives in **database functions**, not in front-end JavaScript. A student cannot cheat by editing the page in the browser.

### How the secret ballot works

```
voter_status (election, voter)            ballots (election, position, candidate, receipt, prev_hash, hash)
"Arjun has voted"                         "someone voted for candidate 7"
          ^---------- no link between these two tables ----------^
```

- `ballots` has **no `voter_id`** column and no one can read it directly (row-level security with no policy). Only the functions can.
- `voter_status` stores the date only, not the exact time, so the two tables cannot be matched by timestamp.
- The audit log records "a vote was cast", never the choice.

### How the hash chain works

```
ballot 1: hash1 = SHA256("GENESIS" + election + position + candidate + receipt)
ballot 2: hash2 = SHA256( hash1    + election + position + candidate + receipt)
ballot 3: hash3 = SHA256( hash2    + ... )
```

If someone changes ballot 1, `hash1` no longer matches and every later hash breaks. `verify_chain(election_id)` recomputes the whole chain and returns true or false. Show this live in the demo: edit a row, run verify, watch it turn `false`.

---

## 5. Database

There are two SQL files. Run them in this order in the Supabase SQL Editor:

1. [`supabase/schema.sql`](supabase/schema.sql): the core (voting, hash chain, proctoring, results).
2. [`supabase/schema_addons.sql`](supabase/schema_addons.sql): NOTA, nominations, calendar, notifications, suspicious login, trusted devices, ID verification, signed results.

**Both have been tested on PostgreSQL:** two-voter election, double-vote block, voting blocked until the ID is approved, NOTA votes counted in the chain, results locked before publication, the tamper test (`verify_chain` turns false after one edit), the login lock after 5 failures, and nomination approval creating a candidate.

Tables:

| Table | Purpose |
|---|---|
| `profiles` | Student or admin details, linked to Supabase Auth |
| `elections`, `positions`, `candidates` | Election setup |
| `eligible_voters` | The CSV the admin uploads: who may vote in which election |
| `voter_status` | Who has voted (no choice stored) |
| `ballots` | What was voted (no voter stored), hash-chained |
| `proctor_events` | Violations, snapshot path, admin decision |
| `audit_logs` | Admin and system actions |

Functions:

| Function | Purpose |
|---|---|
| `cast_vote(election, choices)` | Checks login, time window, eligibility, block status and double vote. Writes the ballots in one transaction and returns the receipt. |
| `verify_receipt(election, receipt)` | The voter sees what their receipt recorded. |
| `verify_chain(election)` | Checks the whole chain is untampered. |
| `get_results(election)` | Works only after the election ends and the admin publishes (admins always). |

**Setup:** Supabase dashboard, then SQL Editor, paste `schema.sql`, Run. Make your own account an admin with `update profiles set role='admin' where email='you@college.edu';`.

---

## 6. UI / UX

The UI exists, so the work is polish, not design from scratch.

1. **Now (Day 1):** keep the current look. Only add the new screens below.
2. **New screens to add** (copy the style of the existing cards and modals):
   - OTP entry step after the email field on the login page
   - Consent page for camera and microphone, with a privacy statement
   - Pre-vote check: camera preview, face detected, mic level bar, fullscreen button
   - Proctoring warning banner during voting ("Warning 1 of 3: no face detected")
   - Receipt screen with a copy button, plus a "Verify my vote" page
   - Admin: "Violations" page with snapshots and Block / Allow re-vote buttons
   - Admin: "Verify chain" button on the results page, showing a green or red result
3. **Day 5:** test on a phone (the prototype is responsive), check dark mode on the new screens, and take screenshots for the report.
4. Figma is optional. Use it only if the teacher asks for a design document.

---

## 7. Proctoring: how each check works (free, in the browser)

| Check | How |
|---|---|
| Camera on | `navigator.mediaDevices.getUserMedia({video:true, audio:true})`. No permission means no voting. |
| No face / 2+ faces | face-api.js detects faces every ~1 second. Count is 0 or more than 1, so it is a violation. |
| Looking away | Face landmarks give head turn. Beyond an angle for more than ~3 seconds is a violation. |
| Same person | Compare the face descriptor with the enrolled photo (flagged for the admin, not an automatic block). |
| Noise / second voice | Web Audio `AnalyserNode` measures volume. Above a threshold for a few seconds is a violation. **No audio is recorded.** |
| Tab switch | `document.visibilitychange` |
| Fullscreen exit | `fullscreenchange` event |
| Evidence | A snapshot from the video is uploaded to Supabase Storage and a row is added to `proctor_events`. |

Policy: 1st and 2nd violation show a warning, the 3rd blocks voting (`cast_vote` also checks this on the server). The admin reviews on the Violations page and chooses `block`, `allow_revote` or `dismissed`.

---

## 8. Step-by-step build plan (5 days)

The golden rule for saving AI credits: **one module per chat, and paste only what is needed.** Do not ask the AI to "write the whole project".

### Day 1: Foundation (Team: everyone)
- [ ] Create a GitHub repo, add the team as collaborators, and push `index.html`, `README.md` and `supabase/schema.sql`
- [ ] Create a Supabase project, run `schema.sql`, then `schema_addons.sql`
- [ ] Create two Storage buckets: `candidate-photos` (public) and `id-proofs` (**private**)
- [ ] Enable Email provider and OTP in Supabase Auth
- [ ] Add the supabase-js script to `index.html` and create the client with the project URL and anon key
- [ ] Replace the student login with email + OTP (`signInWithOtp`, then `verifyOtp`)
- [ ] Deploy on Vercel (import the GitHub repo). Now there is a live link.

### Day 2: Admin side
- [ ] Replace the `elections` and `candidates` arrays with Supabase `select`, `insert`, `update` and `delete`
  (functions to change: `createElection`, `saveCandidate`, `confirmDeleteElection`, `confirmDeleteCandidate`, `renderAdminElectionsTable`, `renderAdminCandidatesTable`)
- [ ] Candidate photo upload to Supabase Storage (`handleCandidatePhotoUpload`)
- [ ] Voter CSV upload into `eligible_voters` (`importStudentsExcel`)
- [ ] Audit log read from `audit_logs` (`renderAuditLogs`)

### Day 3: Voting core
- [ ] `submitVote` calls `supabase.rpc('cast_vote', {...})`
- [ ] Receipt on the success screen (`renderVoteSuccess`), and a "Verify my vote" page using `verify_receipt`
- [ ] Results via `get_results` (`renderResultsTo`, `renderResultsCharts`), "Verify chain" button
- [ ] Live turnout with Supabase Realtime

### Day 4: Proctoring
- [ ] Consent and pre-vote check screen
- [ ] face-api.js face count and head-turn detection
- [ ] Mic volume, tab switch and fullscreen exit detection
- [ ] Warning banner, snapshot upload, `proctor_events` insert
- [ ] Admin Violations page (block, allow re-vote)

### Day 5: Test, polish, submit
- [ ] Test: double vote, ineligible student, vote outside the time window, results before publishing, tamper test
- [ ] Test with 5 to 10 phones or laptops at the same time
- [ ] Delete snapshots after the election (a button in admin)
- [ ] Report, PPT, ER diagram, architecture diagram, screenshots
- [ ] Practice the viva (section 11)

### Prompt template (paste this to the AI for each task)

```
Project: Digital Vote (college e-voting). Stack: plain HTML/JS front-end (single index.html),
Supabase (Postgres + Auth + Storage). Schema is in supabase/schema.sql.

Task: <one small task, e.g. "replace createElection() so it inserts into the elections table">
Here is the current function: <paste only that function>
Rules: keep the existing UI and function names, show only the changed code, tell me where to paste it.
```

### Team split

| Who | Work |
|---|---|
| 2 people (core) | Auth and OTP, `cast_vote`, hash chain, proctoring, security |
| 2 people | Admin pages, candidates, CSV upload, results page (UI wiring) |
| 1 person | Testing: test cases, bug list, load test, screenshots |
| 1 person | Report, PPT, diagrams, viva preparation |

---

## 9. Repository structure

```
digital-vote/
|- index.html              # the app (UI + client logic)
|- models/                 # face-api.js model files (Day 4)
|- supabase/
|   |- schema.sql          # core: tables, functions, security policies
|   `- schema_addons.sql   # NOTA, nominations, notifications, ID check, signatures
|- docs/
|   |- er-diagram.png
|   |- architecture.png
|   `- screenshots/
`- README.md
```

---

## 10. Running the project

1. Clone the repo.
2. Create a Supabase project, then run `supabase/schema.sql` in the SQL Editor.
3. In `index.html` set:
   ```js
   const SUPABASE_URL = 'https://YOUR-PROJECT.supabase.co';
   const SUPABASE_ANON_KEY = 'YOUR-ANON-KEY';   // the anon (public) key only
   ```
4. Serve over HTTPS (Vercel) or `localhost` (browsers allow the camera on localhost).
5. **Never put the `service_role` key in the front-end or in GitHub.** Only the anon key goes in the page. Security comes from the row-level security policies and the database functions.

---

## 11. Likely viva questions

| Question | Short answer |
|---|---|
| How do you stop double voting? | `voter_status` has a primary key on (election, voter), and `cast_vote` runs inside one transaction. |
| Can the admin see who voted for whom? | No. `ballots` has no voter column and cannot be read directly. |
| How do you know votes were not changed? | Hash chain. `verify_chain` recomputes it. We demonstrate by editing one row. |
| How can a voter be sure their vote counted? | The receipt code and `verify_receipt`. |
| Can a student cheat by editing the JavaScript? | No. Checks run in database functions with row-level security, not in the browser. |
| What if the proctoring flags wrongly? | It only flags. The admin reviews the snapshot and decides (block, re-vote or dismiss). |
| What about privacy? | No audio is stored. Snapshots are only taken on a violation and deleted after the election. A consent page is shown first. |
| What is new in your project? | Proctored online voting with a secret ballot, a hash chain and a verifiable receipt, all on free infrastructure. |

---

## 12. Known limitations (be upfront)

- Browser proctoring can be bypassed by a determined cheater (for example a second device). It reduces cheating, it does not eliminate it.
- Face match in the browser is not a legal-grade identity check, so mismatches are flagged for the admin. The same applies to ID-card OCR: it helps the admin, it does not replace the admin.
- The suspicious-login log is written by the browser, so a determined attacker could skip it. Supabase also rate-limits OTP emails on its side.
- The digital signature is only as safe as its private key. It must stay in Supabase secrets and never in the repo.
- Free-plan limits apply. Run a load test with the expected number of simultaneous voters before a real college election.
- Remote voting can never fully remove coercion or vote selling. In a real election the college should also set election rules, appoint an election officer and get management permission.

---

## License

For academic use.
