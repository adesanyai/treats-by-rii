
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

function showMessage(text, isError = false) {
  message.textContent = text;
  message.style.color = isError ? '#b42318' : 'inherit';
}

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
  return String(status || '')
    .replaceAll('_', ' ');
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

function getCustomerName(order) {
  return order.customer?.name || '';
}

function matchesSearch(order, search) {
  if (!search.trim()) return true;

  const customer = order.customer || {};

  const searchableText = [
    customer.name,
    customer.email,
    order.order_ref,
    order.id
  ].join(' ').toLowerCase();

  return searchableText.includes(search.trim().toLowerCase());
}

function matchesDate(order, date) {
  if (!date) return true;

  const orderDate = new Date(order.created_at)
    .toLocaleDateString('en-CA');

  return orderDate === date;
}

function filterOrders(orders, searchId, dateId, statusId, statusField) {
  const search = $(searchId).value;
  const date = $(dateId).value;
  const status = $(statusId).value;

  return orders.filter(order => {
    const matchesStatus = status === 'all' ||
      order[statusField] === status;

    return (
      matchesSearch(order, search) &&
      matchesDate(order, date) &&
      matchesStatus
    );
  });
}

function renderActionPanel(order) {
  if (!openPanel || openPanel.orderId !== order.id) {
    return '';
  }

  if (openPanel.type === 'confirm') {
    return `
      <div class="admin-action-panel">
        <h4>Confirm payment</h4>
        <p>
          Please ensure that the payment has actually been received
          before confirming this order.
        </p>

        <div class="admin-panel-actions">
          <button type="button"
            data-action="confirm-submit"
            data-id="${escapeHTML(order.id)}">
            Yes, confirm payment
          </button>

          <button type="button" data-action="cancel-panel">
            Cancel
          </button>
        </div>
      </div>
    `;
  }

  if (openPanel.type === 'reject') {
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
          <button type="button"
            data-action="reject-submit"
            data-id="${escapeHTML(order.id)}">
            Submit rejection
          </button>

          <button type="button" data-action="cancel-panel">
            Cancel
          </button>
        </div>
      </div>
    `;
  }

  return '';
}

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
        <button type="button"
          data-action="confirm"
          data-id="${escapeHTML(order.id)}">
          Confirm payment
        </button>

        <button type="button"
          data-action="reject"
          data-id="${escapeHTML(order.id)}">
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
          aria-label="Update order status">

          ${['pending', 'processing', 'dispatched', 'delivered', 'cancelled'].map(status => `
            <option value="${status}"
              ${order.order_status === status ? 'selected' : ''}>
              ${status.charAt(0).toUpperCase() + status.slice(1)}
            </option>
          `).join('')}
        </select>

        <button type="button"
          data-action="update-order"
          data-id="${escapeHTML(order.id)}">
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

function renderQueue(container, orders, stage, countElement) {
  $(countElement).textContent =
    `${orders.length} ${orders.length === 1 ? 'order' : 'orders'}`;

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

  const filteredPayments = filterOrders(
    paymentOrders,
    '#payment-search',
    '#payment-date',
    '#payment-filter',
    'payment_status'
  );

  const filteredFulfilment = filterOrders(
    fulfilmentOrders,
    '#fulfilment-search',
    '#fulfilment-date',
    '#fulfilment-status-filter',
    'order_status'
  );

  const historySearch = $('#history-search').value;
const historyDate = $('#history-date').value;
const historyStatus = $('#history-status-filter').value;

const filteredHistory = historyOrders.filter(order => {
  const matchesStatus = historyStatus === 'all' ||
    (
      historyStatus === 'rejected'
        ? order.payment_status === 'rejected'
        : order.order_status === historyStatus
    );

  return (
    matchesSearch(order, historySearch) &&
    matchesDate(order, historyDate) &&
    matchesStatus
  );
});

  renderQueue(
    paymentQueue,
    filteredPayments,
    'payment',
    '#payment-queue-count'
  );

  renderQueue(
    fulfilmentQueue,
    filteredFulfilment,
    'fulfilment',
    '#fulfilment-queue-count'
  );

  renderQueue(
    orderHistory,
    filteredHistory,
    'history',
    '#history-count'
  );
}

async function loadOrders() {
  paymentQueue.innerHTML = '<p>Loading orders...</p>';
  fulfilmentQueue.innerHTML = '<p>Loading orders...</p>';
  orderHistory.innerHTML = '<p>Loading orders...</p>';

  showMessage('Refreshing orders...');

  try {
    const result = await adminRequest({ action: 'list-orders' });

    currentOrders = result.orders || [];

    // Keep the newest orders at the top.
    currentOrders.sort(
      (a, b) => new Date(b.created_at) - new Date(a.created_at)
    );

    updateStatistics(currentOrders);
    renderOrders();

    showMessage('Orders loaded successfully.');
  } catch (error) {
    paymentQueue.innerHTML = '<p>Unable to load orders.</p>';
    fulfilmentQueue.innerHTML = '<p>Unable to load orders.</p>';
    orderHistory.innerHTML = '<p>Unable to load orders.</p>';

    showMessage(error.message, true);
  }
}

async function updatePayment(orderId, status, rejectionNote = '') {
  try {
    showMessage('Updating payment...');

    await adminRequest({
      action: 'update-payment',
      orderId,
      paymentStatus: status,
      rejectionNote
    });

    openPanel = null;

    await loadOrders();

    showMessage(
      status === 'confirmed'
        ? 'Payment confirmed successfully.'
        : 'Payment rejected successfully.'
    );
  } catch (error) {
    showMessage(error.message, true);
  }
}

async function updateOrderStatus(orderId) {
  const select = document.querySelector(
    `[data-order-status="${CSS.escape(orderId)}"]`
  );

  if (!select) return;

  try {
    showMessage('Updating order status...');

    await adminRequest({
      action: 'update-order',
      orderId,
      orderStatus: select.value
    });

    await loadOrders();

    showMessage('Order status updated successfully.');
  } catch (error) {
    showMessage(error.message, true);
  }
}

// Handle all order action buttons.
document.addEventListener('click', event => {
  const button = event.target.closest('button[data-action]');

  if (!button) return;

  const { action, id } = button.dataset;

  if (action === 'confirm' || action === 'reject') {
    openPanel = {
      orderId: id,
      type: action
    };

    renderOrders();
    return;
  }

  if (action === 'cancel-panel') {
    openPanel = null;
    renderOrders();
    return;
  }

  if (action === 'confirm-submit') {
    updatePayment(id, 'confirmed');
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

// Search and filter events.
[
  '#payment-search',
  '#payment-date',
  '#payment-filter',
  '#fulfilment-search',
  '#fulfilment-date',
  '#fulfilment-status-filter',
  '#history-search',
  '#history-date',
  '#history-status-filter'
].forEach(selector => {
  const element = $(selector);

  element.addEventListener(
    element.tagName === 'INPUT' && element.type === 'search'
      ? 'input'
      : 'change',
    renderOrders
  );
});

$('#refresh-orders').addEventListener('click', loadOrders);

$('#admin-signout').addEventListener('click', async () => {
  const { error } = await adminClient.auth.signOut();

  if (error) {
    showMessage(error.message, true);
    return;
  }

  window.location.href = 'index.html';
});

async function initialiseAdmin() {
  const { data, error } = await adminClient.auth.getSession();

  if (error || !data.session) {
    window.location.href = 'index.html';
    return;
  }

  $('#admin-user-email').textContent =
    data.session.user.email || '';

  await loadOrders();
}

adminClient.auth.onAuthStateChange((event, session) => {
  if (event === 'SIGNED_OUT' || !session) {
    window.location.href = 'index.html';
  }
});

initialiseAdmin();
