
const CONFIG = window.CONFIG;

const adminClient = window.supabase.createClient(
  CONFIG.SUPABASE_URL,
  CONFIG.SUPABASE_ANON_KEY
);

const $ = selector => document.querySelector(selector);

const message = $('#admin-message');
const paymentQueue = $('#payment-queue');
const fulfilmentQueue = $('#fulfilment-queue');
const orderHistory = $('#order-history');

let currentOrders = [];
let openPanel = null;
let loadingOrders = false;
let refreshQueued = false;

/* ---------- Messages ---------- */

function showMessage(text, isError = false) {
  if (!isError) {
    message.textContent = '';
    message.style.display = 'none';
    return;
  }

  message.textContent = text;
  message.style.color = '#b42318';
  message.style.display = 'block';
}

function clearMessage() {
  message.textContent = '';
  message.style.display = 'none';
}

/* ---------- Formatting ---------- */

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);
}

function formatMoney(amount) {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0
  }).format(Number(amount) || 0);
}

function formatDate(date) {
  return new Date(date).toLocaleString('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short'
  });
}

function statusLabel(status) {
  return String(status || '').replaceAll('_', ' ');
}

function statusClass(status) {
  return `admin-status-${String(status || '').replaceAll('_', '-')}`;
}

function statusBadge(status) {
  return `
    <span class="admin-status ${statusClass(status)}">
      ${escapeHTML(statusLabel(status))}
    </span>
  `;
}

/* ---------- Authentication and API ---------- */

async function getAccessToken() {
  const { data, error } = await adminClient.auth.getSession();

  if (error) throw error;

  if (!data.session) {
    throw new Error('Your session has expired. Please sign in again.');
  }

  return data.session.access_token;
}

async function adminRequest(payload) {
  const token = await getAccessToken();

  const response = await fetch('/api/admin', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(payload)
  });

  const result = await response.json();

  if (!response.ok) {
    throw new Error(result.error || 'The request could not be completed.');
  }

  return result;
}

/* ---------- Statistics ---------- */

function updateStatistics(orders) {
  $('#total-orders').textContent = orders.length;

  $('#awaiting-orders').textContent = orders.filter(
    order => order.payment_status === 'awaiting_payment'
  ).length;

  $('#submitted-orders').textContent = orders.filter(
    order => order.payment_status === 'submitted'
  ).length;

  $('#confirmed-orders').textContent = orders.filter(
    order => order.payment_status === 'confirmed'
  ).length;
}

/* ---------- Global filtering ---------- */

function matchesSearch(order, search) {
  if (!search.trim()) return true;

  const customer = order.customer || {};

  const searchableText = [
    customer.name,
    customer.email,
    customer.phone,
    order.order_ref,
    order.id,
    order.payment_status,
    order.order_status
  ].join(' ').toLowerCase();

  return searchableText.includes(search.trim().toLowerCase());
}

