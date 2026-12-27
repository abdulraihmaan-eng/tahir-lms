'use strict';
/* Import Practice Bank JSON files directly into Postgres.
   Usage: DATABASE_URL=... node scripts/import-practice.js file1.json file2.json ...
   (Or use Principal login → MCQs tab → Bulk Import in the browser.) */
const fs = require('fs'), crypto = require('crypto');
const store = require('../lib/store');
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
function normCategory(c) {
  c = String(c || '').trim();
  if (/mdcat|nums/i.test(c)) return 'MDCAT / NUMS';
  if (/computer|ics/i.test(c)) return 'ECAT — Computer Science (ICS)';
  if (/ecat|chem|pre-?eng/i.test(c)) return 'ECAT — Chemistry (Pre-Engineering)';
  return c;
}
(async () => {
  if (!store.useDb()) { console.error('Set DATABASE_URL first'); process.exit(1); }
  const existing = new Map((await store.all('mcqs')).map(m => [m.id, m]));
  let total = 0;
  for (const file of process.argv.slice(2)) {
    const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
    const list = Array.isArray(rows) ? rows : (rows.mcqs || []);
    const docs = [];
    for (const m of list) {
      const correct = String(m.correctAnswer || m.correct || '').toUpperCase();
      if (!m.question || !['A', 'B', 'C', 'D'].includes(correct)) continue;
      let cats = m.categories;
      if (typeof cats === 'string') { try { cats = JSON.parse(cats.replace(/'/g, '"')); } catch { cats = [cats]; } }
      cats = [...new Set((cats || [m.category]).map(normCategory).filter(Boolean))];
      const id = 'mcq_' + sha([m.subject, m.chapter, m.question].join('|')).slice(0, 24);
      const old = existing.get(id);
      if (old) cats = [...new Set([...(old.categories || []), ...cats])];
      docs.push({ id, source: 'practice', subject: m.subject, categories: cats, classYear: m.classYear || '', chapter: m.chapter || 'General', topic: m.topic || 'General', question: m.question, options: { A: m.optionA || m.options?.A || '', B: m.optionB || m.options?.B || '', C: m.optionC || m.options?.C || '', D: m.optionD || m.options?.D || '' }, correct, hint: m.hint || '', explanation: m.explanation || '', timerSeconds: parseInt(m.timerSeconds) || 60, testId: null, createdAt: new Date().toISOString() });
    }
    await store.putMany('mcqs', docs);
    docs.forEach(d => existing.set(d.id, d));
    total += docs.length;
    console.log(file, docs.length);
  }
  console.log('Total imported:', total);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
