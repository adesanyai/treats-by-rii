
const { createClient } = require('@supabase/supabase-js');

const BUCKET = 'payment-proofs';
const SIGNED_URL_EXPIRY = 300;

const PAYMENT_STATUSES = ['confirmed', 'rejected'];

const ORDER_STATUSES = [
  'pending',
  'processing',
  'dispatched',
  'delivered',
  'cancelled'
];

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;

  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return res.status(500).json({
      error: 'Admin service is not configured.'
    });
  }

  const authHeader = req.headers.authorization || '';
  const accessToken = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7)
    : '';

  if (!accessToken) {
    return res.status(401).json({
      error: 'Please sign in first.'
    });
  }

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

  try {
    // Verify the signed-in user's identity.
    const { data: authData, error: authError } =
      await supabase.auth.getUser(accessToken);

    if (authError || !authData.user) {
      return res.status(401).json({
        error: 'Your session is invalid. Please sign in again.'
      });
    }

    const user = authData.user;

    // Verify the user's administrator role.
    const { data: admin, error: adminError } = await supabase
      .from('admin_users')
      .select('role')
      .eq('user_id', user.id)
      .maybeSingle();

    if (adminError) throw adminError;

    if (!admin || !['owner', 'staff'].includes(admin.role)) {
      return res.status(403).json({
        error: 'You do not have admin access.'
      });
    }

    const {
      action,
      orderId,
      paymentStatus,
      rejectionNote,
      orderStatus
    } = req.body || {};

    // Load orders and generate temporary private receipt links.
    if (action === 'list-orders') {
      const { data: orders, error } = await supabase
        .from('orders')
        .select(`
          id,
          order_ref,
          user_id,
          customer,
          items,
          total,
          created_at,
          payment_status,
          order_status,
          payment_proof_path,
          payment_submitted_at,
          paid_at,
          verified_by,
          payment_rejection_note
        `)
        .order('created_at', { ascending: false })
        .limit(500);

      if (error) throw error;

      const ordersWithReceipts = await Promise.all(
        (orders || []).map(async order => {
          let receiptUrl = null;

          if (order.payment_proof_path) {
            const { data, error: signedUrlError } = await supabase
              .storage
              .from(BUCKET)
              .createSignedUrl(
                order.payment_proof_path,
                SIGNED_URL_EXPIRY
              );

            if (signedUrlError) {
              console.error('Receipt link error:', signedUrlError);
            } else {
              receiptUrl = data.signedUrl;
            }
          }

          return {
            ...order,
            receipt_url: receiptUrl
          };
        })
      );

      return res.status(200).json({
        ok: true,
        role: admin.role,
        orders: ordersWithReceipts
      });
    }

    // Confirm or reject a submitted payment.
    if (action === 'update-payment') {
      if (
        typeof orderId !== 'string' ||
        !PAYMENT_STATUSES.includes(paymentStatus)
      ) {
        return res.status(400).json({
          error: 'Invalid payment update details.'
        });
      }

      if (
        paymentStatus === 'rejected' &&
        (
          typeof rejectionNote !== 'string' ||
          !rejectionNote.trim()
        )
      ) {
        return res.status(400).json({
          error: 'Please provide a reason for rejecting the payment.'
        });
      }

      const update = {
        payment_status: paymentStatus,
        payment_rejection_note: paymentStatus === 'rejected'
          ? rejectionNote.trim().slice(0, 1000)
          : null,
        paid_at: paymentStatus === 'confirmed'
          ? new Date().toISOString()
          : null,
        verified_by: user.id
      };

      // Only submitted payments can be reviewed.
      const { data: updatedOrder, error: updateError } = await supabase
        .from('orders')
        .update(update)
        .eq('id', orderId)
        .eq('payment_status', 'submitted')
        .select(`
          id,
          order_ref,
          payment_status,
          payment_rejection_note,
          paid_at
        `)
        .maybeSingle();

      if (updateError) throw updateError;

      if (!updatedOrder) {
        return res.status(409).json({
          error: 'This payment is no longer awaiting review. Refresh the orders and try again.'
        });
      }

      return res.status(200).json({
        ok: true,
        order: updatedOrder
      });
    }

    // Update fulfilment status only after payment confirmation.
    if (action === 'update-order') {
      if (
        typeof orderId !== 'string' ||
        !ORDER_STATUSES.includes(orderStatus)
      ) {
        return res.status(400).json({
          error: 'Invalid order update details.'
        });
      }

      const { data: updatedOrder, error: updateError } = await supabase
        .from('orders')
        .update({ order_status: orderStatus })
        .eq('id', orderId)
        .eq('payment_status', 'confirmed')
        .select('id, order_ref, order_status')
        .maybeSingle();

      if (updateError) throw updateError;

      if (!updatedOrder) {
        return res.status(409).json({
          error: 'Only orders with confirmed payments can enter fulfilment.'
        });
      }

      return res.status(200).json({
        ok: true,
        order: updatedOrder
      });
    }

    return res.status(400).json({
      error: 'Unknown admin action.'
    });

  } catch (error) {
    console.error('Admin API error:', error);

    return res.status(500).json({
      error: 'The admin service encountered an error. Please try again.'
    });
  }
};
