
const CONFIG = window.CONFIG;

const adminClient = window.supabase.createClient(
  CONFIG.SUPABASE_URL,
  CONFIG.SUPABASE_ANON_KEY
);

const $ = selector => document.querySelector(selector);
const adminBurger = $('#admin-burger');
const adminNav = $('#admin-nav');

if (adminBurger && adminNav) {
  adminBurger.addEventListener('click', () => {
    const isOpen = adminNav.classList.toggle('open');

    adminBurger.setAttribute('aria-expanded', String(isOpen));
    adminBurger.setAttribute(
      'aria-label',
      isOpen ? 'Close menu' : 'Open menu'
    );
    adminBurger.textContent = isOpen ? '✕' : '☰';
  });

  adminNav.querySelectorAll('a').forEach(link => {
    link.addEventListener('click', () => {
      adminNav.classList.remove('open');
      adminBurger.setAttribute('aria-expanded', 'false');
      adminBurger.setAttribute('aria-label', 'Open menu');
      adminBurger.textContent = '☰';
    });
  });
}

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
  message.textContent = text;
  message.style.color = isError ? '#b42318' : '#187a45';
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
  return new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Lagos'
  }).format(new Date(date));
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


/* ---------- Product management data ---------- */

let currentCategories = [];
let currentProducts = [];
let currentVariants = [];
let loadingProducts = false;
let productsLoaded = false;

const productMessage = $('#product-management-message');

/* ---------- Product image selection and preview ---------- */

let selectedProductImage = null;
let currentProductImagePath = null;
let removeCurrentProductImage = false;
let productImagePreviewUrl = null;

const productImageInput = $('#product-image');
const productImagePreviewWrap = $('#product-image-preview-wrap');
const productImagePreview = $('#product-image-preview');
const productImageRemove = $('#product-image-remove');

function clearProductImagePreview() {
  if (productImagePreviewUrl) {
    URL.revokeObjectURL(productImagePreviewUrl);
    productImagePreviewUrl = null;
  }

  productImagePreview.removeAttribute('src');
  productImagePreviewWrap.hidden = true;
}

productImageInput.addEventListener('change', () => {
  const file = productImageInput.files[0];

  if (!file) return;

  const allowedTypes = [
    'image/jpeg',
    'image/png',
    'image/webp'
  ];

  if (!allowedTypes.includes(file.type)) {
    showProductMessage(
      'Choose a JPG, PNG or WebP image.',
      true
    );

    productImageInput.value = '';
    return;
  }

  if (file.size > 5 * 1024 * 1024) {
    showProductMessage(
      'The image must not exceed 5 MB.',
      true
    );

    productImageInput.value = '';
    return;
  }

  if (productImagePreviewUrl) {
    URL.revokeObjectURL(productImagePreviewUrl);
  }

  selectedProductImage = file;
  removeCurrentProductImage = false;

  productImagePreviewUrl = URL.createObjectURL(file);
  productImagePreview.src = productImagePreviewUrl;
  productImagePreviewWrap.hidden = false;

  clearProductMessage();
});

productImageRemove.addEventListener('click', () => {
  selectedProductImage = null;
  productImageInput.value = '';

  removeCurrentProductImage = Boolean(currentProductImagePath);

  clearProductImagePreview();

  showProductMessage(
    'Image selection cleared. Save the product to apply the change.'
  );
});

function showProductMessage(text, isError = false) {
  productMessage.textContent = text;
  productMessage.className = isError ? 'error' : 'success';
  productMessage.style.display = 'block';
}

function clearProductMessage() {
  productMessage.textContent = '';
  productMessage.style.display = 'none';
}

/* ---------- Save product images ---------- */

