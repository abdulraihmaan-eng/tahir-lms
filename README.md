# TAHIR LMS — Free External Version (Netlify + Free Postgres)

External LMS link for students/teachers/accounts/principal. **Cost-free plan:**
Netlify free (hosting + Functions) + Neon free Postgres (database).
(Vercel config `vercel.json` is also kept as an alternative.)
No student personal data is inside this code — students and Practice MCQs are
imported by the Principal **after** deployment.

## What is included
- Username + password login: Principal / Teacher / Accounts & Attendance Officer / Student (username = 4-number roll)
- Hashed passwords (scrypt), HttpOnly session cookie, one active device per student (new login logs out old + Principal alert data)
- Principal Bulk Import Students (JSON) — temporary passwords shown once; parent mobiles principal-only
- Practice Bank: Subject → Chapter → Topics multi-select, multi-subject combined paper, max 3 attempts per set, score by subject/topic, hint/explanation review on screen, **no download/print for practice**, fee lock after due date + grace days (paid unlocks, Principal override)
- Scheduled Tests by category + round R:1, R:2… — one attempt, open/close time, Urdu instructions, per-MCQ timer (60s; Maths/Physics 120s, adjustable per MCQ), timeout = unmarked, no back
- Teacher/Principal MCQ adding: **Add Manual MCQs** or **Select from Database** (copy into Scheduled round)
- Solved paper download/print after attempt (own answer, correct answer, wrong/unmarked highlighted, answer key + hint/explanation), full result history
- Past Papers tab: 11 PDFs (ECAT 2015/16/17/19, MDCAT 2016/18/19/23/24/25, NUMS 2025) download
- General + subject attendance, Absent/Leave → Message Zone
- Fees: manual-amount challans (whole category), receive fee + receipt, pending list, student fee alert
- Staff records + salary slips/pay (Principal), teacher multi-category assignments (e.g. Chemistry MDCAT/NUMS + ECAT Chemistry)
- Message Zone (Principal only): result/attendance messages auto-prepared, preview, Send via WhatsApp/Gmail by hand, mark as sent. Nothing auto-sends; no WhatsApp scanning.
- Notices, dashboard figures (fee today/month/generated/pending, attendance, attempts), student parent-email entry (principal-only), withdraw/reactivate, password reset/block
- PWA: manifest name **TAHIR LMS**, short name **TAHIR**, institute logo icons 192/512 — Chrome → Add to Home screen shows logo + TAHIR

## Deploy on Netlify (free) — about 15 minutes, one time
1. **Database (free):** neon.tech → sign up free → create project (any name).
   Copy the Postgres connection string (`postgresql://...?sslmode=require`).
   (Supabase also works: use the **Transaction pooler** string.)
2. **Netlify:** netlify.com → sign up free → **Add new site**.
   - Easiest: **Deploy manually** and drag-drop the unzipped folder
     (or upload `tahir-lms-netlify.zip` contents). Netlify reads `netlify.toml`:
     publish folder `public/`, API function in `netlify/functions/`.
   - Or **Import from Git**: push this folder to a free GitHub repo, then
     Netlify → Import → select repo. Build settings come from `netlify.toml`
     (build command `npm ci --omit=dev`, publish `public`). No framework preset.
3. **Environment variables:** Netlify site → Site settings → Environment
   variables → add:
   - `DATABASE_URL` = the Neon connection string from step 1
   - `SETUP_SECRET` = a long random secret only the Principal knows
   Then **Deploys → Trigger deploy → Deploy site** once so the function
   picks up the variables.
4. **Check:** open `https://YOUR-SITE.netlify.app/api/health` — it must say
   `"database":"postgres"`. If it says `memory-demo`, `DATABASE_URL` is
   missing/wrong; fix it and redeploy. Never use memory-demo for real students.
5. **Create Principal:** open the site link → *First time? Create Principal*
   → enter setup secret + Principal username/password.
6. **Import students:** Principal login → Students → Bulk Import Students →
   upload `tahir-lms-students-import.json` (101 students). Temporary passwords
   appear once — print/give each student only their own.
7. **Import Practice Bank:** MCQs tab → Bulk Import → select all 7 subject JSON
   files (Biology/Chemistry/Physics/Mathematics/Computer Science/Logical
   Reasoning + English). ~11,308 MCQs; categories expand automatically.
   Imports are chunked in the browser; keep the tab open until done.
8. **Staff logins:** Staff tab → add teachers/accounts (temporary password shown once).
9. **Share:** send the Netlify link on WhatsApp. Student opens in Chrome →
   three dots → **Add to Home screen / Install app** → TAHIR icon on mobile.
   Same link forever; redeploys update the same link, students keep the icon.

## Local test
```bash
npm install
npm test                 # smoke tests (in-memory demo data)
SETUP_SECRET=dev npm run dev   # http://localhost:3000
```
Without `DATABASE_URL` the app uses in-memory demo data that resets on
restart — never use that mode for real students.

## Limits vs the Muse LMS
- Photo upload UI is API-only in this version (no photo picker screens yet).
- Fee challan/receipt printing is via browser print of the Fees screen;
  no separate challan PDF layout yet.
- Results analytics charts are basic counts, not the full chart dashboard.
- Login alerts are stored for Principal (API `/api/login-alerts`); no alerts screen yet.
- Past-paper PDFs add ~35 MB to the repo; if GitHub upload is slow, host PDFs
  elsewhere and change links in `public/app.js` (PAST list).
- Free tiers have limits (Netlify bandwidth/function time, Neon storage/compute);
  normal school use fits, but check provider dashboards monthly.
- Keep `DATABASE_URL` and `SETUP_SECRET` private. Anyone with the link still
  needs a username/password; parent mobiles are never sent to student/teacher/accounts roles.
