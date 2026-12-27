'use strict';
/* Local test of the Netlify Functions wrapper (in-memory demo DB). */
process.env.SETUP_SECRET = 'testsecret';
const assert = require('assert');
const { handler } = require('../netlify/functions/api');

(async () => {
  let r = await handler({ path: '/.netlify/functions/api/health', httpMethod: 'GET', headers: {}, queryStringParameters: {} });
  assert.strictEqual(r.statusCode, 200);
  assert.strictEqual(JSON.parse(r.body).ok, true);

  r = await handler({ path: '/api/setup', httpMethod: 'POST', headers: {}, body: JSON.stringify({ secret: 'testsecret', username: 'principal', password: 'secret123' }) });
  assert.strictEqual(r.statusCode, 200);
  const cookie = (r.multiValueHeaders['Set-Cookie'] || [])[0];
  assert.ok(cookie && cookie.includes('tahir_session='));

  r = await handler({ path: '/api/me', httpMethod: 'GET', headers: { cookie: cookie.split(';')[0] } });
  assert.strictEqual(JSON.parse(r.body).user.role, 'principal');

  r = await handler({ path: '/api/login', httpMethod: 'POST', headers: {}, body: JSON.stringify({ username: 'principal', password: 'wrong' }) });
  assert.strictEqual(r.statusCode, 401);

  console.log('NETLIFY HANDLER TESTS PASSED');
})().catch(e => { console.error(e); process.exit(1); });
