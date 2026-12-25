/* Saytdan kelgan so'rovni tekshirib, xatga aylantiradi */
const EMAIL = /^[^\s@<>,;:"'()\[\]\\]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
const MAX_SUBJECT = 300;
const MAX_TEXT = 50000;
const MAX_NAME = 120;
const MAX_FILE_BYTES = 3 * 1024 * 1024; // Vercel so'rov hajmi 4.5 MB, base64 uni uchdan birga kattalashtiradi

function oneLine(value, limit) {
  return String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, limit);
}

function toHtml(text) {
  const safe = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return '<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6">' + safe.replace(/\n/g, '<br>') + '</div>';
}

function readFile(file) {
  if (!file) return { files: [] };
  const base64 = String(file.base64 || '');
  const name = oneLine(file.name, 150).replace(/[\\/]/g, '_');
  if (!name || !base64 || !/^[A-Za-z0-9+/]+=*$/.test(base64)) return { error: 'Biriktirilgan fayl o\'qilmadi' };
  const content = Buffer.from(base64, 'base64');
  if (content.length > MAX_FILE_BYTES) return { error: 'Fayl 3 MB dan kichik bo\'lsin' };
  return { files: [{ filename: name, content }] };
}

/* { mail } yoki { error } qaytaradi */
export function buildMail(body, mailbox) {
  const to = oneLine(body.to, 254);
  const subject = oneLine(body.subject, MAX_SUBJECT);
  const text = String(body.text == null ? '' : body.text).replace(/\r\n/g, '\n').trim();
  if (!EMAIL.test(to)) return { error: 'Email manzil noto\'g\'ri' };
  if (!subject) return { error: 'Xat mavzusi bo\'sh' };
  if (!text) return { error: 'Xat matni bo\'sh' };
  if (text.length > MAX_TEXT) return { error: 'Xat matni juda uzun' };
  const { files, error } = readFile(body.file);
  if (error) return { error };
  return {
    mail: {
      from: { name: oneLine(body.fromName, MAX_NAME), address: mailbox },
      to: { name: oneLine(body.toName, MAX_NAME), address: to },
      subject, text, html: toHtml(text), attachments: files
    }
  };
}
