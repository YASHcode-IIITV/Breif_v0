process.env.NODE_ENV = 'test';
process.env.DB_PATH = ':memory:';
process.env.BCRYPT_ROUNDS = '4';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server');

let server, base;
before(async () => { server = createApp().listen(0); base = `http://127.0.0.1:${server.address().port}`; });
after(() => server.close());

const call = async (method, path, { body, token } = {}) => {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, json, text, headers: res.headers };
};

const SAMPLE = "We need a modern website for our coaching business. It should have a home page, about page and contact page. Maybe add a blog if possible. We need it ASAP, ideally before the end of next month. Our budget is around ₹40,000. We will provide the logo and written content. We don't need an online store.";

const register = async (email = 'a@example.com') => (await call('POST', '/api/auth/register', { body: { email, password: 'password123', name: 'Alex' } })).json;

test('health check', async () => {
  const r = await call('GET', '/api/health');
  assert.equal(r.status, 200); assert.equal(r.json.status, 'ok');
});

test('analyze: public endpoint returns classified items, counts and a draft brief', async () => {
  const r = await call('POST', '/api/analyze', { body: { message: SAMPLE } });
  assert.equal(r.status, 200);
  const names = k => r.json.analysis[k].map(x => x.name);
  assert.ok(names('confirmed').includes('Home page'));
  assert.ok(names('unclear').includes('Blog'));
  assert.ok(names('excluded').includes('Online store'));
  assert.equal(r.json.counts.confirmed, r.json.analysis.confirmed.length);
  assert.ok(r.json.brief.tasks.length > 0 && r.json.brief.questions.length > 0);
});

test('analyze: validation', async () => {
  assert.equal((await call('POST', '/api/analyze', { body: { message: '   ' } })).status, 400);
  assert.equal((await call('POST', '/api/analyze', { body: {} })).status, 400);
  assert.equal((await call('POST', '/api/analyze', { body: { message: 'x'.repeat(20001) } })).status, 400);
});

test('analyze: malformed JSON gives 400, not 500', async () => {
  const res = await fetch(base + '/api/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{oops' });
  assert.equal(res.status, 400);
});

test('auth: register, duplicate, login, me', async () => {
  const reg = await register('auth@example.com');
  assert.ok(reg.token); assert.equal(reg.user.email, 'auth@example.com');
  assert.equal(reg.user.password_hash, undefined);

  const dup = await call('POST', '/api/auth/register', { body: { email: 'AUTH@example.com', password: 'password123' } });
  assert.equal(dup.status, 409, 'email uniqueness is case-insensitive');

  assert.equal((await call('POST', '/api/auth/login', { body: { email: 'auth@example.com', password: 'wrongpass' } })).status, 401);
  assert.equal((await call('POST', '/api/auth/login', { body: { email: 'nobody@example.com', password: 'password123' } })).status, 401);
  const login = await call('POST', '/api/auth/login', { body: { email: 'auth@example.com', password: 'password123' } });
  assert.equal(login.status, 200);
  const me = await call('GET', '/api/auth/me', { token: login.json.token });
  assert.equal(me.json.user.email, 'auth@example.com');
});

test('auth: weak password / bad email rejected; protected routes need a token', async () => {
  assert.equal((await call('POST', '/api/auth/register', { body: { email: 'x@example.com', password: 'short' } })).status, 400);
  assert.equal((await call('POST', '/api/auth/register', { body: { email: 'not-an-email', password: 'password123' } })).status, 400);
  assert.equal((await call('GET', '/api/briefs')).status, 401);
  assert.equal((await call('GET', '/api/briefs', { token: 'garbage' })).status, 401);
});

