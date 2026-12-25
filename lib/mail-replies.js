/* Investorlar javobi: faqat biz xat yozgan manzillardan (yoki o'sha kompaniya domenidan) kelgan xatlar olinadi.
   Qolgan xatlar saytga berilmaydi. Pochtada hech narsa o'zgarmaydi, "o'qilgan" belgisi ham qo'yilmaydi. */
const DAY_MS = 86400000;
const MAX_DAYS = 90;
const MAX_ADDRESSES = 5000;
const MAX_KNOWN = 5000;
const MAX_SCAN = 1500;      // bitta papkadagi oxirgi xatlar
const MAX_REPLIES = 25;     // bitta so'rovda matni olinadigan xatlar, qolgani keyingi so'rovda
const MAX_TEXT = 5000;
const MAX_PART_BYTES = 200000;
const SERVICE_SENDER = /^(mailer-daemon|postmaster|no-?reply|do-?not-?reply|bounces?|notifications?)([+._-]|@)/i;
const AUTO_SUBJECT = /out of (the )?office|automatic reply|auto(matic)?[- ]?(reply|response)|автоответ|abwesenheit|自动回复|자동/i;
// Bu domenlarda minglab begona odam bor: faqat aniq manzil mos kelsa javob hisoblanadi
const PUBLIC_DOMAINS = new Set(['gmail.com', 'googlemail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'live.com', 'msn.com', 'icloud.com', 'me.com', 'aol.com', 'proton.me', 'protonmail.com',
  'mail.ru', 'bk.ru', 'inbox.ru', 'list.ru', 'yandex.ru', 'yandex.com', 'ya.ru', 'rambler.ru', 'gmx.com', 'gmx.de', 'web.de', 'qq.com', '163.com', '126.com', 'sina.com', 'foxmail.com', 'naver.com', 'daum.net', 'zoho.com', 'umail.uz']);

function domainOf(address) { return address.slice(address.lastIndexOf('@') + 1); }

export function makeSenderFilter(addresses, mailbox) {
  const own = mailbox.toLowerCase();
  const known = new Set((Array.isArray(addresses) ? addresses : []).slice(0, MAX_ADDRESSES).map((a) => String(a).trim().toLowerCase()).filter((a) => a.includes('@')));
  const domains = new Set([...known].map(domainOf).filter((d) => !PUBLIC_DOMAINS.has(d) && d !== domainOf(own)));
  return (from) => {
    const address = String(from || '').trim().toLowerCase();
    if (!address.includes('@') || address === own || SERVICE_SENDER.test(address)) return false;
    return known.has(address) || domains.has(domainOf(address));
  };
}

export function isAutoReply(headers, subject) {
  const text = String(headers || '');
  return /^auto-submitted:[ \t]*(?!no\b|[ \t])/im.test(text) || /^(x-autoreply|x-autorespond):/im.test(text)
    || /^precedence:\s*(auto_reply|bulk|junk|list)/im.test(text) || AUTO_SUBJECT.test(subject || '');
}

/* Suhbatdagi oldingi xatlar belgisi (References sarlavhasi) */
export function readReferences(headers) {
  const line = String(headers || '').replace(/\r?\n[ \t]+/g, ' ').match(/^references:(.*)$/im);
  return line ? (line[1].match(/<[^<>\s]+>/g) || []).slice(-20) : [];
}

/* Xat ichidan matn qismi va ilova nomlarini topadi */
export function readStructure(root) {
  const parts = [];
  (function walk(node) {
    if (!node) return;
    if (node.childNodes && node.childNodes.length) node.childNodes.forEach(walk); else parts.push(node);
  })(root);
  const isFile = (p) => p.disposition === 'attachment' || (!!fileName(p) && !/^text\/(plain|html)$/.test(p.type || ''));
  const find = (type) => parts.find((p) => p.type === type && !isFile(p));
  const body = find('text/plain') || find('text/html') || null;
  return { part: body && (body.part || '1'), isHtml: !!body && body.type === 'text/html', files: parts.filter((p) => isFile(p) && p.disposition !== 'inline').map(fileName).filter(Boolean).slice(0, 10) };
}
function fileName(p) { return (p.dispositionParameters && p.dispositionParameters.filename) || (p.parameters && p.parameters.name) || ''; }

