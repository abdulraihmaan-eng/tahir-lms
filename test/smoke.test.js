'use strict';
/* Smoke test against in-memory store (no DATABASE_URL). Run: npm test */
process.env.SETUP_SECRET = 'test-secret';
delete process.env.DATABASE_URL;
const assert = require('assert');
const api = require('../api/index.js');
function call(method, path, body, cookie) {
  return new Promise(resolve => {
    const req = { method, url: path, headers: cookie ? { cookie } : {}, body: body || {} };
    req[Symbol.asyncIterator] = async function* () {};
    const res = { statusCode: 0, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(s) { resolve({ code: this.statusCode, headers: this.headers, data: JSON.parse(s || '{}') }); } };
    api(req, res);
  });
}
const cookieOf = r => (r.headers['Set-Cookie'] || '').split(';')[0];
(async () => {
  let r = await call('GET', '/api/health'); assert.strictEqual(r.data.ok, true);
  r = await call('POST', '/api/setup', { secret: 'wrong', username: 'p', password: 'secret1' }); assert.strictEqual(r.code, 403);
  r = await call('POST', '/api/setup', { secret: 'test-secret', username: 'principal', password: 'secret1' });
  assert.strictEqual(r.data.user.role, 'principal'); const pc = cookieOf(r);
  // import 2 students (fake data only)
  r = await call('POST', '/api/import/students', { students: [
    { rollNumber: '0001', name: 'Test One', fatherName: 'F', class: 'First Year', category: 'MDCAT / NUMS', parentMobile: '03000000000' },
    { rollNumber: '0002', name: 'Test Two', class: 'Second Year', category: 'ECAT (ICS)' }] }, pc);
  assert.strictEqual(r.data.added, 2); assert.strictEqual(r.data.issued.length, 2);
  const pw1 = r.data.issued[0].temporaryPassword;
  // practice mcqs
  const mcqs = Array.from({ length: 10 }, (_, i) => ({ subject: 'Biology', category: 'MDCAT/NUMS', categories: ['MDCAT/NUMS'], chapter: 'Ch 1', topic: 'Cells', question: 'Q' + i + '?', optionA: 'a', optionB: 'b', optionC: 'c', optionD: 'd', correctAnswer: 'A', hint: 'h', timerSeconds: 60 }));
  r = await call('POST', '/api/import/mcqs', { mcqs }, pc); assert.strictEqual(r.data.imported, 10);
  // student login + change password
  r = await call('POST', '/api/login', { username: '0001', password: pw1 }); assert.strictEqual(r.data.user.mustChange, true);
  const sc = cookieOf(r);
  r = await call('POST', '/api/change-password', { current: pw1, next: 'student1' }, sc); assert.strictEqual(r.data.ok, true);
  // student must not see parent mobiles
  r = await call('GET', '/api/students', null, sc); assert.strictEqual(r.code, 403);
  // practice flow
  r = await call('GET', '/api/practice/meta', null, sc); assert.strictEqual(r.data.total, 10);
  r = await call('POST', '/api/practice/start', { subjects: ['Biology'], count: 5 }, sc);
  assert.strictEqual(r.data.mcqs.length, 5); assert.ok(!('correct' in r.data.mcqs[0]));
  const answers = {}; r.data.mcqs.forEach(m => answers[m.id] = 'A');
  r = await call('POST', '/api/practice/submit', { sessionId: r.data.sessionId, answers }, sc);
  assert.strictEqual(r.data.attempt.marks, 5);
  // scheduled test: create, copy from database, attempt once only
  r = await call('POST', '/api/tests', { category: 'MDCAT / NUMS', round: 'R:1' }, pc);
  const testId = r.data.test.id;
  r = await call('GET', '/api/mcqs/search?category=' + encodeURIComponent('MDCAT / NUMS'), null, pc);
  const ids = r.data.mcqs.slice(0, 5).map(m => m.id);
  r = await call('POST', '/api/tests/copy-mcqs', { testId, mcqIds: ids }, pc); assert.strictEqual(r.data.copied, 5);
  r = await call('POST', '/api/tests/start', { testId }, sc); assert.strictEqual(r.data.mcqs.length, 5);
  const ans2 = {}; r.data.mcqs.forEach(m => ans2[m.id] = 'B');
  r = await call('POST', '/api/tests/submit', { testId, answers: ans2 }, sc);
  assert.strictEqual(r.data.attempt.wrong, 5);
  const attId = r.data.attempt.id;
  r = await call('POST', '/api/tests/start', { testId }, sc); assert.strictEqual(r.code, 403); // one attempt
  r = await call('GET', '/api/attempts/solved?id=' + attId, null, sc); assert.strictEqual(r.data.attempt.detail.length, 5);
  // message zone queued for principal
  r = await call('GET', '/api/messages', null, pc); assert.ok(r.data.messages.length >= 1);
  // fee challan + receive
  r = await call('POST', '/api/fees/challan', { category: 'MDCAT / NUMS', month: '2027-01', amount: 5000, dueDate: '2027-01-10' }, pc);
  assert.strictEqual(r.data.created, 1);
  r = await call('GET', '/api/dashboard', null, pc); assert.strictEqual(r.data.activeStudents, 2);
  console.log('ALL SMOKE TESTS PASSED');
})().catch(e => { console.error('FAILED', e); process.exit(1); });
