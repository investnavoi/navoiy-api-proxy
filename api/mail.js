/* ═══════════════════════════════════════
   POCHTA — Spacemail pochtasidan (SMTP), nusxasi "Yuborilganlar" papkasiga (IMAP).
   Faqat saytga admin bo'lib kirgan odam uchun: so'rovdagi token Firebase bo'yicha tekshiriladi.
   Vercel sozlamalari: MAIL_USER (pochta manzili), MAIL_PASSWORD (pochta paroli).
═══════════════════════════════════════ */
import { createTransport } from 'nodemailer';
import { readFirebaseToken } from '../lib/firebase-token.js';
import { buildMail } from '../lib/mail-message.js';
import { useMailbox } from '../lib/mailbox.js';
import { readReplies } from '../lib/mail-replies.js';

const MAIL_HOST = process.env.MAIL_HOST || 'mail.spacemail.com';
const SMTP_PORT = 465;
const SMTP_TIMEOUT_MS = 15000;
const COPY_TIMEOUT_MS = 10000;
const REPLIES_TIMEOUT_MS = 30000;

export const config = { maxDuration: 40 };

function describeMailError(e) {
  if (e.authenticationFailed || e.code === 'EAUTH') return 'Pochta paroli noto\'g\'ri. Vercel\'dagi MAIL_PASSWORD ni tekshiring';
  if (e.code === 'EENVELOPE') return 'Pochta serveri bu manzilni qabul qilmadi';
  if (['ETIMEDOUT', 'ECONNECTION', 'ESOCKET', 'EDNS'].includes(e.code)) return 'Pochta serveri javob bermadi. "Yuborilganlar"ni tekshirib, keyin qayta yuboring';
  if (e.responseCode >= 400) return 'Pochta serveri xatni rad etdi (' + e.responseCode + ')';
  return 'Xat yuborilmadi';
}

/* Xat ketib bo'lgan: nusxa saqlanmasa ham javob "yuborildi" bo'lib qoladi */
async function saveSentCopy(auth, raw) {
  try {
    return await useMailbox({ host: MAIL_HOST, auth, timeoutMs: COPY_TIMEOUT_MS }, async (client) => {
      const sent = (await client.list()).find((box) => box.specialUse === '\\Sent');
      if (!sent) return false;
      await client.append(sent.path, raw, ['\\Seen']);
      return true;
    });
  } catch (e) {
    console.error('[mail] nusxa saqlanmadi:', e.message);
    return false;
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });

  try {
    const body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) || {};
    const claims = await readFirebaseToken(body.token);
    if (!claims) return res.status(401).json({ ok: false, error: 'Saytga qaytadan kiring' });
    if (claims.admin !== true) return res.status(403).json({ ok: false, error: 'Xatni faqat admin yubora oladi' });

    const auth = { user: process.env.MAIL_USER || '', pass: process.env.MAIL_PASSWORD || '' };
    if (!auth.user || !auth.pass) return res.status(503).json({ ok: false, error: 'Pochta paroli serverga hali yozilmagan' });

    const transport = createTransport({
      host: MAIL_HOST, port: SMTP_PORT, secure: true, auth,
      connectionTimeout: SMTP_TIMEOUT_MS, greetingTimeout: SMTP_TIMEOUT_MS, socketTimeout: SMTP_TIMEOUT_MS
    });
    if (body.action === 'check') {
      await transport.verify();
      return res.status(200).json({ ok: true, from: auth.user });
    }

    if (body.action === 'replies') {
      const replies = await useMailbox({ host: MAIL_HOST, auth, timeoutMs: REPLIES_TIMEOUT_MS }, (client) => readReplies(client, body, auth.user));
      return res.status(200).json({ ok: true, mailbox: auth.user, replies });
    }

    const { mail, error } = buildMail(body, auth.user);
    if (error) return res.status(400).json({ ok: false, error });
    const { message: raw, messageId } = await createTransport({ streamTransport: true, buffer: true, newline: 'windows' }).sendMail(mail);
    await transport.sendMail({ envelope: { from: auth.user, to: mail.to.address }, raw });
    const isCopySaved = await saveSentCopy(auth, raw);
    return res.status(200).json({ ok: true, from: auth.user, id: messageId, isCopySaved });
  } catch (e) {
    console.error('[mail]', e.code || '', e.message);
    return res.status(e.authenticationFailed || e.code === 'EAUTH' ? 503 : 502).json({ ok: false, error: describeMailError(e) });
  }
}
