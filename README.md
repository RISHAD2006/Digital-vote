# Digital Vote: Phase 1

College e-voting web app: plain HTML/CSS/JS front-end + Supabase (Postgres, Auth with email OTP, Storage) + Chart.js. Hosted free on GitHub Pages or Vercel.

> **Status:** all Phase 1 code is written, but it has **not been executed against a real Supabase project or a browser** by the author (no database or network was available). Follow section 7 to run the tests yourself, and report any error you hit. Phase 2 (proctoring etc.) is not started; see `docs/phase2-pending.md`.

## 1. What you need
A computer, a browser, a free GitHub account, a free Supabase account, a college email you can read.

## 2. GitHub
1. github.com > New repository (name `digital-vote`, Public).
2. Upload everything in this folder ("uploading an existing file"), commit.
3. Settings > Pages > Source: *Deploy from a branch*, branch `main`, folder `/ (root)`, Save. After ~1 minute the site URL (`https://YOUR-NAME.github.io/digital-vote/`) appears. It is HTTPS automatically.
   *Vercel alternative:* vercel.com > Add New Project > import the repo > Deploy (no build settings needed).

## 3. Supabase
1. supabase.com > New project. Save the database password somewhere private (never in GitHub).
2. **Authentication > Providers > Email**: enabled. Turn **off** "Confirm email" link behaviour only if you want codes only; make sure the *Magic Link* email template contains `{{ .Token }}` so the email shows the 6-digit code. (Authentication > Email Templates.)
3. **Authentication > URL Configuration**: Site URL = your GitHub Pages URL.
4. **SQL Editor**: New query, paste all of `supabase/schema.sql`, Run. Then new query, paste all of `supabase/schema_addons.sql`, Run. (Order matters.) Optional: `supabase/seed.sql` for a demo election.
5. **Storage**: the `candidate-photos` bucket is created by `schema_addons.sql`. Check it exists and is public.
6. **Project Settings > API**: copy *Project URL* and the **anon public** key into `assets/js/config.js`. The anon key is meant to be public. **Never** put the `service_role` key anywhere in this project.
7. Free email limit: Supabase's built-in mail sends very few emails per hour. For a real election set up custom SMTP (Authentication > SMTP Settings) with Brevo or Resend.

Row Level Security is switched on by the SQL files; there is nothing to click.

## 4. First admin
1. Open your site > Student Login, type your email, press Login, type the emailed code in the password box, press Login again. This creates your profile.
2. SQL Editor: `update profiles set role='admin' where email='you@college.edu';`
3. Log out, open Admin Login (link on the login page or `Admin` page), log in the same way.

## 5. Running an election (admin)
1. **Elections > Create Election**: name, positions, start/end. Use the pencil icon to set the nomination window and campaign date. Use the list icon to add/remove positions (a NOTA candidate is added automatically).
2. **Candidates > Add Candidate** (photo upload goes to Storage), or let students nominate and approve under **Nominations**.
3. **Students**: choose the election, **Import Excel** with a CSV/XLSX that has an `email` column (optional: `name`, `student id`, `department`, `year`). Only these emails can vote.
4. Students log in with email + code and vote. Watch **Voting Monitor**.
5. After the end time: **Chain Check** > Verify, then **Results** > Publish. Students see results under the Results tab. **Export CSV** downloads them.

## 6. Troubleshooting
| Problem | Fix |
|---|---|
| OTP email not received | Check spam; built-in mail is rate limited, set custom SMTP; the template must contain `{{ .Token }}`. |
| "Supabase not configured" in console | `assets/js/config.js` still has placeholders. |
| `permission denied` / `new row violates row-level security` | You are not admin (step 4) or `schema_addons.sql` did not finish. |
| `function ... does not exist` | `schema.sql` or `schema_addons.sql` was not run completely; run them in order. |
| "You are not eligible" | The email is not in the imported list for that election (check spelling/case). |
| Blank page on GitHub Pages | Wait a minute; confirm `index.html` is in the repository root. |
| Camera/mic | Not used in Phase 1. |

## 7. Tests
See `tests/test-cases.md` (manual, ordered). None have been executed by the author.

## 8. Known limits
See `docs/phase1-completed.md`.