function matchesDate(order, date) {
  if (!date) return true;

  const orderDate = new Date(order.created_at);

  const year = orderDate.getFullYear();
  const month = String(orderDate.getMonth() + 1).padStart(2, '0');
  const day = String(orderDate.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}` === date;
}

function matchesStatus(order, status) {
  if (status === 'all') return true;

  const paymentStatuses = [
    'awaiting_payment',
    'submitted',
    'confirmed',
    'rejected'
  ];

  if (paymentStatuses.includes(status)) {
    return order.payment_status === status;
  }

  return order.order_status === status;
}

function filterOrders(orders) {
  const search = $('#global-search').value;
  const date = $('#global-date').value;
  const status = $('#global-status-filter').value;

  return orders.filter(order =>
    matchesSearch(order, search) &&
    matchesDate(order, date) &&
    matchesStatus(order, status)
  );
}

/* ---------- Rejection panel ---------- */

function renderActionPanel(order) {
  if (!openPanel || openPanel.orderId !== order.id) {
    return '';
  }

  if (openPanel.type !== 'reject') {
    return '';
  }

  return `
    <div class="admin-action-panel">
      <h4>Reject payment</h4>
      <p>Please provide a reason for rejecting this payment.</p>

      <textarea
        class="admin-rejection-note"
        data-rejection-note="${escapeHTML(order.id)}"
        maxlength="1000"
        placeholder="Enter the rejection reason..."
        required
      ></textarea>

      <div class="admin-panel-actions">
        <button
          type="button"
          data-action="reject-submit"
          data-id="${escapeHTML(order.id)}"
        >
          Submit rejection
        </button>

        <button type="button" data-action="cancel-panel">
          Cancel
        </button>
      </div>
    </div>
  `;
}

/* ---------- Order cards ---------- */

function renderOrderCard(order, stage) {
  const customer = order.customer || {};
  const items = Array.isArray(order.items) ? order.items : [];

  const itemHTML = items.map(item => `
    <p>
      ${escapeHTML(item.name || item.title || 'Item')}
      × ${escapeHTML(item.quantity || 1)}
    </p>
  `).join('');

  const receiptHTML = order.receipt_url &&
    /^https:\/\//i.test(order.receipt_url)
    ? `<a href="${escapeHTML(order.receipt_url)}"
         target="_blank"
         rel="noopener noreferrer">
         View payment receipt
       </a>`
    : '<span>No receipt uploaded</span>';

  let actions = '';

  if (stage === 'payment' && order.payment_status === 'submitted') {
    actions = `
      <div class="admin-order-actions">
        <button
          type="button"
          data-action="confirm"
          data-id="${escapeHTML(order.id)}"
        >
          Confirm payment
        </button>

        <button
          type="button"
          data-action="reject"
          data-id="${escapeHTML(order.id)}"
        >
          Reject payment
        </button>
      </div>

      ${renderActionPanel(order)}
    `;
  }

  if (stage === 'fulfilment') {
    actions = `
      <div class="admin-order-actions">
        <select
          data-order-status="${escapeHTML(order.id)}"
          aria-label="Update order status"
        >
          ${['pending', 'processing', 'dispatched', 'delivered', 'cancelled'].map(status => `
            <option value="${status}"
              ${order.order_status === status ? 'selected' : ''}>
              ${status.charAt(0).toUpperCase() + status.slice(1)}
            </option>
          `).join('')}
        </select>

        <button
          type="button"
          data-action="update-order"
          data-id="${escapeHTML(order.id)}"
        >
          Update order status
        </button>
      </div>
    `;
  }

  return `
    <article class="admin-order">

      <div class="admin-order-top">
        <div>
          <h3>${escapeHTML(order.order_ref)}</h3>
          <p>${escapeHTML(formatDate(order.created_at))}</p>
        </div>

        ${statusBadge(order.payment_status)}
      </div>

      <div class="admin-order-details">
        <p><strong>Customer:</strong> ${escapeHTML(customer.name)}</p>
        <p><strong>Email:</strong> ${escapeHTML(customer.email)}</p>
        <p><strong>Phone:</strong> ${escapeHTML(customer.phone)}</p>
        <p><strong>Address:</strong> ${escapeHTML(customer.address)}</p>
        <p><strong>Order note:</strong> ${escapeHTML(customer.note || 'None')}</p>

        <p><strong>Items:</strong></p>
        ${itemHTML || '<p>No item details available.</p>'}

        <p><strong>Total:</strong> ${formatMoney(order.total)}</p>

        <p>
          <strong>Order status:</strong>
          ${statusBadge(order.order_status)}
        </p>

        <p><strong>Payment receipt:</strong> ${receiptHTML}</p>

        ${order.payment_submitted_at
          ? `<p><strong>Payment submitted:</strong> ${escapeHTML(formatDate(order.payment_submitted_at))}</p>`
          : ''}

        ${order.paid_at
          ? `<p><strong>Payment confirmed:</strong> ${escapeHTML(formatDate(order.paid_at))}</p>`
          : ''}

        ${order.payment_rejection_note
          ? `<p><strong>Rejection reason:</strong> ${escapeHTML(order.payment_rejection_note)}</p>`
          : ''}
      </div>

      ${actions}

    </article>
  `;
}

/* ---------- Render queues ---------- */

function renderQueue(container, orders, stage, countElement) {
  $(countElement).textContent = orders.length;

  if (!orders.length) {
    container.innerHTML = '<p class="admin-empty">No orders found.</p>';
    return;
  }

  container.innerHTML = orders.map(order =>
    renderOrderCard(order, stage)
  ).join('');
}

function renderOrders() {
  const paymentOrders = currentOrders.filter(order =>
    ['awaiting_payment', 'submitted'].includes(order.payment_status)
  );

  const fulfilmentOrders = currentOrders.filter(order =>
    order.payment_status === 'confirmed' &&
    !['delivered', 'cancelled'].includes(order.order_status)
  );

  const historyOrders = currentOrders.filter(order =>
    order.payment_status === 'rejected' ||
    (
      order.payment_status === 'confirmed' &&
      ['delivered', 'cancelled'].includes(order.order_status)
    )
  );

  renderQueue(
    paymentQueue,
    filterOrders(paymentOrders),
    'payment',
    '#payment-queue-count'
  );

  renderQueue(
    fulfilmentQueue,
    filterOrders(fulfilmentOrders),
    'fulfilment',
    '#fulfilment-queue-count'
  );

  renderQueue(
    orderHistory,
    filterOrders(historyOrders),
    'history',
    '#history-count'
  );
}

/* ---------- Navigation tabs ---------- */

function switchView(view) {
  const views = {
    payment: $('#payment-view'),
    fulfilment: $('#fulfilment-view'),
    history: $('#history-view')
  };

  if (!views[view]) return;

  Object.entries(views).forEach(([name, element]) => {
    element.hidden = name !== view;
  });

  document.querySelectorAll('.admin-tab').forEach(tab => {
    const active = tab.dataset.view === view;

    tab.classList.toggle('active', active);
    tab.setAttribute('aria-pressed', String(active));
  });
}

document.querySelectorAll('.admin-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    switchView(tab.dataset.view);
  });
});

/* ---------- Load and refresh orders ---------- */

async function loadOrders({ silent = false } = {}) {
  if (loadingOrders) {
    refreshQueued = true;
    return;
  }

  loadingOrders = true;

  if (!silent && currentOrders.length === 0) {
    paymentQueue.innerHTML = '<p>Loading orders...</p>';
    fulfilmentQueue.innerHTML = '<p>Loading orders...</p>';
    orderHistory.innerHTML = '<p>Loading orders...</p>';
  }

  try {
    const result = await adminRequest({ action: 'list-orders' });

    currentOrders = result.orders || [];

    currentOrders.sort(
      (a, b) => new Date(b.created_at) - new Date(a.created_at)
    );

    updateStatistics(currentOrders);
    renderOrders();
    clearMessage();

  } catch (error) {
    showMessage(error.message, true);

    if (currentOrders.length === 0) {
      paymentQueue.innerHTML = '<p>Unable to load orders.</p>';
      fulfilmentQueue.innerHTML = '<p>Unable to load orders.</p>';
      orderHistory.innerHTML = '<p>Unable to load orders.</p>';
    }

  } finally {
    loadingOrders = false;

    if (refreshQueued) {
      refreshQueued = false;
      loadOrders({ silent: true });
    }
  }
}

/* ---------- Update payment ---------- */

async function updatePayment(orderId, status, rejectionNote = '') {
  try {
    await adminRequest({
      action: 'update-payment',
      orderId,
      paymentStatus: status,
      rejectionNote
    });

    openPanel = null;
    await loadOrders();

  } catch (error) {
    showMessage(error.message, true);
  }
}

/* ---------- Update fulfilment ---------- */

async function updateOrderStatus(orderId) {
  const select = document.querySelector(
    `[data-order-status="${CSS.escape(orderId)}"]`
  );

  if (!select) return;

  try {
    await adminRequest({
      action: 'update-order',
      orderId,
      orderStatus: select.value
    });

    await loadOrders();

  } catch (error) {
    showMessage(error.message, true);
  }
}

/* ---------- Order action buttons ---------- */

document.addEventListener('click', event => {
  const button = event.target.closest('button[data-action]');

  if (!button) return;

  const { action, id } = button.dataset;

  if (action === 'confirm') {
    updatePayment(id, 'confirmed');
    return;
  }

  if (action === 'reject') {
    openPanel = {
      orderId: id,
      type: 'reject'
    };

    renderOrders();
    return;
  }

  if (action === 'cancel-panel') {
    openPanel = null;
    renderOrders();
    return;
  }

  if (action === 'reject-submit') {
    const textarea = document.querySelector(
      `[data-rejection-note="${CSS.escape(id)}"]`
    );

    const rejectionNote = textarea?.value.trim() || '';

    if (!rejectionNote) {
      showMessage('A rejection reason is required.', true);
      textarea?.focus();
      return;
    }

    updatePayment(id, 'rejected', rejectionNote);
    return;
  }

  if (action === 'update-order') {
    updateOrderStatus(id);
  }
});

/* ---------- Global filter events ---------- */

[
  '#global-search',
  '#global-date',
  '#global-status-filter'
].forEach(selector => {
  const element = $(selector);

  element.addEventListener(
    element.type === 'search' ? 'input' : 'change',
    renderOrders
  );
});

/* ---------- Manual refresh ---------- */

$('#refresh-orders').addEventListener('click', () => {
  loadOrders();
});

/* ---------- Sign out ---------- */

$('#admin-signout').addEventListener('click', async () => {
  const { error } = await adminClient.auth.signOut();

  if (error) {
    showMessage(error.message, true);
    return;
  }

  window.location.href = 'index.html';
});

/* ---------- Initialise dashboard ---------- */

async function initialiseAdmin() {
  const { data, error } = await adminClient.auth.getSession();

  if (error || !data.session) {
    window.location.href = 'index.html';
    return;
  }

  $('#admin-user-email').textContent =
    data.session.user.email || '';

  switchView('payment');

  await loadOrders();

  // Automatically refresh orders every 60 seconds.
  window.setInterval(() => {
    loadOrders({ silent: true });
  }, 60000);
}

adminClient.auth.onAuthStateChange((event, session) => {
  if (event === 'SIGNED_OUT' || !session) {
    window.location.href = 'index.html';
  }
});

initialiseAdmin();
