const DB_NAME = "wishnest-db";
const DB_VERSION = 1;
const DB_STORE = "app";
const DB_KEY = "state";
const STORAGE_KEY = "wishnest-state-v1";

const DEFAULT_CATEGORIES = [
  { id: "clothes", name: "Clothes", icon: "◌", color: "#f4d8cc" },
  { id: "makeup", name: "Makeup", icon: "✧", color: "#f0c6d6" },
  { id: "accessories", name: "Accessories", icon: "⌁", color: "#ddd0ef" },
  { id: "sports", name: "Sports", icon: "↗", color: "#d7e9df" },
  { id: "shoes", name: "Shoes", icon: "👟", color: "#d9e5f4" },
  { id: "random", name: "Random", icon: "✿", color: "#f4dfa8" }
];

const CATEGORY_EMOJIS = {
  clothes: "👗",
  makeup: "💄",
  accessories: "👜",
  sports: "👟",
  shoes: "👟",
  random: "✦"
};

const GIFT_COLORS = ["#e9d9f3", "#d8e9df", "#f4d5c8", "#f3dda3", "#d9e5f4"];

let appState = defaultState();
let activeView = window.location.hash.replace("#", "") || "wishlist";
let activeCategory = "all";
let searchQuery = "";
let sortMode = "recent";
let activeOrderFilter = "active";
let orderSortMode = "recent";
let editingItemId = null;
let editingGiftId = null;
let editingOrderId = null;
let imageDraft = "";
let toastTimer = null;
let saveTimer = null;
let installPrompt = null;
const dbPromise = openDatabase();

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));

function defaultState() {
  return {
    categories: DEFAULT_CATEGORIES.map((category) => ({ ...category })),
    items: [],
    giftCards: [],
    orders: []
  };
}

function normalizeState(raw) {
  const fallback = defaultState();
  if (!raw || typeof raw !== "object") return fallback;

  const categories = Array.isArray(raw.categories) && raw.categories.length
    ? raw.categories.map((category) => ({
        id: safeId(category.id || category.name),
        name: String(category.name || "Untitled").slice(0, 26),
        icon: String(category.icon || "✿").slice(0, 2),
        color: safeColor(category.color)
      }))
    : fallback.categories;

  if (!categories.some((category) => category.id === "shoes")) {
    categories.push({ id: "shoes", name: "Shoes", icon: "👟", color: "#d9e5f4" });
  }

  const items = Array.isArray(raw.items)
    ? raw.items.map((item) => ({
        id: String(item.id || createId("wish")),
        title: String(item.title || "Untitled wish"),
        brand: String(item.brand || ""),
        price: item.price === null || item.price === "" || item.price === undefined ? null : Number(item.price) || 0,
        size: String(item.size || ""),
        category: String(item.category || categories[0]?.id || "random"),
        productUrl: String(item.productUrl || item.url || ""),
        image: String(item.image || ""),
        notes: String(item.notes || ""),
        accent: safeColor(item.accent),
        owned: Boolean(item.owned || item.bought),
        createdAt: Number(item.createdAt || item.addedAt || Date.now())
      }))
    : [];

  const migratedItems = items.map((item) => isShoeWish(item) ? { ...item, category: "shoes" } : item);

  const giftCards = Array.isArray(raw.giftCards)
    ? raw.giftCards.map((gift) => ({
        id: String(gift.id || createId("gift")),
        brand: String(gift.brand || "Gift card"),
        balance: Number(gift.balance) || 0,
        original: gift.original === null || gift.original === "" || gift.original === undefined ? null : Number(gift.original) || 0,
        expiration: String(gift.expiration || ""),
        last4: String(gift.last4 || "").slice(0, 4),
        url: String(gift.url || ""),
        notes: String(gift.notes || ""),
        color: safeColor(gift.color),
        createdAt: Number(gift.createdAt || Date.now())
      }))
    : [];

  const orders = Array.isArray(raw.orders)
    ? raw.orders.map((order) => ({
        id: String(order.id || createId("order")),
        item: String(order.item || order.title || "Order"),
        store: String(order.store || ""),
        price: order.price === null || order.price === "" || order.price === undefined ? null : Number(order.price) || 0,
        status: ["ordered", "shipped", "out-for-delivery", "delivered"].includes(order.status) ? order.status : "ordered",
        expected: String(order.expected || order.expectedDate || ""),
        trackingUrl: String(order.trackingUrl || order.url || ""),
        orderNumber: String(order.orderNumber || ""),
        notes: String(order.notes || ""),
        createdAt: Number(order.createdAt || Date.now())
      }))
    : [];

  return { categories, items: migratedItems, giftCards, orders };
}

function safeId(value) {
  const cleaned = String(value || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return cleaned || createId("section");
}

function createId(prefix) {
  if (window.crypto?.randomUUID) return `${prefix}-${window.crypto.randomUUID()}`;
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function safeColor(value) {
  return /^#[0-9a-f]{6}$/i.test(String(value || "")) ? String(value) : "#e4d8f2";
}

function isShoeWish(item) {
  const text = `${item.title} ${item.brand} ${item.notes}`.toLowerCase();
  return /\b(shoe|shoes|sneaker|sneakers|heel|heels|boot|boots|sandal|sandals|loafer|loafers|flats?|clog|clogs|slides?|new balance|nike|adidas|converse|vans)\b/.test(text);
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  }[character]));
}

function formatMoney(value) {
  if (value === null || value === undefined || value === "" || Number.isNaN(Number(value))) return "—";
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2
  }).format(Number(value));
}

