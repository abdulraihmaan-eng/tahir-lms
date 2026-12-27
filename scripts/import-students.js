'use strict';
/* Optional CLI student import (browser import is easier: Principal → Students).
   Usage: DATABASE_URL=... node scripts/import-students.js students.json
   Prints temporary passwords ONCE. Keep that output private. */
const fs = require('fs'), crypto = require('crypto');
const store = require('../lib/store');
const hashPw = pw => { const s = crypto.randomBytes(16).toString('hex'); return s + ':' + crypto.scryptSync(String(pw), s, 64).toString('hex'); };
function normCategory(c) {
  c = String(c || '').trim();
  if (/mdcat|nums/i.test(c)) return 'MDCAT / NUMS';
  if (/computer|ics/i.test(c)) return 'ECAT — Computer Science (ICS)';
  if (/ecat|chem|pre-?eng/i.test(c)) return 'ECAT — Chemistry (Pre-Engineering)';
  return c;
}
(async () => {
  if (!store.useDb()) { console.error('Set DATABASE_URL first'); process.exit(1); }
  const rows = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const list = Array.isArray(rows) ? rows : rows.students;
  for (const r of list) {
    const roll = String(r.rollNumber).padStart(4, '0');
    const st = { id: 'stu_' + roll, rollNumber: roll, name: r.name, fatherName: r.fatherName || '', class: r.class || '', section: r.section || '', group: r.group || '', category: normCategory(r.category), parentMobile: r.parentMobile || '', parentEmail: r.parentEmail || '', withdrawn: false, createdAt: new Date().toISOString() };
    await store.put('students', st);
    const existing = (await store.all('users', { studentId: st.id }))[0];
    if (!existing) {
      const pw = crypto.randomBytes(4).toString('hex');
      await store.put('users', { id: 'user_' + crypto.randomBytes(9).toString('hex'), username: roll, role: 'student', name: st.name, studentId: st.id, pw: hashPw(pw), mustChange: true, createdAt: new Date().toISOString() });
      console.log(roll, st.name, pw);
    }
  }
  console.log('Done:', list.length, 'students');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
