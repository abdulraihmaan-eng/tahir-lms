import { Readable } from 'stream';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const apiHandler = require('../../api/index');

export default async (request) => {
  const url = new URL(request.url);
  const rawBody = Buffer.from(await request.arrayBuffer());
  const req = Readable.from(rawBody.length ? [rawBody] : []);
  req.url = url.pathname + url.search;
  req.method = request.method;
  req.headers = {};
  request.headers.forEach((v, k) => { req.headers[k.toLowerCase()] = v; });
  const headers = new Headers();
  let statusCode = 200, bodyOut = '';
  const res = {
    set statusCode(code) { statusCode = code; },
    get statusCode() { return statusCode; },
    setHeader(name, value) { headers.append(name, value); },
    end(chunk) { if (chunk) bodyOut += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk); }
  };
  await apiHandler(req, res);
  return new Response(bodyOut, { status: statusCode, headers });
};

export const config = { path: '/api/*' };
