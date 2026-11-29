
const { createClient } = require('@supabase/supabase-js');
const crypto = require('node:crypto');

// Vercel serverless function. Secrets remain server-side.
module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  const {
    SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY,
    MAILGUN_API_KEY,
    MAILGUN_DOMAIN,
    OWNER_EMAIL,
    FROM_EMAIL,
    MAILGUN_REGION
  } = process.env;

  if (
    !SUPABASE_URL ||
    !SUPABASE_SERVICE_ROLE_KEY ||
    !MAILGUN_API_KEY ||
    !MAILGUN_DOMAIN ||
    !OWNER_EMAIL ||
    !FROM_EMAIL
  ) {
    return res.status(500).json({
      error: 'Email service is not configured.'
    });
  }

  const { id, uploadToken } = req.body || {};

  if (
    typeof id !== 'string' ||
    !id.trim() ||
    typeof uploadToken !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(uploadToken)
  ) {
    return res.status(400).json({
      error: 'Invalid order verification details.'
    });
  }

  try {
    const supabase = createClient(
      SUPABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false
        }
      }
    );

    // Retrieve the saved order, not customer details supplied by the browser.
    const { data: order, error: orderError } = await supabase
      .from('orders')
      .select('order_ref, customer, items, total, payment_upload_token_hash')
      .eq('order_ref', id)
      .maybeSingle();

    if (orderError) {
      console.error('Order lookup failed:', orderError.message);
      return res.status(500).json({
        error: 'Could not verify the order.'
      });
    }

    if (!order) {
      return res.status(404).json({
        error: 'Order not found.'
      });
    }

    const storedHash = order.payment_upload_token_hash;

    if (
      typeof storedHash !== 'string' ||
      !/^[a-f0-9]{64}$/i.test(storedHash)
    ) {
      return res.status(403).json({
        error: 'Order verification failed.'
      });
    }

    const submittedHash = crypto
      .createHash('sha256')
      .update(uploadToken)
      .digest();

    const savedHash = Buffer.from(storedHash, 'hex');

    if (!crypto.timingSafeEqual(submittedHash, savedHash)) {
      return res.status(403).json({
        error: 'Order verification failed.'
      });
    }

    const customer = order.customer || {};
    const name = String(customer.name || '');
    const email = String(customer.email || '');
    const phone = String(customer.phone || '');
    const address = String(customer.address || '');
    const note = String(customer.note || '');

    if (
      !/^\S+@\S+\.\S+$/.test(email) ||
      !Array.isArray(order.items) ||
      !order.items.length
    ) {
      return res.status(400).json({
        error: 'Saved order details are incomplete.'
      });
    }

    const escapeHtml = value =>
      String(value ?? '').replace(/[&<>"']/g, char =>
        '&#' + char.charCodeAt(0) + ';'
      );

    const number = value => {
      const result = Number(value);
      return Number.isFinite(result) && result >= 0 ? result : 0;
    };

    const money = value =>
      '₦' + number(value).toLocaleString('en-NG');

    const table = `
      <table cellpadding="6" style="border-collapse:collapse">
        ${order.items.map(item => `
          <tr>
            <td>${escapeHtml(item.name)} (${escapeHtml(item.variant)})</td>
            <td>× ${number(item.qty)}</td>
            <td align="right">${money(number(item.price) * number(item.qty))}</td>
          </tr>
        `).join('')}
        <tr>
          <td colspan="2"><b>Total</b></td>
          <td align="right"><b>${money(order.total)}</b></td>
        </tr>
      </table>
    `;

    const base = MAILGUN_REGION === 'eu'
      ? 'https://api.eu.mailgun.net'
      : 'https://api.mailgun.net';

    const send = (to, subject, html) =>
      fetch(`${base}/v3/${MAILGUN_DOMAIN}/messages`, {
        method: 'POST',
        headers: {
          Authorization: 'Basic ' +
            Buffer.from('api:' + MAILGUN_API_KEY).toString('base64')
        },
        body: new URLSearchParams({
          from: FROM_EMAIL,
          to,
          subject,
          html
        })
      });

    const results = await Promise.all([
      send(
        OWNER_EMAIL,
        `New order ${escapeHtml(order.order_ref)} from ${escapeHtml(name)}`,
        `
          <h2>New order received</h2>
          <p><b>Order ID:</b> ${escapeHtml(order.order_ref)}</p>
          <p>
            <b>Customer:</b> ${escapeHtml(name)}<br>
            <b>Email:</b> ${escapeHtml(email)}<br>
            <b>Phone:</b> ${escapeHtml(phone)}<br>
            <b>Delivery address:</b> ${escapeHtml(address)}
          </p>
          ${note ? `<p><b>Customer note:</b> ${escapeHtml(note)}</p>` : ''}
          ${table}
          <p>Please log in to the Treats By Rii admin dashboard to review this order and confirm payment after checking the submitted payment evidence.</p>
        `
      ),
      send(
        email,
        `We've received your order ${escapeHtml(order.order_ref)}`,
        `
          <h2>Thank you, ${escapeHtml(name)}!</h2>
          <p>We've successfully received your order <b>${escapeHtml(order.order_ref)}</b>.</p>
          <p>Once your payment has been confirmed, your order will be processed.</p>
          ${table}
          <p><b>Delivery address:</b> ${escapeHtml(address)}</p>
          <p>Thank you for choosing Treats By Rii. We appreciate your order!</p>
        `
      )
    ]);

    const failed = results.filter(result => !result.ok);

    if (failed.length) {
      console.error(
        'Mailgun delivery failed. HTTP statuses:',
        failed.map(result => result.status)
      );

      return res.status(502).json({
        error: 'One or more emails could not be sent.'
      });
    }

    return res.status(200).json({ ok: true });

  } catch (error) {
    console.error('Order email error:', error.message);

    return res.status(502).json({
      error: 'Email notification failed.'
    });
  }
};