async function saveProductImage(productId) {
  const oldImagePath = currentProductImagePath;

  // No image change requested.
  if (!selectedProductImage && !removeCurrentProductImage) {
    return oldImagePath;
  }

  let newImagePath = null;

  // Upload the replacement image first.
  if (selectedProductImage) {
    const file = selectedProductImage;

    const extensions = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp'
    };

    const extension = extensions[file.type];

    if (!extension) {
      throw new Error('Unsupported image format.');
    }

    newImagePath =
      `${productId}/${crypto.randomUUID()}.${extension}`;

    const { error: uploadError } = await adminClient.storage
      .from('product-images')
      .upload(newImagePath, file, {
        cacheControl: '3600',
        upsert: false,
        contentType: file.type
      });

    if (uploadError) {
      throw new Error(`Image upload failed: ${uploadError.message}`);
    }
  }

  const imagePathToSave = removeCurrentProductImage
    ? null
    : newImagePath;

  // Save the new path before deleting the previous image.
  try {
    await adminRequest({
      action: 'update-product',
      productId,
      product: {
        image_path: imagePathToSave
      }
    });

  } catch (error) {
    // Remove the new upload if the database update fails.
    if (newImagePath) {
      await adminClient.storage
        .from('product-images')
        .remove([newImagePath]);
    }

    throw error;
  }

  // The database update succeeded. Now remove the old image.
  if (oldImagePath && oldImagePath !== imagePathToSave) {
    const { error: deleteError } = await adminClient.storage
      .from('product-images')
      .remove([oldImagePath]);

    if (deleteError) {
      showProductMessage(
        'The product was saved, but its previous image could not be deleted.',
        true
      );
    }
  }

  currentProductImagePath = imagePathToSave;
  selectedProductImage = null;
  removeCurrentProductImage = false;
  productImageInput.value = '';

  clearProductImagePreview();

  return imagePathToSave;
}

function getProductVariants(productId) {
  return currentVariants.filter(
    variant => variant.product_id === productId
  );
}

/* ---------- Product category rendering ---------- */

function renderCategories() {
  const categoryList = $('#category-list');
  const categorySelect = $('#product-category');

  categorySelect.innerHTML = `
    <option value="">Select a category</option>
    ${currentCategories.map(category => `
      <option value="${escapeHTML(category.id)}">
        ${escapeHTML(category.name)}
      </option>
    `).join('')}
  `;

  if (!currentCategories.length) {
    categoryList.innerHTML = '<p>No categories yet. Add your first category above.</p>';
    return;
  }

  categoryList.innerHTML = currentCategories.map(category => `
    <div class="category-item">
      <form class="category-rename-form" data-category-id="${escapeHTML(category.id)}">
        <input
          type="text"
          name="name"
          value="${escapeHTML(category.name)}"
          maxlength="60"
          aria-label="Category name"
          required
        >
        <button type="submit">Save</button>
      </form>

      <button
        type="button"
        data-product-action="delete-category"
        data-id="${escapeHTML(category.id)}"
      >
        Delete
      </button>
    </div>
  `).join('');
}

/* ---------- Product rendering ---------- */

function getProductImageUrl(imagePath) {
  if (!imagePath) return '';

  const { data } = adminClient.storage
    .from('product-images')
    .getPublicUrl(imagePath);

  return data?.publicUrl || '';
}

