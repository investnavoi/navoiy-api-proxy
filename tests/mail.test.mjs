import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { readFirebaseToken } from '../lib/firebase-token.js';
import { buildMail } from '../lib/mail-message.js';
import handler from '../api/mail.js';

const google = generateKeyPairSync('rsa', { modulusLength: 2048 });
const stranger = generateKeyPairSync('rsa', { modulusLength: 2048 });
const NOW = Math.floor(Date.now() / 1000);
const CLAIMS = { aud: 'invest-nav-7bc47', iss: 'https://securetoken.google.com/invest-nav-7bc47', sub: 'u1', iat: NOW - 10, exp: NOW + 3600, admin: true };

globalThis.fetch = async () => new Response(JSON.stringify({ keys: [{ ...google.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256' }] }));

function makeToken(claims, { key = google.privateKey, header = { alg: 'RS256', kid: 'k1' } } = {}) {
  const head = [header, { ...CLAIMS, ...claims }].map((p) => Buffer.from(JSON.stringify(p)).toString('base64url')).join('.');
  return head + '.' + sign('RSA-SHA256', Buffer.from(head), key).toString('base64url');
}

async function call(body, method = 'POST') {
  const res = { code: 0, body: null, setHeader() {}, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, end() { return this; } };
  await handler({ method, body }, res);
  return res;
}

test('to\'g\'ri token qabul qilinadi', async () => {
  assert.equal((await readFirebaseToken(makeToken({}))).sub, 'u1');
});

test('soxta, eskirgan va begona loyiha tokenlari rad etiladi', async () => {
  const [h, , s] = makeToken({ admin: false }).split('.');
  const forged = [h, Buffer.from(JSON.stringify(CLAIMS)).toString('base64url'), s].join('.');
  const bad = [undefined, '', 'a.b.c', {}, forged, makeToken({}, { key: stranger.privateKey }), makeToken({ exp: NOW - 1 }), makeToken({ aud: 'boshqa' }),
    makeToken({ iss: 'https://securetoken.google.com/boshqa' }), makeToken({ sub: '' }), makeToken({}, { header: { alg: 'none', kid: 'k1' } }), makeToken({}, { header: { alg: 'RS256', kid: 'k2' } })];
  for (const token of bad) assert.equal(await readFirebaseToken(token), null);
});

test('admin bo\'lmagan odam xat yubora olmaydi', async () => {
  assert.equal((await call({})).code, 401);
  assert.equal((await call({ token: makeToken({ admin: false }) })).code, 403);
  assert.equal((await call({ token: makeToken({ admin: 'true' }) })).code, 403);
  assert.equal((await call({}, 'GET')).code, 405);
});

test('parol yozilmagan bo\'lsa tushunarli javob qaytadi', async () => {
  const res = await call({ token: makeToken({}) });
  assert.equal(res.code, 503);
  assert.match(res.body.error, /hali yozilmagan/);
});

test('bir nechta manzil va qo\'shimcha sarlavha o\'tmaydi', () => {
  const base = { subject: 'S', text: 'T' };
  for (const to of ['a@b.com,c@d.com', 'a@b.com c@d.com', 'a@b', '<a@b.com>', '', 'a@b.com;x@y.com']) assert.ok(buildMail({ ...base, to }, 'm@x.uz').error, to);
  const { mail } = buildMail({ ...base, to: 'a@b.com', subject: 'Salom\r\nBcc: x@y.com', toName: 'A\nB' }, 'm@x.uz');
  assert.equal(mail.subject, 'Salom Bcc: x@y.com');
  assert.equal(mail.to.name, 'A B');
  assert.equal(mail.from.address, 'm@x.uz');
});

test('javob xati suhbat belgisi bilan ketadi, noto\'g\'ri belgi tashlanadi', () => {
  const base = { to: 'a@b.com', subject: 'Re: S', text: 'T' };
  const { mail } = buildMail({ ...base, inReplyTo: '<2@x>', references: ['<1@x>', '<2@x>', 'yomon\r\nBcc: z@z.com'] }, 'm@x.uz');
  assert.equal(mail.inReplyTo, '<2@x>');
  assert.deepEqual(mail.references, ['<1@x>', '<2@x>']);
  assert.equal(buildMail({ ...base, inReplyTo: 'INBOX:5' }, 'm@x.uz').mail.inReplyTo, undefined);
});

test('matndagi HTML oddiy yozuv bo\'lib qoladi', () => {
  const { mail } = buildMail({ to: 'a@b.com', subject: 'S', text: 'Bir <b>\r\nIkki' }, 'm@x.uz');
  assert.match(mail.html, /Bir &lt;b&gt;<br>Ikki/);
});

test('bo\'sh xat va katta fayl rad etiladi', () => {
  const base = { to: 'a@b.com', subject: 'S', text: 'T' };
  assert.ok(buildMail({ ...base, subject: ' ' }, 'm@x.uz').error);
  assert.ok(buildMail({ ...base, text: ' ' }, 'm@x.uz').error);
  assert.match(buildMail({ ...base, files: [1, 2].map((n) => ({ name: n + '.pdf', base64: 'A'.repeat(2.2 * 1000 * 1000) })) }, 'm@x.uz').error, /3 MB/);
  assert.ok(buildMail({ ...base, files: [{ name: 'a.pdf', base64: '' }] }, 'm@x.uz').error);
  assert.ok(buildMail({ ...base, files: Array(11).fill({ name: 'a', base64: 'QUJD' }) }, 'm@x.uz').error);
  assert.ok(buildMail({ ...base, files: 'a.pdf' }, 'm@x.uz').error);
  assert.equal(buildMail(base, 'm@x.uz').mail.attachments.length, 0);
  const { mail } = buildMail({ ...base, files: [{ name: 'a.pdf', base64: 'QUJD' }, { name: '../b.docx', base64: 'REVG' }] }, 'm@x.uz');
  assert.deepEqual(mail.attachments.map((f) => f.filename + ':' + f.content), ['a.pdf:ABC', '.._b.docx:DEF']);
});
