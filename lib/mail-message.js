/* Saytdan kelgan so'rovni tekshirib, xatga aylantiradi */
const EMAIL = /^[^\s@<>,;:"'()\[\]\\]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
const MAX_SUBJECT = 300;
const MAX_TEXT = 50000;
const MAX_NAME = 120;
const MAX_FILES = 10;
const MAX_FILE_BYTES = 3 * 1024 * 1024; // hammasi birga: Vercel so'rov hajmi 4.5 MB, base64 uni uchdan birga kattalashtiradi

function oneLine(value, limit) {
  return String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, limit);
}

const MESSAGE_ID = /^<[^<>\s]{1,300}>$/;
const MAX_REFERENCES = 20;

/* Javob xati investorda o'sha suhbatning davomi bo'lib ko'rinishi uchun */
function readThread(body) {
  const parent = String(body.inReplyTo || '');
  if (!MESSAGE_ID.test(parent)) return {};
  const older = (Array.isArray(body.references) ? body.references : []).map(String).filter((id) => MESSAGE_ID.test(id) && id !== parent);
  return { inReplyTo: parent, references: [...older.slice(-MAX_REFERENCES), parent] };
}

function toHtml(text) {
  const safe = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return '<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6">' + safe.replace(/\n/g, '<br>') + '</div>';
}

function readFiles(list) {
  if (list == null) return { files: [] };
  if (!Array.isArray(list) || list.length > MAX_FILES) return { error: 'Ko\'pi bilan ' + MAX_FILES + ' ta fayl biriktiriladi' };
  const files = list.map((file) => ({ filename: oneLine(file && file.name, 150).replace(/[\\/]/g, '_'), base64: String((file && file.base64) || '') }));
  if (files.some((f) => !f.filename || !/^[A-Za-z0-9+/]+=*$/.test(f.base64))) return { error: 'Biriktirilgan fayl o\'qilmadi yoki bo\'sh' };
  const decoded = files.map((f) => ({ filename: f.filename, content: Buffer.from(f.base64, 'base64') }));
  if (decoded.reduce((sum, f) => sum + f.content.length, 0) > MAX_FILE_BYTES) return { error: 'Fayllar hammasi birga 3 MB dan oshmasin' };
  return { files: decoded };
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
  const { files, error } = readFiles(body.files);
  if (error) return { error };
  return {
    mail: {
      from: { name: oneLine(body.fromName, MAX_NAME), address: mailbox },
      to: { name: oneLine(body.toName, MAX_NAME), address: to },
      subject, text, html: toHtml(text), attachments: files, ...readThread(body)
    }
  };
}