function formatDate(value) {
  if (!value) return "No expiration";
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return "No expiration";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(date);
}

function normalizeUrl(value) {
  let url = String(value || "").trim();
  if (!url) return "";
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  try {
    const parsed = new URL(url);
    return ["http:", "https:"].includes(parsed.protocol) ? parsed.href : "";
  } catch {
    return "";
  }
}

function safeImageSource(value) {
  const source = String(value || "").trim();
  if (/^data:image\//i.test(source)) return source;
  return normalizeUrl(source);
}

function categoryById(id) {
  return appState.categories.find((category) => category.id === id) || appState.categories[0] || DEFAULT_CATEGORIES[0];
}

function categoryName(id) {
  return categoryById(id).name;
}

async function openDatabase() {
  if (!("indexedDB" in window)) return null;
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(DB_STORE)) request.result.createObjectStore(DB_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readSavedState() {
  try {
    const database = await dbPromise;
    if (database) {
      const value = await new Promise((resolve, reject) => {
        const request = database.transaction(DB_STORE, "readonly").objectStore(DB_STORE).get(DB_KEY);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      if (value) return normalizeState(value);
    }
  } catch {
    // Fall through to localStorage for browsers with limited IndexedDB support.
  }

  try {
    const fallback = localStorage.getItem(STORAGE_KEY);
    return fallback ? normalizeState(JSON.parse(fallback)) : defaultState();
  } catch {
    return defaultState();
  }
}

function queueSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveState, 180);
  window.dispatchEvent(new CustomEvent("wishnest:state-changed"));
}

async function saveState() {
  const payload = {
    categories: appState.categories,
    items: appState.items,
    giftCards: appState.giftCards,
    orders: appState.orders
  };

  try {
    const database = await dbPromise;
    if (database) {
      await new Promise((resolve, reject) => {
        const request = database.transaction(DB_STORE, "readwrite").objectStore(DB_STORE).put(payload, DB_KEY);
        request.onsuccess = resolve;
        request.onerror = () => reject(request.error);
      });
      return;
    }
  } catch {
    // Continue to the localStorage backup.
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    showToast("Your browser could not save this change.");
  }
}

function switchView(view) {
  const allowedViews = ["wishlist", "giftcards", "orders", "insights"];
  activeView = allowedViews.includes(view) ? view : "wishlist";
  history.replaceState(null, "", `#${activeView}`);
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function render() {
  renderNavigation();
  renderViewVisibility();
  renderWishlist();
  renderGiftCards();
  renderOrders();
  renderInsights();
  renderStats();
}

function renderNavigation() {
  $("#navWishlistCount").textContent = appState.items.length;
  $("#navGiftCount").textContent = appState.giftCards.length;
  $("#navOrderCount").textContent = appState.orders.filter((order) => order.status !== "delivered").length;

  $$('[data-view-link]').forEach((element) => {
    const view = element.dataset.viewLink;
    if (element.classList.contains("nav-item") || element.classList.contains("bottom-nav-item")) {
      element.classList.toggle("is-active", view === activeView);
    }
  });
}

function renderViewVisibility() {
  $$('[data-view]').forEach((section) => {
    section.hidden = section.dataset.view !== activeView;
  });
}

function renderStats() {
  const totalValue = appState.items.reduce((sum, item) => sum + (Number(item.price) || 0), 0);
  const giftBalance = appState.giftCards.reduce((sum, card) => sum + (Number(card.balance) || 0), 0);
  const owned = appState.items.filter((item) => item.owned).length;

  $("#statItems").textContent = appState.items.length;
  $("#statItemsDetail").textContent = appState.items.length === 1 ? "one good idea saved" : "ready for their moment";
  $("#statWishlistValue").textContent = formatMoney(totalValue);
  $("#statWishlistDetail").textContent = `${appState.categories.filter((category) => appState.items.some((item) => item.category === category.id)).length} sections in use`;
  $("#statGiftBalance").textContent = formatMoney(giftBalance);
  $("#statGiftDetail").textContent = appState.giftCards.length === 1 ? "one card waiting" : `${appState.giftCards.length} cards waiting`;
  $("#statOwned").textContent = owned;
  $("#statOwnedDetail").textContent = appState.items.length ? `${Math.round((owned / appState.items.length) * 100)}% of your list` : "mark items when they arrive";
}

function renderWishlist() {
  const categoryChips = [{ id: "all", name: "All wishes", icon: "✦", color: "#e4d8f2" }, ...appState.categories];
  $("#categoryChips").innerHTML = categoryChips.map((category) => {
    const count = category.id === "all" ? appState.items.length : appState.items.filter((item) => item.category === category.id).length;
    return `<button class="category-chip ${activeCategory === category.id ? "is-active" : ""}" type="button" data-category="${escapeHtml(category.id)}" aria-pressed="${activeCategory === category.id}"><span class="category-chip-dot" style="background:${safeColor(category.color)}">${escapeHtml(category.icon)}</span><span>${escapeHtml(category.name)}</span><span class="category-chip-count">${count}</span></button>`;
  }).join("");

  const items = visibleItems();
  const categoryTitle = activeCategory === "all" ? "All wishes" : categoryName(activeCategory);
  $("#collectionTitle").firstChild.textContent = `${categoryTitle} `;
  $("#collectionCount").textContent = `${items.length} ${items.length === 1 ? "item" : "items"}`;
  $("#heroItemCount").textContent = `· ${appState.items.length}`;

  $("#itemGrid").innerHTML = items.map(itemCard).join("");
  $("#itemGrid").hidden = items.length === 0;
  $("#itemEmpty").hidden = items.length !== 0;
  $("#itemEmptyTitle").textContent = appState.items.length === 0 ? "Your nest is waiting." : "Nothing here yet.";
  $("#itemEmptyMessage").textContent = appState.items.length === 0
    ? "Add the first thing you have been eyeing and keep the good ideas close."
    : "Try another search or give this section a little something to hold.";
}

function visibleItems() {
  const query = searchQuery.toLowerCase().trim();
  const filtered = appState.items.filter((item) => {
    const matchesCategory = activeCategory === "all" || item.category === activeCategory;
    const matchesSearch = !query || [item.title, item.brand, item.notes, categoryName(item.category)].join(" ").toLowerCase().includes(query);
    return matchesCategory && matchesSearch;
  });

  return filtered.sort((a, b) => {
    if (sortMode === "price-low") return (Number(a.price) || 0) - (Number(b.price) || 0);
    if (sortMode === "price-high") return (Number(b.price) || 0) - (Number(a.price) || 0);
    if (sortMode === "name") return a.title.localeCompare(b.title);
    return Number(b.createdAt || 0) - Number(a.createdAt || 0);
  });
}

function itemCard(item) {
  const category = categoryById(item.category);
  const image = safeImageSource(item.image);
  const link = normalizeUrl(item.productUrl);
  const emoji = CATEGORY_EMOJIS[item.category] || category.icon || "✦";
  const notes = item.notes ? escapeHtml(item.notes).replace(/\n/g, "<br />") : "A lovely little something to keep close.";
  const media = image
    ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(item.title)}" loading="lazy" />`
    : `<span class="item-placeholder" aria-hidden="true">${escapeHtml(emoji)}</span>`;

  return `<article class="item-card ${item.owned ? "is-owned" : ""}" data-id="${escapeHtml(item.id)}"><div class="item-media" style="--item-accent:${safeColor(item.accent || category.color)}">${media}<span class="item-badge">${escapeHtml(category.name)}</span><div class="card-actions"><button class="card-action" type="button" data-action="edit-item" data-id="${escapeHtml(item.id)}" aria-label="Edit ${escapeHtml(item.title)}" title="Edit">✎</button><button class="card-action" type="button" data-action="delete-item" data-id="${escapeHtml(item.id)}" aria-label="Delete ${escapeHtml(item.title)}" title="Delete">×</button></div>${item.owned ? '<span class="owned-badge">✓ Bought</span>' : ""}</div><div class="item-body"><div class="item-meta-top"><span>${escapeHtml(item.brand || "Wishlist pick")}</span><span class="item-price">${formatMoney(item.price)}</span></div><h3 class="item-title">${escapeHtml(item.title)}</h3><div class="item-details">${item.size ? `<span>Size ${escapeHtml(item.size)}</span>` : ""}${item.brand ? `<span>${escapeHtml(item.brand)}</span>` : ""}</div><p class="item-notes">${notes}</p><div class="item-footer">${link ? `<a class="product-link" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">View product ↗</a>` : '<span class="product-link" style="color:var(--muted)">No link added</span>'}<button class="owned-button" type="button" data-action="toggle-owned" data-id="${escapeHtml(item.id)}">${item.owned ? "Undo bought" : "Mark bought"}</button></div></div></article>`;
}

function renderGiftCards() {
  const cards = [...appState.giftCards].sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
  $("#giftGrid").innerHTML = cards.map(giftCard).join("");
  $("#giftGrid").hidden = cards.length === 0;
  $("#giftEmpty").hidden = cards.length !== 0;

  const total = cards.reduce((sum, card) => sum + (Number(card.balance) || 0), 0);
  const expiringSoon = cards.filter((card) => {
    if (!card.expiration) return false;
    const days = daysUntil(card.expiration);
    return days >= 0 && days <= 45;
  }).length;

  $("#giftTotalBalance").textContent = formatMoney(total);
  $("#giftTotalCards").textContent = cards.length;
  $("#giftExpiringSoon").textContent = expiringSoon;
}

function orderStatusMeta(status) {
  const metadata = {
    ordered: { label: "Ordered", icon: "✦" },
    shipped: { label: "Shipped", icon: "↗" },
    "out-for-delivery": { label: "Out for delivery", icon: "⌁" },
    delivered: { label: "Delivered", icon: "✓" }
  };
  return metadata[status] || metadata.ordered;
}

function orderStatusIndex(status) {
  return ["ordered", "shipped", "out-for-delivery", "delivered"].indexOf(status);
}

function orderExpectedLabel(value) {
  if (!value) return "No date yet";
  const days = daysUntil(value);
  if (days < 0) return `Expected ${formatDate(value)}`;
  if (days === 0) return "Expected today";
  if (days === 1) return "Expected tomorrow";
  if (days <= 7) return `Expected in ${days} days`;
  return formatDate(value);
}

function visibleOrders() {
  let orders = [...appState.orders];
  if (activeOrderFilter === "active") orders = orders.filter((order) => order.status !== "delivered");
  if (activeOrderFilter === "delivered") orders = orders.filter((order) => order.status === "delivered");

  return orders.sort((a, b) => {
    if (orderSortMode === "arrival") {
      const aDate = a.expected ? new Date(`${a.expected}T12:00:00`).getTime() : Number.MAX_SAFE_INTEGER;
      const bDate = b.expected ? new Date(`${b.expected}T12:00:00`).getTime() : Number.MAX_SAFE_INTEGER;
      return aDate - bDate;
    }
    if (orderSortMode === "price-high") return (Number(b.price) || 0) - (Number(a.price) || 0);
    if (orderSortMode === "store") return a.store.localeCompare(b.store);
    return Number(b.createdAt || 0) - Number(a.createdAt || 0);
  });
}

function orderCard(order) {
  const meta = orderStatusMeta(order.status);
  const trackingLink = normalizeUrl(order.trackingUrl);
  const statuses = ["ordered", "shipped", "out-for-delivery", "delivered"];
  const currentIndex = orderStatusIndex(order.status);
  const timeline = statuses.map((status, index) => {
    const statusMeta = orderStatusMeta(status);
    const stateClass = index < currentIndex ? "is-done" : index === currentIndex ? "is-current" : "";
    return `<div class="order-step ${stateClass}"><span>${index < currentIndex ? "✓" : statusMeta.icon}</span><small>${escapeHtml(statusMeta.label)}</small></div>`;
  }).join("");
  const notes = order.notes ? escapeHtml(order.notes).replace(/\n/g, "<br />") : "No notes added.";
  const tracking = trackingLink
    ? `<a class="order-link" href="${escapeHtml(trackingLink)}" target="_blank" rel="noopener noreferrer">Track package ↗</a>`
    : '<span class="order-link is-muted">No tracking link</span>';
  const action = order.status === "delivered"
    ? `<button class="order-text-button" type="button" data-action="reopen-order" data-id="${escapeHtml(order.id)}">Move back to active</button>`
    : `<button class="order-text-button" type="button" data-action="advance-order" data-id="${escapeHtml(order.id)}">Advance status →</button>`;

  return `<article class="order-card ${order.status === "delivered" ? "is-delivered" : ""}"><div class="order-card-header"><div><span class="order-kicker">${escapeHtml(order.store || "Online order")}</span><h3>${escapeHtml(order.item)}</h3>${order.orderNumber ? `<small>Order ${escapeHtml(order.orderNumber)}</small>` : ""}</div><div class="order-card-actions"><button class="card-action" type="button" data-action="edit-order" data-id="${escapeHtml(order.id)}" aria-label="Edit ${escapeHtml(order.item)}" title="Edit">✎</button><button class="card-action" type="button" data-action="delete-order" data-id="${escapeHtml(order.id)}" aria-label="Delete ${escapeHtml(order.item)}" title="Delete">×</button></div></div><div class="order-status-line"><span class="status-pill status-${escapeHtml(order.status)}">${meta.icon} ${escapeHtml(meta.label)}</span><strong>${formatMoney(order.price)}</strong></div><div class="order-timeline">${timeline}</div><div class="order-detail-row"><div><span>Delivery</span><strong>${escapeHtml(orderExpectedLabel(order.expected))}</strong></div><div><span>Notes</span><strong>${notes}</strong></div></div><div class="order-card-footer">${tracking}${action}</div></article>`;
}

function renderOrders() {
  const activeOrders = appState.orders.filter((order) => order.status !== "delivered");
  const deliveredOrders = appState.orders.filter((order) => order.status === "delivered");
  const activeSpend = activeOrders.reduce((sum, order) => sum + (Number(order.price) || 0), 0);
  const arrivingSoon = activeOrders.filter((order) => order.expected && daysUntil(order.expected) >= 0 && daysUntil(order.expected) <= 7).length;

  $("#orderOpenCount").textContent = activeOrders.length;
  $("#orderSpend").textContent = formatMoney(activeSpend);
  $("#orderSoonCount").textContent = arrivingSoon;
  $("#activeOrderFilterCount").textContent = activeOrders.length;
  $("#allOrderFilterCount").textContent = appState.orders.length;
  $("#deliveredOrderFilterCount").textContent = deliveredOrders.length;

  $$('[data-order-filter]').forEach((button) => button.classList.toggle("is-active", button.dataset.orderFilter === activeOrderFilter));
  const orders = visibleOrders();
  $("#orderGrid").innerHTML = orders.map(orderCard).join("");
  $("#orderGrid").hidden = orders.length === 0;
  $("#orderEmpty").hidden = orders.length !== 0;

  if (activeOrderFilter === "delivered") {
    $("#orderEmptyTitle").textContent = "Nothing delivered yet.";
    $("#orderEmptyMessage").textContent = "Your finished deliveries will collect here when you mark an order as delivered.";
  } else if (appState.orders.length) {
    $("#orderEmptyTitle").textContent = "Everything has arrived.";
    $("#orderEmptyMessage").textContent = "Your active orders are all done. Add another order whenever the next good thing finds you.";
  } else {
    $("#orderEmptyTitle").textContent = "No orders on the way.";
    $("#orderEmptyMessage").textContent = "Add an order after checkout so you can keep the exciting part visible.";
  }
}

function giftCard(card) {
  const expiration = card.expiration ? expirationLabel(card.expiration) : "No expiration";
  const link = normalizeUrl(card.url);
  const original = card.original ? `of ${formatMoney(card.original)}` : "stored value";
  return `<article class="gift-card" style="--gift-accent:${safeColor(card.color)}"><div class="gift-card-header"><div><span class="gift-card-label">GIFT CARD</span><h3>${escapeHtml(card.brand)}</h3></div><div class="gift-card-actions"><button class="gift-card-action" type="button" data-action="edit-gift" data-id="${escapeHtml(card.id)}" aria-label="Edit ${escapeHtml(card.brand)}" title="Edit">✎</button><button class="gift-card-action" type="button" data-action="delete-gift" data-id="${escapeHtml(card.id)}" aria-label="Delete ${escapeHtml(card.brand)}" title="Delete">×</button></div></div><div class="gift-balance"><small>Remaining balance · ${escapeHtml(original)}</small><strong>${formatMoney(card.balance)}</strong></div><div class="gift-card-bottom"><span>${escapeHtml(expiration)}</span><span>${card.last4 ? `•••• ${escapeHtml(card.last4)}` : ""}</span></div>${link ? `<a class="gift-card-link" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">Open card ↗</a>` : ""}</article>`;
}

function daysUntil(dateValue) {
  const target = new Date(`${dateValue}T23:59:59`);
  return Math.ceil((target.getTime() - Date.now()) / 86400000);
}

function expirationLabel(dateValue) {
  const days = daysUntil(dateValue);
  if (days < 0) return `Expired · ${formatDate(dateValue)}`;
  if (days === 0) return "Expires today";
  if (days <= 45) return `Expires in ${days}d`;
  return `Expires ${formatDate(dateValue)}`;
}

function renderInsights() {
  const totalValue = appState.items.reduce((sum, item) => sum + (Number(item.price) || 0), 0);
  const pricedItems = appState.items.filter((item) => Number(item.price) > 0);
  const average = pricedItems.length ? totalValue / pricedItems.length : 0;
  const categoryTotals = appState.categories.map((category) => ({
    ...category,
    count: appState.items.filter((item) => item.category === category.id).length
  }));
  const topCategory = [...categoryTotals].sort((a, b) => b.count - a.count)[0];
  const giftBalance = appState.giftCards.reduce((sum, card) => sum + (Number(card.balance) || 0), 0);

  $("#insightGrid").innerHTML = `
    <article class="insight-card"><span>Total wishlist value</span><strong>${formatMoney(totalValue)}</strong><small>${appState.items.length ? "based on the prices you added" : "Add prices to see the total"}</small></article>
    <article class="insight-card"><span>Most wanted section</span><strong>${escapeHtml(topCategory?.count ? topCategory.name : "—")}</strong><small>${topCategory?.count ? `${topCategory.count} ${topCategory.count === 1 ? "item" : "items"} here` : "Your favorite category will show up"}</small></article>
    <article class="insight-card"><span>Average item price</span><strong>${pricedItems.length ? formatMoney(average) : "—"}</strong><small>${pricedItems.length ? `${pricedItems.length} priced ${pricedItems.length === 1 ? "item" : "items"}` : "Add prices to see an average"}</small></article>
    <article class="insight-card"><span>Gift money waiting</span><strong>${formatMoney(giftBalance)}</strong><small>${appState.giftCards.length ? `${appState.giftCards.length} saved ${appState.giftCards.length === 1 ? "card" : "cards"}` : "Add gift cards as you get them"}</small></article>
  `;

  const maxCount = Math.max(1, ...categoryTotals.map((category) => category.count));
  $("#breakdownTotal").textContent = `${appState.items.length} ${appState.items.length === 1 ? "item" : "items"}`;
  $("#categoryBreakdown").innerHTML = categoryTotals.map((category) => `<div class="breakdown-row"><div class="breakdown-name"><span class="breakdown-dot" style="background:${safeColor(category.color)}"></span>${escapeHtml(category.name)}</div><div class="breakdown-track"><div class="breakdown-fill" style="width:${Math.round((category.count / maxCount) * 100)}%;--bar-color:${safeColor(category.color)}"></div></div><span class="breakdown-count">${category.count}</span></div>`).join("");

  const recent = [...appState.items].sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0)).slice(0, 5);
  $("#recentList").innerHTML = recent.length ? recent.map((item) => {
    const category = categoryById(item.category);
    return `<div class="recent-item"><span class="recent-swatch" style="background:${safeColor(category.color)}">${escapeHtml(CATEGORY_EMOJIS[item.category] || category.icon || "✦")}</span><div><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.brand || category.name)}</small></div><span class="recent-price">${formatMoney(item.price)}</span></div>`;
  }).join("") : '<div class="empty-state" style="margin-top:16px;padding:30px 15px"><p style="margin:0">Your recent additions will appear here.</p></div>';
}