function renderProducts() {
  const productList = $('#product-list');

  if (!currentCategories.length) {
    productList.innerHTML = '<p>Add a category before creating products.</p>';
    return;
  }

  if (!currentProducts.length) {
    productList.innerHTML = '<p>No products yet. Add your first product above.</p>';
    return;
  }

  productList.innerHTML = currentCategories.map(category => {
    const products = currentProducts.filter(
      product => product.category_id === category.id
    );

    if (!products.length) return '';

    return `
      <section class="product-category-group">
        <h4 class="product-category-title">
          ${escapeHTML(category.name)}
          <span>(${products.length})</span>
        </h4>

        <div class="product-category-items">
          ${products.map(product => {
            const variants = getProductVariants(product.id);

            return `
              <article class="product-card">
                <div class="product-card-top">
                  <div class="product-card-info">
                    <h4>
                      ${
                        product.image_path
                          ? `<img
                              class="product-card-image"
                              src="${escapeHTML(getProductImageUrl(product.image_path))}"
                              alt="${escapeHTML(product.name)}"
                              loading="lazy"
                            >`
                          : `<span>${escapeHTML(product.emoji || '')}</span>`
                      }
                      ${escapeHTML(product.name)}
                    </h4>

                    <p>${escapeHTML(product.slug)}</p>

                    <span class="product-stock ${product.is_available ? 'in-stock' : 'out-of-stock'}">
                      ${product.is_available ? 'In stock' : 'Out of stock'}
                    </span>
                  </div>

                  <div class="product-card-actions">
                    <button
                      type="button"
                      data-product-action="edit-product"
                      data-id="${escapeHTML(product.id)}"
                    >
                      Edit
                    </button>

                    <button
                      type="button"
                      data-product-action="toggle-stock"
                      data-id="${escapeHTML(product.id)}"
                    >
                      ${product.is_available ? 'Mark out of stock' : 'Mark in stock'}
                    </button>

                    <button
                      type="button"
                      data-product-action="delete-product"
                      data-id="${escapeHTML(product.id)}"
                    >
                      Delete
                    </button>
                  </div>
                </div>

                <div class="product-variants">
                  <h5>Variants</h5>

                  <div class="variant-list">
                    ${variants.map(variant => `
                      <form class="variant-item" data-variant-id="${escapeHTML(variant.id)}">
                        <input
                          type="text"
                          name="name"
                          value="${escapeHTML(variant.name)}"
                          maxlength="80"
                          aria-label="Variant name"
                          required
                        >

                        <input
                          type="number"
                          name="price"
                          value="${Number(variant.price)}"
                          min="0"
                          max="100000000"
                          step="1"
                          aria-label="Variant price in naira"
                          required
                        >

                        <button type="submit">Save</button>

                        <button
                          type="button"
                          data-product-action="delete-variant"
                          data-id="${escapeHTML(variant.id)}"
                        >
                          Remove
                        </button>
                      </form>
                    `).join('')}
                  </div>

                  <form class="variant-add-form" data-product-id="${escapeHTML(product.id)}">
                    <input
                      type="text"
                      name="name"
                      maxlength="80"
                      placeholder="New variant name"
                      aria-label="New variant name"
                      required
                    >

                    <input
                      type="number"
                      name="price"
                      min="0"
                      max="100000000"
                      step="1"
                      placeholder="Price (₦)"
                      aria-label="New variant price"
                      required
                    >

                    <button type="submit">Add variant</button>
                  </form>
                </div>
              </article>
            `;
          }).join('')}
        </div>
      </section>
    `;
  }).join('');
}

/* ---------- Load products from Supabase ---------- */

async function loadProducts() {
  if (loadingProducts) return;

  loadingProducts = true;
  $('#category-list').innerHTML = '<p>Loading categories...</p>';
  $('#product-list').innerHTML = '<p>Loading products...</p>';

  try {
    const result = await adminRequest({
      action: 'list-products'
    });

    currentCategories = result.categories || [];
    currentProducts = result.products || [];
    currentVariants = result.variants || [];

    renderCategories();
    renderProducts();
    productsLoaded = true;

  } catch (error) {
    $('#category-list').innerHTML = '<p>Could not load categories.</p>';
    $('#product-list').innerHTML = '<p>Could not load products.</p>';

    showProductMessage(error.message, true);

  } finally {
    loadingProducts = false;
  }
}

/* ---------- Edit and cancel product editing ---------- */

function resetProductForm() {
  $('#product-form').reset();
  $('#product-edit-id').value = '';

  $('#initial-variant-fields').hidden = false;
  $('#product-cancel-edit').hidden = true;
  $('#product-submit').textContent = 'Add product';

  currentProductImagePath = null;
  selectedProductImage = null;
  removeCurrentProductImage = false;

  productImageInput.value = '';
  clearProductImagePreview();
}

