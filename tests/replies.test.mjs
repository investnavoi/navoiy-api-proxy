import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { makeSenderFilter, isAutoReply, readReferences, readStructure, htmlToText, dropQuoted, readReplies } from '../lib/mail-replies.js';

const BOX = 'sh@investnavoi.uz';

test('faqat biz yozgan manzil va o\'sha kompaniya domeni olinadi', () => {
  const isWanted = makeSenderFilter(['CEO@Acme.com', 'ali@gmail.com', 'x@investnavoi.uz'], BOX);
  for (const ok of ['ceo@acme.com', 'sales@acme.com', 'ALI@gmail.com']) assert.equal(isWanted(ok), true, ok);
  for (const no of ['boshqa@gmail.com', 'a@notacme.com', 'a@sub.acme.com', BOX, 'hamkasb@investnavoi.uz', 'mailer-daemon@acme.com', 'postmaster@acme.com', 'no-reply@acme.com', '', undefined]) assert.equal(isWanted(no), false, String(no));
  assert.equal(makeSenderFilter('acme.com', BOX)('a@acme.com'), false);
});

test('avtomatik javob ajratiladi', () => {
  assert.equal(isAutoReply('Auto-Submitted: auto-replied\r\n', 'Re: Navoi'), true);
  assert.equal(isAutoReply('Auto-Submitted: no\r\n', 'Re: Navoi'), false);
  assert.equal(isAutoReply('', 'Out of Office: Re: Navoi'), true);
  assert.equal(isAutoReply(Buffer.from(''), 'Re: Marble project'), false);
});

test('suhbat belgilari o\'qiladi', () => {
  assert.deepEqual(readReferences('Precedence: x\r\nReferences: <1@a>\r\n <2@b>\r\n'), ['<1@a>', '<2@b>']);
  assert.deepEqual(readReferences(''), []);
});

test('eski xat takrori olib tashlanadi, orasiga yozilgan javob qoladi', () => {
  assert.equal(dropQuoted('We are interested.\r\n\r\nOn Fri, 25 Dec 2026 at 10:00, Shakhzod <sh@investnavoi.uz>\r\nwrote:\r\n> Dear Sir\r\n> Hello'), 'We are interested.');
  assert.equal(dropQuoted('OK\n\nFrom: Shakhzod\nSent: Friday\nTo: Me\nDear Sir'), 'OK');
  assert.equal(dropQuoted('See below.\nOn 25 Dec 2026, S wrote:\n> Price?\n5 mln\n> When?\nMarch'), 'See below.\n\n5 mln\nMarch');
  assert.equal(dropQuoted('> faqat takror'), '> faqat takror');
});

test('HTML xat oddiy matnga aylanadi', () => {
  assert.equal(htmlToText('<style>p{}</style><p>Hi &amp; bye</p><script>x()</script>A<br>B<blockquote>eski</blockquote>').trim(), 'Hi & bye\nA\nB');
});

test('xat tuzilishidan matn va ilova topiladi', () => {
  const mixed = { type: 'multipart/mixed', childNodes: [{ type: 'multipart/alternative', part: '1', childNodes: [{ type: 'text/plain', part: '1.1' }, { type: 'text/html', part: '1.2' }] },
    { type: 'application/pdf', part: '2', disposition: 'attachment', dispositionParameters: { filename: 'loi.pdf' } }, { type: 'image/png', part: '3', disposition: 'inline', parameters: { name: 'logo.png' } }] };
  assert.deepEqual(readStructure(mixed), { part: '1.1', isHtml: false, files: ['loi.pdf'] });
  assert.deepEqual(readStructure({ type: 'text/html' }), { part: '1', isHtml: true, files: [] });
  assert.equal(readStructure({ type: 'application/pdf', disposition: 'attachment', dispositionParameters: { filename: 'a.pdf' } }).part, null);
});

test('javoblar o\'qiladi, ma\'lumlari va begonalari tashlanadi', async () => {
  const mail = (uid, from, subject, id) => ({ uid, envelope: { from: [{ address: from, name: 'N' }], subject, messageId: id, date: new Date(1766600000000 + uid * 1000) }, headers: Buffer.from(''), bodyStructure: { type: 'text/plain' } });
  const boxes = { INBOX: [mail(1, 'ceo@acme.com', 'Re: Navoi', '<1>'), mail(2, 'bank@secret.com', 'Parol', '<2>'), mail(3, 'ceo@acme.com', 'Re: old', '<3>')], Spam: [mail(9, 'sales@acme.com', 'Re: Navoi', '<9>')] };
  let open = '', since = null; const read = [];
  const client = {
    list: async () => [{ path: 'INBOX' }, { path: 'Spam', specialUse: '\\Junk' }, { path: 'Sent', specialUse: '\\Sent' }],
    getMailboxLock: async (path, options) => { assert.equal(options.readOnly, true); open = path; return { release() {} }; },
    search: async (q) => { since = q.since; return boxes[open].map((m) => m.uid); },
    async* fetch(uids) { yield* boxes[open].filter((m) => uids.includes(m.uid)); },
    download: async (uid) => { read.push(uid); return { content: Readable.from([Buffer.from('Salom ' + uid)]) }; }
  };
  const replies = await readReplies(client, { addresses: ['ceo@acme.com'], known: ['<3>'], since: '2020-01-01' }, BOX, Date.parse('2026-12-25'));
  assert.deepEqual(replies.map((r) => [r.id, r.from, r.text, r.isSpam]), [['<1>', 'ceo@acme.com', 'Salom 1', false], ['<9>', 'sales@acme.com', 'Salom 9', true]]);
  assert.deepEqual(read, ['1', '9']);
  assert.equal(since.toISOString().slice(0, 10), '2026-09-26');
});