function openModal(id) {
  $(`#${id}`).hidden = false;
  document.body.style.overflow = "hidden";
}

function closeModal(id) {
  $(`#${id}`).hidden = true;
  if ($$(".modal-backdrop:not([hidden])").length === 0) document.body.style.overflow = "";
}

function resetImagePreview() {
  $("#imagePreview").innerHTML = "<span>✦</span><small>item image</small>";
}

function setImagePreview(source) {
  const safeSource = safeImageSource(source);
  if (!safeSource) {
    resetImagePreview();
    return;
  }
  $("#imagePreview").innerHTML = `<img src="${escapeHtml(safeSource)}" alt="Preview" />`;
  $("#imagePreview img").addEventListener("error", resetImagePreview, { once: true });
}

function fillCategorySelect(selectedId) {
  $("#itemCategory").innerHTML = appState.categories.map((category) => `<option value="${escapeHtml(category.id)}" ${category.id === selectedId ? "selected" : ""}>${escapeHtml(category.name)}</option>`).join("");
}

function openItemModal(id = null) {
  editingItemId = id;
  imageDraft = "";
  const item = id ? appState.items.find((entry) => entry.id === id) : null;
  $("#itemForm").reset();
  fillCategorySelect(item?.category || (activeCategory !== "all" ? activeCategory : appState.categories[0]?.id));
  $("#itemModalTitle").textContent = item ? "Edit this wish" : "Add a wish";
  $('#itemForm button[type="submit"]').textContent = item ? "Save changes ✦" : "Save this wish ✦";
  $("#itemTitle").value = item?.title || "";
  $("#itemBrand").value = item?.brand || "";
  $("#itemPrice").value = item?.price ?? "";
  $("#itemSize").value = item?.size || "";
  $("#itemProductUrl").value = item?.productUrl || "";
  $("#itemNotes").value = item?.notes || "";
  const existingImage = item?.image || "";
  if (/^data:image\//i.test(existingImage)) imageDraft = existingImage;
  $("#itemImageUrl").value = /^data:image\//i.test(existingImage) ? "" : existingImage;
  setImagePreview(existingImage);
  openModal("itemModal");
  window.setTimeout(() => $("#itemTitle").focus(), 60);
}

function openCategoryModal() {
  $("#categoryForm").reset();
  $("#categoryIcon").value = "✿";
  $("#categoryColor").value = "#e4d8f2";
  openModal("categoryModal");
  window.setTimeout(() => $("#categoryName").focus(), 60);
}

function openGiftModal(id = null) {
  editingGiftId = id;
  const gift = id ? appState.giftCards.find((entry) => entry.id === id) : null;
  $("#giftForm").reset();
  $("#giftModalTitle").textContent = gift ? "Edit gift card" : "Add a gift card";
  $('#giftForm button[type="submit"]').textContent = gift ? "Save changes" : "Save gift card";
  $("#giftBrand").value = gift?.brand || "";
  $("#giftBalance").value = gift?.balance ?? "";
  $("#giftOriginal").value = gift?.original ?? "";
  $("#giftExpiration").value = gift?.expiration || "";
  $("#giftLast4").value = gift?.last4 || "";
  $("#giftUrl").value = gift?.url || "";
  $("#giftNotes").value = gift?.notes || "";
  openModal("giftModal");
  window.setTimeout(() => $("#giftBrand").focus(), 60);
}

function openOrderModal(id = null) {
  editingOrderId = id;
  const order = id ? appState.orders.find((entry) => entry.id === id) : null;
  $("#orderForm").reset();
  $("#orderModalTitle").textContent = order ? "Edit order" : "Add an order";
  $('#orderForm button[type="submit"]').textContent = order ? "Save changes" : "Save order";
  $("#orderItem").value = order?.item || "";
  $("#orderStore").value = order?.store || "";
  $("#orderPrice").value = order?.price ?? "";
  $("#orderStatus").value = order?.status || "ordered";
  $("#orderExpected").value = order?.expected || "";
  $("#orderTrackingUrl").value = order?.trackingUrl || "";
  $("#orderNumber").value = order?.orderNumber || "";
  $("#orderNotes").value = order?.notes || "";
  openModal("orderModal");
  window.setTimeout(() => $("#orderItem").focus(), 60);
}

function showToast(message) {
  clearTimeout(toastTimer);
  $("#toast").textContent = message;
  $("#toast").classList.add("show");
  toastTimer = window.setTimeout(() => $("#toast").classList.remove("show"), 2600);
}

function readAndCompressImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => resolve(reader.result);
      image.onload = () => {
        const max = 1400;
        const ratio = Math.min(1, max / Math.max(image.width, image.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * ratio));
        canvas.height = Math.max(1, Math.round(image.height * ratio));
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.84));
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function handleItemSubmit(event) {
  event.preventDefault();
  const title = $("#itemTitle").value.trim();
  const productUrlRaw = $("#itemProductUrl").value.trim();
  const productUrl = normalizeUrl(productUrlRaw);
  if (!title) {
    $("#itemTitle").reportValidity();
    return;
  }
  if (productUrlRaw && !productUrl) {
    $("#itemProductUrl").setCustomValidity("Please enter a valid product link.");
    $("#itemProductUrl").reportValidity();
    return;
  }
  $("#itemProductUrl").setCustomValidity("");

  const existing = editingItemId ? appState.items.find((item) => item.id === editingItemId) : null;
  const category = $("#itemCategory").value || appState.categories[0]?.id;
  const imageUrl = $("#itemImageUrl").value.trim();
  const image = imageDraft || safeImageSource(imageUrl);
  const price = $("#itemPrice").value.trim();
  const nextItem = {
    id: editingItemId || createId("wish"),
    title,
    brand: $("#itemBrand").value.trim(),
    price: price === "" ? null : Number(price) || 0,
    size: $("#itemSize").value.trim(),
    category,
    productUrl,
    image,
    notes: $("#itemNotes").value.trim(),
    accent: categoryById(category).color,
    owned: existing?.owned || false,
    createdAt: existing?.createdAt || Date.now()
  };

  if (editingItemId) appState.items = appState.items.map((item) => item.id === editingItemId ? nextItem : item);
  else appState.items.unshift(nextItem);
  queueSave();
  closeModal("itemModal");
  render();
  showToast(editingItemId ? "Wish updated ✦" : "Saved to your wishlist ✦");
}