function editProduct(productId) {
  const product = currentProducts.find(item => item.id === productId);

  if (!product) {
    showProductMessage('Could not find this product. Refresh and try again.', true);
    return;
  }

  $('#product-edit-id').value = product.id;
  $('#product-category').value = product.category_id;
  $('#product-name').value = product.name || '';
  $('#product-slug').value = product.slug || '';
  $('#product-emoji').value = product.emoji || '';
  $('#product-pick').value = product.pick || '';
  $('#product-description').value = product.description || '';

  $('#initial-variant-fields').hidden = true;
  $('#product-cancel-edit').hidden = false;
  $('#product-submit').textContent = 'Save changes';

  currentProductImagePath = product.image_path || null;
  selectedProductImage = null;
  removeCurrentProductImage = false;

  productImageInput.value = '';
  clearProductImagePreview();

  if (currentProductImagePath) {
    productImagePreview.src = getProductImageUrl(currentProductImagePath);
    productImagePreviewWrap.hidden = false;
  }

  clearProductMessage();

  $('#product-form').scrollIntoView({
    behavior: 'smooth',
    block: 'start'
  });
}

$('#product-cancel-edit').addEventListener('click', () => {
  resetProductForm();
  clearProductMessage();
});

/* ---------- Product action buttons ---------- */

document.addEventListener('click', async event => {
  const button = event.target.closest('button[data-product-action]');

  if (!button) return;

  const { productAction, id } = button.dataset;

 if (productAction === 'edit-product') {
  editProduct(id);
}

if (productAction === 'delete-category') {
  const category = currentCategories.find(item => item.id === id);

  if (!category) return;

  const confirmed = confirm(
    `Delete the category "${category.name}"?`
  );

  if (!confirmed) return;

  button.disabled = true;

  adminRequest({
    action: 'delete-category',
    categoryId: id
  })
    .then(async () => {
      if ($('#product-edit-id').value) {
        resetProductForm();
      }

      showProductMessage('Category deleted successfully.');
      await loadProducts();
    })
    .catch(error => {
      showProductMessage(error.message, true);
    })
    .finally(() => {
      button.disabled = false;
    });
  }

if (productAction === 'toggle-stock') {
  const product = currentProducts.find(item => item.id === id);

  if (!product) return;

  button.disabled = true;

  try {
    await adminRequest({
      action: 'update-product-stock',
      productId: id,
      isAvailable: !product.is_available
    });

    showProductMessage(
      product.is_available
        ? 'Product marked out of stock.'
        : 'Product marked in stock.'
    );

    await loadProducts();

  } catch (error) {
    showProductMessage(error.message, true);

  } finally {
    button.disabled = false;
  }
}

if (productAction === 'delete-product') {
  const product = currentProducts.find(item => item.id === id);

  if (!product) return;

  const confirmed = confirm(
    `Delete "${product.name}" and all its variants? This cannot be undone.`
  );

  if (!confirmed) return;

  button.disabled = true;

  try {
    await adminRequest({
      action: 'delete-product',
      productId: id
    });

    if ($('#product-edit-id').value === id) {
      resetProductForm();
    }

    showProductMessage('Product deleted successfully.');
    await loadProducts();

  } catch (error) {
    showProductMessage(error.message, true);

  } finally {
    button.disabled = false;
  }
}
});

/* ---------- Variant management ---------- */

// Edit an existing variant.
document.addEventListener('submit', async event => {
  const form = event.target.closest('.variant-item');

  if (!form) return;

  event.preventDefault();

  const variantId = form.dataset.variantId;
  const name = form.elements.name.value.trim();
  const priceValue = form.elements.price.value;
  const price = Number(priceValue);

  if (!name || priceValue === '' ||
      !Number.isSafeInteger(price) ||
      price < 0 || price > 100000000) {
    showProductMessage('Enter a valid variant name and price.', true);
    return;
  }

  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  button.textContent = 'Saving...';

  try {
    await adminRequest({
      action: 'update-variant',
      variantId,
      variant: { name, price }
    });

    showProductMessage('Variant updated successfully.');
    await loadProducts();

  } catch (error) {
    showProductMessage(error.message, true);

  } finally {
    button.disabled = false;
    button.textContent = 'Save';
  }
});

