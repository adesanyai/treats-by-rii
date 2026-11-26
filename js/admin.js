
const CONFIG = window.CONFIG;

const adminClient = window.supabase.createClient(
  CONFIG.SUPABASE_URL,
  CONFIG.SUPABASE_ANON_KEY
);

const $ = selector => document.querySelector(selector);

const message = $('#admin-message');
const ordersList = $('#orders-list');

let currentOrders = [];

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

async function getAccessToken() {
  const { data, error } = await adminClient.auth.getSession();

  if (error) throw error;
  if (!data.session) throw new Error('Your session has expired. Please sign in again.');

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

function renderOrders() {
  const filter = $('#order-filter').value;

  const filteredOrders = currentOrders.filter(order =>
    filter === 'all' || order.payment_status === filter
  );

  if (!filteredOrders.length) {
    ordersList.innerHTML = '<p>No orders found for this filter.</p>';
    return;
  }

  ordersList.innerHTML = filteredOrders.map(order => {
    const customer = order.customer || {};
    const items = Array.isArray(order.items) ? order.items : [];

    const itemHTML = items.map(item => `
      <p>
        ${escapeHTML(item.name || item.title || 'Item')}
        × ${escapeHTML(item.quantity || 1)}
      </p>
    `).join('');

    const receiptHTML = order.receipt_url
      ? `<a href="${escapeHTML(order.receipt_url)}" target="_blank" rel="noopener noreferrer">View payment receipt</a>`
      : '<span>No receipt uploaded</span>';

    const paymentActions = order.payment_status === 'submitted'
      ? `
        <button type="button" data-action="confirm" data-id="${escapeHTML(order.id)}">
          Confirm payment
        </button>
        <button type="button" data-action="reject" data-id="${escapeHTML(order.id)}">
          Reject payment
        </button>
      `
      : '';

    return `
      <article class="admin-order">
        <div class="admin-order-top">
          <div>
            <h3>${escapeHTML(order.order_ref)}</h3>
            <p>${escapeHTML(formatDate(order.created_at))}</p>
          </div>

          <span class="admin-status">
            ${escapeHTML(order.payment_status.replaceAll('_', ' '))}
          </span>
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
          <p><strong>Order status:</strong> ${escapeHTML(order.order_status.replaceAll('_', ' '))}</p>
          <p><strong>Payment receipt:</strong> ${receiptHTML}</p>

          ${order.payment_rejection_note
            ? `<p><strong>Rejection reason:</strong> ${escapeHTML(order.payment_rejection_note)}</p>`
            : ''}
        </div>

        <div class="admin-order-actions">
          ${paymentActions}

          <select data-order-status="${escapeHTML(order.id)}" aria-label="Update order status">
            ${['pending', 'processing', 'dispatched', 'delivered', 'cancelled'].map(status => `
              <option value="${status}" ${order.order_status === status ? 'selected' : ''}>
                ${status.charAt(0).toUpperCase() + status.slice(1)}
              </option>
            `).join('')}
          </select>

          <button type="button" data-action="update-order" data-id="${escapeHTML(order.id)}">
            Update order status
          </button>
        </div>
      </article>
    `;
  }).join('');
}

async function loadOrders() {
  ordersList.innerHTML = '<p>Loading orders...</p>';
  showMessage('Refreshing orders...');

  try {
    const result = await adminRequest({ action: 'list-orders' });

    currentOrders = result.orders || [];
    updateStatistics(currentOrders);
    renderOrders();

    showMessage('Orders loaded successfully.');
  } catch (error) {
    ordersList.innerHTML = '<p>Unable to load orders.</p>';
    showMessage(error.message, true);
  }
}

async function updatePayment(orderId, status) {
  let rejectionNote = '';

  if (status === 'rejected') {
    rejectionNote = prompt('Enter the reason for rejecting this payment:') || '';

    if (!rejectionNote.trim()) {
      showMessage('A rejection reason is required.', true);
      return;
    }
  }

  const confirmed = confirm(
    status === 'confirmed'
      ? 'Confirm that this payment has been received?'
      : 'Reject this payment evidence?'
  );

  if (!confirmed) return;

  try {
    showMessage('Updating payment...');

    await adminRequest({
      action: 'update-payment',
      orderId,
      paymentStatus: status,
      rejectionNote
    });

    await loadOrders();
    showMessage('Payment updated successfully.');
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

ordersList.addEventListener('click', event => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;

  const { action, id } = button.dataset;

  if (action === 'confirm') updatePayment(id, 'confirmed');
  if (action === 'reject') updatePayment(id, 'rejected');
  if (action === 'update-order') updateOrderStatus(id);
});

$('#refresh-orders').addEventListener('click', loadOrders);
$('#order-filter').addEventListener('change', renderOrders);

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

  $('#admin-user-email').textContent = data.session.user.email || '';

  await loadOrders();
}

adminClient.auth.onAuthStateChange((event, session) => {
  if (event === 'SIGNED_OUT' || !session) {
    window.location.href = 'index.html';
  }
});

initialiseAdmin();