function handleCategorySubmit(event) {
  event.preventDefault();
  const name = $("#categoryName").value.trim();
  if (!name) return;
  if (appState.categories.some((category) => category.name.toLowerCase() === name.toLowerCase())) {
    showToast("That section already exists.");
    return;
  }

  let id = safeId(name);
  while (appState.categories.some((category) => category.id === id)) id = `${id}-${Math.floor(Math.random() * 90 + 10)}`;
  appState.categories.push({ id, name, icon: $("#categoryIcon").value.trim() || "✿", color: safeColor($("#categoryColor").value) });
  activeCategory = id;
  queueSave();
  closeModal("categoryModal");
  render();
  showToast(`${name} section added.`);
}

function handleGiftSubmit(event) {
  event.preventDefault();
  const brand = $("#giftBrand").value.trim();
  if (!brand) return;
  const rawUrl = $("#giftUrl").value.trim();
  const url = normalizeUrl(rawUrl);
  if (rawUrl && !url) {
    $("#giftUrl").setCustomValidity("Please enter a valid link.");
    $("#giftUrl").reportValidity();
    return;
  }
  $("#giftUrl").setCustomValidity("");
  const existing = editingGiftId ? appState.giftCards.find((gift) => gift.id === editingGiftId) : null;
  const balance = Number($("#giftBalance").value) || 0;
  const originalRaw = $("#giftOriginal").value.trim();
  const nextGift = {
    id: editingGiftId || createId("gift"),
    brand,
    balance,
    original: originalRaw === "" ? null : Number(originalRaw) || 0,
    expiration: $("#giftExpiration").value,
    last4: $("#giftLast4").value.replace(/\D/g, "").slice(0, 4),
    url,
    notes: $("#giftNotes").value.trim(),
    color: existing?.color || GIFT_COLORS[appState.giftCards.length % GIFT_COLORS.length],
    createdAt: existing?.createdAt || Date.now()
  };
  if (editingGiftId) appState.giftCards = appState.giftCards.map((gift) => gift.id === editingGiftId ? nextGift : gift);
  else appState.giftCards.unshift(nextGift);
  queueSave();
  closeModal("giftModal");
  render();
  showToast(editingGiftId ? "Gift card updated." : "Gift card saved.");
}

