
const { createClient } = require('@supabase/supabase-js');
const crypto = require('node:crypto');

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  const {
    SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY,
    MAILGUN_WEBHOOK_SIGNING_KEY
  } = process.env;

  if (
    !SUPABASE_URL ||
    !SUPABASE_SERVICE_ROLE_KEY ||
    !MAILGUN_WEBHOOK_SIGNING_KEY
  ) {
    console.error('Mailgun webhook environment is incomplete.');
    return res.status(500).json({
      error: 'Webhook service is not configured.'
    });
  }

  let supabase = null;
  let claimedToken = null;

  try {
    const payload = typeof req.body === 'string'
      ? JSON.parse(req.body)
      : req.body;

    const signature = payload?.signature;
    const eventData = payload?.['event-data'];

    const timestamp = String(signature?.timestamp || '');
    const token = String(signature?.token || '');
    const suppliedSignature = String(signature?.signature || '');

    if (
      !timestamp ||
      !token ||
      !/^[a-f0-9]{64}$/i.test(suppliedSignature) ||
      !eventData
    ) {
      return res.status(406).json({
        error: 'Invalid webhook payload.'
      });
    }

    // Allow enough time for Mailgun's webhook retry schedule.
    const timestampNumber = Number(timestamp);
    const currentTime = Math.floor(Date.now() / 1000);

    if (
      !Number.isFinite(timestampNumber) ||
      Math.abs(currentTime - timestampNumber) > 86400
    ) {
      return res.status(406).json({
        error: 'Webhook timestamp is invalid or expired.'
      });
    }

    // Verify Mailgun's HMAC-SHA256 signature.
    const expectedSignature = crypto
      .createHmac('sha256', MAILGUN_WEBHOOK_SIGNING_KEY)
      .update(timestamp + token)
      .digest();

    const receivedSignature = Buffer.from(
      suppliedSignature,
      'hex'
    );

    if (
      receivedSignature.length !== expectedSignature.length ||
      !crypto.timingSafeEqual(
        expectedSignature,
        receivedSignature
      )
    ) {
      return res.status(406).json({
        error: 'Webhook signature verification failed.'
      });
    }

    // Handle Mailgun's actual event names.
    const event = String(eventData.event || '');
    let deliveryStatus;

    if (event === 'delivered') {
        deliveryStatus = 'delivered';
    } else if (
    event === 'temporary_fail' ||
    (event === 'failed' &&
        String(eventData.severity || '').toLowerCase() === 'temporary')
    ) {
    deliveryStatus = 'temporary_failure';
    } else if (
    event === 'permanent_fail' ||
    (event === 'failed' &&
        String(eventData.severity || '').toLowerCase() === 'permanent')
    ) {
    deliveryStatus = 'permanent_failure';
    } else {
    return res.status(200).json({
        ok: true,
        ignored: true
    });
    }

    // Both identifiers must match the current email attempt.
    const orderId = eventData['user-variables']?.order_id;
    const attemptId = eventData['user-variables']?.attempt_id;

    const rawMessageId =
      eventData.message?.headers?.['message-id'];

    const messageId = rawMessageId
      ? String(rawMessageId).trim().replace(/^<|>$/g, '')
      : null;

    if (!orderId || !attemptId) {
      console.error('Mailgun event is missing its order or attempt ID.');

      return res.status(200).json({
        ok: true,
        ignored: true
      });
    }

    const eventTimestamp = Number(eventData.timestamp);

    const eventDate =
      Number.isFinite(eventTimestamp) && eventTimestamp > 0
        ? new Date(eventTimestamp * 1000)
        : null;

    const eventTime =
      eventDate && Number.isFinite(eventDate.getTime())
        ? eventDate.toISOString()
        : new Date(timestampNumber * 1000).toISOString();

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

    // Claim the signed token to prevent replay.
    const { error: tokenError } = await supabase
      .from('mailgun_webhook_tokens')
      .insert({ token });

    if (tokenError) {
      if (tokenError.code === '23505') {
        return res.status(200).json({
          ok: true,
          duplicate: true
        });
      }

      throw tokenError;
    }

    claimedToken = token;

    // Remove expired replay-protection records.
    const tokenExpiry = new Date(
      Date.now() - 48 * 60 * 60 * 1000
    ).toISOString();

    const { error: cleanupError } = await supabase
      .from('mailgun_webhook_tokens')
      .delete()
      .lt('received_at', tokenExpiry);

    if (cleanupError) {
      console.error(
        'Webhook token cleanup failed:',
        cleanupError.message
      );
    }

    const updateFields = {
      payment_confirmation_email_delivery_status: deliveryStatus,
      payment_confirmation_email_last_event_at: eventTime
    };

    if (messageId) {
      updateFields.payment_confirmation_email_message_id = messageId;
    }

  const { data, error } = await supabase
    .from('orders')
    .update(updateFields)
    .eq('id', String(orderId))
    .eq('payment_confirmation_email_attempt_id', String(attemptId))
    .neq('payment_confirmation_email_delivery_status', 'delivered')
    .neq('payment_confirmation_email_delivery_status', 'permanent_failure')
    .or(
      `payment_confirmation_email_last_event_at.is.null,payment_confirmation_email_last_event_at.lt.${eventTime}`
    )
    .select('id')
    .maybeSingle();

    if (error) throw error;

    // Processing succeeded. Keep the token recorded.
    claimedToken = null;

    return res.status(200).json({
      ok: true,
      updated: Boolean(data)
    });

  } catch (error) {
    // Release the token if processing failed so Mailgun can retry.
    if (claimedToken && supabase) {
      const { error: releaseError } = await supabase
        .from('mailgun_webhook_tokens')
        .delete()
        .eq('token', claimedToken);

      if (releaseError) {
        console.error(
          'Could not release webhook token:',
          releaseError.message
        );
      }
    }

    console.error('Mailgun webhook processing error:', error.message);

    return res.status(500).json({
      error: 'Webhook processing failed.'
    });
  }
};
