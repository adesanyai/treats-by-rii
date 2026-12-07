(() => {
const C = window.CONFIG, S = C.SHOP, $ = (s, r = document) => r.querySelector(s), fmt = n => '₦' + Number(n).toLocaleString();
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const sb = C.SUPABASE_URL.includes('YOUR-') ? null : window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);
const makeUploadToken = () => { const bytes = new Uint8Array(32); crypto.getRandomValues(bytes); return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join(''); };
const hashUploadToken = async token => { const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)); return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join(''); };

/* ---------- cart ---------- */
let cart = JSON.parse(localStorage.getItem('cart') || '[]');
const total = () => cart.reduce((s, i) => s + i.price * i.qty, 0);
const save = () => { localStorage.setItem('cart', JSON.stringify(cart)); draw(); };
function add(p, v) {
  if (p.is_available === false) return false;

  const key = p.id + '|' + v.name;
  const i = cart.find(c => c.key === key);

  if (i) {
    i.qty++;
  } else {
    cart.push({
      key,
      name: p.name,
      variant: v.name,
      price: v.price,
      qty: 1
    });
  }

  save();
  return true;
}



function rows(el, edit) {
  el.innerHTML = cart.length ? cart.map(i => `<div class="ci"><div><b>${esc(i.name)}</b><small>${esc(i.variant)} · ${fmt(i.price)}</small></div>${edit ? `<div class="q"><button data-d="-1" data-k="${esc(i.key)}" aria-label="Less">−</button><span>${i.qty}</span><button data-d="1" data-k="${esc(i.key)}" aria-label="More">+</button></div><button class="rm" data-rm="${esc(i.key)}" aria-label="Remove">✕</button>` : `<span>×${i.qty}</span>`}</div>`).join('') : '<p class="muted">Your cart is empty.</p>';
}
function draw() {
  const count = cart.reduce((s, i) => s + i.qty, 0);

  $('#cnt').textContent = count;
  $('#floatingCartCount').textContent = count;

  rows($('#dItems'), true);
  $('#dTot').textContent = fmt(total());

  if ($('#sum')) {
    rows($('#sum'), true);
    $('#sTot').textContent = fmt(total());
  }
}