function handleOrderSubmit(event) {
  event.preventDefault();
  const item = $("#orderItem").value.trim();
  const store = $("#orderStore").value.trim();
  const rawUrl = $("#orderTrackingUrl").value.trim();
  const trackingUrl = normalizeUrl(rawUrl);
  if (!item || !store) {
    if (!item) $("#orderItem").reportValidity();
    else $("#orderStore").reportValidity();
    return;
  }
  if (rawUrl && !trackingUrl) {
    $("#orderTrackingUrl").setCustomValidity("Please enter a valid tracking link.");
    $("#orderTrackingUrl").reportValidity();
    return;
  }
  $("#orderTrackingUrl").setCustomValidity("");

  const existing = editingOrderId ? appState.orders.find((order) => order.id === editingOrderId) : null;
  const price = $("#orderPrice").value.trim();
  const nextOrder = {
    id: editingOrderId || createId("order"),
    item,
    store,
    price: price === "" ? null : Number(price) || 0,
    status: $("#orderStatus").value,
    expected: $("#orderExpected").value,
    trackingUrl,
    orderNumber: $("#orderNumber").value.trim(),
    notes: $("#orderNotes").value.trim(),
    createdAt: existing?.createdAt || Date.now()
  };

  if (editingOrderId) appState.orders = appState.orders.map((order) => order.id === editingOrderId ? nextOrder : order);
  else appState.orders.unshift(nextOrder);
  queueSave();
  closeModal("orderModal");
  render();
  showToast(editingOrderId ? "Order updated." : "Order saved.");
}