export function htmlToText(html) {
  return html.replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, '').replace(/<(blockquote|div class="gmail_quote)[\s\S]*$/i, '')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|li|h\d)>/gi, '\n').replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, '\'').replace(/&amp;/gi, '&');
}

const QUOTE_HEAD = /^(On .{5,200}\n?.{0,100}wrote:|-{2,}\s*(Original Message|Forwarded message|Исходное сообщение).*|_{10,}|From: .+\n(Sent|Date|To): .+|От: .+\n.+|.{5,120} (написал|пишет)(\(а\))?:)\s*$/m;

/* Javob ostida takrorlangan eski xat olib tashlanadi; ">" qatorlari orasiga yozilgan javoblar qoladi */
export function dropQuoted(text) {
  const full = text.replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').trim();
  const head = full.match(QUOTE_HEAD), before = head ? full.slice(0, head.index) : full, after = head ? full.slice(head.index + head[0].length) : '';
  const kept = before + '\n' + (/^>/m.test(after) ? after : '');
  const own = kept.split('\n').filter((l) => !l.startsWith('>')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return (own || full).slice(0, MAX_TEXT);
}

async function readText(client, uid, { part, isHtml }) {
  if (!part) return '';
  const { content } = await client.download(String(uid), part, { uid: true, maxBytes: MAX_PART_BYTES });
  if (!content) return '';
  const chunks = [];
  for await (const chunk of content) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  return dropQuoted(isHtml ? htmlToText(raw) : raw);
}

async function scanFolder(client, folder, since, isWanted, known) {
  const lock = await client.getMailboxLock(folder.path, { readOnly: true });
  try {
    const uids = ((await client.search({ since }, { uid: true })) || []).slice(-MAX_SCAN);
    if (!uids.length) return [];
    const query = { envelope: true, internalDate: true, bodyStructure: true, headers: ['auto-submitted', 'x-autoreply', 'x-autorespond', 'precedence', 'references'] };
    const found = [];
    for await (const m of client.fetch(uids, query, { uid: true })) {
      const from = m.envelope.from && m.envelope.from[0], id = m.envelope.messageId || folder.path + ':' + m.uid;
      if (from && isWanted(from.address) && !known.has(id)) found.push({ ...m, from, id });
    }
    const replies = [];
    for (const m of found.slice(0, MAX_REPLIES)) {
      const structure = readStructure(m.bodyStructure), subject = m.envelope.subject || '';
      replies.push({
        id: m.id, from: m.from.address.toLowerCase(), fromName: m.from.name || '', subject: subject.slice(0, 300),
        at: new Date(m.envelope.date || m.internalDate).toISOString(), text: await readText(client, m.uid, structure),
        files: structure.files, references: readReferences(m.headers), isAuto: isAutoReply(m.headers, subject), isSpam: folder.specialUse === '\\Junk'
      });
    }
    return replies;
  } finally {
    lock.release();
  }
}

export async function readReplies(client, body, mailbox, now = Date.now()) {
  const asked = Date.parse(body.since), oldest = now - MAX_DAYS * DAY_MS;
  const since = new Date(Number.isNaN(asked) ? oldest : Math.max(asked, oldest));
  const isWanted = makeSenderFilter(body.addresses, mailbox);
  const known = new Set((Array.isArray(body.known) ? body.known : []).slice(0, MAX_KNOWN).map(String));
  const folders = (await client.list()).filter((f) => f.path.toUpperCase() === 'INBOX' || f.specialUse === '\\Junk');
  const replies = [];
  for (const folder of folders) replies.push(...await scanFolder(client, folder, since, isWanted, known));
  return replies.sort((a, b) => a.at.localeCompare(b.at));
}
