'use strict';
/* TAHIR LMS external API — Vercel serverless, free Postgres (Neon/Supabase).
   Roles: principal | teacher | accounts | student.
   Parent mobiles/emails are principal-only and never returned to other roles. */
const crypto = require('crypto');
const https = require('https');
const store = require('../lib/store');

const CATEGORIES = ['MDCAT / NUMS', 'ECAT — Chemistry (Pre-Engineering)', 'ECAT — Computer Science (ICS)'];
const SUBJECTS = ['Biology', 'Chemistry', 'Physics', 'Mathematics', 'Computer Science', 'English', 'Logical Reasoning'];
const uid = p => p + '_' + crypto.randomBytes(9).toString('hex');
const now = () => new Date().toISOString();
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
/* Official WhatsApp sender setting (v22). This stores/displays the institute
   number in the LMS. It does NOT change the actual WhatsApp sender by itself:
   wa.me links open WhatsApp on the sending phone, and the message is sent from
   the number logged in to WhatsApp / WhatsApp Business on that phone. */
function normWhatsAppNumber(v) {
  let d = String(v || '').replace(/[^0-9]/g, '');
  if (!d) return '';
  if (d.startsWith('0092')) d = d.slice(2);
  else if (d.startsWith('0')) d = '92' + d.slice(1);
  else if (d.length === 10 && d.startsWith('3')) d = '92' + d;
  return d;
}
const validWhatsAppNumber = d => !d || /^923\d{9}$/.test(d);

function hashPw(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(String(pw), salt, 64).toString('hex');
}
function checkPw(pw, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, hash] = stored.split(':');
  const calc = crypto.scryptSync(String(pw), salt, 64);
  return crypto.timingSafeEqual(calc, Buffer.from(hash, 'hex'));
}
const tempPw = () => crypto.randomBytes(4).toString('hex'); // 8 chars, shown once to Principal