function deleteItem(id) {
  const item = appState.items.find((entry) => entry.id === id);
  if (!item || !window.confirm(`Remove “${item.title}” from your wishlist?`)) return;
  appState.items = appState.items.filter((entry) => entry.id !== id);
  queueSave();
  render();
  showToast("Wish removed from your nest.");
}

function deleteGift(id) {
  const gift = appState.giftCards.find((entry) => entry.id === id);
  if (!gift || !window.confirm(`Remove the ${gift.brand} gift card?`)) return;
  appState.giftCards = appState.giftCards.filter((entry) => entry.id !== id);
  queueSave();
  render();
  showToast("Gift card removed.");
}

function deleteOrder(id) {
  const order = appState.orders.find((entry) => entry.id === id);
  if (!order || !window.confirm(`Remove the ${order.item} order?`)) return;
  appState.orders = appState.orders.filter((entry) => entry.id !== id);
  queueSave();
  render();
  showToast("Order removed.");
}

function advanceOrder(id) {
  const order = appState.orders.find((entry) => entry.id === id);
  if (!order) return;
  const statuses = ["ordered", "shipped", "out-for-delivery", "delivered"];
  const nextIndex = Math.min(statuses.length - 1, orderStatusIndex(order.status) + 1);
  order.status = statuses[nextIndex];
  queueSave();
  render();
  showToast(order.status === "delivered" ? "Marked as delivered." : `Order marked ${orderStatusMeta(order.status).label.toLowerCase()}.`);
}

