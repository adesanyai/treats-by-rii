
const { createClient } = require('@supabase/supabase-js');
const crypto = require('node:crypto');

async function sendPaymentConfirmationEmail(order, attemptId) {
  const {
    MAILGUN_API_KEY,
    MAILGUN_DOMAIN,
    FROM_EMAIL,
    MAILGUN_REGION
  } = process.env;

  if (!MAILGUN_API_KEY || !MAILGUN_DOMAIN || !FROM_EMAIL) {
    return {
      status: 'failed',
      error: 'Mailgun is not configured.'
    };
  }

  const customer = order.customer || {};
  const email = String(customer.email || '').trim();
  const name = String(customer.name || 'Customer').trim();

  if (!/^\S+@\S+\.\S+$/.test(email)) {
    return {
      status: 'failed',
      error: 'Customer email address is invalid.'
    };
  }

  const escapeHTML = value =>
    String(value ?? '').replace(/[&<>"']/g, char =>
      '&#' + char.charCodeAt(0) + ';'
    );

  const base = MAILGUN_REGION === 'eu'
    ? 'https://api.eu.mailgun.net'
    : 'https://api.mailgun.net';

  const response = await fetch(
    `${base}/v3/${MAILGUN_DOMAIN}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' +
          Buffer.from('api:' + MAILGUN_API_KEY).toString('base64')
      },
      body: new URLSearchParams({
        from: FROM_EMAIL,
        to: email,
        'v:order_id': String(order.id),
        'v:attempt_id': attemptId,
        subject: `Payment confirmed - your Treats By Rii order ${order.order_ref}`,
        html: `
          <h2>Payment confirmed, ${escapeHTML(name)}!</h2>
          <p>We've confirmed your payment for order
          <b>${escapeHTML(order.order_ref)}</b>.</p>
          <p>Your order is now being processed and will be delivered soon.</p>
          <p>Thank you for choosing Treats By Rii.</p>
        `
      })
    }
  );

  if (!response.ok) {
    return {
      status: 'failed',
      error: `Mailgun returned HTTP ${response.status}.`
    };
  }

  const result = await response.json();

  return {
    status: 'sent',
    messageId: result.id
      ? String(result.id).replace(/^<|>$/g, '')
      : null,
    deliveryStatus: 'unknown'
  };
}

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
      orderStatus,

      categoryId,
      categoryName,

      productId,
      product,

      variantId,
      variant
    } = req.body || {};


    // ---------- Product catalogue management ----------

    // Load categories, products and their variants.
    if (action === 'list-products') {
      const [
        { data: categories, error: categoryError },
        { data: products, error: productError },
        { data: variants, error: variantError }
      ] = await Promise.all([
        supabase
          .from('product_categories')
          .select('id, name, sort_order')
          .order('sort_order', { ascending: true }),

        supabase
          .from('products')
          .select('id, slug, category_id, name, emoji, description, pick, is_available, image_path, sort_order')
          .order('sort_order', { ascending: true }),

        supabase
          .from('product_variants')
          .select('id, product_id, name, price, sort_order')
          .order('sort_order', { ascending: true })
      ]);

      if (categoryError) throw categoryError;
      if (productError) throw productError;
      if (variantError) throw variantError;

      return res.status(200).json({
        ok: true,
        categories,
        products,
        variants
      });
    }

    // Create a category.
    if (action === 'create-category') {
      const name = String(categoryName || '').trim();

      if (!name || name.length > 60) {
        return res.status(400).json({
          error: 'Enter a category name of no more than 60 characters.'
        });
      }

      const { data, error } = await supabase
        .from('product_categories')
        .insert({ name })
        .select('id, name, sort_order')
        .single();

      if (error) {
        if (error.code === '23505') {
          return res.status(409).json({
            error: 'A category with this name already exists.'
          });
        }
        throw error;
      }

      return res.status(200).json({ ok: true, category: data });
    }

    // Rename a category.
    if (action === 'update-category') {
      const name = String(categoryName || '').trim();

      if (
        typeof categoryId !== 'string' ||
        !name ||
        name.length > 60
      ) {
        return res.status(400).json({
          error: 'Invalid category details.'
        });
      }

      const { data, error } = await supabase
        .from('product_categories')
        .update({ name })
        .eq('id', categoryId)
        .select('id, name, sort_order')
        .maybeSingle();

      if (error) {
        if (error.code === '23505') {
          return res.status(409).json({
            error: 'A category with this name already exists.'
          });
        }
        throw error;
      }

      if (!data) {
        return res.status(404).json({ error: 'Category not found.' });
      }

      return res.status(200).json({ ok: true, category: data });
    }

    // Delete a category only when it contains no products.
    if (action === 'delete-category') {
      if (typeof categoryId !== 'string') {
        return res.status(400).json({ error: 'Invalid category ID.' });
      }

      const { count, error: countError } = await supabase
        .from('products')
        .select('id', { count: 'exact', head: true })
        .eq('category_id', categoryId);

      if (countError) throw countError;

      if (count > 0) {
        return res.status(409).json({
          error: 'Move or delete the products in this category before deleting it.'
        });
      }

      const { data, error } = await supabase
        .from('product_categories')
        .delete()
        .eq('id', categoryId)
        .select('id')
        .maybeSingle();

      if (error) throw error;

      if (!data) {
        return res.status(404).json({ error: 'Category not found.' });
      }

      return res.status(200).json({ ok: true });
    }

    // Create a product.
    if (action === 'create-product') {
      const item = product || {};
      const name = String(item.name || '').trim();
      const slug = String(item.slug || '').trim().toLowerCase();
      const description = String(item.description || '').trim();
      const emoji = String(item.emoji || '🍰').trim();
      const pick = String(item.pick || 'option').trim();

      if (
        typeof item.category_id !== 'string' ||
        !name ||
        name.length > 100 ||
        !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ||
        slug.length > 100 ||
        description.length > 500 ||
        emoji.length > 12 ||
        !pick ||
        pick.length > 30
      ) {
        return res.status(400).json({
          error: 'Check the product name, category, description and other details.'
        });
      }

      const { data, error } = await supabase
        .from('products')
        .insert({
          category_id: item.category_id,
          name,
          slug,
          emoji,
          description,
          pick,
          is_available: true
        })
        .select('id, slug, category_id, name, emoji, description, pick, is_available, image_path, sort_order')
        .single();

      if (error) {
        if (error.code === '23505') {
          return res.status(409).json({
            error: 'A product with this URL identifier already exists.'
          });
        }
        throw error;
      }

      return res.status(200).json({ ok: true, product: data });
    }

    // Edit an existing product.
    if (action === 'update-product') {
      const item = product || {};

      if (typeof productId !== 'string') {
        return res.status(400).json({ error: 'Invalid product ID.' });
      }

      const updates = {};

      if (item.category_id !== undefined) {
        if (
          typeof item.category_id !== 'string' ||
          !item.category_id.trim()
        ) {
          return res.status(400).json({
            error: 'Select a valid product category.'
          });
        }

        updates.category_id = item.category_id;
      }

      if (item.name !== undefined) {
        const name = String(item.name).trim();
        if (!name || name.length > 100) {
          return res.status(400).json({ error: 'Invalid product name.' });
        }
        updates.name = name;
      }

      if (item.slug !== undefined) {
        const slug = String(item.slug).trim().toLowerCase();
        if (
          !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ||
          slug.length > 100
        ) {
          return res.status(400).json({ error: 'Invalid product identifier.' });
        }
        updates.slug = slug;
      }

      if (item.emoji !== undefined) {
        const emoji = String(item.emoji).trim();
        if (emoji.length > 12) {
          return res.status(400).json({ error: 'Invalid product icon.' });
        }
        updates.emoji = emoji;
      }

      if (item.description !== undefined) {
        const description = String(item.description).trim();
        if (description.length > 500) {
          return res.status(400).json({ error: 'Description is too long.' });
        }
        updates.description = description;
      }

            if (item.image_path !== undefined) {
        const imagePath = item.image_path;

        if (
          imagePath !== null &&
          (
            typeof imagePath !== 'string' ||
            imagePath.length > 500 ||
            !new RegExp(
              `^${productId}/[a-zA-Z0-9_-]+\\.(jpg|jpeg|png|webp)$`,
              'i'
            ).test(imagePath)
          )
        ) {
          return res.status(400).json({
            error: 'Invalid product image path.'
          });
        }

        updates.image_path = imagePath;
      }

      if (item.pick !== undefined) {
        const pick = String(item.pick).trim();
        if (!pick || pick.length > 30) {
          return res.status(400).json({ error: 'Invalid variant label.' });
        }
        updates.pick = pick;
      }

      updates.updated_at = new Date().toISOString();

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({ error: 'No product changes supplied.' });
      }

      const { data, error } = await supabase
        .from('products')
        .update(updates)
        .eq('id', productId)
        .select('id, slug, category_id, name, emoji, description, pick, is_available, image_path, sort_order')
        .maybeSingle();

      if (error) {
        if (error.code === '23505') {
          return res.status(409).json({
            error: 'That product identifier is already in use.'
          });
        }
        throw error;
      }

      if (!data) {
        return res.status(404).json({ error: 'Product not found.' });
      }

      return res.status(200).json({ ok: true, product: data });
    }

    // Delete a product and its variants.
    if (action === 'delete-product') {
      if (typeof productId !== 'string') {
        return res.status(400).json({ error: 'Invalid product ID.' });
      }

      const { data, error } = await supabase
        .from('products')
        .delete()
        .eq('id', productId)
        .select('id')
        .maybeSingle();

      if (error) throw error;

      if (!data) {
        return res.status(404).json({ error: 'Product not found.' });
      }

      return res.status(200).json({ ok: true });
    }


    // Add a variant to a product.
    if (action === 'create-variant') {
      const item = variant || {};
      const name = String(item.name || '').trim();
      const price =
      item.price === '' || item.price === null || item.price === undefined
        ? NaN
        : Number(item.price);

      if (
        typeof productId !== 'string' ||
        !name ||
        name.length > 80 ||
        !Number.isSafeInteger(price) ||
        price < 0 ||
        price > 100000000
      ) {
        return res.status(400).json({
          error: 'Enter a valid variant name and price.'
        });
      }

      const { data, error } = await supabase
        .from('product_variants')
        .insert({
          product_id: productId,
          name,
          price
        })
        .select('id, product_id, name, price, sort_order')
        .single();

      if (error) {
        if (error.code === '23505') {
          return res.status(409).json({
            error: 'This variant already exists for the product.'
          });
        }
        throw error;
      }

      return res.status(200).json({ ok: true, variant: data });
    }

    // Edit a variant's name or price.
    if (action === 'update-variant') {
      const item = variant || {};
      const updates = {};

      if (typeof variantId !== 'string') {
        return res.status(400).json({ error: 'Invalid variant ID.' });
      }

      if (item.name !== undefined) {
        const name = String(item.name).trim();

        if (!name || name.length > 80) {
          return res.status(400).json({
            error: 'Enter a valid variant name.'
          });
        }

        updates.name = name;
      }

      if (item.price !== undefined) {
        const price =
        item.price === '' || item.price === null || item.price === undefined
          ? NaN
          : Number(item.price);

        if (
          !Number.isSafeInteger(price) ||
          price < 0 ||
          price > 100000000
        ) {
          return res.status(400).json({
            error: 'Enter a valid variant price.'
          });
        }

        updates.price = price;
      }

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({
          error: 'No variant changes supplied.'
        });
      }

      const { data, error } = await supabase
        .from('product_variants')
        .update(updates)
        .eq('id', variantId)
        .select('id, product_id, name, price, sort_order')
        .maybeSingle();

      if (error) {
        if (error.code === '23505') {
          return res.status(409).json({
            error: 'This variant name already exists for the product.'
          });
        }
        throw error;
      }

      if (!data) {
        return res.status(404).json({ error: 'Variant not found.' });
      }

      return res.status(200).json({ ok: true, variant: data });
    }
    // Delete an individual variant, but retain at least one per product.
    if (action === 'delete-variant') {
      if (typeof variantId !== 'string') {
        return res.status(400).json({ error: 'Invalid variant ID.' });
      }

      const { data: existingVariant, error: variantLookupError } = await supabase
        .from('product_variants')
        .select('id, product_id')
        .eq('id', variantId)
        .maybeSingle();

      if (variantLookupError) throw variantLookupError;

      if (!existingVariant) {
        return res.status(404).json({ error: 'Variant not found.' });
      }

      const { count, error: countError } = await supabase
        .from('product_variants')
        .select('id', { count: 'exact', head: true })
        .eq('product_id', existingVariant.product_id);

      if (countError) throw countError;

      if (count <= 1) {
        return res.status(409).json({
          error: 'A product must have at least one variant. Add another variant before deleting this one.'
        });
      }

      const { error } = await supabase
        .from('product_variants')
        .delete()
        .eq('id', variantId);

      if (error) throw error;

      return res.status(200).json({ ok: true });
    }


    // Change a product's stock availability.
    if (action === 'update-product-stock') {
      if (
        typeof productId !== 'string' ||
        typeof product?.is_available !== 'boolean'
      ) {
        return res.status(400).json({
          error: 'Invalid stock update details.'
        });
      }

      const { data, error } = await supabase
        .from('products')
        .update({
          is_available: product.is_available,
          updated_at: new Date().toISOString()
        })
        .eq('id', productId)
        .select('id, is_available')
        .maybeSingle();

      if (error) throw error;

      if (!data) {
        return res.status(404).json({ error: 'Product not found.' });
      }

      return res.status(200).json({ ok: true, product: data });
    }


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
          payment_rejection_note,
          payment_confirmation_email_status,
          payment_confirmation_email_sent_at,
          payment_confirmation_email_error,
          payment_confirmation_email_delivery_status,
          payment_confirmation_email_last_event_at,
          payment_confirmation_email_message_id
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
          paid_at,
          customer
        `)
        .maybeSingle();

      if (updateError) throw updateError;

      if (!updatedOrder) {
        return res.status(409).json({
          error: 'This payment is no longer awaiting review. Refresh the orders and try again.'
        });
      }

      let emailNotification = 'not_applicable';

      if (paymentStatus === 'confirmed') {
        emailNotification = 'pending';

        try {
          const attemptId = crypto.randomUUID();
          // Atomically claim the email notification.
          const { data: emailClaim, error: claimError } = await supabase
            .from('orders')
            .update({
              payment_confirmation_email_status: 'sending',
              payment_confirmation_email_attempt_id: attemptId,
              payment_confirmation_email_message_id: null,
              payment_confirmation_email_delivery_status: 'unknown',
              payment_confirmation_email_last_event_at: null,
              payment_confirmation_email_error: null
            })
            .eq('id', orderId)
            .in('payment_confirmation_email_status', ['not_sent', 'failed'])
            .select('id')
            .maybeSingle();

          if (claimError) throw claimError;

          if (emailClaim) {
            try {
              const emailResult =
                await sendPaymentConfirmationEmail(updatedOrder, attemptId);

              if (emailResult.status === 'sent') {
                const { data: sentOrder, error: sentUpdateError } = await supabase
                  .from('orders')
                  .update({
                    payment_confirmation_email_status: 'sent',
                    payment_confirmation_email_sent_at: new Date().toISOString(),
                    payment_confirmation_email_message_id: emailResult.messageId,
                    payment_confirmation_email_error: null
                  })
                  .eq('id', orderId)
                  .eq('payment_confirmation_email_status', 'sending')
                  .eq('payment_confirmation_email_attempt_id', attemptId)
                  .select('id')
                  .maybeSingle();

                if (sentUpdateError) throw sentUpdateError;

                if (!sentOrder) {
                  throw new Error('Database did not confirm the email status update.');
                }

                emailNotification = 'sent';

              } else {
                const { error: failedUpdateError } = await supabase
                  .from('orders')
                  .update({
                    payment_confirmation_email_status: 'failed',
                    payment_confirmation_email_error: emailResult.error
                  })
                  .eq('id', orderId)
                  .eq('payment_confirmation_email_status', 'sending')
                  .eq('payment_confirmation_email_attempt_id', attemptId);

                if (failedUpdateError) throw failedUpdateError;

                emailNotification = 'failed';
              }

            } catch (emailError) {
              // Keep the status as "sending" if the result is uncertain.
              console.error(
                'Customer confirmation email outcome is uncertain:',
                emailError.message
              );

              emailNotification = 'pending';
            }

          } else {
            // Another request may already have claimed or sent this email.
            const { data: emailState, error: stateError } = await supabase
              .from('orders')
              .select('payment_confirmation_email_status')
              .eq('id', orderId)
              .maybeSingle();

            if (stateError) throw stateError;

            emailNotification =
              emailState?.payment_confirmation_email_status === 'sent'
                ? 'already_sent'
                : 'pending';
          }

        } catch (emailError) {
          // Email problems must never undo a confirmed payment.
          console.error(
            'Customer confirmation email processing failed:',
            emailError.message
          );

          emailNotification = 'pending';
        }
      }

      return res.status(200).json({
        ok: true,
        order: updatedOrder,
        emailNotification
      });
    }
    // Retry a failed customer payment confirmation email.
    if (action === 'retry-payment-email') {
      if (typeof orderId !== 'string') {
        return res.status(400).json({
          error: 'Invalid order ID.'
        });
      }

      const attemptId = crypto.randomUUID();
      // Only confirmed orders with a failed email can be retried.
      const { data: emailClaim, error: claimError } = await supabase
        .from('orders')
        .update({
          payment_confirmation_email_status: 'sending',
          payment_confirmation_email_attempt_id: attemptId,
          payment_confirmation_email_message_id: null,
          payment_confirmation_email_delivery_status: 'unknown',
          payment_confirmation_email_last_event_at: null,
          payment_confirmation_email_error: null
        })
        .eq('id', orderId)
        .eq('payment_status', 'confirmed')
        .eq('payment_confirmation_email_status', 'failed')
        .select('id, order_ref, customer')
        .maybeSingle();

      if (claimError) throw claimError;

      if (!emailClaim) {
        return res.status(409).json({
          error: 'This email cannot be retried. Refresh the order and check its current email status.'
        });
      }

      try {
        const emailResult =
          await sendPaymentConfirmationEmail(emailClaim, attemptId);

        if (emailResult.status === 'sent') {
          const { data: sentOrder, error: sentError } = await supabase
            .from('orders')
            .update({
              payment_confirmation_email_status: 'sent',
              payment_confirmation_email_sent_at: new Date().toISOString(),
              payment_confirmation_email_message_id: emailResult.messageId,
              payment_confirmation_email_error: null
            })
            .eq('id', orderId)
            .eq('payment_confirmation_email_status', 'sending')
            .eq('payment_confirmation_email_attempt_id', attemptId)
            .select('id')
            .maybeSingle();

          if (sentError) throw sentError;

          if (!sentOrder) {
            throw new Error('Database did not confirm the email status update.');
          }

          return res.status(200).json({
            ok: true,
            emailNotification: 'sent'
          });
        }

        const { error: failedError } = await supabase
          .from('orders')
          .update({
            payment_confirmation_email_status: 'failed',
            payment_confirmation_email_error: emailResult.error
          })
          .eq('id', orderId)
          .eq('payment_confirmation_email_status', 'sending')
          .eq('payment_confirmation_email_attempt_id', attemptId);

        if (failedError) throw failedError;

        return res.status(200).json({
          ok: true,
          emailNotification: 'failed',
          error: emailResult.error
        });

      } catch (emailError) {
        // Keep "sending" if Mailgun's response is uncertain.
        console.error(
          'Payment confirmation email retry outcome is uncertain:',
          emailError.message
        );

        return res.status(200).json({
          ok: true,
          emailNotification: 'pending'
        });
      }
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

      const { data: currentOrder, error: fetchError } = await supabase
        .from('orders')
        .select('id, order_ref, order_status, payment_status')
        .eq('id', orderId)
        .maybeSingle();

      if (fetchError) throw fetchError;

      if (!currentOrder || currentOrder.payment_status !== 'confirmed') {
        return res.status(409).json({
          error: 'Only orders with confirmed payments can enter fulfilment.'
        });
      }

      const allowedTransitions = {
        pending: ['processing', 'cancelled'],
        processing: ['dispatched', 'cancelled'],
        dispatched: ['delivered', 'cancelled'],
        delivered: [],
        cancelled: []
      };

      const currentStatus = currentOrder.order_status;

      if (!allowedTransitions[currentStatus]?.includes(orderStatus)) {
        return res.status(409).json({
          error: `Cannot change an order from ${currentStatus} to ${orderStatus}.`
        });
      }

      const { data: updatedOrder, error: updateError } = await supabase
        .from('orders')
        .update({ order_status: orderStatus })
        .eq('id', orderId)
        .eq('payment_status', 'confirmed')
        .eq('order_status', currentStatus)
        .select('id, order_ref, order_status')
        .maybeSingle();

      if (updateError) throw updateError;

      if (!updatedOrder) {
        return res.status(409).json({
          error: 'The order status has changed. Refresh the dashboard and try again.'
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
