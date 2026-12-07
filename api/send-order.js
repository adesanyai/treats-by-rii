
const { createClient } = require('@supabase/supabase-js');
const crypto = require('node:crypto');

const hashToken = token =>
  crypto.createHash('sha256').update(token).digest();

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

  let supabase;
  let claimedOrderId = null;
  let claimedOrderAttemptId = null;
  let mailgunRequestStarted = false;
  let mailgunRejected = false;

  try {
    supabase = createClient(
      SUPABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false
        }
      }
    );

    const { data: order, error: orderError } = await supabase
      .from('orders')
      .select(`
        id,
        order_ref,
        customer,
        items,
        total,
        payment_upload_token_hash,
        order_notification_email_status,
        order_notification_email_started_at
      `)
      .eq('order_ref', id)
      .maybeSingle();

    if (orderError) throw orderError;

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

    const submittedHash = hashToken(uploadToken);
    const savedHash = Buffer.from(storedHash, 'hex');

    if (
      submittedHash.length !== savedHash.length ||
      !crypto.timingSafeEqual(submittedHash, savedHash)
    ) {
      return res.status(403).json({
        error: 'Order verification failed.'
      });
    }

    if (order.order_notification_email_status === 'sent') {
      return res.status(200).json({
        ok: true,
        alreadySent: true
      });
    }
    const attemptId = crypto.randomUUID();
    const { data: claimedOrder, error: claimError } = await supabase
      .from('orders')
      .update({
        order_notification_email_status: 'sending',
        order_notification_email_started_at: new Date().toISOString(),
        order_notification_email_attempt_id: attemptId,
        order_notification_email_error: null
      })
      .eq('id', order.id)
      .in('order_notification_email_status', [
        'not_sent',
        'failed'
      ])
      .select('id')
      .maybeSingle();

    if (claimError) throw claimError;
    if (!claimedOrder) {
      return res.status(409).json({
        error: 'The order notification is already being processed or has changed. Please investigate its status before retrying.'
      });
    }
    claimedOrderId = order.id;
    claimedOrderAttemptId = attemptId;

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
      throw new Error('Saved order details are incomplete.');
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
      '\u20A6' + number(value).toLocaleString('en-NG');

    const table = `
      <table cellpadding="6" style="border-collapse:collapse">
        ${order.items.map(item => `
          <tr>
            <td>${escapeHtml(item.name)} (${escapeHtml(item.variant)})</td>
            <td>\u00D7 ${number(item.qty)}</td>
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

    mailgunRequestStarted = true;
    const result = await fetch(
      `${base}/v3/${MAILGUN_DOMAIN}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: 'Basic ' +
            Buffer.from('api:' + MAILGUN_API_KEY).toString('base64')
        },
        body: new URLSearchParams({
          from: FROM_EMAIL,
          to: OWNER_EMAIL,
          subject: `New order ${order.order_ref} from ${name}`,
          html: `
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
        })
      }
    );

    if (!result.ok) {
      mailgunRejected = result.status >= 400 && result.status < 500;

      throw new Error(`Mailgun returned HTTP ${result.status}.`);
    }

   const { data: sentOrder, error: successError } = await supabase
      .from('orders')
      .update({
        order_notification_email_status: 'sent',
        order_notification_email_sent_at: new Date().toISOString(),
        order_notification_email_started_at: null,
        order_notification_email_error: null
      })
      .eq('id', claimedOrderId)
      .eq('order_notification_email_status', 'sending')
      .eq('order_notification_email_attempt_id', attemptId)
      .select('id')
      .maybeSingle();

    if (successError) throw successError;

    if (!sentOrder) {
      throw new Error(
        'Mailgun accepted the email, but the database did not confirm the status update.'
      );
    }

    claimedOrderId = null;

    return res.status(200).json({ ok: true });

  } catch (error) {
    console.error('Order email error:', error.message);

    if (supabase && claimedOrderId && (!mailgunRequestStarted || mailgunRejected)) {
      const { error: failureError } = await supabase
        .from('orders')
        .update({
          order_notification_email_status: 'failed',
          order_notification_email_started_at: null,
          order_notification_email_error: String(error.message).slice(0, 1000)
        })
        .eq('id', claimedOrderId)
        .eq('order_notification_email_status', 'sending')
        .eq('order_notification_email_attempt_id', claimedOrderAttemptId);

      if (failureError) {
        console.error('Could not record email failure:', failureError.message);
      }
    }

    return res.status(502).json({
      error: 'Email notification failed.'
    });
  }
};