function reopenOrder(id) {
  const order = appState.orders.find((entry) => entry.id === id);
  if (!order) return;
  order.status = "out-for-delivery";
  queueSave();
  render();
  showToast("Order moved back to active.");
}

function bindEvents() {
  $$('[data-view-link]').forEach((element) => element.addEventListener("click", (event) => {
    event.preventDefault();
    switchView(element.dataset.viewLink);
  }));

  $$('[data-context-add]').forEach((element) => element.addEventListener("click", () => {
    if (activeView === "giftcards") openGiftModal();
    else if (activeView === "orders") openOrderModal();
    else openItemModal();
  }));

  $("#addWishButton").addEventListener("click", () => openItemModal());
  $("#mobileAddButton").addEventListener("click", () => activeView === "giftcards" ? openGiftModal() : activeView === "orders" ? openOrderModal() : openItemModal());
  $("#addCategoryButton").addEventListener("click", openCategoryModal);
  $("#addGiftCardButton").addEventListener("click", () => openGiftModal());
  $("#giftEmptyAction").addEventListener("click", () => openGiftModal());
  $("#addOrderButton").addEventListener("click", () => openOrderModal());
  $("#orderEmptyAction").addEventListener("click", () => openOrderModal());

  $("#categoryChips").addEventListener("click", (event) => {
    const chip = event.target.closest("[data-category]");
    if (!chip) return;
    activeCategory = chip.dataset.category;
    render();
  });

  $("#searchInput").addEventListener("input", (event) => {
    searchQuery = event.target.value;
    renderWishlist();
  });

  $("#sortSelect").addEventListener("change", (event) => {
    sortMode = event.target.value;
    renderWishlist();
  });

  $("#layoutButton").addEventListener("click", (event) => {
    document.body.classList.toggle("list-mode");
    const isList = document.body.classList.contains("list-mode");
    event.currentTarget.textContent = isList ? "▤" : "▦";
    event.currentTarget.setAttribute("aria-label", isList ? "Switch to grid view" : "Switch to list view");
    event.currentTarget.title = isList ? "Switch to grid view" : "Switch to list view";
  });

  $("#itemGrid").addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const id = button.dataset.id;
    const item = appState.items.find((entry) => entry.id === id);
    if (!item) return;
    if (button.dataset.action === "edit-item") openItemModal(id);
    if (button.dataset.action === "delete-item") deleteItem(id);
    if (button.dataset.action === "toggle-owned") {
      if (!item.owned) {
        const alreadyOrdered = appState.orders.some((order) => order.item === item.title && order.store === (item.brand || "Online order") && order.status !== "delivered");
        if (!alreadyOrdered) {
          appState.orders.unshift({
            id: createId("order"),
            item: item.title,
            store: item.brand || "Online order",
            price: item.price,
            status: "ordered",
            expected: "",
            trackingUrl: item.productUrl,
            orderNumber: "",
            notes: "Added from your wishlist.",
            createdAt: Date.now()
          });
        }
        item.owned = true;
        activeView = "orders";
        history.replaceState(null, "", "#orders");
        queueSave();
        render();
        showToast("Moved to Orders on the way.");
      } else {
        item.owned = false;
        queueSave();
        render();
        showToast("Moved back to your wishlist.");
      }
    }
  });

  $("#giftGrid").addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    if (button.dataset.action === "edit-gift") openGiftModal(button.dataset.id);
    if (button.dataset.action === "delete-gift") deleteGift(button.dataset.id);
  });

  $("#orderFilters").addEventListener("click", (event) => {
    const button = event.target.closest("[data-order-filter]");
    if (!button) return;
    activeOrderFilter = button.dataset.orderFilter;
    renderOrders();
  });

  $("#orderSort").addEventListener("change", (event) => {
    orderSortMode = event.target.value;
    renderOrders();
  });

  $("#orderGrid").addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    if (button.dataset.action === "edit-order") openOrderModal(button.dataset.id);
    if (button.dataset.action === "delete-order") deleteOrder(button.dataset.id);
    if (button.dataset.action === "advance-order") advanceOrder(button.dataset.id);
    if (button.dataset.action === "reopen-order") reopenOrder(button.dataset.id);
  });

  $("#itemForm").addEventListener("submit", handleItemSubmit);
  $("#categoryForm").addEventListener("submit", handleCategorySubmit);
  $("#giftForm").addEventListener("submit", handleGiftSubmit);
  $("#orderForm").addEventListener("submit", handleOrderSubmit);

  $("#itemImageFile").addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      showToast("Please choose an image file.");
      return;
    }
    try {
      imageDraft = await readAndCompressImage(file);
      $("#itemImageUrl").value = "";
      setImagePreview(imageDraft);
      showToast("Photo added to this wish.");
    } catch {
      showToast("That image could not be added.");
    }
  });

  $("#itemImageUrl").addEventListener("input", (event) => {
    if (!imageDraft) setImagePreview(event.target.value);
  });

  $$('[data-close-modal]').forEach((button) => button.addEventListener("click", () => closeModal(button.dataset.closeModal)));
  $$(".modal-backdrop").forEach((backdrop) => backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop) closeModal(backdrop.id);
  }));

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") $$(".modal-backdrop:not([hidden])").forEach((modal) => closeModal(modal.id));
  });

  window.addEventListener("hashchange", () => switchView(window.location.hash.replace("#", "")));
}

function setupInstallPrompt() {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPrompt = event;
    $("#installButton").hidden = false;
  });

  $("#installButton").addEventListener("click", async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    $("#installButton").hidden = true;
  });
}

async function initialize() {
  appState = await readSavedState();  window.wishnestApp = {    getState: () => appState,    setState: (nextState) => {      appState = normalizeState(nextState);      render();      queueSave();    }  };
  bindEvents();
  setupInstallPrompt();
  render();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js?v=2").catch(() => {});
}

initialize();
