/* WITS — tarif va savdo bitta funksiyada: Vercel Hobby 12 tadan ortiq funksiyaga ruxsat bermaydi.
   Eski manzillar (/api/wits-tariff, /api/wits-trade) vercel.json'dagi rewrites orqali shu yerga keladi. */
import tariffHandler from '../lib/wits-tariff.js';
import tradeHandler from '../lib/wits-trade.js';

export default async function handler(req, res) {
  return req.query.kind === 'tariff' ? tariffHandler(req, res) : tradeHandler(req, res);
}