/* ---------- layout ---------- */
$('#hdr').innerHTML = `<header><div class="wrap bar"><a class="logo" href="index.html">
  <img src="images/logo.png" alt="${esc(S.name)} logo">
  <span>${esc(S.name)}</span>
</a><nav id="nav"><a href="index.html">Home</a><a href="index.html#shop">Menu</a><a href="about.html">About</a><a href="contact.html">Contact</a><a href="admin.html" id="adminLink" hidden>Admin Dashboard</a></nav><button class="btn ghost account-button" id="acct">
  <span id="acctLabel">Sign in</span>
  <span id="userInitials" class="user-initials" hidden></span>
</button><button class="btn" id="cartBtn" aria-label="Open cart">Cart <span id="cnt">0</span></button><button id="burger" aria-label="Menu">☰</button></div></header>`;
$('#ftr').innerHTML = `<footer><div class="wrap"><b>${esc(S.name)}</b><span>${esc(S.address)} · ${esc(S.phone)}</span></div></footer>
<div id="shade"></div><aside id="drawer"><div class="dh"><h3>Your cart</h3><button class="rm" data-close aria-label="Close">✕</button></div><div id="dItems" class="items"></div><div class="df"><div class="tot"><span>Total</span><b id="dTot"></b></div><a class="btn block" href="checkout.html">Checkout</a></div></aside><button
  id="floatingCart"
  class="floating-cart"
  type="button"
  aria-label="Open cart"
>
  Cart <span id="floatingCartCount">0</span>
</button>
<div class="modal" id="vm"><div class="box" id="vb"></div></div>

<div class="modal" id="am">
  <div class="box">
    <div class="dh">
      <h3 id="at">Sign in</h3>
      <button class="rm" data-close aria-label="Close">✕</button>
    </div>

    <form class="form" id="af">
      <input name="email" type="email" placeholder="Email address" required>
      <button class="btn block" id="as">Send sign-in link</button>
    </form>

    <p id="am-msg" class="muted"></p>
    <p class="c">
      <a href="#" id="tg">New here? Create an account</a>
    </p>
  </div>
</div>

<div class="modal" id="emptyCartModal">
  <div class="box empty-cart-box" role="dialog" aria-modal="true" aria-labelledby="emptyCartTitle">
    <button class="rm empty-cart-close" type="button" data-close aria-label="Close">✕</button>
    <div class="empty-cart-icon">🛒</div>
    <h2 id="emptyCartTitle">Your cart is empty</h2>
    <p>Please add some items to your cart before proceeding to checkout.</p>
    <a href="index.html#shop" class="btn block">Go to Menu</a>
  </div>
</div>`;
const openM = id => { $('#' + id).classList.add('open'); document.body.classList.add('lock'); };
const closeAll = () => { document.querySelectorAll('.open').forEach(e => e.classList.remove('open')); document.body.classList.remove('lock'); };
const openCart = () => { $('#drawer').classList.add('open'); $('#shade').classList.add('open'); };
const showEmptyCartModal = () => {
  closeAll();
  openM('emptyCartModal');
};
document.addEventListener('click', e => {
  const t = e.target, g = s => t.closest(s);
  const checkoutLink = g('a[href="checkout.html"]');

 if (checkoutLink && !cart.length) {
  e.preventDefault();
  showEmptyCartModal();
  return;
  }
  if (g('[data-close]') || t.classList.contains('modal') || t.id === 'shade') closeAll();

  if (g('#emptyCartModal a')) {
    closeAll();
  }
  if (g('#cartBtn') || g('#floatingCart')) openCart();
  if (g('#burger')) $('#nav').classList.toggle('open');
  const d = g('[data-d]'); if (d) { const i = cart.find(c => c.key === d.dataset.k); i.qty += +d.dataset.d; if (i.qty < 1) cart = cart.filter(c => c !== i); save(); }
  const r = g('[data-rm]'); if (r) { cart = cart.filter(c => c.key !== r.dataset.rm); save(); }
});

/* ---------- auth (Supabase) ---------- */
let user = null, mode = 'in';

const amsg = m => $('#am-msg').textContent = m;

async function updateAdminLink(currentUser) {
  const link = $('#adminLink');

  if (!link) return;

  link.hidden = true;

  if (!currentUser || !sb) return;

  const { data, error } = await sb
    .from('admin_users')
    .select('role')
    .eq('user_id', currentUser.id)
    .maybeSingle();

  // Ignore the result if the user has signed out or changed.
  if (user?.id !== currentUser.id) return;

  if (error) {
    console.warn('Could not check admin access:', error);
    return;
  }

  link.hidden = !data || !['owner', 'staff'].includes(data.role);
}
function setUser(u) {
  user = u || null;

  $('#acctLabel').textContent = user ? 'Sign out' : 'Sign in';

  const badge = $('#userInitials');

  if (user) {
    const emailName = user.email.split('@')[0];
    const parts = emailName.split(/[._-]+/).filter(Boolean);

    badge.textContent = (
      parts.length > 1
        ? parts.slice(0, 2).map(p => p[0]).join('')
        : emailName.slice(0, 2)
    ).toUpperCase();

    badge.hidden = false;
    badge.title = user.email;
  } else {
    badge.hidden = true;
    badge.textContent = '';
  }
  updateAdminLink(user);
  prefill();
}

function prefill() {
  const f = $('#cf');
  if (!f || !user) return;

  const m = user.user_metadata || {};

  [['name', m.name || m.full_name],
   ['email', user.email],
   ['phone', m.phone],
   ['address', m.address]
  ].forEach(([k, v]) => {
    if (v && !f[k].value) f[k].value = v;
  });
}

