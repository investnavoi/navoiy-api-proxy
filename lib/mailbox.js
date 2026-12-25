/* Pochta qutisiga (IMAP) ulanish */
import { ImapFlow } from 'imapflow';

const IMAP_PORT = 993;

/* work(client) natijasini qaytaradi; vaqt tugasa ulanish uziladi */
export async function useMailbox({ host, auth, timeoutMs }, work) {
  const client = new ImapFlow({ host, port: IMAP_PORT, secure: true, auth, logger: false });
  client.on('error', () => {});
  const timer = setTimeout(() => client.close(), timeoutMs);
  try {
    await client.connect();
    return await work(client);
  } finally {
    clearTimeout(timer);
    client.close();
  }
}
