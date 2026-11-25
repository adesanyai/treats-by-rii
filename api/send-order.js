// Vercel serverless function. Secrets come from environment variables only.
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end();
  const { MAILGUN_API_KEY: key, MAILGUN_DOMAIN: domain, OWNER_EMAIL: owner, FROM_EMAIL: from, MAILGUN_REGION } = process.env;
  if (!key || !domain || !owner || !from) return res.status(500).json({ error: 'Mailgun is not configured' });
  const { id, name, email, phone, address, note, items } = req.body || {};
  if (!id || !name || !/^\S+@\S+\.\S+$/.test(email || '') || !Array.isArray(items) || !items.length) return res.status(400).json({ error: 'Invalid order' });
  const e = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const n = x => Math.max(0, Number(x) || 0);
  const total = items.reduce((s, i) => s + n(i.price) * n(i.qty), 0);
  const money = v => '₦' + v.toLocaleString('en-NG');
  const table = `<table cellpadding="6" style="border-collapse:collapse">${items.map(i => `<tr><td>${e(i.name)} (${e(i.variant)})</td><td>× ${n(i.qty)}</td><td align="right">${money(n(i.price) * n(i.qty))}</td></tr>`).join('')}<tr><td colspan="2"><b>Total</b></td><td align="right"><b>${money(total)}</b></td></tr></table>`;
  const base = MAILGUN_REGION === 'eu' ? 'https://api.eu.mailgun.net' : 'https://api.mailgun.net';
  const send = (to, subject, html) => fetch(`${base}/v3/${domain}/messages`, {
    method: 'POST', headers: { Authorization: 'Basic ' + Buffer.from('api:' + key).toString('base64') },
    body: new URLSearchParams({ from, to, subject, html })
  });
  try {
    const r = await Promise.all([
      send(owner, `New order ${id} from ${name}`, `<h2>New order ${e(id)}</h2><p><b>${e(name)}</b><br>${e(email)}<br>${e(phone)}<br>${e(address)}</p>${note ? `<p>Note: ${e(note)}</p>` : ''}${table}<p>Customer will send a payment receipt on WhatsApp.</p>`),
      send(email, `Your order ${id} is confirmed`, `<h2>Thank you, ${e(name)}!</h2><p>We received your order <b>${e(id)}</b>. Please pay using the bank details on your order page and send your receipt on WhatsApp.</p>${table}<p>Delivery to: ${e(address)}</p>`)
    ]);
    const ok = r.every(x => x.ok);
    res.status(ok ? 200 : 502).json({ ok });
  } catch (err) { res.status(502).json({ error: 'Email failed' }); }
};