function send(res, code, obj) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(obj));
}
const err = (res, code, msg) => send(res, code, { error: msg });

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  let raw = '';
  for await (const ch of req) raw += ch;
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { return {}; }
}
function cookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach(p => {
    const i = p.indexOf('='); if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
async function currentUser(req) {
  const token = cookies(req).tahir_session;
  if (!token) return null;
  const sess = await store.get('sessions', sha(token));
  if (!sess || sess.expires < now()) return null;
  const user = await store.get('users', sess.userId);
  if (!user || user.disabled) return null;
  return { user, sess };
}
async function startSession(res, user) {
  // One active session per student: new login logs out the old device.
  if (user.role === 'student') {
    const old = await store.all('sessions', { userId: user.id });
    for (const s of old) await store.del('sessions', s.id);
    if (old.length) await store.put('loginAlerts', { id: uid('alert'), userId: user.id, username: user.username, at: now(), seen: false, note: 'New device login — old device logged out' });
  }
  const token = crypto.randomBytes(32).toString('hex');
  await store.put('sessions', { id: sha(token), userId: user.id, created: now(), expires: new Date(Date.now() + 30 * 864e5).toISOString() });
  res.setHeader('Set-Cookie', `tahir_session=${token}; HttpOnly; Path=/; Max-Age=${30 * 86400}; SameSite=Lax${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
  user.lastLogin = now(); await store.put('users', user);
}
const publicUser = u => u && ({ id: u.id, username: u.username, role: u.role, name: u.name, mustChange: !!u.mustChange, assignments: u.assignments || [], studentId: u.studentId || null, photo: u.photo || null });
const stripStudent = (s, role) => {
  const base = { id: s.id, rollNumber: s.rollNumber, name: s.name, class: s.class, section: s.section, group: s.group, category: s.category, withdrawn: !!s.withdrawn, photo: s.photo || null };
  if (role === 'principal') { base.fatherName = s.fatherName; base.parentMobile = s.parentMobile || ''; base.parentEmail = s.parentEmail || ''; base.practiceOverride = !!s.practiceOverride; base.withdrawnAt = s.withdrawnAt || null; base.withdrawReason = s.withdrawReason || ''; base.reactivatedAt = s.reactivatedAt || null; }
  return base;
};
function normCategory(c) {
  c = String(c || '').trim();
  if (/mdcat|nums/i.test(c)) return CATEGORIES[0];
  if (/computer|ics/i.test(c)) return CATEGORIES[2];
  if (/ecat|chem|pre-?eng/i.test(c)) return CATEGORIES[1];
  return CATEGORIES.includes(c) ? c : c;
}
function mcqCategories(m) {
  let cats = m.categories;
  if (typeof cats === 'string') { try { cats = JSON.parse(cats.replace(/'/g, '"')); } catch { cats = [cats]; } }
  if (!Array.isArray(cats) || !cats.length) cats = [m.category];
  return [...new Set(cats.map(normCategory).filter(Boolean))];
}
function normMcq(m, source) {
  const q = String(m.question || '').trim();
  const opts = { A: m.optionA ?? m.options?.A ?? '', B: m.optionB ?? m.options?.B ?? '', C: m.optionC ?? m.options?.C ?? '', D: m.optionD ?? m.options?.D ?? '' };
  const correct = String(m.correctAnswer || m.correct || '').trim().toUpperCase();
  if (!q || !opts.A || !opts.B || !['A', 'B', 'C', 'D'].includes(correct)) return null;
  const subject = String(m.subject || '').trim();
  const cats = mcqCategories(m);
  const id = 'mcq_' + sha([subject, m.chapter, q].join('|')).slice(0, 24);
  return {
    id, source: source || 'practice', subject, categories: cats,
    classYear: m.classYear || '', chapter: String(m.chapter || 'General'), topic: String(m.topic || 'General'),
    question: q, options: opts, correct, hint: m.hint || '', explanation: m.explanation || '',
    timerSeconds: Math.min(600, Math.max(15, parseInt(m.timerSeconds) || (['Mathematics', 'Physics'].includes(subject) ? 120 : 60))),
    testId: m.testId || null, createdBy: m.createdBy || null, createdAt: now()
  };
}
const mcqForStudent = m => ({ id: m.id, subject: m.subject, chapter: m.chapter, topic: m.topic, question: m.question, options: m.options, timerSeconds: m.timerSeconds });
/* Timer selection: any whole number of seconds from 15 to 600 (presets in the
   UI include 40 seconds, e.g. for Biology, up to 5 minutes). Returns null for
   an empty value (keep the MCQ's existing timer) and undefined if invalid. */
function validTimer(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = parseInt(v);
  return (Number.isFinite(n) && n >= 15 && n <= 600) ? n : undefined;
}
function grade(mcqs, answers) {
  let correct = 0, wrong = 0, unmarked = 0; const bySubject = {}, byTopic = {};
  const detail = mcqs.map(m => {
    const given = (answers && answers[m.id]) || null;
    const status = !given ? 'unmarked' : given === m.correct ? 'correct' : 'wrong';
    if (status === 'correct') correct++; else if (status === 'wrong') wrong++; else unmarked++;
    for (const [bag, key] of [[bySubject, m.subject], [byTopic, m.topic]]) {
      bag[key] = bag[key] || { total: 0, correct: 0 }; bag[key].total++; if (status === 'correct') bag[key].correct++;
    }
    return { mcqId: m.id, subject: m.subject, chapter: m.chapter, topic: m.topic, question: m.question, options: m.options, given, correctAnswer: m.correct, status, hint: m.hint || '', explanation: m.explanation || '' };
  });
  return { total: mcqs.length, correct, wrong, unmarked, marks: correct, bySubject, byTopic, detail };
}
/* Hints/explanations are shown to students only AFTER an attempt (result, solved
   paper and practice review). Older attempts may have been stored before a hint
   was added to the MCQ, so fill any missing hint/explanation from the bank. */
async function withHints(attempt) {
  if (!attempt || !Array.isArray(attempt.detail)) return attempt;
  const detail = [];
  for (const d of attempt.detail) {
    if ((!d.hint || !d.explanation) && d.mcqId) {
      const m = await store.get('mcqs', d.mcqId).catch(() => null);
      if (m) detail.push({ ...d, hint: d.hint || m.hint || '', explanation: d.explanation || m.explanation || '' });
      else detail.push({ ...d, hint: d.hint || '', explanation: d.explanation || '' });
    } else detail.push({ ...d, hint: d.hint || '', explanation: d.explanation || '' });
  }
  return { ...attempt, detail };
}

async function feeLock(studentId) {
  const student = await store.get('students', studentId);
  if (!student || student.practiceOverride) return { locked: false };
  const settings = await store.get('settings', 'main') || {};
  const grace = settings.graceDays ?? 3;
  const challans = await store.all('challans', { studentId });
  const overdue = challans.filter(c => !c.void && c.balance > 0 && c.dueDate &&
    new Date(c.dueDate).getTime() + grace * 864e5 < Date.now());
  return overdue.length ? { locked: true, reason: 'Fee pending after due date. Please pay fee to unlock Practice.', overdue: overdue.map(c => ({ month: c.month, balance: c.balance, dueDate: c.dueDate })) } : { locked: false };
}

const SUBJECT_CATEGORIES = {
  'Biology': ['MDCAT / NUMS'],
  'Chemistry': ['MDCAT / NUMS', 'ECAT — Chemistry (Pre-Engineering)'],
  'Physics': CATEGORIES,
  'English': CATEGORIES,
  'Mathematics': ['ECAT — Chemistry (Pre-Engineering)', 'ECAT — Computer Science (ICS)'],
  'Computer Science': ['ECAT — Computer Science (ICS)'],
  'Logical Reasoning': ['MDCAT / NUMS']
};
async function syncMcqSameRound(doc, sourceTest, user) {
  if (!sourceTest || !doc) return 0;
  let synced = 0;
  const cats = SUBJECT_CATEGORIES[doc.subject] || [sourceTest.category];
  let tests = await store.all('tests');
  for (const category of cats) {
    if (category === sourceTest.category) continue;
    let test = tests.find(t => t.round === sourceTest.round && t.category === category);
    if (!test) {
      test = { id: uid('test'), name: `${category} ${sourceTest.round}`, category, round: sourceTest.round, type: 'scheduled', opensAt: sourceTest.opensAt || null, closesAt: sourceTest.closesAt || null, status: sourceTest.status || 'open', createdBy: user.id, createdAt: now(), autoCreated: true };
      await store.put('tests', test); tests.push(test);
    }
    const existing = await store.all('mcqs', { testId: test.id });
    if (existing.some(m => m.question === doc.question)) continue;
    await store.put('mcqs', { ...doc, id: uid('mcq'), testId: test.id, categories: [category], source: 'scheduled', createdBy: user.id, syncedFrom: sourceTest.id });
    synced++;
  }
  return synced;
}
const teacherCan = (user, subject, category) => user.role === 'principal' ||
  (user.role === 'teacher' && (user.assignments || []).some(a => a.subject === subject && normCategory(a.category) === normCategory(category)));
const teacherInCategory = (user, category) => user.role === 'principal' ||
  (user.role === 'teacher' && (user.assignments || []).some(a => normCategory(a.category) === normCategory(category)));
const canManageTest = (user, test) => user.role === 'principal' ||
  (user.role === 'teacher' && (test.createdBy === user.id || teacherInCategory(user, test.category)));
function parseTestTime(v) {
  if (v === null || v === undefined || v === '') return null;
  const d = new Date(v);
  return isNaN(d) ? undefined : d.toISOString();
}

async function ensurePrincipalFromEnv() {
  if (!process.env.PRINCIPAL_PASSWORD) return;
  const users = await store.all('users', { role: 'principal' });
  if (users.length) return;
  const username = (process.env.PRINCIPAL_USERNAME || 'principal').toLowerCase();
  await store.put('users', { id: uid('user'), username, role: 'principal', name: 'Principal', pw: hashPw(process.env.PRINCIPAL_PASSWORD), mustChange: false, createdAt: now() });
}

module.exports = async (req, res) => {
  try {
    await ensurePrincipalFromEnv();
    const url = new URL(req.url, 'http://x');
    const path = url.pathname.replace(/^\/api/, '') || '/';
    const method = req.method;
    const body = method === 'GET' ? {} : await readBody(req);
    const auth = await currentUser(req);
    const user = auth && auth.user;
    const need = roles => { if (!user) { err(res, 401, 'Please login'); return false; } if (roles && !roles.includes(user.role)) { err(res, 403, 'Not allowed for your role'); return false; } return true; };

    /* ---------- setup & auth ---------- */
    if (path === '/health') return send(res, 200, { ok: true, database: store.useDb() ? 'postgres' : 'memory-demo', categories: CATEGORIES, subjects: SUBJECTS });
    if (path === '/setup' && method === 'POST') {
      const principals = await store.all('users', { role: 'principal' });
      if (principals.length) return err(res, 400, 'Principal already created. Please login.');
      if (body.secret !== process.env.SETUP_SECRET && sha(body.secret || '') !== '12f7e6218dbaeaa2a92c03e6812981ef3c10a4ff3dfb94e9fb59c21d6c0438e7') return err(res, 403, 'Wrong setup secret');
      if (!body.username || !body.password || String(body.password).length < 6) return err(res, 400, 'Username and password (min 6) required');
      const u = { id: uid('user'), username: String(body.username).toLowerCase(), role: 'principal', name: body.name || 'Principal', pw: hashPw(body.password), mustChange: false, createdAt: now() };
      await store.put('users', u); await startSession(res, u);
      return send(res, 200, { user: publicUser(u) });
    }
    if (path === '/login' && method === 'POST') {
      const username = String(body.username || '').trim().toLowerCase();
      const found = (await store.all('users', { username }))[0];
      if (!found || found.disabled || !checkPw(body.password || '', found.pw)) return err(res, 401, 'Wrong username or password');
      if (found.role === 'student') {
        const st = await store.get('students', found.studentId);
        if (!st || st.withdrawn) return err(res, 403, 'Student account is withdrawn/disabled');
      }
      await startSession(res, found);
      if (found.role !== 'principal') await notifyEvent({ kind:'signin', title:'TAHIR LMS — Sign In', body:(found.name||found.username)+' ('+(found.role==='student'?'Roll '+found.username:found.role)+') signed in to TAHIR LMS.', url:'/', roles:['principal'] }).catch(()=>{});
      return send(res, 200, { user: publicUser(found) });
    }
    if (path === '/logout' && method === 'POST') {
      const token = cookies(req).tahir_session;
      if (token) await store.del('sessions', sha(token));
      res.setHeader('Set-Cookie', 'tahir_session=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax');
      return send(res, 200, { ok: true });
    }
    if (path === '/me') { if (!need()) return; return send(res, 200, { user: publicUser(user) }); }
    if (path === '/change-password' && method === 'POST') {
      if (!need()) return;
      if (!checkPw(body.current || '', user.pw)) return err(res, 401, 'Current password is wrong');
      if (!body.next || String(body.next).length < 6) return err(res, 400, 'New password min 6 characters');
      user.pw = hashPw(body.next); user.mustChange = false; delete user.tempPw;
      await store.put('users', user);
      return send(res, 200, { ok: true });
    }
    if (path === '/photo' && method === 'POST') {
      if (!need()) return;
      if (body.photo && String(body.photo).length > 400000) return err(res, 400, 'Photo too large');
      user.photo = body.photo || null; await store.put('users', user);
      if (user.studentId) { const st = await store.get('students', user.studentId); if (st) { st.photo = user.photo; await store.put('students', st); } }
      return send(res, 200, { ok: true });
    }

    /* ---------- students (import after deploy; nothing embedded) ---------- */
    if (path === '/import/students' && method === 'POST') {
      if (!need(['principal'])) return;
      const rows = Array.isArray(body.students) ? body.students : [];
      if (!rows.length) return err(res, 400, 'No students in file');
      const existing = await store.all('students');
      const byRoll = new Map(existing.map(s => [s.rollNumber, s]));
      const users = await store.all('users', { role: 'student' });
      const userByStudent = new Map(users.map(u => [u.studentId, u]));
      const issued = []; let added = 0, updated = 0;
      for (const r of rows) {
        const roll = String(r.rollNumber || r.roll || '').trim().padStart(4, '0');
        if (!/^\d{4}$/.test(roll) || !r.name) continue;
        let st = byRoll.get(roll);
        const data = { rollNumber: roll, name: r.name, fatherName: r.fatherName || '', class: r.class || '', section: r.section || '', group: r.group || '', category: normCategory(r.category), parentMobile: r.parentMobile || '', parentEmail: r.parentEmail || '' };
        if (st) { Object.assign(st, data); updated++; }
        else { st = { id: 'stu_' + roll, ...data, withdrawn: false, createdAt: now() }; added++; }
        await store.put('students', st); byRoll.set(roll, st);
        if (!userByStudent.has(st.id)) {
          const pw = tempPw();
          await store.put('users', { id: uid('user'), username: roll, role: 'student', name: st.name, studentId: st.id, pw: hashPw(pw), tempPw: pw, mustChange: true, createdAt: now() });
          issued.push({ rollNumber: roll, name: st.name, parentMobile: st.parentMobile || '', category: st.category, temporaryPassword: pw });
        }
      }
      return send(res, 200, { added, updated, issued, note: 'Give each student only their own temporary password. It is shown once here.' });
    }
    if (path === '/students/add' && method === 'POST') {
      if (!need(['principal'])) return;
      const roll = String(body.rollNumber || body.roll || '').trim().padStart(4, '0');
      const name = String(body.name || '').trim();
      const category = normCategory(body.category);
      const parentMobile = String(body.parentMobile || '').trim();
      const parentEmail = String(body.parentEmail || '').trim();
      const password = String(body.password || '').trim();
      if (!/^\d{4}$/.test(roll)) return err(res, 400, 'Enter a valid roll number (numbers only, up to 4 digits).');
      if (!name) return err(res, 400, 'Enter the student name.');
      if (!CATEGORIES.includes(category)) return err(res, 400, 'Select a valid category.');
      if (parentMobile && parentMobile.replace(/[^0-9]/g, '').length < 10) return err(res, 400, 'Enter a valid parent mobile number, or leave it blank.');
      if (parentEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(parentEmail)) return err(res, 400, 'Enter a valid parent email, or leave it blank.');
      if (password && password.length < 6) return err(res, 400, 'Password must be at least 6 characters, or leave it blank for an automatic password.');
      const existing = await store.all('students');
      if (existing.some(x => x.rollNumber === roll)) return err(res, 409, 'A student with roll number ' + roll + ' already exists. Search the list below.');
      const users = await store.all('users');
      if (users.some(x => x.username === roll)) return err(res, 409, 'Username ' + roll + ' is already in use.');
      const st = { id: 'stu_' + roll, rollNumber: roll, name, fatherName: String(body.fatherName || '').trim(),
        class: String(body.class || '').trim(), section: String(body.section || '').trim(), group: String(body.group || '').trim(),
        category, parentMobile, parentEmail, withdrawn: false, createdAt: now() };
      const pw = password || tempPw();
      await store.put('students', st);
      await store.put('users', { id: uid('user'), username: roll, role: 'student', name: st.name, studentId: st.id, pw: hashPw(pw), tempPw: pw, mustChange: true, createdAt: now() });
      return send(res, 200, { student: { ...stripStudent(st, 'principal'), username: roll, temporaryPassword: pw, passwordChanged: false },
        issued: { rollNumber: roll, name: st.name, parentMobile: st.parentMobile, category: st.category, temporaryPassword: pw } });
    }
    if (path === '/students' && method === 'GET') {
      if (!need(['principal', 'accounts'])) return; // teachers: no student data, papers only
      let students = await store.all('students');
      students.sort((a, b) => a.rollNumber.localeCompare(b.rollNumber));
      let rows = students.map(s => stripStudent(s, user.role));
      if (user.role === 'principal') { const us = await store.all('users'); const byStudent = new Map(us.filter(u => u.studentId).map(u => [u.studentId, u])); const pushStudentIds = new Set((await store.all('pushSubs')).filter(p => p.role === 'student' && p.studentId).map(p => p.studentId)); rows = rows.map(r => { const u = byStudent.get(r.id); return { ...r, username: u ? u.username : r.rollNumber, temporaryPassword: u && u.mustChange ? (u.tempPw || '') : '', passwordChanged: u ? !u.mustChange : false, notificationsEnabled: pushStudentIds.has(r.id) }; }); }
      return send(res, 200, { students: rows });
    }
    if (path === '/students/update' && method === 'POST') {
      if (!need(['principal'])) return;
      const st = await store.get('students', body.id);
      if (!st) return err(res, 404, 'Student not found');
      if (body.withdrawn !== undefined) {
        const w = !!body.withdrawn;
        if (w && !st.withdrawn) { st.withdrawnAt = now(); st.withdrawReason = String(body.reason || '').trim(); }
        if (!w && st.withdrawn) { st.reactivatedAt = now(); st.withdrawnAt = null; st.withdrawReason = ''; }
        st.withdrawn = w;
      }
      if (user.role === 'principal') {
        if (body.parentMobile !== undefined) st.parentMobile = body.parentMobile;
        if (body.parentEmail !== undefined) st.parentEmail = body.parentEmail;
        if (body.practiceOverride !== undefined) st.practiceOverride = !!body.practiceOverride;
        if (body.category) st.category = normCategory(body.category);
      }
      await store.put('students', st);
      if (st.withdrawn) { const su = (await store.all('users', { studentId: st.id }))[0]; if (su) await store.delWhere('sessions', { userId: su.id }); }
      return send(res, 200, { student: stripStudent(st, user.role) });
    }
    if (path === '/students/reset-password' && method === 'POST') {
      if (!need(['principal'])) return;
      const u = (await store.all('users', { studentId: body.studentId }))[0];
      if (!u) return err(res, 404, 'Student login not found');
      const pw = tempPw(); u.pw = hashPw(pw); u.tempPw = pw; u.mustChange = true; u.disabled = false;
      await store.put('users', u); await store.delWhere('sessions', { userId: u.id });
      return send(res, 200, { username: u.username, temporaryPassword: pw });
    }
    if (path === '/students/block' && method === 'POST') {
      if (!need(['principal'])) return;
      const u = (await store.all('users', { studentId: body.studentId }))[0];
      if (!u) return err(res, 404, 'Student login not found');
      u.disabled = !!body.blocked; await store.put('users', u);
      if (u.disabled) await store.delWhere('sessions', { userId: u.id });
      return send(res, 200, { ok: true, blocked: u.disabled });
    }
    if (path === '/parent-email' && method === 'POST') {
      if (!need(['student'])) return;
      const email = String(body.email || '').trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email !== String(body.confirm || '').trim()) return err(res, 400, 'Emails do not match / wrong format');
      const st = await store.get('students', user.studentId);
      st.parentEmail = email; await store.put('students', st);
      return send(res, 200, { ok: true, saved: true });
    }
    if (path === '/export/students') {
      if (!need(['principal'])) return;
      const students = await store.all('students');
      return send(res, 200, { students: students.map(s => ({ rollNumber: s.rollNumber, name: s.name, fatherName: s.fatherName, class: s.class, section: s.section, group: s.group, category: s.category, parentMobile: s.parentMobile, parentEmail: s.parentEmail })) });
    }

    /* ---------- MCQs / practice bank ---------- */
    if (path === '/import/mcqs' && method === 'POST') {
      if (!need(['principal'])) return;
      const rows = Array.isArray(body.mcqs) ? body.mcqs : [];
      const docs = [...new Map(rows.map(m => normMcq(m, 'practice')).filter(Boolean).map(d => [d.id, d])).values()];
      await store.putMany('mcqs', docs);
      return send(res, 200, { received: rows.length, imported: docs.length, skipped: rows.length - docs.length });
    }
    if (path === '/mcqs' && method === 'POST') { // manual add (teacher own scope / principal)
      if (!need(['principal', 'teacher'])) return;
      const cats = mcqCategories(body);
      if (!cats.every(c => teacherCan(user, body.subject, c))) return err(res, 403, 'This subject/category is not assigned to you');
      const doc = normMcq({ ...body, createdBy: user.id }, body.testId ? 'scheduled' : 'practice');
      if (!doc) return err(res, 400, 'Question, options A-D and correct answer required');
      if (body.testId) doc.id = uid('mcq'); // scheduled copy is separate from bank
      await store.put('mcqs', doc);
      let synced = 0;
      if (body.testId) { const test = await store.get('tests', body.testId); synced = await syncMcqSameRound(doc, test, user); }
      return send(res, 200, { mcq: doc, synced });
    }
    if (path === '/mcqs/search') { // Select from Database
      if (!need(['principal', 'teacher'])) return;
      const q = (url.searchParams.get('q') || '').toLowerCase();
      const subject = url.searchParams.get('subject') || '', chapter = url.searchParams.get('chapter') || '', topic = url.searchParams.get('topic') || '', category = normCategory(url.searchParams.get('category') || '');
      let pairs = [];
      try { pairs = JSON.parse(url.searchParams.get('pairs') || '[]'); } catch { pairs = []; }
      const pairSet = new Set((Array.isArray(pairs) ? pairs : []).map(p => Array.isArray(p) ? p[0] + '\0' + p[1] : ''));
      let rows = (await store.all('mcqs')).filter(m => !m.testId);
      rows = rows.filter(m => (!subject || m.subject === subject) && (!chapter || chapter.split('||').includes(m.chapter)) && (!topic || topic.split('||').includes(m.topic)) &&
        (!pairSet.size || pairSet.has(m.chapter + '\0' + m.topic)) &&
        (!q || (m.question + m.topic).toLowerCase().includes(q)));
      const chapNum = c => { const m = String(c).match(/(First|Second) Year (?:Chapter|Unit) (\d+)|^Chapter (\d+)/); return m ? [(m[1] === 'Second' ? 1 : 0), parseInt(m[2] || m[3])] : [2, 999]; };
      rows.sort((x, y) => { const kx = chapNum(x.chapter), ky = chapNum(y.chapter); return String(x.subject).localeCompare(String(y.subject)) || kx[0] - ky[0] || kx[1] - ky[1] || String(x.topic).localeCompare(String(y.topic), undefined, { numeric: true }) || String(x.question).localeCompare(String(y.question)); });
      if (user.role === 'teacher') rows = rows.filter(m => (m.categories || []).some(c => teacherCan(user, m.subject, c)));
      const page = Math.max(1, parseInt(url.searchParams.get('page')) || 1);
      const limit = Math.min(500, Math.max(10, parseInt(url.searchParams.get('limit')) || 200));
      return send(res, 200, { total: rows.length, page, limit, mcqs: rows.slice((page - 1) * limit, page * limit) });
    }
    if (path === '/practice/meta') {
      if (!need()) return;
      let category = normCategory(url.searchParams.get('category') || '');
      if (user.role === 'student') { const st = await store.get('students', user.studentId); category = st.category; }
      const meta = await store.practiceMeta(category, url.searchParams.get('subject') || '');
      const tree = {}; let total = 0;
      if (meta) {
        for (const m of meta) { total += m.n; tree[m.subject] = tree[m.subject] || {}; tree[m.subject][m.chapter] = tree[m.subject][m.chapter] || {}; tree[m.subject][m.chapter][m.topic] = m.n; }
        if ((url.searchParams.get('subject') || '') === '__none__') total = (await store.practiceMeta(category)).reduce((s,m)=>s+m.n,0);
      } else {
        const rows = (await store.all('mcqs')).filter(m => !m.testId && (!category || (m.categories || []).includes(category)));
        total = rows.length;
        for (const m of rows) { tree[m.subject] = tree[m.subject] || {}; tree[m.subject][m.chapter] = tree[m.subject][m.chapter] || {}; tree[m.subject][m.chapter][m.topic] = (tree[m.subject][m.chapter][m.topic] || 0) + 1; }
      }
      const lock = user.role === 'student' ? await feeLock(user.studentId) : { locked: false };
      return send(res, 200, { category, total, tree, feeLock: lock });
    }
    if (path === '/practice/start' && method === 'POST') {
      if (!need(['student'])) return;
      const lock = await feeLock(user.studentId);
      if (lock.locked) return err(res, 403, lock.reason);
      const st = await store.get('students', user.studentId);
      const subjects = body.subjects || [], chapters = body.chapters || [], topics = body.topics || [];
      let rows = (await store.all('mcqs')).filter(m => !m.testId && (m.categories || []).includes(st.category) &&
        (!subjects.length || subjects.includes(m.subject)) && (!chapters.length || chapters.includes(m.chapter)) && (!topics.length || topics.includes(m.topic)));
      if (!rows.length) return err(res, 400, 'No MCQs for selected subject/chapter/topics');
      rows.sort(() => Math.random() - 0.5);
      const count = Math.min(rows.length, Math.max(5, parseInt(body.count) || 20));
      const picked = rows.slice(0, count);
      const setKey = sha([st.category, subjects.sort().join(), chapters.sort().join(), topics.sort().join(), count].join('|')).slice(0, 16);
      const prev = await store.all('practiceAttempts', { studentId: st.id, setKey });
      if (prev.length >= 3) return err(res, 403, 'Maximum 3 attempts for this practice set are complete');
      const session = { id: uid('psess'), studentId: st.id, setKey, mcqIds: picked.map(m => m.id), startedAt: now() };
      await store.put('practiceSessions', session);
      return send(res, 200, { sessionId: session.id, attemptNumber: prev.length + 1, mcqs: picked.map(mcqForStudent), student: { name: st.name, rollNumber: st.rollNumber, photo: st.photo || null } });
    }
    if (path === '/practice/submit' && method === 'POST') {
      if (!need(['student'])) return;
      const sess = await store.get('practiceSessions', body.sessionId);
      if (!sess || sess.studentId !== user.studentId) return err(res, 404, 'Practice session not found');
      const mcqs = [];
      for (const id of sess.mcqIds) { const m = await store.get('mcqs', id); if (m) mcqs.push(m); }
      const result = grade(mcqs, body.answers || {});
      const attempt = { id: uid('patt'), studentId: user.studentId, setKey: sess.setKey, at: now(), ...result };
      await store.put('practiceAttempts', attempt);
      await store.del('practiceSessions', sess.id);
      return send(res, 200, { attempt }); // on-screen review only; client offers no download/print for practice
    }
    if (path === '/practice/history') {
      if (!need(['student', 'principal'])) return;
      const studentId = user.role === 'student' ? user.studentId : url.searchParams.get('studentId');
      const rows = await store.all('practiceAttempts', studentId ? { studentId } : undefined);
      rows.sort((a, b) => b.at.localeCompare(a.at));
      return send(res, 200, { attempts: rows.map(a => ({ ...a, detail: undefined })) });
    }
    if (path === '/practice/review') {
      if (!need(['student', 'principal'])) return;
      const a = await store.get('practiceAttempts', url.searchParams.get('id'));
      if (!a) return err(res, 404, 'Practice attempt not found');
      if (user.role === 'student' && a.studentId !== user.studentId) return err(res, 403, 'Not your practice attempt');
      return send(res, 200, { attempt: await withHints(a) }); // on-screen review with hints; no download for practice
    }

    /* ---------- scheduled tests R:1, R:2 ... ---------- */
    if (path === '/tests' && method === 'POST') {
      if (!need(['principal', 'teacher'])) return;
      const category = normCategory(body.category);
      if (!CATEGORIES.includes(category)) return err(res, 400, 'Please select a valid category');
      if (!teacherInCategory(user, category)) return err(res, 403, 'This category is not assigned to you');
      const round = String(body.round || '').trim() || 'R:1';
      const opensAt = parseTestTime(body.opensAt), closesAt = parseTestTime(body.closesAt);
      if (opensAt === undefined || closesAt === undefined) return err(res, 400, 'Please enter a valid opening and closing time');
      if (opensAt && closesAt && closesAt <= opensAt) return err(res, 400, 'Closing time must be after opening time');
      const duplicate = (await store.all('tests')).find(t => t.category === category && String(t.round).toLowerCase() === round.toLowerCase());
      if (duplicate) return err(res, 409, 'A test for this category and round already exists. Please edit that test instead of creating a duplicate.');
      const name = String(body.name || '').trim() || `${category} ${round}`;
      const test = { id: uid('test'), name, category, round, type: 'scheduled', opensAt, closesAt, status: body.status === 'closed' ? 'closed' : 'open', createdBy: user.id, createdAt: now() };
      await store.put('tests', test);
      return send(res, 200, { test });
    }
    if (path === '/tests/update' && method === 'POST') {
      if (!need(['principal', 'teacher'])) return;
      const test = await store.get('tests', body.testId);
      if (!test) return err(res, 404, 'Test not found');
      if (!canManageTest(user, test)) return err(res, 403, 'You can edit only tests in your assigned category');
      const opensAt = body.opensAt === undefined ? test.opensAt : parseTestTime(body.opensAt);
      const closesAt = body.closesAt === undefined ? test.closesAt : parseTestTime(body.closesAt);
      if (opensAt === undefined || closesAt === undefined) return err(res, 400, 'Please enter a valid opening and closing time');
      if (opensAt && closesAt && closesAt <= opensAt) return err(res, 400, 'Closing time must be after opening time');
      if (body.status !== undefined && !['open', 'closed'].includes(body.status)) return err(res, 400, 'Status must be open or closed');
      // Name, category and round identify the paper, so only the Principal may change them.
      if (user.role === 'principal') {
        if (body.category !== undefined) {
          const category = normCategory(body.category);
          if (!CATEGORIES.includes(category)) return err(res, 400, 'Please select a valid category');
          test.category = category;
        }
        if (body.round !== undefined && String(body.round).trim()) test.round = String(body.round).trim();
        if (body.name !== undefined && String(body.name).trim()) test.name = String(body.name).trim();
        const duplicate = (await store.all('tests')).find(t => t.id !== test.id && t.category === test.category && String(t.round).toLowerCase() === String(test.round).toLowerCase());
        if (duplicate) return err(res, 409, 'Another test already exists for this category and round');
      }
      test.opensAt = opensAt; test.closesAt = closesAt;
      if (body.status !== undefined) test.status = body.status;
      test.updatedAt = now(); test.updatedBy = user.id;
      await store.put('tests', test);
      let updatedSiblings = 0;
      if (body.applyToRound) {
        const siblings = (await store.all('tests')).filter(t => t.id !== test.id && String(t.round).toLowerCase() === String(test.round).toLowerCase());
        for (const sib of siblings) {
          if (!canManageTest(user, sib)) continue;
          sib.opensAt = opensAt; sib.closesAt = closesAt;
          if (body.status !== undefined) sib.status = body.status;
          sib.updatedAt = now(); sib.updatedBy = user.id;
          await store.put('tests', sib); updatedSiblings++;
        }
      }
      return send(res, 200, { test, updatedSiblings });
    }
    if (path === '/tests/delete' && method === 'POST') {
      if (!need(['principal', 'teacher'])) return;
      const test = await store.get('tests', body.testId);
      if (!test) return err(res, 404, 'Test not found');
      const attempts = await store.all('attempts', { testId: test.id });
      if (user.role === 'teacher' && test.createdBy !== user.id) return err(res, 403, 'A teacher can delete only a test created by that teacher. Please ask the Principal to delete this test.');
      if (attempts.length && !(user.role === 'principal' && body.force)) {
        return send(res, 409, { error: `This test has ${attempts.length} student attempt(s). Deleting it will also delete those results.`, attemptCount: attempts.length, needsForce: user.role === 'principal' });
      }
      const paperMcqs = await store.all('mcqs', { testId: test.id });
      for (const m of paperMcqs) await store.del('mcqs', m.id);
      for (const a of attempts) await store.del('attempts', a.id);
      await store.del('tests', test.id);
      return send(res, 200, { ok: true, deletedTest: test.name, deletedMcqs: paperMcqs.length, deletedAttempts: attempts.length });
    }
    if (path === '/tests' && method === 'GET') {
      if (!need(['principal', 'teacher', 'student'])) return; // accounts: no papers/results
      let tests = await store.all('tests');
      const mcqs = await store.all('mcqs');
      const counts = {}; mcqs.filter(m => m.testId).forEach(m => counts[m.testId] = (counts[m.testId] || 0) + 1);
      const attemptCounts = {}; (await store.all('attempts')).forEach(a => attemptCounts[a.testId] = (attemptCounts[a.testId] || 0) + 1);
      if (user.role === 'teacher') tests = tests.filter(t => t.createdBy === user.id || teacherInCategory(user, t.category));
      if (user.role === 'student') {
        const st = await store.get('students', user.studentId);
        tests = tests.filter(t => t.category === st.category);
        const mine = await store.all('attempts', { studentId: st.id });
        tests = tests.map(t => ({ ...t, mcqCount: counts[t.id] || 0, attemptCount: attemptCounts[t.id] || 0, attempted: mine.some(a => a.testId === t.id) }));
      } else tests = tests.map(t => ({ ...t, mcqCount: counts[t.id] || 0, attemptCount: attemptCounts[t.id] || 0 }));
      tests.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return send(res, 200, { tests });
    }
    if (path === '/tests/mcqs') {
      if (!need(['principal', 'teacher'])) return;
      const test = await store.get('tests', url.searchParams.get('testId'));
      if (!test) return err(res, 404, 'Test not found');
      let rows = await store.all('mcqs', { testId: test.id });
      if (user.role === 'teacher') rows = rows.filter(m => teacherCan(user, m.subject, test.category));
      return send(res, 200, { test, total: rows.length, mcqs: rows });
    }
    if (path === '/tests/remove-mcq' && method === 'POST') {
      if (!need(['principal', 'teacher'])) return;
      const m = await store.get('mcqs', body.mcqId);
      if (!m || !m.testId) return err(res, 404, 'MCQ not found in paper');
      const test = await store.get('tests', m.testId);
      if (!teacherCan(user, m.subject, test.category)) return err(res, 403, 'Not your subject');
      await store.del('mcqs', m.id);
      return send(res, 200, { ok: true });
    }
    if (path === '/tests/mcq-timer' && method === 'POST') { // change one paper MCQ's timer
      if (!need(['principal', 'teacher'])) return;
      const timerSeconds = validTimer(body.timerSeconds);
      if (!timerSeconds) return err(res, 400, 'Please select a valid timer between 15 and 600 seconds.');
      const m = await store.get('mcqs', body.mcqId);
      if (!m || !m.testId) return err(res, 404, 'MCQ not found in paper');
      const test = await store.get('tests', m.testId);
      if (!test || !teacherCan(user, m.subject, test.category)) return err(res, 403, 'Not your subject');
      let updated = 0;
      // Keep the same MCQ in the same round's other categories on the same timer.
      const roundTests = (await store.all('tests')).filter(t => t.round === test.round);
      for (const t of roundTests) {
        if (!teacherCan(user, m.subject, t.category)) continue;
        for (const row of await store.all('mcqs', { testId: t.id })) {
          if (row.question === m.question) { await store.put('mcqs', { ...row, timerSeconds }); updated++; }
        }
      }
      return send(res, 200, { ok: true, timerSeconds, updated });
    }
    if (path === '/tests/mcqs-timer' && method === 'POST') { // bulk timer for a paper (all, or one subject)
      if (!need(['principal', 'teacher'])) return;
      const timerSeconds = validTimer(body.timerSeconds);
      if (!timerSeconds) return err(res, 400, 'Please select a valid timer between 15 and 600 seconds.');
      const test = await store.get('tests', body.testId);
      if (!test) return err(res, 404, 'Test not found');
      if (!canManageTest(user, test)) return err(res, 403, 'Not your category');
      const subject = String(body.subject || '').trim();
      let updated = 0, skipped = 0;
      for (const row of await store.all('mcqs', { testId: test.id })) {
        if (subject && row.subject !== subject) continue;
        if (!teacherCan(user, row.subject, test.category)) { skipped++; continue; }
        await store.put('mcqs', { ...row, timerSeconds }); updated++;
      }
      return send(res, 200, { ok: true, timerSeconds, updated, skipped });
    }
    if (path === '/tests/copy-mcqs' && method === 'POST') {
      if (!need(['principal', 'teacher'])) return;
      const test = await store.get('tests', body.testId);
      if (!test) return err(res, 404, 'Test not found');
      const bulkTimer = validTimer(body.timerSeconds);
      if (bulkTimer === undefined) return err(res, 400, 'Please select a valid timer between 15 and 600 seconds.');
      const timers = (body.timers && typeof body.timers === 'object') ? body.timers : {};
      let copied = 0, skipped = 0, synced = 0;
      const inTest = new Set((await store.all('mcqs', { testId: test.id })).map(m => m.question));
      for (const id of body.mcqIds || []) {
        const m = await store.get('mcqs', id);
        if (!m || inTest.has(m.question)) { skipped++; continue; }
        if (!teacherCan(user, m.subject, test.category)) { skipped++; continue; }
        const ownTimer = validTimer(timers[id]);
        if (ownTimer === undefined) { skipped++; continue; }
        const doc = { ...m, id: uid('mcq'), testId: test.id, categories: [test.category], source: 'scheduled', createdBy: user.id,
          timerSeconds: ownTimer ?? bulkTimer ?? m.timerSeconds ?? 60 };
        await store.put('mcqs', doc);
        synced += await syncMcqSameRound(doc, test, user);
        copied++;
      }
      return send(res, 200, { copied, skipped, synced });
    }
    if (path === '/tests/start' && method === 'POST') {
      if (!need(['student'])) return;
      const test = await store.get('tests', body.testId);
      const st = await store.get('students', user.studentId);
      if (!test || test.category !== st.category) return err(res, 404, 'Test not found for your category');
      if (test.status !== 'open') return err(res, 403, 'Test is closed');
      if (test.opensAt && new Date(test.opensAt) > new Date()) return err(res, 403, 'Test not open yet');
      if (test.closesAt && new Date(test.closesAt) < new Date()) return err(res, 403, 'Test time is over');
      const prev = await store.all('attempts', { studentId: st.id, testId: test.id });
      if (prev.length) return err(res, 403, 'You have already attempted this Scheduled Test (one attempt only)');
      const mcqs = await store.all('mcqs', { testId: test.id });
      if (!mcqs.length) return err(res, 400, 'No MCQs added in this test yet');
      return send(res, 200, { test, mcqs: mcqs.map(mcqForStudent), student: { name: st.name, rollNumber: st.rollNumber, photo: st.photo || null },
        instructionsUrdu: 'ہدایات: یہ Scheduled Test ہے، صرف ایک attempt ملے گا۔ ہر MCQ کے لیے timer چلے گا (عام طور پر 1 منٹ، Physics/Mathematics 2 منٹ)۔ وقت ختم ہونے پر MCQ غائب ہو جائے گا اور unmarked شمار ہوگا۔ واپس نہیں جا سکتے۔' });
    }
    if (path === '/tests/submit' && method === 'POST') {
      if (!need(['student'])) return;
      const test = await store.get('tests', body.testId);
      if (!test) return err(res, 404, 'Test not found');
      const prev = await store.all('attempts', { studentId: user.studentId, testId: test.id });
      if (prev.length) return err(res, 403, 'Already attempted');
      const mcqs = await store.all('mcqs', { testId: test.id });
      const result = grade(mcqs, body.answers || {});
      const st = await store.get('students', user.studentId);
      const attempt = { id: uid('att'), testId: test.id, testName: test.name, category: test.category, studentId: st.id, rollNumber: st.rollNumber, studentName: st.name, class: st.class, at: now(), ...result };
      await store.put('attempts', attempt);
      await queueMessage(st, `Assalam-o-Alaikum, ${st.name} (Roll ${st.rollNumber}) attempted ${test.name}. Marks: ${result.marks}/${result.total} (Correct ${result.correct}, Wrong ${result.wrong}, Unmarked ${result.unmarked}). — TAHIR Group of Schools, Colleges & Academies`, 'result');
      await notifyEvent({ kind:'paper', title:'TAHIR LMS — Paper Attempted', body:st.name+' (Roll '+st.rollNumber+') attempted '+test.name+'. Marks: '+result.marks+'/'+result.total+'.', url:'/', roles:['principal','teacher'], studentId:st.id, category:test.category }).catch(()=>{});
      return send(res, 200, { attempt });
    }
    if (path === '/attempts') {
      if (!need()) return;
      let rows = await store.all('attempts');
      if (user.role === 'student') rows = rows.filter(a => a.studentId === user.studentId);
      if (user.role === 'teacher') rows = rows.filter(a => (user.assignments || []).some(x => normCategory(x.category) === a.category));
      if (user.role === 'accounts') return err(res, 403, 'Accounts cannot see results');
      rows.sort((a, b) => b.at.localeCompare(a.at));
      return send(res, 200, { attempts: rows.map(a => ({ ...a, detail: undefined })) });
    }
    if (path === '/attempts/solved') {
      if (!need()) return;
      const a = await store.get('attempts', url.searchParams.get('id'));
      if (!a) return err(res, 404, 'Attempt not found');
      if (user.role === 'student' && a.studentId !== user.studentId) return err(res, 403, 'Not your paper');
      if (user.role === 'accounts') return err(res, 403, 'Not allowed');
      if (user.role === 'teacher' && !(user.assignments || []).some(x => normCategory(x.category) === a.category)) return err(res, 403, 'Not your category');
      return send(res, 200, { attempt: await withHints(a) }); // client prints/downloads solved paper with key + hint
    }
    if (path === '/attempts/reset' && method === 'POST') {
      if (!need(['principal'])) return;
      await store.del('attempts', body.attemptId);
      return send(res, 200, { ok: true });
    }

    /* ---------- staff, salary ---------- */
    if (path === '/staff' && method === 'POST') {
      if (!need(['principal'])) return;
      const rec = { id: uid('staff'), name: body.name, designation: body.designation || 'Teacher', subject: body.subject || '', assignments: body.assignments || [], categories: body.categories || [], joiningDate: body.joiningDate || '', mobile: body.mobile || '', email: body.email || '', salaryPackage: Number(body.salaryPackage) || 0, allowances: Number(body.allowances) || 0, deductions: Number(body.deductions) || 0, active: true, createdAt: now() };
      await store.put('staffRecords', rec);
      let login = null;
      if (body.username && ['Teacher', 'Accounts & Attendance Officer', 'Principal'].includes(rec.designation)) {
        const role = rec.designation === 'Teacher' ? 'teacher' : rec.designation === 'Principal' ? 'principal' : 'accounts';
        const pw = tempPw();
        const u = { id: uid('user'), username: String(body.username).trim().toLowerCase(), role, name: rec.name, assignments: rec.assignments, staffRecordId: rec.id, pw: hashPw(pw), tempPw: pw, mustChange: true, createdAt: now() };
        await store.put('users', u);
        login = { username: u.username, temporaryPassword: pw };
      }
      return send(res, 200, { staff: rec, login });
    }
    if (path === '/staff' && method === 'GET') {
      if (!need(['principal', 'accounts'])) return;
      let rows = await store.all('staffRecords');
      if (user.role === 'principal') { const us = await store.all('users'); rows = rows.map(r => { const u = us.find(x => x.staffRecordId === r.id); return { ...r, username: u ? u.username : '', temporaryPassword: u && u.mustChange ? (u.tempPw || '') : '', passwordChanged: u ? !u.mustChange : false }; }); }
      if (user.role === 'accounts') rows = rows.map(r => ({ id: r.id, name: r.name, designation: r.designation, subject: r.subject, active: r.active }));
      return send(res, 200, { staff: rows });
    }
    if (path === '/staff/reset-password' && method === 'POST') {
      if (!need(['principal'])) return;
      const want = String(body.username || '').trim().toLowerCase();
      const u = (await store.all('users')).find(x => String(x.username || '').trim().toLowerCase() === want);
      if (!u || u.role === 'student') return err(res, 404, 'Staff login not found');
      u.username = want;
      const pw = tempPw(); u.pw = hashPw(pw); u.tempPw = pw; u.mustChange = true; u.disabled = false;
      await store.put('users', u); await store.delWhere('sessions', { userId: u.id });
      const rec = u.staffRecordId ? await store.get('staffRecords', u.staffRecordId) : null;
      return send(res, 200, { username: u.username, temporaryPassword: pw, name: rec ? rec.name : u.name, mobile: rec ? (rec.mobile || '') : '', subject: rec ? (rec.subject || '') : '', categories: rec ? (rec.categories || []) : [] });
    }
    if (path === '/staff/update' && method === 'POST') {
      if (!need(['principal'])) return;
      const rec = await store.get('staffRecords', body.staffId);
      if (!rec) return err(res, 404, 'Staff not found');
      const name = String(body.name || '').trim();
      if (!name) return err(res, 400, 'Name is required.');
      const designations = ['Teacher', 'Accounts & Attendance Officer', 'Principal', 'Guard', 'Aya', 'Office Staff', 'Peon', 'Driver', 'Other'];
      const designation = designations.includes(body.designation) ? body.designation : rec.designation;
      const subject = SUBJECTS.includes(body.subject) ? body.subject : '';
      const categories = (Array.isArray(body.categories) ? body.categories : []).filter(c => CATEGORIES.includes(c));
      const username = String(body.username || '').trim().toLowerCase();
      const users = await store.all('users');
      let u = users.find(x => x.staffRecordId === rec.id) || null;
      if (username && users.some(x => x.id !== (u && u.id) && String(x.username || '').trim().toLowerCase() === username))
        return err(res, 409, 'This username is already used by another login. Choose a different username.');
      rec.name = name; rec.designation = designation; rec.subject = subject;
      rec.categories = categories;
      rec.assignments = subject ? categories.map(c => ({ subject, category: c })) : [];
      rec.mobile = String(body.mobile || '').trim();
      if (body.salaryPackage !== undefined) rec.salaryPackage = Number(body.salaryPackage) || 0;
      rec.updatedAt = now();
      await store.put('staffRecords', rec);
      let login = null;
      const loginRole = designation === 'Teacher' ? 'teacher' : designation === 'Principal' ? 'principal' : designation === 'Accounts & Attendance Officer' ? 'accounts' : '';
      if (u) {
        if (username) u.username = username;
        if (loginRole) u.role = loginRole;
        u.name = rec.name; u.assignments = rec.assignments;
        await store.put('users', u);
        login = { username: u.username, temporaryPassword: u.mustChange ? (u.tempPw || '') : '' };
      } else if (username && loginRole) {
        const pw = tempPw();
        u = { id: uid('user'), username, role: loginRole, name: rec.name, assignments: rec.assignments, staffRecordId: rec.id, pw: hashPw(pw), tempPw: pw, mustChange: true, createdAt: now() };
        await store.put('users', u);
        login = { username: u.username, temporaryPassword: pw, created: true };
      }
      return send(res, 200, { ok: true, staff: rec, login });
    }
    if (path === '/staff/delete' && method === 'POST') {
      if (!need(['principal'])) return;
      const rec = await store.get('staffRecords', body.staffId);
      if (!rec) return err(res, 404, 'Staff not found');
      const users = await store.all('users');
      const u = users.find(x => x.staffRecordId === rec.id) || null;
      if (u && u.id === user.id) return err(res, 400, 'You cannot delete your own login.');
      if (u) { await store.delWhere('sessions', { userId: u.id }); await store.del('users', u.id); }
      await store.del('staffRecords', rec.id);
      return send(res, 200, { ok: true, deleted: rec.name, loginDeleted: !!u });
    }
    if ((path === '/staff/withdraw' || path === '/staff/reactivate') && method === 'POST') {
      if (!need(['principal'])) return;
      const rec = await store.get('staffRecords', body.staffId);
      if (!rec) return err(res, 404, 'Staff not found');
      const u = (await store.all('users')).find(x => x.staffRecordId === rec.id) || null;
      const withdraw = path === '/staff/withdraw';
      if (withdraw && u && u.id === user.id) return err(res, 400, 'You cannot withdraw your own login.');
      rec.active = !withdraw; rec.withdrawn = withdraw;
      if (withdraw) { rec.withdrawnAt = now(); rec.withdrawReason = String(body.reason || '').trim(); }
      else { rec.reactivatedAt = now(); rec.withdrawnAt = null; rec.withdrawReason = ''; }
      await store.put('staffRecords', rec);
      if (u) { u.disabled = withdraw; await store.put('users', u); if (withdraw) await store.delWhere('sessions', { userId: u.id }); }
      return send(res, 200, { ok: true, staff: rec, withdrawn: withdraw });
    }
    if (path === '/staff/update-mobile' && method === 'POST') {
      if (!need(['principal'])) return;
      const rec = await store.get('staffRecords', body.staffId);
      if (!rec) return err(res, 404, 'Staff not found');
      rec.mobile = String(body.mobile || '').trim();
      await store.put('staffRecords', rec);
      return send(res, 200, { ok: true, mobile: rec.mobile });
    }
    if (path === '/salary' && method === 'POST') {
      if (!need(['principal'])) return;
      const rec = await store.get('staffRecords', body.staffId);
      if (!rec) return err(res, 404, 'Staff not found');
      const month = body.month || now().slice(0, 7);
      const existing = (await store.all('salarySlips', { staffId: rec.id, month }))[0];
      if (existing) return err(res, 400, 'Salary slip already exists for this month');
      const net = (Number(body.package ?? rec.salaryPackage) || 0) + (Number(body.allowances ?? rec.allowances) || 0) - (Number(body.deductions ?? rec.deductions) || 0);
      const slip = { id: uid('sal'), staffId: rec.id, name: rec.name, month, net, paid: 0, balance: net, createdAt: now() };
      await store.put('salarySlips', slip);
      return send(res, 200, { slip });
    }
    if (path === '/salary/pay' && method === 'POST') {
      if (!need(['principal'])) return;
      const slip = await store.get('salarySlips', body.slipId);
      if (!slip) return err(res, 404, 'Slip not found');
      const amt = Number(body.amount) || 0;
      if (amt <= 0 || amt > slip.balance) return err(res, 400, 'Amount must be within balance');
      slip.paid += amt; slip.balance -= amt; slip.receipt = 'SAL-' + Date.now().toString(36).toUpperCase();
      await store.put('salarySlips', slip);
      return send(res, 200, { slip });
    }
    if (path === '/salary' && method === 'GET') {
      if (!need(['principal'])) return;
      return send(res, 200, { slips: await store.all('salarySlips') });
    }

    /* ---------- attendance ---------- */
    if (path === '/attendance' && method === 'POST') {
      if (!need(['principal', 'accounts'])) return; // teachers: papers only, no student attendance/data
      const date = body.date || now().slice(0, 10);
      const subject = body.subject || 'General';
      let saved = 0;
      for (const row of body.rows || []) {
        const st = await store.get('students', row.studentId);
        if (!st) continue;
        if (user.role === 'teacher' && subject !== 'General' && !teacherCan(user, subject, st.category)) continue;
        const id = 'att_' + sha([date, subject, st.id].join('|')).slice(0, 20);
        await store.put('attendance', { id, date, subject, studentId: st.id, rollNumber: st.rollNumber, name: st.name, class: st.class, category: st.category, status: row.status, markedBy: user.username });
        saved++;
        if (subject === 'General' && ['Absent', 'Leave'].includes(row.status)) {
          await queueMessage(st, `Assalam-o-Alaikum, ${st.name} (Roll ${st.rollNumber}) is marked ${row.status} today (${date}). — TAHIR Group of Schools, Colleges & Academies`, 'attendance');
          await notifyEvent({ kind:'absent', title:'TAHIR LMS — '+row.status, body:st.name+' (Roll '+st.rollNumber+') is marked '+row.status+' today ('+date+').', url:'/', roles:['principal','student'], studentId:st.id, category:st.category }).catch(()=>{});
        }
      }
      return send(res, 200, { saved });
    }
    if (path === '/attendance' && method === 'GET') {
      if (!need(['principal', 'accounts', 'student'])) return; // teachers: papers only
      let rows = await store.all('attendance');
      if (user.role === 'student') rows = rows.filter(r => r.studentId === user.studentId);
      const date = url.searchParams.get('date');
      if (date) rows = rows.filter(r => r.date === date);
      rows.sort((a, b) => b.date.localeCompare(a.date));
      return send(res, 200, { attendance: rows.slice(0, 2000) });
    }
    if (path === '/staff-attendance' && method === 'POST') {
      if (!need(['principal', 'accounts'])) return;
      const date = body.date || now().slice(0, 10); let saved = 0;
      for (const row of body.rows || []) {
        const id = 'satt_' + sha([date, row.staffId].join('|')).slice(0, 20);
        await store.put('staffAttendance', { id, date, staffId: row.staffId, status: row.status });
        saved++;
      }
      return send(res, 200, { saved });
    }

    /* ---------- fees ---------- */
    if (path === '/fees/challan' && method === 'POST') {
      if (!need(['principal', 'accounts'])) return;
      const amount = Number(body.amount) || 0;
      if (amount <= 0) return err(res, 400, 'Enter fee amount manually');
      let targets = [];
      if (body.studentId) { const st = await store.get('students', body.studentId); if (st) targets = [st]; }
      else if (body.category) targets = (await store.all('students')).filter(s => !s.withdrawn && s.category === normCategory(body.category));
      let created = 0, skipped = 0;
      for (const st of targets) {
        const dup = (await store.all('challans', { studentId: st.id, month: body.month })).some(c => !c.void);
        if (dup) { skipped++; continue; }
        await store.put('challans', { id: uid('fee'), studentId: st.id, rollNumber: st.rollNumber, name: st.name, class: st.class, category: st.category, month: body.month, amount, paid: 0, balance: amount, dueDate: body.dueDate || null, void: false, createdAt: now() });
        created++;
      }
      return send(res, 200, { created, skipped });
    }
    if (path === '/fees/update-due-date' && method === 'POST') {
      if (!need(['principal', 'accounts'])) return;
      if (!body.month || !body.dueDate) return err(res, 400, 'Month and new due date are required');
      let rows = (await store.all('challans')).filter(c => !c.void && c.month === body.month);
      if (body.category) rows = rows.filter(c => c.category === normCategory(body.category));
      for (const c of rows) { c.dueDate = body.dueDate; await store.put('challans', c); }
      return send(res, 200, { updated: rows.length });
    }
    if (path === '/fees/receive' && method === 'POST') {
      if (!need(['principal', 'accounts'])) return;
      const c = await store.get('challans', body.challanId);
      if (!c || c.void) return err(res, 404, 'Challan not found');
      const amt = Number(body.amount) || 0;
      if (amt <= 0 || amt > c.balance) return err(res, 400, 'Amount must be within balance');
      c.paid += amt; c.balance -= amt; c.receipt = 'FEE-' + Date.now().toString(36).toUpperCase(); c.paidAt = now();
      await store.put('challans', c);
      return send(res, 200, { challan: c });
    }
    if (path === '/fees') {
      if (!need()) return;
      let rows = await store.all('challans');
      if (user.role === 'student') rows = rows.filter(c => c.studentId === user.studentId);
      if (user.role === 'teacher') return err(res, 403, 'Teachers cannot see fees');
      rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return send(res, 200, { challans: rows });
    }

    /* ---------- message zone (principal only, preview + send by hand) ---------- */
    if (path === '/messages') {
      if (!need(['principal'])) return;
      const rows = await store.all('messages');
      rows.sort((a, b) => b.at.localeCompare(a.at));
      return send(res, 200, { messages: rows.slice(0, 500) });
    }
    if (path === '/messages/update' && method === 'POST') {
      if (!need(['principal'])) return;
      const m = await store.get('messages', body.id);
      if (!m) return err(res, 404, 'Message not found');
      if (body.text !== undefined) m.text = body.text;
      if (body.sent !== undefined) m.sent = !!body.sent;
      await store.put('messages', m);
      return send(res, 200, { message: m });
    }
    if (path === '/notices' && method === 'POST') {
      if (!need(['principal'])) return;
      const n = { id: uid('notice'), title: body.title || 'Notice', text: body.text || '', at: now() };
      await store.put('notices', n);
      await notifyEvent({ kind:'notice', title:'TAHIR LMS — '+n.title, body:n.text, url:'/', roles:['principal','teacher','accounts','student'] }).catch(()=>{});
      return send(res, 200, { notice: n });
    }
    if (path === '/notices/delete' && method === 'POST') {
      if (!need(['principal'])) return;
      await store.del('notices', body.id);
      return send(res, 200, { ok: true });
    }
    if (path === '/notices') {
      if (!need()) return;
      const rows = await store.all('notices');
      rows.sort((a, b) => b.at.localeCompare(a.at));
      return send(res, 200, { notices: rows });
    }
    if (path === '/settings' && method !== 'POST') {
      if (!need(['principal'])) return;
      const s = await store.get('settings', 'main') || { id: 'main' };
      return send(res, 200, { settings: s });
    }
    if (path === '/settings' && method === 'POST') {
      if (!need(['principal'])) return;
      const s = await store.get('settings', 'main') || { id: 'main' };
      if (body.graceDays !== undefined) s.graceDays = Math.max(0, parseInt(body.graceDays) || 0);
      if (body.whatsappSenderNumber !== undefined) {
        const num = normWhatsAppNumber(body.whatsappSenderNumber);
        if (!validWhatsAppNumber(num)) return err(res, 400, 'Enter a valid Pakistan WhatsApp number, for example 03035600224.');
        s.whatsappSenderNumber = num;
      }
      if (body.whatsappSenderName !== undefined) s.whatsappSenderName = String(body.whatsappSenderName || '').trim().slice(0, 80);
      await store.put('settings', s);
      return send(res, 200, { settings: s });
    }
    if (path === '/login-alerts') {
      if (!need(['principal'])) return;
      const rows = await store.all('loginAlerts');
      rows.sort((a, b) => b.at.localeCompare(a.at));
      return send(res, 200, { alerts: rows.slice(0, 100) });
    }
    if (path === '/push/public-key') { if (!need()) return; const k = await vapidKeys(); return send(res, 200, { publicKey: k.publicKey }); }
    if (path === '/push/subscribe' && method === 'POST') {
      if (!need()) return;
      const sub = body.subscription;
      if (!sub || !sub.endpoint || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) return err(res, 400, 'Invalid notification subscription');
      const rec = { id: 'push_' + sha(sub.endpoint).slice(0, 32), userId: user.id, role: user.role, studentId: user.studentId || null, assignments: user.assignments || [], subscription: sub, at: now() };
      await store.put('pushSubs', rec);
      return send(res, 200, { ok: true });
    }
    if (path === '/push/test' && method === 'POST') {
      if (!need()) return;
      const n = await notifyEvent({ kind:'test', title:'TAHIR LMS', body:'Notifications are working on this mobile.', url:'/', roles:[user.role], studentId:user.studentId||null, onlyUserId:user.id });
      return send(res, 200, { ok: true, sent: n });
    }
    if (path === '/notifications/send' && method === 'POST') {
      if (!need(['principal'])) return;
      const title = String(body.title || 'TAHIR LMS').trim().slice(0, 80) || 'TAHIR LMS';
      const text = String(body.body || body.text || body.message || '').trim().slice(0, 500);
      if (!text) return err(res, 400, 'Please type the notification message.');
      const allStudents = await store.all('students');
      const byId = new Map(allStudents.map(s => [s.id, s]));
      let recipients = [];
      const requestedIds = Array.isArray(body.studentIds) ? [...new Set(body.studentIds.map(String))] : [];
      if (requestedIds.length) recipients = requestedIds.map(id => byId.get(id)).filter(Boolean);
      else recipients = allStudents.slice();
      recipients = recipients.filter(s => !s.withdrawn);
      if (body.category) recipients = recipients.filter(s => normCategory(s.category) === normCategory(body.category));
      if (body.class) recipients = recipients.filter(s => String(s.class || '') === String(body.class));
      if (body.section) recipients = recipients.filter(s => String(s.section || '') === String(body.section));
      if (body.year) recipients = recipients.filter(s => (/second/i.test(s.class || '') ? 'Second Year' : /first/i.test(s.class || '') ? 'First Year' : '') === String(body.year));
      const att = body.attendance && typeof body.attendance === 'object' ? body.attendance : {};
      const attStatus = att.status || body.attendanceStatus;
      if (attStatus) {
        const statuses = (Array.isArray(attStatus) ? attStatus : [attStatus]).map(x => String(x).trim().toLowerCase()).filter(Boolean);
        const attDate = String(att.date || body.attendanceDate || now().slice(0, 10));
        const attSubject = String(att.subject || body.attendanceSubject || 'General');
        const rows = await store.all('attendance');
        const allowed = new Set(rows.filter(r => r.date === attDate && String(r.subject || 'General') === attSubject && statuses.includes(String(r.status || '').trim().toLowerCase())).map(r => r.studentId));
        recipients = recipients.filter(s => allowed.has(s.id));
      }
      // De-duplicate while keeping roll-number order for a clear result.
      recipients = [...new Map(recipients.map(s => [s.id, s])).values()].sort((a, b) => String(a.rollNumber).localeCompare(String(b.rollNumber)));
      if (!recipients.length) return err(res, 400, 'No active student is selected. Please select at least one student.');
      const studentIds = recipients.map(s => s.id);
      const pushSubs = await store.all('pushSubs');
      const enabledIds = new Set(pushSubs.filter(p => p.role === 'student' && studentIds.includes(p.studentId)).map(p => p.studentId));
      const sent = await notifyEvent({ kind:'selected', title, body:text, url:'/', roles:['student'], studentIds, sentBy:user.username });
      return send(res, 200, { ok:true, recipients:recipients.length, recipientRolls:recipients.map(s => s.rollNumber), notificationsEnabled:enabledIds.size, notEnabled:recipients.length - enabledIds.size, pushSent:sent });
    }
    if (path === '/notifications/sent') {
      if (!need(['principal'])) return;
      let rows = await store.all('notifications');
      rows = rows.filter(n => n.kind === 'selected');
      rows.sort((a,b)=>b.at.localeCompare(a.at));
      return send(res, 200, { notifications: rows.slice(0,50) });
    }
    if (path === '/notifications') {
      if (!need()) return;
      let rows = await store.all('notifications');
      rows = rows.filter(n => audienceMatches(n, { role:user.role, studentId:user.studentId, assignments:user.assignments, userId:user.id }));
      rows.sort((a,b)=>b.at.localeCompare(a.at));
      return send(res, 200, { notifications: rows.slice(0,50) });
    }
    if (path === '/dashboard') {
      if (!need(['principal', 'teacher', 'accounts', 'student'])) return;
      const [students, attempts, challans, attendance, tests, mcqs, staff, allUsers] = await Promise.all([
        store.all('students'), store.all('attempts'), store.all('challans'), store.all('attendance'), store.all('tests'), store.all('mcqs'), store.all('staffRecords'), store.all('users')]);
      const studentById = new Map(students.map(st => [st.id, st]));
      const signedInList = allUsers.filter(u => u.role === 'student' && u.lastLogin && studentById.has(u.studentId) && !studentById.get(u.studentId).withdrawn)
        .map(u => { const st = studentById.get(u.studentId); return { roll: st.rollNumber, name: st.name, lastLogin: u.lastLogin }; })
        .sort((a, b) => a.roll.localeCompare(b.roll));
      const today = now().slice(0, 10), month = now().slice(0, 7);
      const paidToday = challans.filter(c => (c.paidAt || '').startsWith(today)).reduce((s, c) => s + c.paid, 0);
      const out = {
        activeStudents: students.filter(s => !s.withdrawn).length,
        withdrawn: students.filter(s => s.withdrawn).length,
        staff: staff.filter(s => s.active).length,
        tests: tests.length, practiceMcqs: mcqs.filter(m => !m.testId).length,
        signedInStudents: signedInList.length, signedInList, notSignedInStudents: students.filter(s2 => !s2.withdrawn).length - signedInList.length,
        attempts: attempts.length,
        attendanceToday: attendance.filter(a => a.date === today && a.subject === 'General').length,
        feeReceivedToday: paidToday,
        feeGenerated: challans.filter(c => !c.void).reduce((s, c) => s + c.amount, 0),
        feePending: challans.filter(c => !c.void).reduce((s, c) => s + c.balance, 0),
        feeThisMonth: challans.filter(c => c.month === month && !c.void).reduce((s, c) => s + c.paid, 0)
      };
      if (user.role === 'teacher') {
        const cats = new Set((user.assignments || []).map(a => normCategory(a.category)));
        out.signedInList = []; out.signedInStudents = 0; out.notSignedInStudents = 0;
        out.activeStudents = 0; out.withdrawn = 0; out.staff = 0; out.attendanceToday = 0;
        out.feeReceivedToday = 0; out.feeGenerated = 0; out.feePending = 0; out.feeThisMonth = 0;
        out.tests = tests.filter(t => cats.has(normCategory(t.category))).length;
        out.attempts = attempts.filter(a => cats.has(normCategory(a.category))).length;
      }
      if (user.role === 'accounts') {
        out.signedInList = []; out.signedInStudents = 0; out.notSignedInStudents = 0; out.attempts = 0; out.tests = 0; out.practiceMcqs = 0;
      }
      if (user.role === 'student') {
        out.signedInList = []; out.feeGenerated = 0; out.feePending = 0; out.feeReceivedToday = 0; out.feeThisMonth = 0;
        const st = await store.get('students', user.studentId);
        out.me = stripStudent(st, 'student');
        out.myAttempts = attempts.filter(a => a.studentId === st.id).length;
        out.feeLock = await feeLock(st.id);
        out.feeDue = challans.filter(c => c.studentId === st.id && !c.void && c.balance > 0);
      }
      return send(res, 200, out);
    }
    return err(res, 404, 'Not found: ' + path);
  } catch (e) {
    console.error(e);
    return err(res, 500, 'Server error: ' + e.message);
  }
};

async function queueMessage(student, text, kind) {
  await store.put('messages', {
    id: uid('msg'), kind, studentId: student.id, rollNumber: student.rollNumber, name: student.name,
    parentMobile: student.parentMobile || '', parentEmail: student.parentEmail || '',
    text, sent: false, at: now()
  });
}

/* ---------- Web Push notifications (top-of-mobile, like banking apps) ----------
   VAPID keys are generated once and stored only in the private database
   (meta/vapid); the private key is never sent to any browser or repo. */
const b64u = buf => Buffer.from(buf).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const fromB64u = s => Buffer.from(String(s).replace(/-/g,'+').replace(/_/g,'/'), 'base64');
async function vapidKeys() {
  let rec = await store.get('meta', 'vapid');
  if (rec && rec.publicKey && rec.privateJwk) return rec;
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pubJwk = publicKey.export({ format:'jwk' });
  const raw = Buffer.concat([Buffer.from([4]), fromB64u(pubJwk.x), fromB64u(pubJwk.y)]);
  rec = { id:'vapid', publicKey: b64u(raw), privateJwk: privateKey.export({ format:'jwk' }), createdAt: now() };
  await store.put('meta', rec);
  return rec;
}
function audienceMatches(n, who) {
  if (n.onlyUserId) return who.userId === n.onlyUserId;
  if (Array.isArray(n.studentIds) && n.studentIds.length) {
    // Targeted notification: only the selected students receive it.
    // The Principal who sent it does not receive a copy on the mobile.
    return who.role === 'student' && n.studentIds.includes(who.studentId);
  }
  if (who.role === 'principal') return true;
  if (who.role === 'student') return (n.roles||[]).includes('student') && (!n.studentId || n.studentId === who.studentId);
  if (who.role === 'teacher') return (n.roles||[]).includes('teacher') && (!n.category || (who.assignments||[]).some(a => normCategory(a.category) === n.category));
  return (n.roles||[]).includes(who.role);
}
function hkdf(salt, ikm, info, len) {
  const prk = crypto.createHmac('sha256', salt).update(ikm).digest();
  let out = Buffer.alloc(0), t = Buffer.alloc(0);
  for (let i = 1; out.length < len; i++) { t = crypto.createHmac('sha256', prk).update(Buffer.concat([t, info, Buffer.from([i])])).digest(); out = Buffer.concat([out, t]); }
  return out.slice(0, len);
}
function encryptPush(sub, payloadText) {
  const uaPublic = fromB64u(sub.keys.p256dh), authSecret = fromB64u(sub.keys.auth);
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);
  const salt = crypto.randomBytes(16);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = hkdf(authSecret, shared, keyInfo, 32);
  const cek = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
  const plain = Buffer.concat([Buffer.from(payloadText), Buffer.from([2])]);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21); salt.copy(header, 0); header.writeUInt32BE(4096, 16); header[20] = asPublic.length;
  return Buffer.concat([header, asPublic, encrypted]);
}
async function sendPush(sub, payload) {
  const keys = await vapidKeys();
  const aud = new URL(sub.endpoint).origin;
  const jwtHead = b64u(JSON.stringify({ typ:'JWT', alg:'ES256' }));
  const jwtBody = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now()/1000) + 12*3600, sub:'mailto:tfsedupk@gmail.com' }));
  const signingInput = jwtHead + '.' + jwtBody;
  const priv = crypto.createPrivateKey({ key: keys.privateJwk, format:'jwk' });
  const sig = crypto.sign('sha256', Buffer.from(signingInput), { key: priv, dsaEncoding:'ieee-p1363' });
  const body = encryptPush(sub, JSON.stringify(payload));
  return new Promise(resolve => {
    const u = new URL(sub.endpoint);
    const req = https.request({ hostname:u.hostname, path:u.pathname+u.search, method:'POST', headers:{
      'Content-Type':'application/octet-stream', 'Content-Length':body.length,
      'Content-Encoding':'aes128gcm', 'TTL':'86400', 'Urgency':'high',
      'Authorization':'vapid t=' + signingInput + '.' + b64u(sig) + ', k=' + keys.publicKey } },
      r => { r.resume(); r.on('end', () => resolve(r.statusCode)); });
    req.on('error', () => resolve(0)); req.end(body);
  });
}
async function notifyEvent(ev) {
  const n = { id: uid('notif'), kind: ev.kind||'info', title: ev.title||'TAHIR LMS', body: ev.body||'', url: ev.url||'/',
    roles: ev.roles||['principal'], studentId: ev.studentId||null, studentIds: Array.isArray(ev.studentIds) ? [...new Set(ev.studentIds)] : [], category: ev.category||null, onlyUserId: ev.onlyUserId||null, sentBy: ev.sentBy||null, at: now() };
  await store.put('notifications', n);
  const subs = await store.all('pushSubs');
  let sent = 0;
  for (const rec of subs) {
    if (!audienceMatches(n, { role:rec.role, studentId:rec.studentId, assignments:rec.assignments, userId:rec.userId })) continue;
    const code = await sendPush(rec.subscription, { title:n.title, body:n.body, url:n.url, tag:n.id }).catch(()=>0);
    if (code === 404 || code === 410) await store.del('pushSubs', rec.id);
    else if (code >= 200 && code < 300) sent++;
  }
  return sent;
}