if (sb) {
  sb.auth.getSession().then(({ data }) => {
    setUser(data.session?.user);
  });

  sb.auth.onAuthStateChange((event, session) => {
    setUser(session?.user);

    if (event === 'SIGNED_IN') {
      closeAll();
    }
  });
}

// Detect expired or previously used authentication links.
const searchParams = new URLSearchParams(location.search);
const hashParams = new URLSearchParams(location.hash.replace(/^#/, ''));

const authErrorCode =
  searchParams.get('error_code') ||
  hashParams.get('error_code') ||
  '';

const authErrorDescription =
  searchParams.get('error_description') ||
  hashParams.get('error_description') ||
  '';

const expiredAuthLink =
  authErrorCode === 'otp_expired' ||
  /expired|email link is invalid/i.test(authErrorDescription);

if (expiredAuthLink) {
  mode = 'in';

  $('#at').textContent = 'Sign in';
  $('#as').textContent = 'Send sign-in link';
  $('#as').disabled = false;
  $('#tg').textContent = 'New here? Create an account';

  amsg(
    'This link has expired or has already been used. Please sign in again to request a new link.'
  );

  openM('am');

  // Remove expired-link error parameters from the address bar.
  const cleanUrl = new URL(location.href);

  ['error', 'error_code', 'error_description'].forEach(key => {
    cleanUrl.searchParams.delete(key);
    hashParams.delete(key);
  });

  if (
    new URLSearchParams(location.hash.replace(/^#/, '')).has('error') ||
    new URLSearchParams(location.hash.replace(/^#/, '')).has('error_code') ||
    new URLSearchParams(location.hash.replace(/^#/, '')).has('error_description')
  ) {
    cleanUrl.hash = hashParams.toString()
      ? `#${hashParams.toString()}`
      : '';
  }

  history.replaceState({}, document.title, cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
}

$('#acct').onclick = async () => {
  if (user) {
    const { error } = await sb.auth.signOut();

    if (error) {
      console.error('Sign-out failed:', error);
      return amsg('Could not sign out. Please try again.');
    }

    cart = [];
    save();
  } else {
    openM('am');
  }
};

$('#tg').onclick = e => {
  e.preventDefault();

  mode = mode === 'in' ? 'up' : 'in';

  $('#at').textContent = mode === 'in'
    ? 'Sign in'
    : 'Create account';

  $('#as').textContent = mode === 'in'
    ? 'Send sign-in link'
    : 'Create account';

  e.target.textContent = mode === 'in'
    ? 'New here? Create an account'
    : 'Already registered? Sign in';

  amsg('');
};

$('#af').onsubmit = async e => {
  e.preventDefault();

  if (!sb) return amsg('Supabase is not configured.');

  const email = new FormData(e.target).get('email').trim();
  const button = $('#as');

  button.disabled = true;
  button.textContent = 'Sending...';

  const { error } = await sb.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: mode === 'up',
      emailRedirectTo: location.origin
    }
  });

  button.disabled = false;
  button.textContent = mode === 'in'
    ? 'Send sign-in link'
    : 'Create account';

  if (error) return amsg(error.message);

  amsg('Check your email for your authentication link.');
};

/* ---------- shop ---------- */
if ($('#grid')) {
  let shopProducts = [];
  let catalogueLoaded = false;

  const f = { cat: 'All', q: '', pf: '' };
  const min = p => Math.min(...p.variants.map(v => v.price));

  const show = () => {
    if (!catalogueLoaded) {
      $('#chips').innerHTML = '';
      $('#grid').innerHTML = '<p class="muted">Loading products...</p>';
      return;
    }
    const cats = ['All', ...new Set(shopProducts.map(p => p.cat))];
    const [lo, hi] = f.pf ? f.pf.split('-').map(Number) : [0, 1e9];
    const q = f.q.toLowerCase();

    if (!cats.includes(f.cat)) f.cat = 'All';

    const list = shopProducts.filter(p =>
      (f.cat === 'All' || p.cat === f.cat) &&
      p.variants.some(v => v.price >= lo && v.price <= hi) &&
      (!q || (
        p.name + p.cat + p.variants.map(v => v.name).join(' ')
      ).toLowerCase().includes(q))
    );

    $('#chips').innerHTML = cats.map(c =>
      `<button class="chip ${c === f.cat ? 'on' : ''}" data-c="${esc(c)}">${esc(c)}</button>`
    ).join('');

    $('#grid').innerHTML = list.length ? list.map(p => {
      const fallbackImage = `images/${p.id}.jpg`;
      const image = p.imageUrl || fallbackImage;

      return `
        <article class="card" data-id="${esc(p.id)}" tabindex="0">
          <div class="media">
            <span>${esc(p.emoji)}</span>
            <img
              src="${esc(image)}"
              ${p.imageUrl ? `data-fallback="${esc(fallbackImage)}"` : ''}
              alt="${esc(p.name)}"
              loading="lazy"
              onerror="if(this.dataset.fallback){this.src=this.dataset.fallback;this.dataset.fallback=''}else{this.remove()}"
            >
          </div>
          <div class="cb">
            <small>${esc(p.cat)}</small>
            <h3>${esc(p.name)}</h3>
            <p>${p.variants.length} ${esc(p.pick)}${p.variants.length > 1 ? 's' : ''} · from <b>${fmt(min(p))}</b></p>
            ${p.is_available
              ? `<span class="btn sm">Choose ${esc(p.pick)}</span>`
              : '<span class="btn sm disabled">Out of stock</span>'}
          </div>
        </article>
      `;
    }).join('') : '<p class="muted">Nothing matches. Try clearing a filter.</p>';
  };

  const loadShopProducts = async () => {
    if (!sb) {
      $('#chips').innerHTML = '';
      $('#grid').innerHTML = '<p class="muted">The menu is temporarily unavailable. Please try again later.</p>';
      return;
    }

    try {
      const [
        { data: categories, error: categoryError },
        { data: products, error: productError },
        { data: variants, error: variantError }
      ] = await Promise.all([
        sb.from('product_categories')
          .select('id, name, sort_order')
          .order('sort_order', { ascending: true }),

        sb.from('products')
          .select('id, slug, category_id, name, emoji, description, pick, is_available, image_path, sort_order')
          .order('sort_order', { ascending: true }),

        sb.from('product_variants')
          .select('id, product_id, name, price, sort_order')
          .order('sort_order', { ascending: true })
      ]);

      if (categoryError) throw categoryError;
      if (productError) throw productError;
      if (variantError) throw variantError;

      const categoryNames = new Map(
        categories.map(category => [category.id, category.name])
      );

      shopProducts = products.map(product => {
        const productVariants = variants
          .filter(variant => variant.product_id === product.id)
          .map(variant => ({
            name: variant.name,
            price: Number(variant.price)
          }));

        let imageUrl = '';

        if (product.image_path) {
          const { data } = sb.storage
            .from('product-images')
            .getPublicUrl(product.image_path);

          imageUrl = data?.publicUrl || '';
        }

        return {
          id: product.slug,
          cat: categoryNames.get(product.category_id) || 'Uncategorised',
          emoji: product.emoji || '',
          name: product.name,
          desc: product.description || '',
          pick: product.pick || 'option',
          variants: productVariants,
          is_available: product.is_available,
          imageUrl
        };
      }).filter(product => product.variants.length > 0);

      catalogueLoaded = true;
      show();
    } catch (error) {
      console.error('Could not load the live product catalogue:', error);
      catalogueLoaded = false;
      $('#chips').innerHTML = '';
      $('#grid').innerHTML = '<p class="muted">The menu could not be loaded. Please refresh the page and try again.</p>';
    }
  };

  $('#chips').onclick = e => {
    const c = e.target.dataset.c;
    if (c) {
      f.cat = c;
      show();
    }
  };

  $('#q').oninput = e => {
    f.q = e.target.value;
    show();
  };

  $('#pf').onchange = e => {
    f.pf = e.target.value;
    show();
  };

  const pick = id => {
    const p = shopProducts.find(x => x.id === id);

    if (!p || !p.is_available) return;

    $('#vb').innerHTML = `
      <div class="dh">
        <h3>${esc(p.name)}</h3>
        <button class="rm" data-close aria-label="Close">✕</button>
      </div>
      <p class="muted">${esc(p.desc)}</p>
      <p><b>Select a ${esc(p.pick)}:</b></p>
      ${p.variants.map((v, i) => `
        <div class="vr">
          <span>${esc(v.name)}</span>
          <b>${fmt(v.price)}</b>
          <button class="btn sm" data-v="${i}">Add</button>
        </div>
      `).join('')}
    `;

    $('#vb').onclick = e => {
      const b = e.target.closest('[data-v]');
      if (!b) return;

      if (!p.is_available) return;

      const added = add(p, p.variants[Number(b.dataset.v)]);

      if (added) {
        b.textContent = 'Added ✓';
        setTimeout(() => b.textContent = 'Add', 1200);
      }
    };

    openM('vm');
  };

  $('#grid').onclick = e => {
    const c = e.target.closest('.card');
    if (c) pick(c.dataset.id);
  };

  $('#grid').onkeydown = e => {
    if (e.key === 'Enter' && e.target.classList.contains('card')) {
      pick(e.target.dataset.id);
    }
  };

  show();
  loadShopProducts();
}

/* ---------- checkout ---------- */
if ($('#cf')) {
  if (!cart.length) {
    showEmptyCartModal();
  } else {
    prefill();
  }

  $('#cf').onsubmit = async e => {
    e.preventDefault();

    if (!cart.length) {
      showEmptyCartModal();
      return;
    }

    const b = $('#place');
    const originalText = b.textContent;
    b.disabled = true;
    b.textContent = 'Placing order';

    const d = Object.fromEntries(new FormData(e.target));
    const uploadToken = makeUploadToken();

    const o = {
      id: 'VS-' + Date.now().toString(36).toUpperCase(),
      ...d,
      items: cart.map(({ name, variant, price, qty }) => ({
        name, variant, price, qty
      })),
      total: total()
    };

    if (!sb) {
      alert('The ordering system is not connected. Please try again later.');
      b.disabled = false;
      b.textContent = originalText;
      return;
    }

    try {
      const { data: savedOrder, error } = await sb.rpc(
        'create_customer_order',
        {
          p_order_ref: o.id,
          p_customer: {
            name: d.name,
            email: d.email,
            phone: d.phone,
            address: d.address,
            note: d.note
          },
          p_items: cart.map(({ key, variant, price, qty }) => ({
            key,
            variant,
            price,
            qty
          })),
          p_payment_upload_token_hash: await hashUploadToken(uploadToken)
        }
      );

      if (error) throw error;

      if (
        !savedOrder ||
        !savedOrder.order_ref ||
        !Array.isArray(savedOrder.items)
      ) {
        throw new Error('The database returned an invalid order confirmation.');
      }

      // Use the authoritative order details returned by Supabase.
      o.id = savedOrder.order_ref;
      o.items = savedOrder.items;
      o.total = Number(savedOrder.total);

      if (user) {
        const { error: profileError } = await sb.auth.updateUser({
          data: {
            name: d.name,
            phone: d.phone,
            address: d.address
          }
        });

        if (profileError) {
          console.warn(
            'Order saved, but profile details were not updated:',
            profileError.message
          );
        }
      }

      // Email notifications are optional and must not block a successfully saved order.
      try {
        const response = await fetch('/api/send-order', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...o, uploadToken })
        });

        if (!response.ok) {
          console.warn('Order email notification failed:', response.status);
        }
      } catch (mailError) {
        console.warn('Order email notification could not be sent:', mailError);
      }

      sessionStorage.setItem('lastOrder', JSON.stringify(o));
      sessionStorage.setItem('paymentUploadToken', uploadToken);

      cart = [];
      save();
      location.href = 'order.html';

    } catch (error) {
      console.error('Order could not be saved:', error);
      alert('We could not save your order. No confirmation has been created. Please try again.');
      b.disabled = false;
      b.textContent = originalText;
    }
  };
}

/* ---------- order confirmation ---------- */
if ($('#order')) {
  const o = JSON.parse(sessionStorage.getItem('lastOrder') || 'null');
  const uploadToken = sessionStorage.getItem('paymentUploadToken');
  const wa = o && `https://wa.me/${S.whatsapp}?text=${encodeURIComponent(`Hello ${S.name}, I have paid for order ${o.id} (${fmt(o.total)}). Here is my receipt.`)}`;
  $('#order').innerHTML = !o ? '<h1>No recent order</h1><a class="btn" href="index.html#shop">Browse the menu</a>' : `
  <h1>Thank you, ${esc(o.name.split(' ')[0])}!</h1><p>Order <b>${esc(o.id)}</b> has been placed. Please make payment to the account details provided and upload your Evidence of payment  below.</p> <p>Kindly note that your order will only be processed once your payment has been confirmed.</p>
  <div class="two"><div class="sum"><h3>Order summary</h3>${o.items.map(i => `<div class="ci"><div><b>${esc(i.name)}</b><small>${esc(i.variant)}</small></div><span>${i.qty} × ${fmt(i.price)}</span></div>`).join('')}<div class="tot"><span>Total</span><b>${fmt(o.total)}</b></div><p class="muted">Delivering to: ${esc(o.address)}</p></div>
  <div class="sum pay"><h3>Make your payment</h3><p>Transfer <b>${fmt(o.total)}</b> to:</p><dl><dt>Bank</dt><dd>${esc(S.bank)}</dd><dt>Account name</dt><dd>${esc(S.accountName)}</dd><dt>Account number</dt><dd>${esc(S.accountNumber)} <button class="chip" id="cp">Copy</button></dd></dl>
  <div class="proof-upload"><h3>Upload payment Receipt</h3><p class="muted">Upload a clear screenshot or photo of your transfer receipt (JPG, PNG or WebP, maximum 5 MB).</p><form id="proofForm" class="form"><label>Choose receipt<input id="paymentProof" type="file" accept="image/jpeg,image/png,image/webp" required></label><button class="btn block" id="proofSubmit" type="submit">Send payment receipt</button></form><p id="proofMessage" class="muted" role="status" aria-live="polite"></p></div>
  <p class="muted">Need help? You can also contact us on WhatsApp.</p><a class="btn wa block" href="${wa}" target="_blank" rel="noopener"><svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg> Contact us on WhatsApp</a></div></div>`;

  const cp = $('#cp'); if (cp) cp.onclick = () => { navigator.clipboard?.writeText(S.accountNumber); cp.textContent = 'Copied'; };

  const proofForm = $('#proofForm');
  if (proofForm) {
        const successModal = document.createElement('div');
    successModal.id = 'order-success-modal';
    successModal.className = 'modal';

    successModal.innerHTML = `
      <div class="box success-modal-box" role="dialog" aria-modal="true" aria-labelledby="order-success-title">
        <div class="success-icon" aria-hidden="true">✓</div>
        <h2 id="order-success-title">Order successfully placed!</h2>
        <p>Your payment receipt has been received. An email will be sent once your payment is confirmed.</p>
        <div class="success-modal-actions">
          <button type="button" class="btn" id="successModalClose">OK</button>
          <a href="index.html" class="btn">Back to Home</a>
        </div>
      </div>
    `;

    $('#order').appendChild(successModal);

    $('#successModalClose').onclick = () => {
      closeAll();
    };
    const proofInput = $('#paymentProof');
    const proofButton = $('#proofSubmit');
    const proofMessage = $('#proofMessage');
    const setProofState = (message, submitted = false) => {
      proofMessage.textContent = message;
      if (submitted) {
        proofInput.disabled = true;
        proofButton.disabled = true;
        proofButton.textContent = 'Sent';
      }
    };

    if (!uploadToken) {
      setProofState('This order cannot be uploaded from this browser session. Please contact us on WhatsApp for help.');
      proofInput.disabled = true;
      proofButton.disabled = true;
    } else {
      fetch('/api/payment-proof', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'status', orderRef: o.id, token: uploadToken })
      }).then(r => r.json().then(data => ({ ok: r.ok, data }))).then(({ ok, data }) => {
        if (!ok) throw new Error(data.error || 'Could not check payment status.');
        if (data.paymentStatus === 'submitted') setProofState('Your payment receipt is awaiting confirmation. You’ll receive an email once confirmed.', true);
        if (data.paymentStatus === 'confirmed') setProofState('Your payment has been confirmed. Thank you!', true);
      }).catch(err => console.warn('Payment status check failed:', err));

      proofForm.onsubmit = async e => {
        e.preventDefault();
        const file = proofInput.files?.[0];
        const allowed = ['image/jpeg', 'image/png', 'image/webp'];
        if (!file) return setProofState('Choose a receipt image first.');
        if (!allowed.includes(file.type)) return setProofState('Please upload a JPG, PNG or WebP image.');
        if (file.size > 5 * 1024 * 1024) return setProofState('Your file is larger than 5 MB. Choose a smaller image.');
        proofButton.disabled = true;
        proofButton.textContent = 'Uploading…';
        proofMessage.textContent = 'Preparing a secure upload…';
        try {
          const request = async body => {
            const response = await fetch('/api/payment-proof', {
              method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
            });
            const responseText = await response.text();
          let result = {};

          try {
            result = responseText ? JSON.parse(responseText) : {};
          } catch {
            console.error('Invalid payment API response:', response.status, responseText);
            throw new Error(`The payment service returned an invalid response (HTTP ${response.status}). Please try again.`);
          }

          if (!response.ok) {
            throw new Error(result.error || `Payment receipt could not be processed (HTTP ${response.status}).`);
          }

          return result;
          };
          const signed = await request({ action: 'create-upload', orderRef: o.id, token: uploadToken, contentType: file.type, size: file.size });
          proofMessage.textContent = 'Uploading your receipt…';
          const { error: uploadError } = await sb.storage.from('payment-proofs').uploadToSignedUrl(signed.path, signed.token, file, { contentType: file.type, upsert: false });
          if (uploadError) throw uploadError;
          await request({ action: 'complete-upload', orderRef: o.id, token: uploadToken, path: signed.path });
          setProofState('Your payment receipt is awaiting confirmation. You will receive an email once your payment is confirmed.', true);
          openM('order-success-modal');
        } catch (error) {
          console.error('Payment evidence upload failed:', error);
          proofMessage.textContent = error.message || 'Upload failed. Please try again.';
          proofButton.disabled = false;
          proofButton.textContent = 'Try again';
        }
      };
    }
  }
}

/* ---------- contact ---------- */
if ($('#wf')) {
  $('#ci').innerHTML = `Questions, custom orders or party platters? Reach us any time.<br><br><b>WhatsApp / Call</b><br>${esc(S.phone)}<br><br><b>Email</b><br>${esc(S.email)}<br><br><b>Find us</b><br>${esc(S.address)}`;
  $('#wf').onsubmit = e => { e.preventDefault();const f = new FormData(e.target); window.open(`https://wa.me/${S.whatsapp}?text=${encodeURIComponent(`Hi, I'm ${f.get('n')}. ${f.get('m')}`)}`, '_blank'); };
}
draw();
})();
