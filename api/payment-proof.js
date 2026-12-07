// Secure payment-evidence upload endpoint for Vercel.
// SUPABASE_SERVICE_ROLE_KEY must exist only in Vercel's server-side environment variables.
const { createClient } = require('@supabase/supabase-js');
const crypto = require('node:crypto');

const BUCKET = 'payment-proofs';
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const ALLOWED_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp'
};

const hashToken = token => crypto.createHash('sha256').update(token).digest('hex');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });

  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return res.status(500).json({ error: 'The secure upload service is not configured.' });
  }

  const { action, orderRef, token, contentType, size, path } = req.body || {};
  if (typeof orderRef !== 'string' || !/^VS-[A-Z0-9]+$/.test(orderRef) || typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) {
    return res.status(400).json({ error: 'Invalid order upload details.' });
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false }
  });

  try {
    const { data: order, error: orderError } = await supabase
      .from('orders')
      .select('id, payment_status, payment_upload_token_hash, payment_proof_path')
      .eq('order_ref', orderRef)
      .maybeSingle();

    if (orderError) throw orderError;
    if (!order || !order.payment_upload_token_hash) return res.status(404).json({ error: 'Order not found or upload is unavailable.' });

    const stored = Buffer.from(order.payment_upload_token_hash, 'hex');
    const supplied = Buffer.from(hashToken(token), 'hex');
    if (stored.length !== supplied.length || !crypto.timingSafeEqual(stored, supplied)) {
      return res.status(403).json({ error: 'This upload link is not valid for the order.' });
    }

    if (action === 'status') {
      return res.status(200).json({ paymentStatus: order.payment_status });
    }

    if (action === 'create-upload') {
      if (!ALLOWED_TYPES[contentType] || !Number.isInteger(size) || size < 1 || size > MAX_FILE_SIZE) {
        return res.status(400).json({ error: 'Choose a JPG, PNG or WebP image no larger than 5 MB.' });
      }
      if (!['awaiting_payment', 'rejected'].includes(order.payment_status)) {
        return res.status(409).json({ error: 'Payment evidence has already been submitted or the payment has been confirmed.' });
      }

      const objectPath = `${order.id}/${crypto.randomUUID()}.${ALLOWED_TYPES[contentType]}`;
      const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(objectPath, { upsert: false });
      if (error) throw error;
      return res.status(200).json({ path: data.path, token: data.token, signedUrl: data.signedUrl });
    }

    if (action === 'complete-upload') {
      if (typeof path !== 'string' || !path.startsWith(`${order.id}/`) || path.split('/').length !== 2) {
        return res.status(400).json({ error: 'Invalid uploaded file path.' });
      }
      if (!['awaiting_payment', 'rejected'].includes(order.payment_status)) {
        if (order.payment_status === 'submitted' && order.payment_proof_path === path) {
          return res.status(200).json({ ok: true, paymentStatus: 'submitted' });
        }
        return res.status(409).json({ error: 'This payment has already been submitted or confirmed.' });
      }

      const filename = path.split('/')[1];
      const { data: files, error: listError } = await supabase.storage.from(BUCKET).list(order.id, { search: filename, limit: 10 });
      if (listError) throw listError;
      const uploaded = (files || []).find(file => file.name === filename);
      if (!uploaded) return res.status(400).json({ error: 'The uploaded receipt could not be verified. Please try again.' });
      const actualSize = Number(uploaded.metadata?.size || 0);
      const actualType = uploaded.metadata?.mimetype;
      if (actualSize > MAX_FILE_SIZE || (actualType && !ALLOWED_TYPES[actualType])) {
        await supabase.storage.from(BUCKET).remove([path]);
        return res.status(400).json({ error: 'The uploaded file type or size is not allowed.' });
      }

      // Check the actual file signature as well as the browser-supplied MIME type.
      const { data: receipt, error: downloadError } = await supabase.storage.from(BUCKET).download(path);
      if (downloadError) throw downloadError;
      const bytes = Buffer.from(await receipt.arrayBuffer());
      const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
      const isPng = bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
      const isWebp = bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
      if (bytes.length > MAX_FILE_SIZE || !(isJpeg || isPng || isWebp)) {
        await supabase.storage.from(BUCKET).remove([path]);
        return res.status(400).json({ error: 'The uploaded file is not a valid JPG, PNG or WebP image under 5 MB.' });
      }

      const { data: updatedOrder, error: updateError } = await supabase
        .from('orders')
        .update({
          payment_proof_path: path,
          payment_status: 'submitted',
          payment_submitted_at: new Date().toISOString(),
          payment_rejection_note: null
        })
        .eq('id', order.id)
        .eq('payment_upload_token_hash', hashToken(token))
        .in('payment_status', ['awaiting_payment', 'rejected'])
        .select('id')
        .maybeSingle();

      if (updateError) throw updateError;

      if (!updatedOrder) {
        return res.status(409).json({
          error: 'The payment status has changed. Refresh the order page before trying again.'
        });
      }

      return res.status(200).json({ ok: true, paymentStatus: 'submitted' });
    }

    return res.status(400).json({ error: 'Unknown upload action.' });
  } catch (error) {
    console.error('Payment evidence endpoint error:', error);
    return res.status(500).json({ error: 'The payment evidence service encountered an error. Please try again.' });
  }
};