// Add a new variant.
document.addEventListener('submit', async event => {
  const form = event.target.closest('.variant-add-form');

  if (!form) return;

  event.preventDefault();

  const productId = form.dataset.productId;
  const name = form.elements.name.value.trim();
  const priceValue = form.elements.price.value;
  const price = Number(priceValue);

  if (!name || priceValue === '' ||
      !Number.isSafeInteger(price) ||
      price < 0 || price > 100000000) {
    showProductMessage('Enter a valid variant name and price.', true);
    return;
  }

  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  button.textContent = 'Adding...';

  try {
    await adminRequest({
      action: 'create-variant',
      productId,
      variant: { name, price }
    });

    showProductMessage('Variant added successfully.');
    await loadProducts();

  } catch (error) {
    showProductMessage(error.message, true);

  } finally {
    button.disabled = false;
    button.textContent = 'Add variant';
  }
});

// Remove an individual variant.
document.addEventListener('click', async event => {
  const button = event.target.closest(
    'button[data-product-action="delete-variant"]'
  );

  if (!button) return;

  const variantId = button.dataset.id;
  const variant = currentVariants.find(item => item.id === variantId);

  if (!variant) return;

  if (!confirm(`Remove the variant "${variant.name}"?`)) return;

  button.disabled = true;

  try {
    await adminRequest({
      action: 'delete-variant',
      variantId
    });

    showProductMessage('Variant removed successfully.');
    await loadProducts();

  } catch (error) {
    showProductMessage(error.message, true);

  } finally {
    button.disabled = false;
  }
});

/* ---------- Category management ---------- */

$('#category-form').addEventListener('submit', async event => {
  event.preventDefault();

  const name = $('#category-name').value.trim();

  if (!name) return;

  const button = $('#category-submit');
  button.disabled = true;
  button.textContent = 'Adding...';

  try {
    await adminRequest({
      action: 'create-category',
      categoryName: name
    });

    $('#category-form').reset();

    showProductMessage('Category added successfully.');
    await loadProducts();

  } catch (error) {
    showProductMessage(error.message, true);

  } finally {
    button.disabled = false;
    button.textContent = 'Add category';
  }
});

document.addEventListener('submit', async event => {
  const form = event.target.closest('.category-rename-form');

  if (!form) return;

  event.preventDefault();

  const categoryId = form.dataset.categoryId;
  const name = form.elements.name.value.trim();
  const button = form.querySelector('button[type="submit"]');

  if (!name) return;

  button.disabled = true;
  button.textContent = 'Saving...';

  try {
    await adminRequest({
      action: 'update-category',
      categoryId,
      categoryName: name
    });

    showProductMessage('Category renamed successfully.');
    await loadProducts();

  } catch (error) {
    showProductMessage(error.message, true);

  } finally {
    button.disabled = false;
    button.textContent = 'Save';
  }
});

/* ---------- Create and edit products ---------- */