test('briefs: full CRUD lifecycle', async () => {
  const { token } = await register('crud@example.com');

  const created = await call('POST', '/api/briefs', { token, body: { message: SAMPLE } });
  assert.equal(created.status, 201);
  const b = created.json.brief;
  assert.ok(b.title.length > 0 && b.overview.includes('Create a project'));
  assert.ok(b.tasks.length > 0);

  const list = await call('GET', '/api/briefs', { token });
  assert.equal(list.json.total, 1);
  assert.ok(list.json.briefs[0].counts.confirmed > 0);

  const tasks = b.tasks.map((t, i) => ({ ...t, done: i === 0 }));
  const upd = await call('PATCH', `/api/briefs/${b.id}`, { token, body: { title: 'Coaching site', tasks, openPoints: 'edited' } });
  assert.equal(upd.status, 200);
  assert.equal(upd.json.brief.title, 'Coaching site');
  assert.equal(upd.json.brief.openPoints, 'edited');
  assert.equal(upd.json.brief.tasks[0].done, true);

  const get = await call('GET', `/api/briefs/${b.id}`, { token });
  assert.equal(get.json.brief.title, 'Coaching site');

  assert.equal((await call('PATCH', `/api/briefs/${b.id}`, { token, body: {} })).status, 400);

  assert.equal((await call('DELETE', `/api/briefs/${b.id}`, { token })).status, 204);
  assert.equal((await call('GET', `/api/briefs/${b.id}`, { token })).status, 404);
  assert.equal((await call('DELETE', `/api/briefs/${b.id}`, { token })).status, 404);
});

test('briefs: users cannot see or change each other\'s briefs', async () => {
  const alice = await register('alice@example.com');
  const bob = await register('bob@example.com');
  const { json } = await call('POST', '/api/briefs', { token: alice.token, body: { message: 'Build a website for my bakery.' } });
  const id = json.brief.id;

  assert.equal((await call('GET', `/api/briefs/${id}`, { token: bob.token })).status, 404);
  assert.equal((await call('PATCH', `/api/briefs/${id}`, { token: bob.token, body: { title: 'hacked' } })).status, 404);
  assert.equal((await call('DELETE', `/api/briefs/${id}`, { token: bob.token })).status, 404);
  assert.equal((await call('GET', `/api/briefs/${id}/export`, { token: bob.token })).status, 404);
  assert.equal((await call('GET', '/api/briefs', { token: bob.token })).json.total, 0);
  assert.equal((await call('GET', `/api/briefs/${id}`, { token: alice.token })).json.brief.title, 'Build a website for my bakery.');
});

test('briefs: search, pagination, bad ids', async () => {
  const { token } = await register('search@example.com');
  for (const m of ['Website for a bakery.', 'Mobile app for a gym.', 'Website for a lawyer.']) {
    await call('POST', '/api/briefs', { token, body: { message: m } });
  }
  assert.equal((await call('GET', '/api/briefs?q=website', { token })).json.total, 2);
  assert.equal((await call('GET', '/api/briefs?q=100%25', { token })).json.total, 0, 'LIKE wildcards are escaped');
  const page = await call('GET', '/api/briefs?limit=1&offset=1', { token });
  assert.equal(page.json.briefs.length, 1); assert.equal(page.json.total, 3);
  assert.equal((await call('GET', '/api/briefs/abc', { token })).status, 400);
});

test('briefs: export as md, txt, json', async () => {
  const { token } = await register('export@example.com');
  const { json } = await call('POST', '/api/briefs', { token, body: { message: SAMPLE } });
  const id = json.brief.id;
  const md = await call('GET', `/api/briefs/${id}/export`, { token });
  assert.match(md.headers.get('content-type'), /markdown/);
  assert.match(md.headers.get('content-disposition'), /attachment; filename=".+\.md"/);
  assert.ok(md.text.includes('## Open points'));
  const txt = await call('GET', `/api/briefs/${id}/export?format=txt`, { token });
  assert.ok(txt.text.startsWith('PROJECT BRIEF'));
  const js = await call('GET', `/api/briefs/${id}/export?format=json`, { token });
  assert.equal(js.json.id, id);
});

test('unknown API route returns JSON 404; static index is served', async () => {
  const r = await call('GET', '/api/nope');
  assert.equal(r.status, 404); assert.ok(r.json.error);
  const page = await fetch(base + '/');
  assert.equal(page.status, 200);
  assert.ok((await page.text()).includes('BriefReady'));
});

test('security headers are set', async () => {
  const r = await fetch(base + '/api/health');
  assert.ok(r.headers.get('content-security-policy'));
  assert.equal(r.headers.get('x-powered-by'), null);
});