$('#product-form').addEventListener('submit', async event => {
  event.preventDefault();

  const editId = $('#product-edit-id').value;

  const product = {
    category_id: $('#product-category').value,
    name: $('#product-name').value.trim(),
    slug: $('#product-slug').value.trim().toLowerCase(),
    emoji: $('#product-emoji').value.trim(),
    description: $('#product-description').value.trim(),
    pick: $('#product-pick').value.trim()
  };

  let firstVariantName = '';
  let price = null;

  if (!editId) {
    firstVariantName = $('#product-first-variant').value.trim();
    const firstVariantPrice = $('#product-first-price').value;

    if (!firstVariantName || firstVariantPrice === '') {
      showProductMessage('Enter the first variant name and price.', true);
      return;
    }

    price = Number(firstVariantPrice);

    if (!Number.isSafeInteger(price) || price < 0 || price > 100000000) {
      showProductMessage('Enter a valid first variant price.', true);
      return;
    }
  }

  const submitButton = $('#product-submit');
  submitButton.disabled = true;
  submitButton.textContent = 'Saving...';

  let createdProduct = null;

  try {
    if (editId) {
      await adminRequest({
        action: 'update-product',
        productId: editId,
        product
      });

      await saveProductImage(editId);

      showProductMessage('Product updated successfully.');

    } else {
      const result = await adminRequest({
        action: 'create-product',
        product
      });

      createdProduct = result.product;

      try {
        await adminRequest({
          action: 'create-variant',
          productId: createdProduct.id,
          variant: {
            name: firstVariantName,
            price
          }
        });
      } catch (error) {
        await adminRequest({
          action: 'delete-product',
          productId: createdProduct.id
        });

        createdProduct = null;
        throw error;
      }

      currentProductImagePath = null;

      if (selectedProductImage) {
        await saveProductImage(createdProduct.id);
      }

      showProductMessage('Product created successfully.');
    }

    $('#product-form').reset();
    $('#product-edit-id').value = '';
    $('#initial-variant-fields').hidden = false;
    $('#product-cancel-edit').hidden = true;

    currentProductImagePath = null;
    selectedProductImage = null;
    removeCurrentProductImage = false;
    productImageInput.value = '';
    clearProductImagePreview();

    submitButton.textContent = 'Add product';

    await loadProducts();

  } catch (error) {
    showProductMessage(error.message, true);

    if (createdProduct) {
      await loadProducts();
    }

  } finally {
    submitButton.disabled = false;
    submitButton.textContent = $('#product-edit-id').value
      ? 'Save changes'
      : 'Add product';
  }
});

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

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(orderDate);

  const year = parts.find(part => part.type === 'year').value;
  const month = parts.find(part => part.type === 'month').value;
  const day = parts.find(part => part.type === 'day').value;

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
    const nextStatuses = {
      pending: ['processing', 'cancelled'],
      processing: ['dispatched', 'cancelled'],
      dispatched: ['delivered', 'cancelled'],
      delivered: [],
      cancelled: []
    };

    const availableStatuses = nextStatuses[order.order_status] || [];

    actions = `
      <div class="admin-order-actions">
        <select
          data-order-status="${escapeHTML(order.id)}"
          aria-label="Update order status"
        >
          <option value="" selected disabled>
            Select next status
          </option>

          ${availableStatuses.map(status => `
            <option value="${status}">
              ${status.charAt(0).toUpperCase() + status.slice(1)}
            </option>
          `).join('')}
        </select>

        <button
          type="button"
          data-action="update-order"
          data-id="${escapeHTML(order.id)}"
          ${availableStatuses.length === 0 ? 'disabled' : ''}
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

        ${order.payment_status === 'confirmed' ? `
          <p>
            <strong>Customer confirmation email:</strong>
            ${order.payment_confirmation_email_status === 'sent'
              ? 'Sent'
              : order.payment_confirmation_email_status === 'failed'
                ? 'Failed'
                : order.payment_confirmation_email_status === 'sending'
                  ? 'Email status pending — do not retry yet.'
                  : 'Not sent'}
          </p>

          ${order.payment_confirmation_email_sent_at
            ? `<p><strong>Email sent:</strong> ${escapeHTML(formatDate(order.payment_confirmation_email_sent_at))}</p>`
            : ''}
          <p>
            <strong>Email delivery:</strong>
            ${order.payment_confirmation_email_delivery_status === 'delivered'
              ? 'Delivered'
              : order.payment_confirmation_email_delivery_status === 'temporary_failure'
                ? 'Delivery delayed — temporary failure'
                : order.payment_confirmation_email_delivery_status === 'permanent_failure'
                  ? 'Delivery failed — permanent failure'
                  : order.payment_confirmation_email_status === 'sent'
                    ? 'Awaiting delivery confirmation'
                    : 'Not available yet'}
          </p>

          ${order.payment_confirmation_email_last_event_at
            ? `<p><strong>Last delivery update:</strong> ${escapeHTML(formatDate(order.payment_confirmation_email_last_event_at))}</p>`
            : ''}

          ${order.payment_confirmation_email_error
            ? `<p><strong>Email error:</strong> ${escapeHTML(order.payment_confirmation_email_error)}</p>`
            : ''}
          ${order.payment_confirmation_email_status === 'failed' ? `
            <button
              type="button"
              data-action="retry-payment-email"
              data-id="${escapeHTML(order.id)}"
            >
              Retry email
            </button>
          ` : ''}
        ` : ''}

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
    history: $('#history-view'),
    products: $('#products-view')
  };

  if (!views[view]) return;

  Object.entries(views).forEach(([name, element]) => {
    if (element) {
      element.hidden = name !== view;
    }
  });

  const isProductsView = view === 'products';

  // Show or hide order-specific dashboard sections.
  [
    $('.admin-instructions'),
    $('.admin-stats'),
    $('.admin-global-filters'),
    $('#admin-message')
  ].forEach(element => {
    if (element) element.hidden = isProductsView;
  });

  // Update the main dashboard heading.
  const headingDescription = $('.admin-heading > div > p:last-child');

  if (headingDescription) {
    headingDescription.textContent = isProductsView
      ? 'Manage your products, categories, variants and stock.'
      : 'Manage customer orders and payment confirmations.';
  }

  // The refresh button applies only to orders.
  const refreshButton = $('#refresh-orders');

  if (refreshButton) {
    refreshButton.hidden = isProductsView;
  }

  // Update active navigation tab.
  document.querySelectorAll('.admin-tab').forEach(tab => {
    const active = tab.dataset.view === view;

    tab.classList.toggle('active', active);
    tab.setAttribute('aria-pressed', String(active));
  });

  // Load the catalogue when Product Management is opened.
  if (isProductsView && !productsLoaded) {
    loadProducts();
  }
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
    if (!silent) clearMessage();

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
    const result = await adminRequest({
      action: 'update-payment',
      orderId,
      paymentStatus: status,
      rejectionNote
    });

    openPanel = null;
    await loadOrders();

    if (status === 'confirmed') {
      if (result.emailNotification === 'sent') {
        showMessage(
          'Payment confirmed. Customer confirmation email sent.',
          false
        );
      } else if (result.emailNotification === 'already_sent') {
        showMessage(
          'Payment confirmed. The customer confirmation email had already been sent.',
          false
        );
      } else if (result.emailNotification === 'failed') {
        showMessage(
          'Payment confirmed, but the customer confirmation email failed. Check the email service.',
          true
        );
      } else {
        showMessage(
          'Payment confirmed. Customer email status is pending; check before attempting any resend.',
          true
        );
      }
    }

  } catch (error) {
    showMessage(error.message, true);
  }
}


async function retryPaymentEmail(orderId) {
  try {
    const result = await adminRequest({
      action: 'retry-payment-email',
      orderId
    });

    await loadOrders();

    if (result.emailNotification === 'sent') {
      showMessage('Customer confirmation email sent successfully.', false);
    } else if (result.emailNotification === 'failed') {
      showMessage(
        `Email retry failed: ${result.error || 'Check the email service.'}`,
        true
      );
    } else {
      showMessage(
        'Email status is uncertain. Do not retry again until you have checked Mailgun.',
        true
      );
    }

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

  if (!select.value) {
    showMessage('Please select the next order status.', true);
    return;
  }

  try {
    await adminRequest({
      action: 'update-order',
      orderId,
      orderStatus: select.value
    });

    await loadOrders();

  } catch (error) {
    showMessage(error.message, true);
    await loadOrders({ silent: true });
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
    return;
  }

  if (action === 'retry-payment-email') {
    retryPaymentEmail(id);
    return;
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
