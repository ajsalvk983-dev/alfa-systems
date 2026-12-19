const PW_KEY = "alfaAdminPw";
const CLOUD_NAME_KEY = "alfaCloudinaryCloudName";
const UPLOAD_PRESET_KEY = "alfaCloudinaryUploadPreset";
const CLOUD_NAME_DEFAULT = "ddng8ksv6";
const UPLOAD_PRESET_DEFAULT = "alfa_products";
const ORDER_STATUSES = [
  "Pending",
  "Confirmed",
  "Processing",
  "Ready",
  "Shipped",
  "Out for Delivery",
  "Delivered",
  "Cancelled",
];
let adminPw = sessionStorage.getItem(PW_KEY) || "";
let productList = [];
let categoryList = [];
let orderList = [];
let customerList = [];
let serviceRequestList = [];
let ordersOffset = 0;
let totalOrdersCount = 0;
let customerSearchTimer = 0;
let customerSearchRequest = 0;
let dashboardStatsRequest = 0;
let productStatusFilter = "all";
let editorImages = [];
let mainImageIndex = 0;
let editingProduct = false;
let selectedOrder = null;

function $(id) {
  return document.getElementById(id);
}

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function confirmAdminAction(message, actionLabel) {
  return new Promise(function (resolve) {
    const dialog = document.createElement("dialog");
    dialog.className = "admin-confirm-dialog";
    const heading = el("h2", "Please confirm");
    const detail = el("p", message);
    const actions = el("div", null, "admin-confirm-actions");
    const cancel = el("button", "Cancel", "button button-secondary");
    const accept = el("button", actionLabel || "Delete product", "button button-danger");
    cancel.type = "button";
    accept.type = "button";
    actions.append(cancel, accept);
    dialog.append(heading, detail, actions);
    document.body.appendChild(dialog);
    dialog.addEventListener("close", function () {
      const confirmed = dialog.returnValue === "confirm";
      dialog.remove();
      resolve(confirmed);
    }, { once: true });
    cancel.addEventListener("click", function () { dialog.close("cancel"); });
    accept.addEventListener("click", function () { dialog.close("confirm"); });
    dialog.showModal();
    cancel.focus();
  });
}

function setLoginMessage(text, isError) {
  const msg = $("loginMsg");
  msg.textContent = text || "";
  msg.style.color = isError ? "var(--red)" : "var(--green)";
}

function setGlobalMessage(text, isError) {
  const msg = $("globalMsg");
  msg.textContent = text || "";
  msg.style.color = isError ? "var(--red)" : "var(--green)";
}

function showLogin(message) {
  adminPw = "";
  sessionStorage.removeItem(PW_KEY);
  $("appView").hidden = true;
  $("loginView").hidden = false;
  setLoginMessage(message || "", Boolean(message));
}

async function adminFetch(path, options) {
  const request = Object.assign({}, options || {});
  request.headers = Object.assign({}, request.headers || {}, { "x-admin-password": adminPw });
  if (request.body && !(request.body instanceof FormData)) {
    request.headers["Content-Type"] = "application/json";
  }
  const res = await fetch(API_URL + path, request);
  if (res.status === 401) {
    showLogin("Your session expired. Please log in again.");
    throw new Error("Admin authentication expired");
  }
  return res;
}

async function apiErrorMessage(res, action) {
  const body = await res.text();
  let detail = "";
  let parsed = false;
  let data;
  try {
    data = JSON.parse(body);
    parsed = true;
  } catch (err) {
    data = null;
  }
  if (parsed && data && typeof data === "object") {
    if (typeof data.error === "string") detail = data.error;
    else if (data.error && typeof data.error.message === "string") detail = data.error.message;
    else if (typeof data.message === "string") detail = data.message;
  } else if (!parsed && body && !/<(?:!doctype|html|head|body|pre)\b/i.test(body)) {
    detail = body.trim().slice(0, 240);
  }
  const status = " (HTTP " + res.status + ").";
  return detail
    ? "Could not " + action + ": " + detail + status
    : "Could not " + action + status + " Check the store API and its server logs.";
}

async function login(event) {
  if (event) event.preventDefault();
  const typed = $("pw").value;
  if (!typed) {
    setLoginMessage("Enter the admin password.", true);
    return;
  }
  $("loginBtn").disabled = true;
  setLoginMessage("Connecting to store API...");
  try {
    const res = await fetch(API_URL + "/api/admin/check", { headers: { "x-admin-password": typed } });
    if (!res.ok) {
      setLoginMessage(res.status === 401 ? "Incorrect password." : "Could not authenticate with the store API.", true);
      return;
    }
    adminPw = typed;
    sessionStorage.setItem(PW_KEY, typed);
    $("pw").value = "";
    $("loginView").hidden = true;
    $("appView").hidden = false;
    setGlobalMessage("");
    switchView("dashboard");
    await Promise.all([loadProducts(), loadOrders(), loadOrderSummary()]);
    await loadCategories();
  } catch (err) {
    setLoginMessage("Cannot reach the store API. Check your connection and try again.", true);
  } finally {
    $("loginBtn").disabled = false;
  }
}

function categoryLabel(category) {
  const savedCategory = categoryList.find(function (item) {
    return item.value === category;
  });
  const labels = {
    platform: "Platform scales",
    counter: "Counter scales",
    label: "Label printing",
    portable: "Portable & precision",
    sealing: "Sealing machines",
  };
  if (savedCategory && savedCategory.name !== savedCategory.value) return savedCategory.name;
  return labels[category] || (savedCategory && savedCategory.name) || category || "Uncategorised";
}

function renderCategorySelect(selectedValue) {
  const select = $("productCategory");
  const selected = selectedValue === undefined ? select.value : selectedValue;
  select.replaceChildren(el("option", "Select category"));
  select.options[0].value = "";
  categoryList.forEach(function (category) {
    const option = el("option", categoryLabel(category.value));
    option.value = category.value;
    select.appendChild(option);
  });
  if (selected && !categoryList.some(function (category) { return category.value === selected; })) {
    const legacy = el("option", categoryLabel(selected));
    legacy.value = selected;
    select.appendChild(legacy);
  }
  select.value = selected || "";
}

function renderCategoryList() {
  const list = $("categoryList");
  list.replaceChildren();
  if (!categoryList.length) {
    list.appendChild(el("p", "No categories yet. Add one to start organizing products.", "category-list-empty"));
    return;
  }
  categoryList.forEach(function (category) {
    list.appendChild(el("span", categoryLabel(category.value), "category-pill"));
  });
}

async function loadCategories() {
  try {
    const response = await adminFetch("/api/admin/categories");
    if (!response.ok) throw new Error(await apiErrorMessage(response, "load categories"));
    const categories = await response.json();
    if (!Array.isArray(categories) || categories.some(function (category) {
      return !category || typeof category.value !== "string" || typeof category.name !== "string";
    })) {
      throw new Error("The category API returned an invalid response.");
    }
    categoryList = categories;
  } catch (error) {
    categoryList = Array.from(new Map(productList
      .map(function (product) { return String(product.category || "").trim(); })
      .filter(Boolean)
      .map(function (value) { return [value, { value: value, name: categoryLabel(value) }]; })
    ).values());
    setGlobalMessage("Category management is unavailable: " + (error.message || "Could not load categories."), true);
  }
  renderCategorySelect();
  renderCategoryList();
  renderProducts();
}

async function addCategory(event) {
  event.preventDefault();
  const input = $("categoryName");
  if (!input.reportValidity()) return;
  const button = $("addCategory");
  button.disabled = true;
  $("categoryMessage").textContent = "Adding category...";
  $("categoryMessage").className = "status-text";
  try {
    const response = await adminFetch("/api/admin/categories", {
      method: "POST",
      body: JSON.stringify({ name: input.value.trim() }),
    });
    if (!response.ok) throw new Error(await apiErrorMessage(response, "add category"));
    const category = await response.json();
    categoryList.push(category);
    categoryList.sort(function (a, b) { return a.name.localeCompare(b.name); });
    renderCategorySelect();
    renderCategoryList();
    renderProducts();
    $("categoryForm").reset();
    $("categoryMessage").textContent = "Category added. It is now available when editing products.";
    $("categoryMessage").className = "status-text";
    setGlobalMessage("");
  } catch (error) {
    $("categoryMessage").textContent = error.message || "Could not add category.";
    $("categoryMessage").className = "status-text error";
  } finally {
    button.disabled = false;
  }
}

function displayPrice(value) {
  if (value === null || value === undefined || value === "") return "On request";
  const amount = typeof value === "number" ? value : Number(value);
  return Number.isFinite(amount)
    ? "\u20B9" + amount.toLocaleString("en-IN", { maximumFractionDigits: 2 })
    : String(value);
}

function displayOrderAmount(value) {
  return value === null || value === undefined || value === ""
    ? "—"
    : displayPrice(value);
}

function imageUrls(product) {
  const imgs = Array.isArray(product.images) ? product.images.filter(Boolean) : [];
  if (imgs.length) return imgs;
  return product.image ? [product.image] : [];
}

function renderProducts() {
  const query = $("searchInput").value.trim().toLowerCase();
  const filtered = productList.filter(function (p) {
    const matchesQuery = [p.name, p.brand, p.category, p.id].some(function (v) {
      return String(v || "").toLowerCase().includes(query);
    });
    const matchesStatus = productStatusFilter === "all" ||
      (productStatusFilter === "active" ? p.isActive !== false : p.isActive === false);
    return matchesQuery && matchesStatus;
  });
  const body = $("products");
  body.replaceChildren();
  filtered.forEach(function (p) {
    const row = el("tr");
    if (p.isActive === false) row.classList.add("is-archived");
    const productTd = el("td");
    productTd.dataset.label = "Product";
    const productCell = el("div", null, "product-cell");
    const urls = imageUrls(p);
    const thumb = el("img", null, "product-thumb");
    thumb.alt = "";
    thumb.loading = "lazy";
    thumb.src = urls[0] || "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='42' height='42' viewBox='0 0 42 42'%3E%3Crect width='42' height='42' fill='%23f1f4f8'/%3E%3C/svg%3E";
    const productText = el("div");
    productText.appendChild(el("strong", p.name || "Untitled product"));
    productText.appendChild(el("small", p.id || "No product ID"));
    productCell.append(thumb, productText);
    productTd.appendChild(productCell);
    const categoryTd = el("td");
    categoryTd.dataset.label = "Category";
    categoryTd.appendChild(el("span", categoryLabel(p.category), "category-pill"));
    const priceTd = el("td", displayPrice(p.price));
    priceTd.dataset.label = "Price";
    const imagesTd = el("td", String(urls.length));
    imagesTd.dataset.label = "Images";
    const orderCount = Number(p.ordersCount || (p.isOrdered ? 1 : 0));
    const activeOrderCount = Number(p.activeOrderCount || 0);
    const stock = Number(p.stock || 0);
    const ordersTd = el("td", String(orderCount));
    ordersTd.dataset.label = "Orders";
    const statusTd = el("td");
    statusTd.dataset.label = "Status";
    statusTd.appendChild(el("span", p.isActive === false ? "Archived" : "Active", "product-status-pill " + (p.isActive === false ? "archived" : "active")));
    const actionsTd = el("td");
    actionsTd.dataset.label = "Actions";
    const actions = el("div", null, "table-actions");
    const edit = el("button", "Edit", "table-action");
    edit.type = "button";
    edit.addEventListener("click", function () { openEditor(p); });
    const visibility = el("button", p.isActive === false ? "Show" : "Hide", "table-action");
    visibility.type = "button";
    visibility.addEventListener("click", function () {
      setProductVisibility(p, p.isActive === false, visibility);
    });
    const remove = el("button", "Delete", "table-action delete");
    remove.type = "button";
    remove.disabled = activeOrderCount > 0;
    if (activeOrderCount > 0) {
      const deleteHelp = activeOrderCount + " active orders - finish or cancel them first (or use Hide)";
      remove.title = deleteHelp;
      remove.setAttribute("aria-label", "Delete disabled. " + deleteHelp);
    } else {
      remove.addEventListener("click", function () { deleteProduct(p, remove); });
    }
    actions.append(edit, visibility, remove);
    actionsTd.appendChild(actions);
    if (activeOrderCount > 0) {
      actionsTd.appendChild(el("small", activeOrderCount + " active orders - finish or cancel them first (or use Hide)", "delete-help"));
    }
    row.append(productTd, categoryTd, priceTd, imagesTd, stockTd, ordersTd, statusTd, actionsTd);
    body.appendChild(row);
  });
  $("emptyProducts").hidden = filtered.length > 0;
  $("totalProducts").textContent = String(productList.length);
  $("dashboardTotalProducts").textContent = String(productList.filter(function (p) { return p.isActive !== false; }).length);
  $("pricedProducts").textContent = String(productList.filter(function (p) {
    return p.price !== null && p.price !== undefined && p.price !== "" && Number.isFinite(Number(p.price));
  }).length);
  $("lastRefreshed").textContent = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
}

async function loadProducts() {
  $("products").replaceChildren();
  $("emptyProducts").hidden = true;
  const loadingRow = el("tr");
  const loadingCell = el("td", "Loading products...");
  loadingCell.colSpan = 7;
  loadingCell.className = "muted";
  loadingCell.style.textAlign = "center";
  loadingCell.style.padding = "30px";
  loadingRow.appendChild(loadingCell);
  $("products").appendChild(loadingRow);
  try {
    const res = await adminFetch("/api/admin/products");
    if (!res.ok) throw new Error(await apiErrorMessage(res, "load products"));
    const list = await res.json();
    if (!Array.isArray(list)) throw new Error("The product API returned an invalid response.");
    productList = list;
    renderProducts();
    setGlobalMessage("");
    return true;
  } catch (err) {
    $("products").replaceChildren();
    $("emptyProducts").hidden = false;
    $("emptyProducts").querySelector("h3").textContent = "Could not load products";
    $("emptyProducts").querySelector("p").textContent = err.message || "Check the store API and try again.";
    setGlobalMessage(err.message || "Could not load products.", true);
    return false;
  }
}

async function loadOrders(offset) {
  if (Number.isInteger(offset) && offset >= 0) ordersOffset = offset;
  const state = $("ordersState");
  state.hidden = false;
  state.className = "panel-state";
  state.textContent = "Loading orders...";
  $("ordersTableWrap").hidden = true;
  $("recentOrders").hidden = true;
  $("recentOrdersState").hidden = false;
  $("recentOrdersState").className = "panel-state";
  $("recentOrdersState").textContent = "Loading recent orders...";
  try {
    const res = await adminFetch("/api/admin/orders?offset=" + ordersOffset);
    if (!res.ok) throw new Error("Orders request failed (" + res.status + ")");
    const list = await res.json();
    if (!Array.isArray(list)) throw new Error("The orders API returned an invalid response.");
    orderList = list;
    renderOrders();
    if (!list.length) {
      state.hidden = false;
      state.textContent = ordersOffset ? "No orders on this page." : "No orders yet.";
      $("recentOrdersState").hidden = false;
      $("recentOrdersState").textContent = "No orders yet.";
      return;
    }
  } catch (err) {
    if (!$("appView").hidden) {
      state.className = "panel-state error";
      state.textContent = "Could not load orders: " + (err.message || "API error") + " ";
      const retry = el("button", "Retry", "text-button");
      retry.type = "button";
      retry.addEventListener("click", loadOrders);
      state.appendChild(retry);
      $("recentOrdersState").className = "panel-state error";
      $("recentOrdersState").textContent = "Could not load recent orders. ";
      const recentRetry = el("button", "Retry", "text-button");
      recentRetry.type = "button";
      recentRetry.addEventListener("click", loadOrders);
      $("recentOrdersState").appendChild(recentRetry);
    }
  }
}

async function loadOrderSummary() {
  const state = $("summaryState");
  state.hidden = false;
  state.className = "panel-state";
  state.textContent = "Loading order totals...";
  $("totalOrders").textContent = "—";
  $("pendingOrders").textContent = "—";
  try {
    const res = await adminFetch("/api/admin/orders/summary");
    if (!res.ok) throw new Error(await apiErrorMessage(res, "load order totals"));
    const summary = await res.json();
    if (!Number.isFinite(Number(summary.totalOrders)) || !Number.isFinite(Number(summary.pendingOrders))) {
      throw new Error("The order summary API returned invalid totals.");
    }
    $("totalOrders").textContent = Number(summary.totalOrders).toLocaleString("en-IN");
    $("pendingOrders").textContent = Number(summary.pendingOrders).toLocaleString("en-IN");
    const newOrderCount = $("newOrderCount");
    newOrderCount.textContent = Number(summary.pendingOrders).toLocaleString("en-IN");
    newOrderCount.hidden = Number(summary.pendingOrders) < 1;
    totalOrdersCount = Number(summary.totalOrders);
    updateOrdersPagination();
    state.hidden = true;
  } catch (err) {
    if (!$("appView").hidden) {
      state.className = "panel-state error";
      state.textContent = (err.message || "Could not load order totals.") + " ";
      const retry = el("button", "Retry", "text-button");
      retry.type = "button";
      retry.addEventListener("click", loadOrderSummary);
      state.appendChild(retry);
    }
  }
}

function renderSalesChart(sales) {
  const chart = $("salesChart");
  chart.replaceChildren();
  const maxRevenue = Math.max.apply(null, sales.map(function (item) { return item.revenue; }).concat([0]));
  sales.forEach(function (item) {
    const group = el("div", null, "sales-bar-group");
    const amount = el("span", displayPrice(item.revenue), "sales-bar-value");
    const track = el("div", null, "sales-bar-track");
    const bar = el("span", null, "sales-bar-fill");
    const height = maxRevenue > 0 ? Math.max(item.revenue > 0 ? 5 : 0, (item.revenue / maxRevenue) * 100) : 0;
    bar.style.height = height + "%";
    track.title = item.label + ": " + displayPrice(item.revenue) + " · " + item.orders + " orders";
    track.appendChild(bar);
    group.append(amount, track, el("span", item.label, "sales-bar-label"));
    chart.appendChild(group);
  });
}

function renderCategoryChart(categories) {
  const donut = $("categoryDonut");
  const legend = $("categoryLegend");
  const colors = ["#176345", "#5a9a70", "#9bbc8c", "#d0a45f", "#85a7a0"];
  donut.style.background = "conic-gradient(#e9eee9 0deg 360deg)";
  legend.replaceChildren();
  const total = categories.reduce(function (sum, category) { return sum + category.quantity; }, 0);
  if (!total) {
    legend.appendChild(el("p", "No category sales yet.", "muted"));
    return;
  }
  let current = 0;
  const slices = categories.map(function (category, index) {
    const end = current + category.quantity / total * 360;
    const slice = colors[index % colors.length] + " " + current + "deg " + end + "deg";
    current = end;
    const row = el("div", null, "category-legend-item");
    const swatch = el("span", null, "category-swatch");
    swatch.style.backgroundColor = colors[index % colors.length];
    row.append(swatch, el("span", category.name), el("b", category.quantity.toLocaleString("en-IN")));
    legend.appendChild(row);
    return slice;
  });
  donut.style.background = "conic-gradient(" + slices.join(", ") + ")";
  donut.setAttribute("aria-label", categories.map(function (item) {
    return item.name + ": " + item.quantity;
  }).join(", "));
}

function periodFilterChanged() {
  const period = $("statsPeriod").value;
  const customRangeLabel = $("customRangeLabel");
  if (period === "custom") {
    $("customRangeLabel").style.display = "inline";
  } else {
    $("customRangeLabel").style.display = "none";
  }
  loadDashboardStats();
}

function renderTopProducts(products) {
  const body = $("topProductsBody");
  body.replaceChildren();
  if (!products.length) {
    const row = el("tr");
    const cell = el("td", "No product sales yet.");
    cell.colSpan = 2;
    row.appendChild(cell);
    body.appendChild(row);
    return;
  }
  products.forEach(function (product) {
    const row = el("tr");
    row.append(el("td", product.name || "Unnamed product"), el("td", product.quantity.toLocaleString("en-IN")));
    body.appendChild(row);
  });
}

async function loadDashboardStats() {
  const requestId = ++dashboardStatsRequest;
  const state = $("statsState");
  state.hidden = false;
  state.className = "panel-state";
  state.textContent = "Loading dashboard statistics…";
  try {
    const period = $("statsPeriod").value;
    let rangeParam = "";
    let startDateInput = "";
    let endDateInput = "";
    const customRangeLabel = $("customRangeLabel");
    if (period === "custom") {
      const startDate = $("startDate").value;
      const endDate = $("endDate").value;
      if (!startDate || !endDate) {
        throw new Error("Please select a custom date range.");
      }
      rangeParam = "&start_date=" + encodeURIComponent(startDate) + "&end_date=" + encodeURIComponent(endDate);
      startDateInput = startDate;
      endDateInput = endDate;
      customRangeLabel.style.display = "inline";
    } else {
      rangeParam = "?period=" + encodeURIComponent(period);
      customRangeLabel.style.display = "none";
    }
    const response = await adminFetch("/api/admin/stats" + rangeParam);
    if (!response.ok) throw new Error(await apiErrorMessage(response, "load dashboard statistics"));
    const stats = await response.json();
    if (requestId !== dashboardStatsRequest) return;
    const kpis = stats && stats.kpis;
    if (!kpis || !["products", "orders", "pendingOrders", "customers", "revenue", "aov", "completedOrders", "cancelledOrders"].every(function (key) {
      return Number.isFinite(Number(kpis[key]));
    }) || !Array.isArray(stats.sales) || !Array.isArray(stats.topCategories) || !Array.isArray(stats.topProducts)) {
      throw new Error("The dashboard statistics API returned an invalid response.");
    }
    $("dashboardTotalProducts").textContent = Number(kpis.products).toLocaleString("en-IN");
    $("totalOrders").textContent = Number(kpis.orders).toLocaleString("en-IN");
    $("pendingOrders").textContent = Number(kpis.pendingOrders).toLocaleString("en-IN");
    $("dashboardCustomers").textContent = Number(kpis.customers).toLocaleString("en-IN");
    $("dashboardRevenue").textContent = displayPrice(Number(kpis.revenue));
    $("aovValue").textContent = displayPrice(Number(kpis.aov || 0));
    $("completedOrders").textContent = Number(kpis.completedOrders).toLocaleString("en-IN");
    $("cancelledOrders").textContent = Number(kpis.cancelledOrders).toLocaleString("en-IN");
    renderSalesChart(stats.sales.map(function (item) {
      return { label: String(item.label), orders: Number(item.orders) || 0, revenue: Number(item.revenue) || 0 };
    }));
    renderCategoryChart(stats.topCategories.map(function (item) {
      return { name: String(item.name), quantity: Number(item.quantity) || 0 };
    }));
    renderTopProducts(stats.topProducts.map(function (item) {
      return { name: String(item.name), quantity: Number(item.quantity) || 0 };
    }));
    if (stats.sales.length) {
      state.hidden = true;
    } else {
      state.textContent = "No sales have been recorded for this period yet.";
    }
  } catch (error) {
    if (requestId !== dashboardStatsRequest) return;
    state.className = "panel-state error";
    state.textContent = (error.message || "Could not load dashboard statistics.") + " ";
    const retry = el("button", "Retry", "text-button");
    retry.type = "button";
    retry.addEventListener("click", loadDashboardStats);
    state.appendChild(retry);
  }
}

async function loadSalesByPeriod() {
  const requestId = ++dashboardStatsRequest;
  const state = $("salesByPeriodState");
  state.hidden = false;
  state.className = "panel-state";
  state.textContent = "Loading sales by period…";
  try {
    const period = $("statsPeriod").value;
    let rangeParam = "";
    let startDateInput = "";
    let endDateInput = "";
    const customRangeLabel = $("customRangeLabel");
    if (period === "custom") {
      const startDate = $("startDate").value;
      const endDate = $("endDate").value;
      if (!startDate || !endDate) {
        throw new Error("Please select a custom date range.");
      }
      rangeParam = "?start_date=" + encodeURIComponent(startDate) + "&end_date=" + encodeURIComponent(endDate);
      startDateInput = startDate;
      endDateInput = endDate;
      customRangeLabel.style.display = "inline";
    } else {
      rangeParam = "?period=" + encodeURIComponent(period);
      customRangeLabel.style.display = "none";
    }
    const response = await adminFetch("/api/admin/analytics/sales" + rangeParam);
    if (!response.ok) throw new Error(await apiErrorMessage(response, "load sales by period"));
    const data = await response.json();
    if (requestId !== dashboardStatsRequest) return;
    if (!data || !Array.isArray(dailySales)) throw new Error("Invalid sales by period response");
    renderPeriodChart(dailySales);
    renderPeriodComparison(data);
    if (state) state.hidden = true;
  } catch (error) {
    if (requestId !== dashboardStatsRequest) return;
    state.className = "panel-state error";
    state.textContent = (error.message || "Could not load sales by period.") + " ";
    const retry = el("button", "Retry", "text-button");
    retry.type = "button";
    retry.addEventListener("click", loadSalesByPeriod);
    state.appendChild(retry);
  }
}

function renderPeriodChart(dailySales) {
  const chart = $("salesPeriodChart");
  chart.replaceChildren();
  if (!dailySales || !dailySales.length) {
    chart.appendChild(el("p", "No sales data available.", "muted"));
    return;
  }
  const maxRevenue = Math.max.apply(null, dailySales.map(function (item) { return item.revenue; }).concat([0]));
  dailySales.forEach(function (item) {
    const group = el("div", null, "sales-bar-group");
    const amount = el("span", displayPrice(item.revenue), "sales-bar-value");
    const track = el("div", null, "sales-bar-track");
    const bar = el("span", null, "sales-bar-fill");
    const height = maxRevenue > 0 ? Math.max(item.revenue > 0 ? 5 : 0, (item.revenue / maxRevenue) * 100) : 0;
    bar.style.height = height + "%";
    track.title = item.label + ": " + displayPrice(item.revenue) + " · " + item.orders + " orders";
    track.appendChild(bar);
    group.append(amount, track, el("span", item.label, "sales-bar-label"));
    chart.appendChild(group);
  });
}

function renderPeriodComparison(data) {
  const table = $("periodComparisonTable").querySelector("tbody");
  if (!table) return;
  table.replaceChildren();
  if (!data || !data.current || !data.previous) {
    const row = el("tr");
    const cell = el("td", "No comparison data available.", "muted");
    cell.colSpan = 4;
    row.appendChild(cell);
    table.appendChild(row);
    return;
  }
  const changePercent = ((Number(data.current.totalRevenue) || 0) - (Number(data.previous.totalRevenue) || 0)) / ((Number(data.previous.totalRevenue) || 1)) * 100;
  const rows = [
    { metric: "Total Revenue", current: data.current.totalRevenue, previous: data.previous.totalRevenue, percent: changePercent.toFixed(1) },
    { metric: "Total Orders", current: Number(data.current.totalOrders) || 0, previous: Number(data.previous.totalOrders) || 0, percent: ((Number(data.current.totalOrders) || 0) - (Number(data.previous.totalOrders) || 0)) / ((Number(data.previous.totalOrders) || 1)) * 100 || 0 },
  ];
  rows.forEach(function (row) {
    const tr = el("tr");
    const tdMetric = el("td", row.metric);
    const tdCurrent = el("td", displayPrice(row.current));
    const tdPrevious = el("td", row.previous ? displayPrice(row.previous) : "—");
    const tdPercent = el("td", row.percent >= 0 ? "+" + row.percent + "%" : row.percent + "%");
    tr.append(tdMetric, tdCurrent, tdPrevious, tdPercent);
    table.appendChild(tr);
  });
}

async function loadProductPerformance() {
  const requestId = ++dashboardStatsRequest;
  const state = $("productPerformanceState");
  state.hidden = false;
  state.className = "panel-state";
  state.textContent = "Loading product performance…";
  try {
    const period = $("statsPeriod").value;
    let rangeParam = "";
    if (period === "custom") {
      const startDate = $("startDate").value;
      const endDate = $("endDate").value;
      if (!startDate || !endDate) throw new Error("Please select a custom date range.");
      rangeParam = "?start_date=" + encodeURIComponent(startDate) + "&end_date=" + encodeURIComponent(endDate);
    } else {
      rangeParam = "?period=" + encodeURIComponent(period);
    }
    const response = await adminFetch("/api/admin/analytics/products" + rangeParam);
    if (!response.ok) throw new Error(await apiErrorMessage(response, "load product performance"));
    const data = await response.json();
    if (requestId !== dashboardStatsRequest) return;
    if (!data || !data.bestSelling || !Array.isArray(data.bestSelling)) throw new Error("Invalid product performance response");
    renderPeriodTopProducts(data.bestSelling);
    renderCategorySales(data.categorySales);
    if (state) state.hidden = true;
  } catch (error) {
    if (requestId !== dashboardStatsRequest) return;
    state.className = "panel-state error";
    state.textContent = (error.message || "Could not load product performance.") + " ";
    const retry = el("button", "Retry", "text-button");
    retry.type = "button";
    retry.addEventListener("click", loadProductPerformance);
    state.appendChild(retry);
  }
}

function renderPeriodTopProducts(products) {
  const body = $("periodTopProductsBody");
  body.replaceChildren();
  if (!products || !products.length) {
    const row = el("tr");
    const cell = el("td", "No product sales yet.", "muted");
    cell.colSpan = 2;
    row.appendChild(cell);
    body.appendChild(row);
    return;
  }
  products.forEach(function (product) {
    const row = el("tr");
    row.append(el("td", product.name || "Unnamed product"), el("td", (Number(product.unitsSold) || 0).toLocaleString("en-IN")));
    body.appendChild(row);
  });
}

function renderCategorySales(categories) {
  const body = $("categorySalesBody");
  body.replaceChildren();
  if (!categories || !categories.length) {
    const row = el("tr");
    const cell = el("td", "No category sales yet.", "muted");
    cell.colSpan = 2;
    row.appendChild(cell);
    body.appendChild(row);
    return;
  }
  categories.forEach(function (category) {
    const row = el("tr");
    row.append(el("td", category.name), el("td", (Number(category.unitsSold) || 0).toLocaleString("en-IN")));
    body.appendChild(row);
  });
}

async function loadCustomerAnalytics() {
  const requestId = ++dashboardStatsRequest;
  const state = $("customerAnalyticsState");
  state.hidden = false;
  state.className = "panel-state";
  state.textContent = "Loading customer analytics…";
  try {
    const period = $("statsPeriod").value;
    let rangeParam = "";
    if (period === "custom") {
      const startDate = $("startDate").value;
      const endDate = $("endDate").value;
      if (!startDate || !endDate) throw new Error("Please select a custom date range.");
      rangeParam = "?start_date=" + encodeURIComponent(startDate) + "&end_date=" + encodeURIComponent(endDate);
    } else {
      rangeParam = "?period=" + encodeURIComponent(period);
    }
    const response = await adminFetch("/api/admin/analytics/customers" + rangeParam);
    if (!response.ok) throw new Error(await apiErrorMessage(response, "load customer analytics"));
    const data = await response.json();
    if (requestId !== dashboardStatsRequest) return;
    if (!data) throw new Error("Invalid customer analytics response");
    renderNewCustomers(data.newCustomers);
    renderTopCustomers(data.topCustomers);
    renderCustomerStatus(data.customerStatus);
    renderMonthlyTrends(data.monthlyTrends);
    if (state) state.hidden = true;
  } catch (error) {
    if (requestId !== dashboardStatsRequest) return;
    state.className = "panel-state error";
    state.textContent = (error.message || "Could not load customer analytics.") + " ";
    const retry = el("button", "Retry", "text-button");
    retry.type = "button";
    retry.addEventListener("click", loadCustomerAnalytics);
    state.appendChild(retry);
  }
}

function renderNewCustomers(count) {
  const value = $("newCustomersValue");
  if (value) value.textContent = Number(count) || "—";
}

function renderTopCustomers(count) {
  const value = $("topCustomersValue");
  if (value) value.textContent = Number(count) || "—";
}

function renderCustomerStatus(status) {
  const value = $("customerStatusBreakdown");
  if (value) {
    const active = Number(status && status.active !== undefined ? status.active : 0);
    const inactive = Number(status && status.inactive !== undefined ? status.inactive : 0);
    value.textContent = active + " active / " + inactive + " inactive";
  }
}

function renderMonthlyTrends(trends) {
  const chart = $("monthlyTrendsChart");
  chart.replaceChildren();
  if (!trends || !trends.length) {
    chart.appendChild(el("p", "No monthly trend data available.", "muted"));
    return;
  }
  const colors = ["#176345", "#5a9a70", "#9bbc8c", "#d0a45f", "#85a7a0"];
  trends.forEach(function (trend, index) {
    const bar = el("div", null, "monthly-bar");
    bar.style.width = "50px";
    bar.style.height = (Number(trend.count) || 0) * 2 + "px";
    bar.style.backgroundColor = colors[index % colors.length];
    const label = el("span", trend.label || "Month " + index, "monthly-bar-label");
    chart.appendChild(bar, label);
  });
}

async function loadOrderStatusDistribution() {
  const requestId = ++dashboardStatsRequest;
  const state = $("orderStatusState");
  state.hidden = false;
  state.className = "panel-state";
  state.textContent = "Loading order status…";
  try {
    const period = $("statsPeriod").value;
    let rangeParam = "";
    if (period === "custom") {
      const startDate = $("startDate").value;
      const endDate = $("endDate").value;
      if (!startDate || !endDate) throw new Error("Please select a custom date range.");
      rangeParam = "?start_date=" + encodeURIComponent(startDate) + "&end_date=" + encodeURIComponent(endDate);
    } else {
      rangeParam = "?period=" + encodeURIComponent(period);
    }
    const response = await adminFetch("/api/admin/analytics/orders" + rangeParam);
    if (!response.ok) throw new Error(await apiErrorMessage(response, "load order status distribution"));
    const data = await response.json();
    if (requestId !== dashboardStatsRequest) return;
    if (!data) throw new Error("Invalid order status distribution response");
    renderOrderStatusBreakdown(orderStatusBreakdown, data);
    renderAverageOrderValue(data.averageOrderValue);
    renderDailyOrdersChart(data.dailyOrders);
    if (state) state.hidden = true;
  } catch (error) {
    if (requestId !== dashboardStatsRequest) return;
    state.className = "panel-state error";
    state.textContent = (error.message || "Could not load order status distribution.") + " ";
    const retry = el("button", "Retry", "text-button");
    retry.type = "button";
    retry.addEventListener("click", loadOrderStatusDistribution);
    state.appendChild(retry);
  }
}

function renderOrderStatusBreakdown(breakdown) {
  const container = $(".order-status-breakdown");
  if (!container) return;
  container.replaceChildren();
  if (!breakdown || !breakdown.distribution) {
    container.appendChild(el("p", "No order status data available.", "muted"));
    return;
  }
  const colors = ["#176345", "#5a9a70", "#d0a45f", "#85a7a0", "#9bbc8c", "#d98b20", "#d46a6a", "#6c757d"];
  let total = 0;
  breakdown.distribution.forEach(function (item) {
    total += Number(item.count) || 0;
  });
  breakdown.distribution.forEach(function (item) {
    const percentage = total > 0 ? (Number(item.count) / total * 100).toFixed(1) : 0;
    const pill = el("span", item.status + " (" + item.count + ")", "status-pill " + orderStatusClass(item.status));
    pill.style.fontSize = "12px";
    pill.style.margin = "2px 4px";
    pill.style.display = "inline-block";
    const bar = el("span", null, "status-bar");
    bar.style.width = percentage + "%";
    bar.title = item.status + ": " + item.count + " orders (" + percentage + "%)";
    container.appendChild(pill, bar);
  });
  // Show total
  const totalEl = el("div", "Total: " + total + " orders", "muted");
  container.appendChild(totalEl);
}

function renderAverageOrderValue(aov) {
  const value = $("aovValue");
  if (value) value.textContent = displayPrice(Number(aov || 0));
}

function renderDailyOrdersChart(dailyOrders) {
  const chart = $("dailyOrdersChart");
  chart.replaceChildren();
  if (!dailyOrders || !dailyOrders.length) {
    chart.appendChild(el("p", "No daily orders data available.", "muted"));
    return;
  }
  const maxOrders = Math.max.apply(null, dailyOrders.map(function (item) { return item.orders; }).concat([0]));
  dailyOrders.forEach(function (item, index) {
    const group = el("div", null, "daily-order-group");
    const label = el("span", item.label, "daily-order-label");
    const bar = el("span", null, "daily-order-bar");
    const height = maxOrders > 0 ? (Number(item.orders) / maxOrders) * 100 : 0;
    bar.style.height = height + "%";
    group.append(label, bar);
    chart.appendChild(group);
  });
}

async function loadInventoryReports() {
  const requestId = ++dashboardStatsRequest;
  const state = $("inventoryState");
  state.hidden = false;
  state.className = "panel-state";
  state.textContent = "Loading inventory data…";
  try {
    const period = $("statsPeriod").value;
    let rangeParam = "";
    if (period === "custom") {
      const startDate = $("startDate").value;
      const endDate = $("endDate").value;
      if (!startDate || !endDate) throw new Error("Please select a custom date range.");
      rangeParam = "?start_date=" + encodeURIComponent(startDate) + "&end_date=" + encodeURIComponent(endDate);
    } else {
      rangeParam = "?period=" + encodeURIComponent(period);
    }
    const response = await adminFetch("/api/admin/analytics/inventory" + rangeParam);
    if (!response.ok) throw new Error(await apiErrorMessage(response, "load inventory reports"));
    const data = await response.json();
    if (requestId !== dashboardStatsRequest) return;
    if (!data) throw new Error("Invalid inventory reports response");
    renderCurrentStock(data.currentStock);
    renderLowStockItems(data.lowStockItems);
    renderStockValue(data.stockValue);
    renderRecentStockMovement(data.recentMovement);
    if (state) state.hidden = true;
  } catch (error) {
    if (requestId !== dashboardStatsRequest) return;
    state.className = "panel-state error";
    state.textContent = (error.message || "Could not load inventory reports.") + " ";
    const retry = el("button", "Retry", "text-button");
    retry.type = "button";
    retry.addEventListener("click", loadInventoryReports);
    state.appendChild(retry);
  }
}

function renderCurrentStock(currentStock) {
  const value = $("stockValue");
  if (value) value.textContent = (Number(currentStock) || 0).toLocaleString("en-IN");
}

function renderLowStockItems(count) {
  const value = $("lowStockItemsCount");
  if (value) value.textContent = Number(count) || "—";
}

function renderStockValue(value) {
  const valueEl = $("stockValue");
  if (valueEl) valueEl.textContent = displayPrice(Number(value) || 0);
}

function renderRecentStockMovement(movements) {
  const list = $("stockMovementList");
  if (!list) return;
  if (!movements || !movements.length) {
    list.innerHTML = "<p class='muted'>No stock movement recorded.</p>";
    return;
  }
  list.replaceChildren();
  movements.slice(0, 20).forEach(function (movement) {
    const item = el("div", null, "stock-movement-item");
    const reason = el("span", movement.reason || "—", "stock-movement-reason");
    const quantity = el("span", (Number(movement.quantity) || 0) > 0 ? "+" + (Number(movement.quantity) || 0) : "-" + Math.abs(Number(movement.quantity) || 0), "stock-movement-quantity");
    const date = el("span", formatOrderDate(movement.createdAt), "stock-movement-date");
    item.appendChild(reason, quantity, date);
    list.appendChild(item);
  });
}

function formatOrderDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleString("en-IN");
}

function orderStatusClass(status) {
  return "status-" + String(status || "pending").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function orderStatusPill(status) {
  const value = ORDER_STATUSES.includes(status) ? status : "Pending";
  return el("span", value, "status-pill " + orderStatusClass(value));
}

function orderProductsSummary(order) {
  const items = Array.isArray(order.items) ? order.items : [];
  if (!items.length) return "No product details";
  return items.slice(0, 2).map(function (item) {
    return (item.name || "Product") + " × " + item.qty;
  }).join(", ") + (items.length > 2 ? " +" + (items.length - 2) + " more" : "");
}

function renderOrders() {
  const body = $("ordersTableBody");
  body.replaceChildren();
  const recent = $("recentOrders");
  recent.replaceChildren();
  if (!orderList.length) {
    $("ordersTableWrap").hidden = true;
    $("recentOrders").hidden = true;
    updateOrdersPagination();
    return;
  }

  const search = $("ordersSearch").value.trim().toLowerCase();
  const statusFilter = $("ordersStatusFilter").value;
  const visibleOrders = orderList.filter(function (order) {
    const matchesStatus = !statusFilter || order.status === statusFilter;
    const searchable = [
      order.id, order.customerName, order.email, order.phone, orderProductsSummary(order),
    ].join(" ").toLowerCase();
    return matchesStatus && (!search || searchable.includes(search));
  });
  if (!visibleOrders.length) {
    $("ordersState").hidden = false;
    $("ordersState").textContent = "No orders match the selected search and filters.";
    $("ordersTableWrap").hidden = true;
  } else {
    $("ordersState").hidden = true;
    $("ordersTableWrap").hidden = false;
  }

  visibleOrders.forEach(function (order) {
    const items = Array.isArray(order.items) ? order.items : [];
    const row = el("tr");
    const idCell = el("td");
    idCell.appendChild(el("span", "#" + order.id, "order-number"));
    const dateCell = el("td", formatOrderDate(order.createdAt));
    const customerCell = el("td", null, "order-customer-cell");
    customerCell.appendChild(el("strong", order.customerName || "—"));
    if (order.phone) customerCell.appendChild(el("small", order.phone));
    const productsCell = el("td");
    productsCell.appendChild(el("div", orderProductsSummary(order), "order-products-summary"));
    const quantity = items.reduce(function (total, item) { return total + (Number(item.qty) || 0); }, 0);
    const quantityCell = el("td", String(quantity));
    const subtotalCell = el("td", displayOrderAmount(order.subtotal));
    const deliveryPending = order.deliveryMethod === "Home Delivery" && !order.deliveryChargeConfirmed;
    const deliveryCell = el("td", deliveryPending ? "To be confirmed" : displayOrderAmount(order.deliveryCharge));
    const totalCell = el("td", deliveryPending || order.totalAmount === null ? "To be confirmed" : displayOrderAmount(order.totalAmount));
    const paymentCell = el("td", null, "order-payment-cell");
    paymentCell.appendChild(el("strong", order.paymentMethod || "—"));
    if (order.paymentStatus) paymentCell.appendChild(el("small", order.paymentStatus));
    const statusCell = el("td");
    statusCell.appendChild(orderStatusPill(order.status));
    const actionsCell = el("td");
    const details = el("button", "View details", "table-action");
    details.type = "button";
    details.addEventListener("click", function () { openOrderDetails(order); });
    actionsCell.appendChild(details);
    row.append(
      idCell, dateCell, customerCell, productsCell, quantityCell, subtotalCell,
      deliveryCell, totalCell, paymentCell, statusCell, actionsCell
    );
    body.appendChild(row);
  });
  orderList.slice(0, 5).forEach(function (order) {
    const item = el("article", null, "recent-order");
    const main = el("div", null, "recent-order-main");
    main.append(el("strong", "Order #" + order.id), el("small", formatOrderDate(order.createdAt)));
    item.append(main, el("div", orderProductsSummary(order), "recent-order-products"), orderStatusPill(order.status));
    item.addEventListener("click", function () { openOrderDetails(order); });
    item.tabIndex = 0;
    item.setAttribute("role", "button");
    item.setAttribute("aria-label", "View order " + order.id);
    item.addEventListener("keydown", function (event) {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openOrderDetails(order);
      }
    });
    recent.appendChild(item);
  });
  $("recentOrdersState").hidden = true;
  recent.hidden = false;
  updateOrdersPagination();
}

function csvCell(value) {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[\s]*[=+\-@]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

async function exportOrdersCsv() {
  const button = $("exportOrders");
  button.disabled = true;
  const originalText = button.textContent;
  button.textContent = "Preparing…";
  try {
    const orders = [];
    for (let offset = 0; offset < totalOrdersCount; offset += 50) {
      const response = await adminFetch("/api/admin/orders?offset=" + offset);
      if (!response.ok) throw new Error(await apiErrorMessage(response, "export orders"));
      const page = await response.json();
      if (!Array.isArray(page)) throw new Error("The orders API returned an invalid response.");
      orders.push.apply(orders, page);
      if (page.length < 50) break;
    }
    const columns = ["Order ID", "Created", "Customer", "Email", "Phone", "Address", "Items", "Subtotal", "Delivery charge", "Total", "Payment method", "Payment status", "Order status"];
    const rows = [columns].concat(orders.map(function (order) {
      const items = (Array.isArray(order.items) ? order.items : []).map(function (item) {
        return (item.qty || 0) + " x " + (item.name || "Product");
      }).join("; ");
      return [
        order.id, order.createdAt, order.customerName, order.email, order.phone,
        order.address, items, order.subtotal, order.deliveryCharge, order.totalAmount,
        order.paymentMethod, order.paymentStatus, order.status,
      ];
    }));
    const csv = rows.map(function (row) { return row.map(csvCell).join(","); }).join("\r\n");
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = el("a");
    link.href = url;
    link.download = "alfa-orders-" + new Date().toISOString().slice(0, 10) + ".csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    setGlobalMessage("Exported " + orders.length.toLocaleString("en-IN") + " orders to CSV.");
  } catch (error) {
    setGlobalMessage(error.message || "Could not export orders.", true);
  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
}

function updateOrdersPagination() {
  const pagination = $("ordersPagination");
  pagination.hidden = totalOrdersCount <= 50 && ordersOffset === 0;
  const first = orderList.length && totalOrdersCount ? ordersOffset + 1 : 0;
  const last = orderList.length ? Math.min(ordersOffset + orderList.length, totalOrdersCount) : 0;
  $("ordersPageLabel").textContent = orderList.length
    ? "Showing " + first + "–" + last + " of " + totalOrdersCount.toLocaleString("en-IN") + " orders"
    : totalOrdersCount.toLocaleString("en-IN") + " total orders";
  $("previousOrdersPage").disabled = ordersOffset === 0;
  $("nextOrdersPage").disabled = ordersOffset + orderList.length >= totalOrdersCount || orderList.length < 50;
}

function openOrderDetails(order) {
  selectedOrder = order;
  $("orderModalTitle").textContent = "Order #" + order.id;
  $("orderDetailDate").textContent = formatOrderDate(order.createdAt);
  $("orderDetailCustomer").textContent = order.customerName || "—";
  $("orderDetailContact").textContent = [order.phone, order.email].filter(Boolean).join(" · ") || "—";
  $("orderDetailAddress").textContent = [
    order.address,
    [order.city, order.district, order.state, order.pincode].filter(Boolean).join(", "),
  ].filter(Boolean).join(", ") || "—";
  $("orderDetailDelivery").textContent = order.deliveryMethod || "—";
  $("orderDetailPayment").textContent = order.paymentMethod || "—";
  $("orderDetailPaymentStatus").textContent = order.paymentStatus || "Pending";
  $("orderDetailSubtotal").textContent = displayOrderAmount(order.subtotal);
  const deliveryPending = order.deliveryMethod === "Home Delivery" && !order.deliveryChargeConfirmed;
  $("orderDetailDeliveryCharge").textContent = deliveryPending ? "To be confirmed" : displayOrderAmount(order.deliveryCharge);
  $("orderDetailTotal").textContent = deliveryPending || order.totalAmount === null ? "To be confirmed" : displayOrderAmount(order.totalAmount);
  $("deliveryChargeInput").value = order.deliveryChargeConfirmed && order.deliveryCharge !== null
    ? String(order.deliveryCharge)
    : "";
  $("orderSubtotalInput").value = order.subtotal === null || order.subtotal === undefined
    ? ""
    : String(order.subtotal);
  $("orderSubtotalInput").disabled = order.deliveryMethod !== "Home Delivery";
  $("deliveryChargeInput").disabled = order.deliveryMethod !== "Home Delivery";
  $("saveDeliveryCharge").disabled = order.deliveryMethod !== "Home Delivery";
  $("deliveryChargeMessage").textContent = order.deliveryMethod === "Home Delivery"
    ? (deliveryPending ? "Delivery charge is not yet confirmed." : "Delivery charge confirmed.")
    : "Delivery charge is not applicable to store pickup.";
  $("deliveryChargeMessage").className = "status-text";
  const status = ORDER_STATUSES.includes(order.status) ? order.status : "Pending";
  $("orderDetailStatus").textContent = status;
  $("orderStatusSelect").value = status;
  $("orderStatusMessage").textContent = "";
  $("orderStatusMessage").className = "status-text";
  const list = $("orderDetailItems");
  list.replaceChildren();
  (Array.isArray(order.items) ? order.items : []).forEach(function (item) {
    const row = el("li");
    if (item.image) {
      const image = el("img", null, "order-history-image");
      image.src = item.image;
      image.alt = "";
      image.loading = "lazy";
      row.appendChild(image);
    }
    const name = el("span", item.name || "Product");
    name.className = "order-history-name";
    row.append(name, el("strong", "× " + item.qty));
    list.appendChild(row);
  });
  if (!list.children.length) list.appendChild(el("li", "No product details available."));
  $("saveOrderStatus").disabled = false;
  $("orderModal").hidden = false;
  $("orderStatusSelect").focus();
}

function closeOrderDetails() {
  $("orderModal").hidden = true;
  selectedOrder = null;
}

async function saveOrderStatus(event) {
  event.preventDefault();
  if (!selectedOrder) return;
  const status = $("orderStatusSelect").value;
  if (!ORDER_STATUSES.includes(status)) {
    $("orderStatusMessage").textContent = "Select a valid order status.";
    $("orderStatusMessage").className = "status-text error";
    return;
  }
  const button = $("saveOrderStatus");
  const orderId = selectedOrder.id;
  button.disabled = true;
  $("orderStatusMessage").textContent = "Saving order status...";
  $("orderStatusMessage").className = "status-text";
  try {
    const res = await adminFetch("/api/admin/orders/" + encodeURIComponent(selectedOrder.id) + "/status", {
      method: "PATCH",
      body: JSON.stringify({ status: status }),
    });
    if (!res.ok) throw new Error(await apiErrorMessage(res, "update order status"));
    selectedOrder.status = status;
    renderOrders();
    closeOrderDetails();
    setGlobalMessage("Order #" + orderId + " status updated.");
    await Promise.all([loadOrderSummary(), loadOrders()]);
  } catch (err) {
    $("orderStatusMessage").textContent = err.message || "Could not update order status.";
    $("orderStatusMessage").className = "status-text error";
  } finally {
    button.disabled = false;
  }
}

async function saveDeliveryCharge(event) {
  event.preventDefault();
  if (!selectedOrder) return;
  const input = $("deliveryChargeInput");
  const subtotalInput = $("orderSubtotalInput");
  if (!subtotalInput.reportValidity() || !input.reportValidity()) return;
  const charge = Number(input.value);
  const subtotal = Number(subtotalInput.value);
  if (!Number.isFinite(charge) || charge < 0 || charge > 99999999.99 ||
      !Number.isFinite(subtotal) || subtotal < 0 || subtotal > 99999999.99) {
    $("deliveryChargeMessage").textContent = "Enter valid non-negative product and delivery amounts.";
    $("deliveryChargeMessage").className = "status-text error";
    return;
  }
  const button = $("saveDeliveryCharge");
  button.disabled = true;
  $("deliveryChargeMessage").textContent = "Saving delivery charge...";
  $("deliveryChargeMessage").className = "status-text";
  try {
    const response = await adminFetch(
      "/api/admin/orders/" + encodeURIComponent(selectedOrder.id) + "/delivery-charge",
      { method: "PATCH", body: JSON.stringify({ subtotal: subtotal, deliveryCharge: charge }) }
    );
    if (!response.ok) throw new Error(await apiErrorMessage(response, "save delivery charge"));
    const updated = await response.json();
    Object.assign(selectedOrder, updated);
    const listedOrder = orderList.find(function (order) { return String(order.id) === String(updated.id); });
    if (listedOrder) Object.assign(listedOrder, updated);
    $("orderDetailDeliveryCharge").textContent = displayOrderAmount(updated.deliveryCharge);
    $("orderDetailSubtotal").textContent = displayOrderAmount(updated.subtotal);
    $("orderDetailTotal").textContent = updated.totalAmount === null
      ? "To be confirmed"
      : displayOrderAmount(updated.totalAmount);
    $("deliveryChargeMessage").textContent = updated.totalAmount === null
      ? "Delivery charge saved. Product pricing is still to be confirmed."
      : "Delivery charge and order total confirmed.";
    $("deliveryChargeMessage").className = "status-text";
    renderOrders();
    setGlobalMessage("Delivery charge saved for order #" + updated.id + ".");
  } catch (error) {
    $("deliveryChargeMessage").textContent = error.message || "Could not save delivery charge.";
    $("deliveryChargeMessage").className = "status-text error";
  } finally {
    button.disabled = false;
  }
}

function addDynamicRow(type, key, value) {
  const row = el("div", null, "dynamic-row");
  if (type === "feature") {
    const input = el("input", null, "feature-input");
    input.type = "text";
    input.maxLength = 240;
    input.placeholder = "Describe a key product feature";
    input.value = value || "";
    input.setAttribute("aria-label", "Product feature");
    input.addEventListener("input", updatePreview);
    row.appendChild(input);
  } else {
    const keyInput = el("input", null, "spec-key");
    keyInput.type = "text";
    keyInput.maxLength = 80;
    keyInput.placeholder = "Specification";
    keyInput.value = key || "";
    keyInput.setAttribute("aria-label", "Specification name");
    const valueInput = el("input", null, "spec-value");
    valueInput.type = "text";
    valueInput.maxLength = 160;
    valueInput.placeholder = "Value";
    valueInput.value = value || "";
    valueInput.setAttribute("aria-label", "Specification value");
    row.append(keyInput, valueInput);
  }
  const remove = el("button", "×", "remove-row");
  remove.type = "button";
  remove.setAttribute("aria-label", "Remove row");
  remove.addEventListener("click", function () { row.remove(); });
  row.appendChild(remove);
  $(type === "feature" ? "featuresList" : "specsList").appendChild(row);
}

function renderImages() {
  const list = $("imageList");
  list.replaceChildren();
  if (!editorImages.length) {
    list.appendChild(el("div", "No images added yet.", "image-empty"));
    updatePreview();
    return;
  }
  editorImages.forEach(function (url, index) {
    const item = el("div", null, "image-item");
    const img = el("img");
    img.src = url;
    img.alt = "Product image " + (index + 1);
    const select = el("button", index === mainImageIndex ? "Main image" : "Set as main", "image-main");
    select.type = "button";
    select.addEventListener("click", function () {
      mainImageIndex = index;
      renderImages();
    });
    const remove = el("button", "×", "image-remove");
    remove.type = "button";
    remove.setAttribute("aria-label", "Remove image " + (index + 1));
    remove.addEventListener("click", function () {
      editorImages.splice(index, 1);
      if (mainImageIndex >= editorImages.length) mainImageIndex = Math.max(0, editorImages.length - 1);
      else if (index < mainImageIndex) mainImageIndex--;
      renderImages();
    });
    item.append(img, select, remove);
    list.appendChild(item);
  });
  updatePreview();
}

function clearEditor() {
  $("productForm").reset();
  $("productId").value = "";
  $("featuresList").replaceChildren();
  $("specsList").replaceChildren();
  editorImages = [];
  mainImageIndex = 0;
  $("editorStatus").textContent = "";
  $("editorStatus").className = "status-text";
  $("imageUpload").value = "";
  renderImages();
  updatePreview();
}

function openEditor(product) {
  clearEditor();
  editingProduct = Boolean(product);
  $("editorTitle").textContent = editingProduct ? "Edit product" : "Add product";
  $("saveProduct").textContent = editingProduct ? "Save changes" : "Save product";
  if (product) {
    $("productId").value = product.id || "";
    $("productName").value = product.name || "";
    $("productBrand").value = product.brand || "";
    renderCategorySelect(product.category || "");
    $("productDescription").value = product.description || "";
    $("productPrice").value = product.price === null || product.price === undefined ? "" : product.price;
    $("productOldPrice").value = product.oldPrice === null || product.oldPrice === undefined ? "" : product.oldPrice;
    $("productPriceNote").value = product.priceNote || "";
    $("productCapacity").value = product.capacity || "";
    $("productAccuracy").value = product.accuracy || "";
    $("productUsedFor").value = product.usedFor || "";
    (product.features || []).forEach(function (feature) { addDynamicRow("feature", "", feature); });
    Object.keys(product.specs || {}).forEach(function (key) { addDynamicRow("spec", key, product.specs[key]); });
    editorImages = imageUrls(product);
    mainImageIndex = Math.max(0, editorImages.indexOf(product.image));
    renderImages();
  }
  $("cloudName").value = localStorage.getItem(CLOUD_NAME_KEY) || CLOUD_NAME_DEFAULT;
  $("uploadPreset").value = localStorage.getItem(UPLOAD_PRESET_KEY) || UPLOAD_PRESET_DEFAULT;
  updatePreview();
  $("editorModal").hidden = false;
  $("productName").focus();
}

function closeEditor() {
  $("editorModal").hidden = true;
}

function updatePreview() {
  $("previewName").textContent = $("productName").value.trim() || "Product name";
  $("previewDescription").textContent = $("productDescription").value.trim() || "Your product description will appear here.";
  $("previewCategory").textContent = categoryLabel($("productCategory").value).toUpperCase();
  const price = $("productPrice").value;
  $("previewPrice").textContent = price ? displayPrice(Number(price)) : "Price on request";
  const oldPrice = $("productOldPrice").value;
  $("previewOldPrice").hidden = !oldPrice;
  $("previewOldPrice").textContent = oldPrice ? displayPrice(Number(oldPrice)) : "";
  const image = $("previewImage");
  const placeholder = $("previewImageWrap").querySelector(".preview-placeholder");
  const src = editorImages[mainImageIndex];
  image.hidden = !src;
  placeholder.hidden = Boolean(src);
  image.src = src || "";
  image.alt = $("productName").value.trim() || "Product preview";
}

function collectProduct() {
  const name = $("productName").value.trim();
  const id = $("productId").value.trim() || name.toLowerCase()
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60).replace(/-$/g, "");
  const features = Array.from($("featuresList").querySelectorAll(".feature-input"))
    .map(function (input) { return input.value.trim(); }).filter(Boolean);
  const specs = {};
  $("specsList").querySelectorAll(".dynamic-row").forEach(function (row) {
    const key = row.querySelector(".spec-key").value.trim();
    const value = row.querySelector(".spec-value").value.trim();
    if (key && value) specs[key] = value;
  });
  const orderedImages = editorImages.length
    ? editorImages.slice(mainImageIndex).concat(editorImages.slice(0, mainImageIndex))
    : [];
  const product = {
    id: id,
    name: name,
    brand: $("productBrand").value.trim(),
    category: $("productCategory").value,
    description: $("productDescription").value.trim(),
    price: $("productPrice").value === "" ? null : Number($("productPrice").value),
    oldPrice: $("productOldPrice").value === "" ? null : Number($("productOldPrice").value),
    priceNote: $("productPriceNote").value.trim(),
    capacity: $("productCapacity").value.trim(),
    accuracy: $("productAccuracy").value.trim(),
    usedFor: $("productUsedFor").value.trim(),
    features: features,
    specs: specs,
    images: orderedImages,
    image: orderedImages[0] || "",
    stock: $("productStock").value === "" ? 0 : Number($("productStock").value),
  };
  if (product.price === null) delete product.price;
  if (product.oldPrice === null) delete product.oldPrice;
  return product;
}

async function saveProduct(event) {
  event.preventDefault();
  if (!$("productForm").reportValidity()) return;
  const product = collectProduct();
  if (!product.name) {
    $("productName").focus();
    return;
  }
  if (!product.id) {
    $("editorStatus").textContent = "Enter a name with at least one letter or number.";
    $("editorStatus").className = "status-text error";
    return;
  }
  const button = $("saveProduct");
  button.disabled = true;
  $("editorStatus").textContent = "Saving product...";
  $("editorStatus").className = "status-text";
  try {
    const path = editingProduct
      ? "/api/admin/products/" + encodeURIComponent(product.id)
      : "/api/admin/products";
    const res = await adminFetch(path, {
      method: editingProduct ? "PUT" : "POST",
      body: JSON.stringify(product),
    });
    if (!res.ok) throw new Error(await apiErrorMessage(res, "save this product"));
    closeEditor();
    if (await loadProducts()) setGlobalMessage(editingProduct ? "Product updated." : "Product added.");
  } catch (err) {
    $("editorStatus").textContent = err.message || "Could not save product.";
    $("editorStatus").className = "status-text error";
  } finally {
    button.disabled = false;
  }
}

async function deleteProduct(product, button) {
  if (!await confirmAdminAction('Permanently delete "' + (product.name || "this product") + '" from the catalogue? This cannot be undone. Finished orders will keep the product name and image in their history.', "Delete permanently")) return;
  const previousText = button.textContent;
  button.disabled = true;
  button.textContent = "Deleting…";
  try {
    const res = await adminFetch("/api/admin/products/" + encodeURIComponent(product.id), { method: "DELETE" });
    if (!res.ok) throw new Error(await apiErrorMessage(res, "delete this product"));
    const deleted = await res.json();
    if (deleted) setGlobalMessage("Product deleted.");
    if (await loadProducts()) setGlobalMessage("Product deleted.");
  } catch (err) {
    setGlobalMessage(err.message || "Could not delete product.", true);
  } finally {
    if (button.isConnected) {
      button.disabled = false;
      button.textContent = previousText;
    }
  }
}

async function setProductVisibility(product, isActive, button) {
  const action = isActive ? "show" : "archive";
  const message = isActive
    ? 'Show "' + (product.name || "this product") + '" in the public catalogue?'
    : 'Hide "' + (product.name || "this product") + '" from the public catalogue? Existing orders and order history will be preserved.';
  if (!await confirmAdminAction(message, isActive ? "Show product" : "Hide product")) return;
  const previousText = button.textContent;
  button.disabled = true;
  button.textContent = isActive ? "Showing…" : "Archiving…";
  try {
    const res = await adminFetch("/api/admin/products/" + encodeURIComponent(product.id) + "/visibility", {
      method: "PATCH",
      body: JSON.stringify({ isActive: isActive }),
    });
    if (!res.ok) throw new Error(await apiErrorMessage(res, action + " this product"));
    if (await loadProducts()) setGlobalMessage(isActive ? "Product is visible in the store." : "Product archived.");
  } catch (err) {
    setGlobalMessage(err.message || "Could not update product visibility.", true);
  } finally {
    if (button.isConnected) {
      button.disabled = false;
      button.textContent = previousText;
    }
  }
}

async function uploadImages(event) {
  const files = Array.from(event.target.files || []);
  if (!files.length) return;
  const cloudName = $("cloudName").value.trim();
  const preset = $("uploadPreset").value.trim();
  if (!cloudName || !preset) {
    $("editorStatus").textContent = "Enter your Cloudinary cloud name and unsigned preset before uploading.";
    $("editorStatus").className = "status-text error";
    event.target.value = "";
    return;
  }
  localStorage.setItem(CLOUD_NAME_KEY, cloudName);
  localStorage.setItem(UPLOAD_PRESET_KEY, preset);
  const uploadButton = $("imageUpload");
  uploadButton.disabled = true;
  $("editorStatus").textContent = "Uploading " + files.length + " image" + (files.length === 1 ? "" : "s") + "...";
  $("editorStatus").className = "status-text";
  try {
    for (const file of files) {
      if (!file.type.startsWith("image/")) throw new Error(file.name + " is not an image.");
      const data = new FormData();
      data.append("file", file);
      data.append("upload_preset", preset);
      const res = await fetch("https://api.cloudinary.com/v1_1/" + encodeURIComponent(cloudName) + "/image/upload", {
        method: "POST",
        body: data,
      });
      const result = await res.json();
      if (!res.ok || !result.secure_url) throw new Error(result.error && result.error.message ? result.error.message : "Cloudinary upload failed (" + res.status + ").");
      editorImages.push(result.secure_url);
      if (editorImages.length === 1) mainImageIndex = 0;
      renderImages();
    }
    $("editorStatus").textContent = files.length + " image" + (files.length === 1 ? "" : "s") + " uploaded.";
  } catch (err) {
    $("editorStatus").textContent = err.message || "Image upload failed.";
    $("editorStatus").className = "status-text error";
  } finally {
    uploadButton.disabled = false;
    event.target.value = "";
  }
}

function addImageUrl() {
  const input = $("imageUrl");
  const url = input.value.trim();
  if (!url) return;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error("Use an HTTP or HTTPS image URL.");
    editorImages.push(parsed.href);
    if (editorImages.length === 1) mainImageIndex = 0;
    input.value = "";
    renderImages();
  } catch (err) {
    $("editorStatus").textContent = err.message || "Enter a valid image URL.";
    $("editorStatus").className = "status-text error";
  }
}

function renderCustomers() {
  const body = $("customersBody");
  const state = $("customersState");
  body.replaceChildren();
  if (!customerList.length) {
    state.hidden = false;
    state.className = "panel-state";
    state.textContent = $("customerSearch").value.trim()
      ? "No customers match your search."
      : "No customer accounts have been created yet.";
    return;
  }
  state.hidden = true;
  customerList.forEach(function (customer) {
    const row = el("tr");
    const identity = el("td", null, "customer-identity");
    identity.append(el("strong", customer.name || "Unnamed customer"), el("small", customer.email || "—"));
    const joinedDate = new Date(customer.joinedAt);
    const joined = Number.isNaN(joinedDate.getTime()) ? "—" : joinedDate.toLocaleDateString("en-IN");
    const status = el("span", customer.isEnabled ? "Enabled" : "Disabled", "status-pill " + (customer.isEnabled ? "status-ready" : "status-cancelled"));
    const actions = el("td", null, "table-actions customer-actions");
    const toggle = el("button", customer.isEnabled ? "Disable" : "Enable", "table-action");
    toggle.type = "button";
    toggle.addEventListener("click", function () { updateCustomerStatus(customer, !customer.isEnabled); });
    const reset = el("button", "Set temp password", "table-action");
    reset.type = "button";
    reset.addEventListener("click", function () { resetCustomerPassword(customer); });
    actions.append(toggle, reset);
    row.append(identity, el("td", joined), el("td", Number(customer.ordersCount || 0).toLocaleString("en-IN")), el("td", null));
    row.lastChild.appendChild(status);
    row.appendChild(actions);
    body.appendChild(row);
  });
}

async function loadCustomers() {
  const requestId = ++customerSearchRequest;
  const state = $("customersState");
  state.hidden = false;
  state.className = "panel-state";
  state.textContent = "Loading customer accounts…";
  const query = $("customerSearch").value.trim();
  try {
    const response = await adminFetch("/api/admin/customers?q=" + encodeURIComponent(query));
    if (!response.ok) throw new Error(await apiErrorMessage(response, "load customer accounts"));
    const customers = await response.json();
    if (requestId !== customerSearchRequest) return;
    if (!Array.isArray(customers) || customers.some(function (customer) {
      return !customer || !Number.isSafeInteger(Number(customer.id)) || typeof customer.email !== "string";
    })) {
      throw new Error("The customer API returned an invalid response.");
    }
    customerList = customers;
    renderCustomers();
  } catch (error) {
    if (requestId !== customerSearchRequest) return;
    state.className = "panel-state error";
    state.textContent = (error.message || "Could not load customer accounts.") + " ";
    const retry = el("button", "Retry", "text-button");
    retry.type = "button";
    retry.addEventListener("click", loadCustomers);
    state.appendChild(retry);
  }
}

async function updateCustomerStatus(customer, isEnabled) {
  const verb = isEnabled ? "Enable" : "Disable";
  if (!await confirmAdminAction(verb + " customer account for " + customer.email + "?", verb + " account")) return;
  try {
    const response = await adminFetch("/api/admin/customers/" + encodeURIComponent(customer.id) + "/status", {
      method: "PATCH",
      body: JSON.stringify({ isEnabled: isEnabled }),
    });
    if (!response.ok) throw new Error(await apiErrorMessage(response, verb.toLowerCase() + " customer"));
    customer.isEnabled = isEnabled;
    renderCustomers();
    setGlobalMessage("Customer account " + (isEnabled ? "enabled." : "disabled."));
  } catch (error) {
    setGlobalMessage(error.message || "Could not update customer status.", true);
  }
}

async function resetCustomerPassword(customer) {
  if (!await confirmAdminAction("Set a temporary password for " + customer.email + "? Share the generated password securely.", "Set password")) return;
  if (!window.crypto || typeof window.crypto.getRandomValues !== "function") {
    setGlobalMessage("Secure password generation is unavailable in this browser.", true);
    return;
  }
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";
  const random = new Uint8Array(20);
  window.crypto.getRandomValues(random);
  const password = Array.from(random, function (value) { return alphabet[value % alphabet.length]; }).join("");
  try {
    const response = await adminFetch("/api/admin/customers/" + encodeURIComponent(customer.id) + "/password", {
      method: "PATCH",
      body: JSON.stringify({ password: password }),
    });
    if (!response.ok) throw new Error(await apiErrorMessage(response, "set temporary password"));
    setGlobalMessage("Temporary password for " + customer.email + ": " + password + " (copy and share securely)");
  } catch (error) {
    setGlobalMessage(error.message || "Could not set a temporary password.", true);
  }
}

const SERVICE_REQUEST_STATUSES = ["New", "Contacted", "Scheduled", "Completed", "Cancelled"];

async function loadServiceRequests() {
  const state = $("serviceRequestsState");
  const list = $("serviceRequestsList");
  state.hidden = false;
  state.className = "panel-state";
  state.textContent = "Loading service requests...";
  list.replaceChildren();
  try {
    const response = await adminFetch("/api/admin/service-requests");
    if (!response.ok) throw new Error(await apiErrorMessage(response, "load service requests"));
    const requests = await response.json();
    if (!Array.isArray(requests)) throw new Error("The service request API returned an invalid response.");
    serviceRequestList = requests;
    renderServiceRequests();
  } catch (error) {
    state.className = "panel-state error";
    state.textContent = (error.message || "Could not load service requests.") + " ";
    const retry = el("button", "Retry", "text-button");
    retry.type = "button";
    retry.addEventListener("click", loadServiceRequests);
    state.appendChild(retry);
  }
}

function renderServiceRequests() {
  const state = $("serviceRequestsState");
  const list = $("serviceRequestsList");
  list.replaceChildren();
  if (!serviceRequestList.length) {
    state.className = "panel-state";
    state.textContent = "No service requests have been received yet.";
    state.hidden = false;
    return;
  }
  state.hidden = true;
  serviceRequestList.forEach(function (request) {
    const card = el("article", null, "service-request-card");
    const top = el("div", null, "service-request-head");
    const identity = el("div");
    const priorityClass = request.status && request.status !== "New" ? "status-pill-" + String(request.status).toLowerCase() : "";
    identity.append(el("strong", request.serviceType || "Service request"), el("small", "Request #" + request.id + " · " + formatOrderDate(request.createdAt)));
    const status = el("span", request.status || "New", "status-pill " + (priorityClass || orderStatusClass(request.status || "New")));
    top.append(identity, status);
    card.appendChild(top);
    const contact = el("div", null, "service-request-contact");
    contact.append(el("strong", request.customerName || "—"), el("span", request.phone || "—"));
    if (request.email) contact.appendChild(el("span", request.email));
    // Display assignment (user_id) if available
    if (request.user_id) {
      const assignment = el("span", "Assigned to user " + request.user_id, "muted-text");
      contact.appendChild(assignment);
    }
    card.appendChild(contact);
    card.appendChild(el("p", request.message || "", "service-request-message"));
    const controls = el("div", null, "service-request-controls");
    const select = document.createElement("select");
    select.setAttribute("aria-label", "Status for service request " + request.id);
    SERVICE_REQUEST_STATUSES.forEach(function (value) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = value;
      select.appendChild(option);
    });
    select.value = SERVICE_REQUEST_STATUSES.includes(request.status) ? request.status : "New";
    const save = el("button", "Update status", "button button-secondary");
    save.type = "button";
    save.addEventListener("click", async function () {
      const previousText = save.textContent;
      save.disabled = true;
      save.textContent = "Saving…";
      try {
        const response = await adminFetch("/api/admin/service-requests/" + encodeURIComponent(request.id) + "/status", {
          method: "PATCH",
          body: JSON.stringify({ status: select.value }),
        });
        if (!response.ok) throw new Error(await apiErrorMessage(response, "update service request"));
        request.status = select.value;
        setGlobalMessage("Service request #" + request.id + " updated.");
        renderServiceRequests();
      } catch (error) {
        setGlobalMessage(error.message || "Could not update service request.", true);
        save.disabled = false;
        save.textContent = previousText;
      }
    });
    controls.append(select, save);
    card.appendChild(controls);
    // Enhanced detailed view on card click
    card.addEventListener("click", function (event) {
      // Don't trigger on button clicks (status save, etc.)
      if (event.target.tagName === "BUTTON" || event.target.parentElement.tagName === "BUTTON") return;
      // Show detailed view - scroll to and highlight the card
      const detailsDiv = el("div", null, "service-request-details");
      detailsDiv.innerHTML = `
        <strong>Service Type:</strong> ${request.serviceType || "—"}
        <br><strong>Request ID:</strong> #${request.id}
        <br><strong>Created:</strong> ${formatOrderDate(request.createdAt)}
        <br><strong>Customer:</strong> ${request.customerName || "—"}
        <br><strong>Phone:</strong> ${request.phone || "—"}
        <br><strong>Email:</strong> ${request.email || "—"}
        <br><strong>Message:</strong> ${request.message || "—"}
        <br><strong>Status:</strong> ${request.status || "New"}
        ${request.user_id ? `<br><strong>Assigned to user:</strong> ${request.user_id}` : ""}
      `;
      // Add to card header temporarily or show in a modal pattern
      const existing = card.querySelector(".service-request-details");
      if (existing) existing.remove();
      const detailsEl = el("div", detailsDiv.textContent, "service-request-details");
      detailsEl.style.marginTop = "10px";
      detailsEl.style.paddingTop = "10px";
      detailsEl.style.borderTop = "1px solid var(--muted)";
      card.insertBefore(detailsEl, controls);
    });
    list.appendChild(card);
  });
}

function switchView(view) {
  const dashboard = view === "dashboard";
  const catalogue = view === "catalogue";
  const orders = view === "orders";
  const serviceRequests = view === "service-requests";
  const customers = view === "customers";
  const settings = view === "settings";
  const appearance = view === "appearance";
  const appearanceSubView = view.startsWith("appearance-");

  $("dashboardView").hidden = !dashboard;
  $("catalogueView").hidden = !catalogue;
  $("ordersView").hidden = !orders;
  $("customersView").hidden = !customers;
  $("serviceRequestsView").hidden = !serviceRequests;
  $("settingsView").hidden = !settings;
  $("appearanceView").hidden = !appearance;
  document.querySelectorAll(".sub-view").forEach(function (subView) {
    subView.hidden = !appearanceSubView || subView.id !== view + "View";
  });

  $("pageTitle").textContent = dashboard ? "Overview" : orders ? "Orders" : customers ? "Customers" : serviceRequests ? "Service requests" : settings ? "Settings" : appearance ? "Website Appearance" : "Products";

  $("addProductTop").hidden = !catalogue;
  document.querySelectorAll(".nav-link").forEach(function (link) {
    link.classList.toggle("active", link.dataset.view === view);
  });

  // Handle appearance subnav visibility
  const appearanceNav = document.querySelector(".appearance-subnav");
  const notificationsOffersNav = document.querySelector(".notifications-offers-subnav");
  if (appearance || appearanceSubView) {
    if (appearanceNav) appearanceNav.hidden = false;
    if (notificationsOffersNav) notificationsOffersNav.hidden = true;
  } else {
    if (appearanceNav) appearanceNav.hidden = true;
    if (notificationsOffersNav) notificationsOffersNav.hidden = false;
  }

  // Update subnav links active state
  document.querySelectorAll(".subnav-link").forEach(function (link) {
    link.classList.toggle("active", link.dataset.view === view);
  });

  if (dashboard) {
    loadDashboardStats();
    $("statsPeriod").addEventListener("change", periodFilterChanged);
  }
  if (dashboard && ordersOffset !== 0) loadOrders(0);
  if (customers) loadCustomers();
  if (serviceRequests) loadServiceRequests();
  if (settings) {
    $("settingsCloudName").value = localStorage.getItem(CLOUD_NAME_KEY) || CLOUD_NAME_DEFAULT;
    $("settingsUploadPreset").value = localStorage.getItem(UPLOAD_PRESET_KEY) || UPLOAD_PRESET_DEFAULT;
  }

  // Load data for appearance views
  if (appearance) {
    loadAppearanceLanding();
  } else if (appearanceSubView) {
    const subView = view.replace("appearance-", "");
    loadAppearanceSubView("appearance-" + subView);
  }

  closeSidebar();
}

function closeSidebar() {
  $("appView").classList.remove("sidebar-open");
  $("sidebarToggle").setAttribute("aria-expanded", "false");
  $("sidebarToggle").setAttribute("aria-label", "Open admin navigation");
  $("sidebarScrim").hidden = true;
}

function openSidebar() {
  $("appView").classList.add("sidebar-open");
  $("sidebarToggle").setAttribute("aria-expanded", "true");
  $("sidebarToggle").setAttribute("aria-label", "Close admin navigation");
  $("sidebarScrim").hidden = false;
}

function saveSettings(event) {
  event.preventDefault();
  const cloudName = $("settingsCloudName").value.trim();
  const preset = $("settingsUploadPreset").value.trim();
  if (!cloudName || !preset) {
    $("settingsMessage").textContent = "Enter both a cloud name and upload preset.";
    $("settingsMessage").className = "status-text error";
    return;
  }
  localStorage.setItem(CLOUD_NAME_KEY, cloudName);
  localStorage.setItem(UPLOAD_PRESET_KEY, preset);
  $("cloudName").value = cloudName;
  $("uploadPreset").value = preset;
  $("settingsMessage").textContent = "Settings saved in this browser.";
  $("settingsMessage").className = "status-text";
  setGlobalMessage("Image upload settings saved.");
}

$("loginForm").addEventListener("submit", login);
$("logoutBtn").addEventListener("click", function () { showLogin(""); });
$("searchInput").addEventListener("input", renderProducts);
document.querySelectorAll("[data-product-status]").forEach(function (tab) {
  tab.addEventListener("click", function () {
    productStatusFilter = tab.dataset.productStatus;
    document.querySelectorAll("[data-product-status]").forEach(function (item) {
      const active = item === tab;
      item.classList.toggle("active", active);
      item.setAttribute("aria-pressed", active ? "true" : "false");
    });
    renderProducts();
  });
});
document.querySelector(".appearance-subnav")?.addEventListener("click", function (event) {
  const link = event.target.closest("[data-view]");
  if (!link) return;
  event.preventDefault();
  switchView(link.dataset.view);
});
$("adminGlobalSearch").addEventListener("input", function () {
  $("searchInput").value = $("adminGlobalSearch").value;
  renderProducts();
});
$("adminGlobalSearch").addEventListener("keydown", function (event) {
  if (event.key === "Enter") switchView("catalogue");
});
$("sidebarToggle").addEventListener("click", function () {
  if ($("appView").classList.contains("sidebar-open")) closeSidebar();
  else openSidebar();
});
$("sidebarScrim").addEventListener("click", closeSidebar);
$("newOrdersButton").addEventListener("click", function () {
  $("ordersStatusFilter").value = "Pending";
  $("ordersSearch").value = "";
  switchView("orders");
  loadOrders(0);
});
$("statsPeriod").addEventListener("change", loadDashboardStats);
$("ordersSearch").addEventListener("input", renderOrders);
$("ordersStatusFilter").addEventListener("change", renderOrders);
$("exportOrders").addEventListener("click", exportOrdersCsv);
$("customerSearch").addEventListener("input", function () {
  window.clearTimeout(customerSearchTimer);
  customerSearchTimer = window.setTimeout(loadCustomers, 250);
});
$("settingsForm").addEventListener("submit", saveSettings);
$("refreshOrders").addEventListener("click", function () { loadOrders(); });
$("refreshServiceRequests").addEventListener("click", loadServiceRequests);
$("previousOrdersPage").addEventListener("click", function () {
  loadOrders(Math.max(0, ordersOffset - 50));
});
$("nextOrdersPage").addEventListener("click", function () {
  if (ordersOffset + orderList.length < totalOrdersCount) loadOrders(ordersOffset + 50);
});
$("addProductTop").addEventListener("click", function () { openEditor(null); });
document.querySelectorAll("[data-add-product]").forEach(function (button) {
  button.addEventListener("click", function () { openEditor(null); });
});
$("closeEditor").addEventListener("click", closeEditor);
$("cancelEditor").addEventListener("click", closeEditor);
$("closeOrderModal").addEventListener("click", closeOrderDetails);
$("cancelOrderModal").addEventListener("click", closeOrderDetails);
$("orderStatusForm").addEventListener("submit", saveOrderStatus);
$("deliveryChargeForm").addEventListener("submit", saveDeliveryCharge);
$("orderModal").addEventListener("click", function (event) {
  if (event.target === $("orderModal")) closeOrderDetails();
});
$("editorModal").addEventListener("click", function (event) {
  if (event.target === $("editorModal")) closeEditor();
});
$("productForm").addEventListener("submit", saveProduct);
$("categoryForm").addEventListener("submit", addCategory);
$("addFeature").addEventListener("click", function () { addDynamicRow("feature", "", ""); });
$("addSpec").addEventListener("click", function () { addDynamicRow("spec", "", ""); });
$("imageUpload").addEventListener("change", uploadImages);
$("addImageUrl").addEventListener("click", addImageUrl);
["productName", "productDescription", "productCategory", "productPrice", "productOldPrice"].forEach(function (id) {
  $(id).addEventListener("input", updatePreview);
  $(id).addEventListener("change", updatePreview);
});
["cloudName", "uploadPreset"].forEach(function (id) {
  $(id).addEventListener("change", function () {
    localStorage.setItem(id === "cloudName" ? CLOUD_NAME_KEY : UPLOAD_PRESET_KEY, $(id).value.trim());
  });
});
$("productPrice").addEventListener("input", function () {
  const value = $("productPrice").value;
  const amount = Number(value);
  $("productPrice").setCustomValidity(
    value && (!Number.isFinite(amount) || amount < 0 || amount > 99999999)
      ? "Enter a price between 0 and 99,999,999, or leave this field blank."
      : ""
  );
});
document.querySelectorAll(".nav-link").forEach(function (link) {
  link.addEventListener("click", function (event) {
    event.preventDefault();
    switchView(link.dataset.view);
  });
});
document.querySelectorAll("[data-view-link]").forEach(function (button) {
  button.addEventListener("click", function () {
    switchView(button.dataset.viewLink);
  });
});
document.addEventListener("keydown", function (event) {
  if (event.key === "Escape" && !$("editorModal").hidden) closeEditor();
  if (event.key === "Escape" && !$("orderModal").hidden) closeOrderDetails();
  if (event.key === "Escape") closeSidebar();
});

// Website Appearance Studio Module

let appearanceSettings = {
  landing: {},
  carousel: { slides: [], settings: {} },
  header: {},
  theme: {},
  typography: {},
  productDisplay: {},
  footer: {},
  preview: { mode: "draft", viewport: "desktop" }
};

let activeAppearanceView = "appearance-carousel";

function showAppearanceSubnav() {
  const appearanceNav = document.querySelector(".appearance-subnav");
  const notificationsOffersNav = document.querySelector(".notifications-offers-subnav");
  if (appearanceNav) appearanceNav.hidden = false;
  if (notificationsOffersNav) notificationsOffersNav.hidden = true;
}

function hideAppearanceSubnav() {
  const appearanceNav = document.querySelector(".appearance-subnav");
  const notificationsOffersNav = document.querySelector(".notifications-offers-subnav");
  if (appearanceNav) appearanceNav.hidden = true;
  if (notificationsOffersNav) notificationsOffersNav.hidden = false;
}

async function loadAppearanceLanding() {
  // This view shows the module grid cards - no data loading needed
}

async function loadAppearanceSubView(view) {
  const isPreview = view === "appearance-preview";
  if (isPreview) {
    renderLivePreview();
    return;
  }

  const viewSection = view.replace("appearance-", "");
  const section = viewSection === "product-display" ? "product-display" : viewSection;
  try {
    const res = await adminFetch("/api/admin/appearance/" + section);
    if (res.ok) {
      const data = await res.json();

      // Carousel has different response structure: { slides, settings }
      if (section === "carousel") {
        appearanceSettings.carousel.slides = data.slides || [];
        appearanceSettings.carousel.settings = data.settings || {};
        if (data.draft?.slides) appearanceSettings.carousel.slides = data.draft.slides;
        renderCarouselManager();
      } else {
        const settingsKey = section === "product-display" ? "productDisplay" : section;
        if (data.draft) appearanceSettings[settingsKey] = { ...appearanceSettings[settingsKey], ...data.draft };
        renderAppearanceSubView(view, data.published || {}, data.draft || {});
      }
    } else {
      renderEmptyAppearanceSubView(view);
    }
  } catch (err) {
    renderEmptyAppearanceSubView(view);
  }
}

function renderAppearanceSubView(view) {
  if (view === "appearance-landing") renderLandingEditor();
  if (view === "appearance-header") renderHeaderEditor();
  if (view === "appearance-theme") renderThemeCustomizer();
  if (view === "appearance-typography") renderTypographyEditor();
  if (view === "appearance-product-display") renderProductDisplayEditor();
  if (view === "appearance-footer") renderFooterEditor();
  renderLivePreview();
}

function renderEmptyAppearanceSubView(view) {
  const container = $(view + "View");
  if (container) {
    const emptyState = container.querySelector(".empty-state");
    if (emptyState) emptyState.hidden = false;
  }
}

// Save draft for a section
async function saveAppearanceDraft(section, settings) {
  try {
    const res = await adminFetch("/api/admin/appearance/" + section + "/draft", {
      method: "PATCH",
      body: JSON.stringify({ settings })
    });
    if (res.ok) {
      setGlobalMessage("Draft saved");
      const settingsKey = section === "product-display" ? "productDisplay" : section;
      appearanceSettings[settingsKey] = { ...appearanceSettings[settingsKey], ...settings };
      return true;
    } else {
      const err = await res.json().catch(() => ({}));
      setGlobalMessage(err.error || "Failed to save draft", true);
      return false;
    }
  } catch (err) {
    setGlobalMessage("Network error while saving draft", true);
    return false;
  }
}

// Publish settings for a section
async function publishAppearance(section) {
  try {
    const settingsKey = section === "product-display" ? "productDisplay" : section;
    const settings = appearanceSettings[settingsKey] || {};
    if (!await saveAppearanceDraft(section, settings)) return null;
    const res = await adminFetch("/api/admin/appearance/" + section + "/publish", {
      method: "POST",
      body: JSON.stringify({ settings })
    });
    if (res.ok) {
      const data = await res.json();
      setGlobalMessage("Published");
      if (data.history) {
        // Update history display if needed
      }
      return data;
    } else {
      const err = await res.json().catch(() => ({}));
      setGlobalMessage(err.error || "Failed to publish", true);
      return null;
    }
  } catch (err) {
    setGlobalMessage("Network error while publishing", true);
    return null;
  }
}

// Get version history for a section
async function loadAppearanceHistory(section) {
  try {
    const res = await adminFetch("/api/admin/appearance/" + section + "/history");
    if (res.ok) {
      const data = await res.json();
      const history = data.history || [];
      return {
        section: data.section,
        history: history,
        latestVersion: history.length > 0 ? Math.max(...history.map(h => h.version)) : 1
      };
    }
  } catch (err) {
    console.error("Failed to load history:", err);
  }
  return { section, history: [], latestVersion: 1 };
}

// Restore a specific version for a section
async function restoreAppearanceVersion(section, version) {
  try {
    const res = await adminFetch("/api/admin/appearance/" + section + "/rollback", {
      method: "POST",
      body: JSON.stringify({ version })
    });
    if (res.ok) {
      const data = await res.json();
      setGlobalMessage("Version " + data.rolledBackTo + " restored, new draft saved");
      // Reload the section to show new draft
      await loadAppearanceSubView("appearance-" + section);
      return true;
    } else {
      const err = await res.json().catch(() => ({}));
      setGlobalMessage(err.error || "Failed to restore version", true);
      return false;
    }
  } catch (err) {
    setGlobalMessage("Network error while restoring", true);
    return false;
  }
}

function renderLandingEditor() {
  const settings = appearanceSettings.landing || {};
  const hero = settings.hero || {};
  const about = settings.about || {};
  const sections = settings.sections || {};
  $("landingHeroEyebrow").value = hero.eyebrow || "ALFA SYSTEMS · Weighing solutions";
  $("landingHeroHeading").value = hero.heading || "Reliable weighing for demanding work.";
  $("landingHeroDescription").value = hero.description || "Explore robust platform scales backed by practical advice, delivery across Kerala and dependable after-sales support.";
  $("landingHeroCtaText").value = hero.ctaText || "Explore platform scales";
  $("landingHeroCtaUrl").value = hero.ctaUrl || "product.html?id=tvs-platform";
  $("landingAboutHeading").value = about.heading || "Practical equipment, backed by experience";
  $("landingAboutDescription").value = about.description || "ALFA SYSTEMS has been serving customers for 5 years, backed by 18 years of industry experience. We focus on weighing solutions and the support that helps customers use and maintain their equipment.";
  $("landingAboutCtaText").value = about.ctaText || "About ALFA SYSTEMS";
  $("landingAboutCtaUrl").value = about.ctaUrl || "about.html";
  $("landingShowProducts").checked = sections.products !== false;
  $("landingShowTrust").checked = sections.trust !== false;
  $("landingShowCategories").checked = sections.categories !== false;
  $("landingShowServices").checked = sections.services !== false;
  $("landingShowAbout").checked = sections.about !== false;
  $("landingFeaturedCount").value = Number(settings.featuredProductCount || 0);
  const order = Array.isArray(settings.sectionOrder) ? settings.sectionOrder : ["products", "trust", "categories", "about", "services"];
  const labels = { products: "Featured Products", trust: "Business Strengths", categories: "Categories", about: "About", services: "Services" };
  const list = $("landingSectionOrder");
  list.replaceChildren();
  order.filter(key => labels[key]).forEach((key, index, entries) => {
    const item = document.createElement("li");
    item.dataset.section = key;
    const label = document.createElement("span");
    label.textContent = labels[key];
    const up = document.createElement("button");
    up.type = "button";
    up.textContent = "Up";
    up.disabled = index === 0;
    up.dataset.orderMove = "-1";
    const down = document.createElement("button");
    down.type = "button";
    down.textContent = "Down";
    down.disabled = index === entries.length - 1;
    down.dataset.orderMove = "1";
    item.append(label, up, down);
    list.appendChild(item);
  });
}

function collectLandingEditor() {
  appearanceSettings.landing = {
    hero: {
      eyebrow: $("landingHeroEyebrow").value.trim(),
      heading: $("landingHeroHeading").value.trim(),
      description: $("landingHeroDescription").value.trim(),
      ctaText: $("landingHeroCtaText").value.trim(),
      ctaUrl: $("landingHeroCtaUrl").value.trim()
    },
    about: {
      heading: $("landingAboutHeading").value.trim(),
      description: $("landingAboutDescription").value.trim(),
      ctaText: $("landingAboutCtaText").value.trim(),
      ctaUrl: $("landingAboutCtaUrl").value.trim()
    },
    sections: {
      products: $("landingShowProducts").checked,
      trust: $("landingShowTrust").checked,
      categories: $("landingShowCategories").checked,
      services: $("landingShowServices").checked,
      about: $("landingShowAbout").checked
    },
    sectionOrder: Array.from($("landingSectionOrder").children).map(item => item.dataset.section),
    featuredProductCount: Math.max(0, Math.min(20, Number($("landingFeaturedCount").value) || 0))
  };
  return appearanceSettings.landing;
}

function renderAnnouncementMessages() {
  const header = appearanceSettings.header || {};
  const announcement = header.announcement || {};
  $("announcementEnabled").checked = announcement.enabled === true;
  $("announcementBgColor").value = /^#[0-9a-f]{6}$/i.test(announcement.backgroundColor || "") ? announcement.backgroundColor : "#176345";
  $("announcementTextColor").value = /^#[0-9a-f]{6}$/i.test(announcement.textColor || "") ? announcement.textColor : "#ffffff";
  const list = $("announcementMessages");
  list.replaceChildren();
  (Array.isArray(announcement.messages) ? announcement.messages : []).forEach((message, index) => {
    const row = document.createElement("div");
    row.className = "announcement-message";
    const fields = document.createElement("div");
    fields.className = "announcement-fields";
    const text = document.createElement("input");
    text.type = "text";
    text.value = message.text || "";
    text.placeholder = "Announcement text";
    text.setAttribute("aria-label", "Announcement text");
    const url = document.createElement("input");
    url.type = "url";
    url.value = message.url || "";
    url.placeholder = "Optional link (https:// or relative path)";
    url.setAttribute("aria-label", "Announcement link");
    fields.append(text, url);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "button button-secondary";
    remove.textContent = "Remove";
    remove.dataset.removeAnnouncement = String(index);
    row.append(fields, remove);
    list.appendChild(row);
  });
}

function getAppearanceImageUrl(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const url = new URL(value, window.location.href);
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function collectHeaderEditor() {
  const announcementRows = Array.from($("announcementMessages").children);
  appearanceSettings.header = {
    topBar: {
      phone: $("headerPhone").value.trim(),
      whatsapp: $("headerWhatsApp").value.trim(),
      offerText: $("headerOfferText").value.trim(),
      shopNowText: $("headerShopNowText").value.trim(),
      shopNowUrl: $("headerShopNowUrl").value.trim(),
      showPhone: $("headerShowPhone").checked,
      showWhatsApp: $("headerShowWhatsApp").checked,
      showOffer: $("headerShowOffer").checked,
      showShopNow: $("headerShowShopNow").checked
    },
    navbar: {
      logoUrl: appearanceSettings.header.navbar?.logoUrl || "",
      logoAlt: $("headerLogoAlt").value.trim(),
      searchPlaceholder: $("headerSearchPlaceholder").value.trim(),
      navIcons: {
        home: $("navIconHome").checked,
        products: $("navIconProducts").checked,
        services: $("navIconServices").checked,
        orders: $("navIconOrders").checked,
        account: $("navIconAccount").checked,
        cart: $("navIconCart").checked
      }
    },
    announcement: {
      enabled: $("announcementEnabled").checked,
      backgroundColor: $("announcementBgColor").value,
      textColor: $("announcementTextColor").value,
      messages: announcementRows.map(row => ({
        text: row.querySelector("input[type='text']").value.trim(),
        url: row.querySelector("input[type='url']").value.trim()
      })).filter(message => message.text)
    }
  };
  return appearanceSettings.header;
}

function collectThemeEditor() {
  const variables = {};
  Object.assign(variables, getThemeVariables(), appearanceSettings.theme?.custom?.variables || {});
  document.querySelectorAll("#customPaletteFields input[type='color']").forEach(input => {
    variables[input.dataset.var] = input.value;
  });
  appearanceSettings.theme = {
    ...(appearanceSettings.theme || {}),
    custom: { ...(appearanceSettings.theme?.custom || {}), variables }
  };
  return appearanceSettings.theme;
}

function collectTypographyEditor() {
  appearanceSettings.typography = {
    displayFont: { family: $("typographyDisplayFont").value, customUrl: $("typographyDisplayFontCustom").querySelector("input").value.trim() },
    uiFont: { family: $("typographyUIFont").value, customUrl: $("typographyUIFontCustom").querySelector("input").value.trim() },
    scale: {
      base: $("typographyBaseSize").value.trim(),
      ratio: Number($("typographyRatio").value) || 1.25,
      fluid: $("typographyFluid").checked,
      clampMin: $("typographyClampMin").value.trim(),
      clampMax: $("typographyClampMax").value.trim()
    },
    headings: {
      h1: { size: $("typographyH1Size").value.trim(), weight: Number($("typographyH1Weight").value) || 700, lineHeight: Number($("typographyH1LineHeight").value) || 1.2, letterSpacing: $("typographyH1LetterSpacing").value.trim() },
      h2: { size: $("typographyH2Size").value.trim(), weight: Number($("typographyH2Weight").value) || 700, lineHeight: Number($("typographyH2LineHeight").value) || 1.15, letterSpacing: $("typographyH2LetterSpacing").value.trim() },
      h3: { size: $("typographyH3Size").value.trim(), weight: Number($("typographyH3Weight").value) || 600, lineHeight: Number($("typographyH3LineHeight").value) || 1.25, letterSpacing: $("typographyH3LetterSpacing").value.trim() }
    },
    body: { size: $("typographyBodySize").value.trim(), lineHeight: Number($("typographyBodyLineHeight").value) || 1.65, letterSpacing: $("typographyBodyLetterSpacing").value.trim() },
    buttons: { size: $("typographyButtonSize").value.trim(), weight: Number($("typographyButtonWeight").value) || 750, letterSpacing: $("typographyButtonLetterSpacing").value.trim() }
  };
  return appearanceSettings.typography;
}

function collectProductDisplayEditor() {
  appearanceSettings.productDisplay = {
    layout: $("productLayout").value,
    cardsPerRow: {
      desktop: Number($("productCardsPerRowDesktop").value) || 3,
      tablet: Number($("productCardsPerRowTablet").value) || 2,
      mobile: Number($("productCardsPerRowMobile").value) || 1,
      wide: Number($("productCardsPerRowWide").value) || 4
    },
    productCount: Math.max(0, Math.min(100, Number($("productCount").value) || 0)),
    imageAspectRatio: $("productImageAspectRatio").value,
    cardStyle: $("productCardStyle").value,
    hoverEffect: $("productHoverEffect").value,
    show: {
      price: $("showPrice").checked,
      oldPrice: $("showOldPrice").checked,
      badge: $("showBadge").checked,
      wishlist: $("showWishlist").checked,
      brand: $("showBrand").checked,
      rating: $("showRating").checked
    },
    askPriceText: $("askPriceText").value.trim(),
    askPriceProductPageText: $("askPriceProductPageText").value.trim(),
    quickViewEnabled: $("quickViewEnabled").checked
  };
  return appearanceSettings.productDisplay;
}

function collectFooterEditor() {
  const existing = appearanceSettings.footer || {};
  const columns = Array.from($("footerColumns").children).map(column => ({
    title: column.querySelector("[data-footer-column-title]").value.trim(),
    links: Array.from(column.querySelectorAll(".column-links-list > .column-link-row")).map(row => ({
      text: row.querySelector("[data-footer-link-text]").value.trim(),
      url: row.querySelector("[data-footer-link-url]").value.trim()
    })).filter(link => link.text)
  })).filter(column => column.title || column.links.length);
  const socialLinks = Array.from($("footerSocialIcons").children).map(row => ({
    platform: row.querySelector("[data-social-platform]").value,
    url: row.querySelector("[data-social-url]").value.trim()
  })).filter(item => item.url);
  appearanceSettings.footer = {
    ...existing,
    enabled: $("footerEnabled").checked,
    brand: {
      ...existing.brand,
      logoUrl: existing.brand?.logoUrl || "",
      logoAlt: $("footerLogoAlt").value.trim(),
      tagline: $("footerTagline").value.trim()
    },
    columns,
    socialLinks,
    contact: {
      phone: $("footerPhone").value.trim(),
      email: $("footerEmail").value.trim(),
      address: $("footerAddress").value.trim()
    },
    copyright: $("footerCopyright").value.trim(),
    disclaimer: $("footerDisclaimer").value.trim(),
    styles: {
      backgroundColor: $("footerBgColor").value,
      textColor: $("footerTextColor").value,
      linkColor: $("footerLinkColor").value,
      linkHoverColor: $("footerLinkHoverColor").value,
      borderColor: $("footerBorderColor").value
    }
  };
  return appearanceSettings.footer;
}

// Carousel rendering
async function loadCarouselSlides() {
  try {
    const res = await adminFetch("/api/admin/appearance/carousel/slides");
    if (!res.ok) throw new Error(await apiErrorMessage(res, "load carousel slides"));
    if (res.ok) {
      const data = await res.json();
      appearanceSettings.carousel.slides = data;
      renderCarouselManager();
      renderLivePreview();
    }
  } catch (err) {
    setGlobalMessage(err.message || "Failed to load carousel slides.", true);
  }
}

function renderCarouselManager() {
  const container = $("carouselSlidesList");
  if (!container) return;

  container.innerHTML = "";
  const slides = appearanceSettings.carousel.slides || [];

  if (slides.length === 0) {
    $("carouselEmptyState").hidden = false;
    return;
  }

  $("carouselEmptyState").hidden = true;

  slides.forEach((slide, index) => {
    const item = document.createElement("div");
    item.className = "sortable-slide-item";
    item.draggable = true;
    item.dataset.sortOrder = String(slide.sort_order);
    item.dataset.slideId = String(slide.id);
    const handle = el("div", "≡", "sortable-handle");
    handle.title = "Drag to reorder";
    const thumbnail = document.createElement("img");
    thumbnail.className = "slide-thumb";
    thumbnail.src = slide.image_url || "";
    thumbnail.alt = (slide.title || "Slide") + " " + (index + 1);
    const info = el("div", null, "slide-info");
    info.appendChild(el("h4", slide.eyebrow || "Slide " + (index + 1), "slide-title"));
    const meta = el("div", null, "slide-meta");
    meta.appendChild(el("span", slide.is_active ? "Active" : "Inactive", "slide-badge " + (slide.is_active ? "active" : "inactive")));
    meta.appendChild(el("span", "#" + slide.id));
    info.appendChild(meta);
    const actions = el("div", null, "slide-actions");
    [
      ["Edit", "edit", "button button-secondary"],
      ["Upload image", "upload", "button button-secondary"],
      ["Delete", "delete", "button button-danger"],
      [slide.is_active ? "Deactivate" : "Activate", "toggle", "button button-secondary"]
    ].forEach(([label, action, className]) => {
      const button = el("button", label, className);
      button.type = "button";
      button.dataset.action = action;
      button.dataset.slideId = String(slide.id);
      actions.appendChild(button);
    });
    const file = document.createElement("input");
    file.type = "file";
    file.accept = "image/*";
    file.hidden = true;
    file.dataset.slideUpload = String(slide.id);
    item.append(handle, thumbnail, info, actions, file);
    container.appendChild(item);
  });

  initDragAndDrop(container);
}

function initDragAndDrop(container) {
  if (container.dataset.dragHandlersAttached === "true") return;
  container.dataset.dragHandlersAttached = "true";
  let dragItem = null;

  container.addEventListener("dragstart", e => {
    const item = e.target.closest(".sortable-slide-item");
    if (item) {
      dragItem = item;
      item.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move";
    }
  });

  container.addEventListener("dragover", e => {
    e.preventDefault();
    const item = e.target.closest(".sortable-slide-item");
    if (item && item !== dragItem) {
      const rect = item.getBoundingClientRect();
      const above = e.clientY < rect.top + rect.height / 2;
      if (above) {
        item.after(dragItem);
      } else {
        item.before(dragItem);
      }
    }
  });

  container.addEventListener("drop", async e => {
    e.preventDefault();
    if (dragItem) {
      const slides = Array.from(container.querySelectorAll(".sortable-slide-item"));
      const updates = slides.map((item, index) => ({
        id: parseInt(item.dataset.slideId),
        sort_order: index
      }));
      try {
        const response = await adminFetch("/api/admin/appearance/carousel/slides/reorder", {
        method: "PATCH",
        body: JSON.stringify({ slides: updates })
      });
        if (!response.ok) throw new Error(await apiErrorMessage(response, "reorder carousel slides"));
        setGlobalMessage("Slides reordered");
        await loadCarouselSlides();
      } catch (error) {
        setGlobalMessage(error.message || "Could not reorder carousel slides.", true);
        renderCarouselManager();
      } finally {
        dragItem?.classList.remove("dragging");
      }
    }
    dragItem = null;
  });

  container.addEventListener("dragend", () => {
    if (dragItem) dragItem.classList.remove("dragging");
    dragItem = null;
  });

  container.addEventListener("click", event => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    event.stopPropagation();
    const action = button.dataset.action;
    const slideId = Number(button.dataset.slideId);
    if (action === "edit") openCarouselSlideEditor(slideId);
    if (action === "toggle") {
      const slide = appearanceSettings.carousel.slides.find(item => Number(item.id) === slideId);
      toggleSlideVisibility(slideId, slide ? !Boolean(slide.is_active) : false);
    }
    if (action === "delete") deleteCarouselSlide(slideId);
    if (action === "upload") container.querySelector(`[data-slide-upload="${slideId}"]`)?.click();
  });
  container.addEventListener("change", event => {
    const input = event.target.closest("[data-slide-upload]");
    if (input) uploadCarouselSlideImage(event, Number(input.dataset.slideUpload));
  });
}

async function openCarouselSlideEditor(slideId) {
  const slide = appearanceSettings.carousel.slides.find(s => s.id === slideId);
  if (!slide) return;
  const title = prompt("Slide title", slide.title || "");
  if (title === null) return;
  const subtitle = prompt("Slide description", slide.subtitle || "") ?? "";
  const ctaText = prompt("Primary button text", slide.cta_primary_text || "") ?? "";
  const ctaUrl = prompt("Primary button URL", slide.cta_primary_url || "") ?? "";
  const imageUrl = prompt("Image URL", slide.image_url || "") ?? "";
  const imageAlt = prompt("Image alt text", slide.image_alt || "") ?? "";
  const eyebrow = prompt("Eyebrow text", slide.eyebrow || "") ?? "";
  try {
    const res = await adminFetch("/api/admin/appearance/carousel/slides/" + slideId, {
      method: "PATCH",
      body: JSON.stringify({
        eyebrow,
        title,
        subtitle,
        cta_primary_text: ctaText,
        cta_primary_url: ctaUrl,
        image_url: imageUrl,
        image_alt: imageAlt
      })
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Failed to update slide");
    setGlobalMessage("Slide updated");
    await loadCarouselSlides();
  } catch (err) {
    setGlobalMessage(err.message || "Failed to update slide", true);
  }
}

async function deleteCarouselSlide(slideId) {
  const confirmed = await confirmAdminAction("Delete carousel slide #" + slideId + "? This cannot be undone.", "Delete slide");
  if (!confirmed) return;
  try {
    const res = await adminFetch("/api/admin/appearance/carousel/slides/" + slideId, { method: "DELETE" });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Failed to delete slide");
    setGlobalMessage("Slide deleted");
    await loadCarouselSlides();
  } catch (err) {
    setGlobalMessage(err.message || "Failed to delete slide", true);
  }
}

async function toggleSlideVisibility(id, visible) {
  try {
    const res = await adminFetch("/api/admin/appearance/carousel/slides/" + id + "/visibility", {
      method: "PATCH",
      body: JSON.stringify({ is_active: visible })
    });
    if (!res.ok) throw new Error(await apiErrorMessage(res, "update slide visibility"));
    setGlobalMessage((visible ? "Activated" : "Deactivated") + " slide #" + id);
    await loadCarouselSlides();
  } catch (err) {
    setGlobalMessage(err.message || "Failed to update slide", true);
  }
}

async function createCarouselSlide() {
  if ((appearanceSettings.carousel.slides || []).length >= 10) {
    setGlobalMessage("Maximum of 10 carousel slides allowed.", true);
    return;
  }
  const newSlide = {
    sort_order: 0,
    is_active: true,
    eyebrow: "New Slide",
    title: "Slide Title",
    subtitle: "Slide subtitle goes here",
    image_url: "",
    bg_gradient_1: "#071433",
    bg_gradient_2: "#10306b"
  };
  try {
    const res = await adminFetch("/api/admin/appearance/carousel/slides", {
      method: "POST",
      body: JSON.stringify(newSlide)
    });
    if (!res.ok) throw new Error(await apiErrorMessage(res, "create carousel slide"));
    setGlobalMessage("New slide created");
    await loadCarouselSlides();
  } catch (err) {
    setGlobalMessage(err.message || "Failed to create slide", true);
  }
}

// Theme rendering
function loadThemePresets() {
  return [
    { id: 1, name: "Default Green", description: "ALFA green with deep navy", colors: { "--primary": "#176345", "--accent": "#e8e0df", "--bg-1": "#040a1c", "--bg-2": "#0b2152", "--ink": "#f3f6ff", "--paper": "#fffaf4" } },
    { id: 2, name: "Warm Orange", description: "Warm brown with soft gold", colors: { "--primary": "#a64b18", "--accent": "#ffc98b", "--bg-1": "#1d130c", "--bg-2": "#4a3220", "--ink": "#fbefdc", "--paper": "#fff8ee" } },
    { id: 3, name: "Forest Green", description: "Forest green with light accents", colors: { "--primary": "#1a6947", "--accent": "#ffd9b8", "--bg-1": "#052315", "--bg-2": "#0d4030", "--ink": "#eefaf3", "--paper": "#f8fff9" } },
    { id: 4, name: "Deep Magenta", description: "Deep berry with warm gold", colors: { "--primary": "#9b315b", "--accent": "#f2c46d", "--bg-1": "#26091a", "--bg-2": "#5a1a36", "--ink": "#fff0e6", "--paper": "#fff8f4" } }
  ];
}

function renderThemeCustomizer() {
  const container = $("themePresets");
  if (!container) return;

  const presets = loadThemePresets();
  const selectedPresetId = appearanceSettings.theme?.presetId || 1;
  container.innerHTML = "";

  presets.forEach(preset => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "palette-preset-card " + (preset.id === selectedPresetId ? "active" : "");
    card.dataset.presetId = preset.id;
    card.innerHTML = `
      <div class="preset-colors">
        <div class="preset-color-swatch" style="background:${preset.colors["--primary"]}"></div>
        <div class="preset-color-swatch" style="background:${preset.colors["--accent"]}"></div>
        <div class="preset-color-swatch" style="background:${preset.colors["--bg-1"]}"></div>
        <div class="preset-color-swatch" style="background:${preset.colors["--bg-2"]}"></div>
      </div>
      <div class="preset-info">
        <h4>${preset.name}</h4>
        <span class="muted">${preset.description}</span>
      </div>
      ${preset.id === selectedPresetId ? '<span class="preset-badge active">ACTIVE</span>' : ''}
    `;
    container.appendChild(card);
  });

  const customFields = $("customPaletteFields");
  if (customFields) {
    const primary = appearanceSettings.theme?.custom?.variables?.["--primary"] || "#176345";
    const colorVariables = Object.entries(getThemeVariables()).filter(([, value]) => /^#[0-9a-f]{6}$/i.test(value));
    customFields.innerHTML = colorVariables.map(([name, value]) => `
      <div class="color-input-group">
        <label>${name}</label>
        <input type="color" value="${value}" data-var="${name}" />
        <span class="color-value">${value}</span>
      </div>
    `).join("");

    customFields.querySelectorAll("input[type='color']").forEach(input => {
      input.value = appearanceSettings.theme?.custom?.variables?.[input.dataset.var] || getDefaultVariable(input.dataset.var);
      input.addEventListener("input", updateThemeVariable);
    });
  }

  updateThemePreview();
}

function getThemeVariables() {
  return {
    "--primary": "#176345",
    "--accent": "#e8e0df",
    "--bg-1": "#040a1c",
    "--bg-2": "#0b2152",
    "--ink": "#f3f6ff",
    "--ink-muted": "rgba(243, 246, 255, 0.72)",
    "--glass-bg": "rgba(255, 255, 255, 0.1)",
    "--glass-border": "rgba(255, 255, 255, 0.22)",
    "--glass-shadow": "0 12px 32px rgba(0, 0, 0, 0.24)",
    "--paper": "#fffaf4",
    "--radius-card": "20px",
    "--radius-pill": "999px"
  };
}

function getDefaultVariable(name) {
  const defaults = getThemeVariables();
  return defaults[name] || "#000000";
}

function updateThemeVariable(e) {
  const varName = e.target.dataset.var;
  const value = e.target.value;
  const swatch = e.target.nextElementSibling;
  if (swatch) swatch.textContent = value;

  const vars = appearanceSettings.theme.custom?.variables || {};
  appearanceSettings.theme.custom = { ...(appearanceSettings.theme.custom || {}), variables: { ...vars, [varName]: value } };
  updateThemePreview();
  renderLivePreview();
}

function updateThemePreview() {
  const customVars = appearanceSettings.theme?.custom?.variables || {};
  Object.entries(customVars).forEach(([name, value]) => {
    if (/^--[a-z0-9-]+$/i.test(name) && typeof value === "string" && CSS.supports("color", value)) {
      document.documentElement.style.setProperty(name, value);
    }
  });
}

// Header rendering
function renderHeaderEditor() {
  const header = appearanceSettings.header || {};

  $("headerPhone").value = header.topBar?.phone || "+919846500877";
  $("headerWhatsApp").value = header.topBar?.whatsapp || "919846500877";
  $("headerOfferText").value = header.topBar?.offerText || "Trusted weighing solutions...";
  $("headerShopNowText").value = header.topBar?.shopNowText || "Shop Now";
  $("headerShopNowUrl").value = header.topBar?.shopNowUrl || "products.html";

  $("headerShowPhone").checked = header.topBar?.showPhone !== false;
  $("headerShowWhatsApp").checked = header.topBar?.showWhatsApp !== false;
  $("headerShowOffer").checked = header.topBar?.showOffer !== false;
  $("headerShowShopNow").checked = header.topBar?.showShopNow !== false;

  $("headerLogoAlt").value = header.navbar?.logoAlt || "ALFA SYSTEMS";
  $("headerSearchPlaceholder").value = header.navbar?.searchPlaceholder || "Search products";
  renderAnnouncementMessages();
  const logoPreview = $("headerLogoPreview");
  const logoUrl = getAppearanceImageUrl(header.navbar?.logoUrl);
  logoPreview.style.backgroundImage = logoUrl ? "url(" + JSON.stringify(logoUrl) + ")" : "none";

  const navIcons = header.navbar?.navIcons || {};
  $("navIconHome").checked = navIcons.home !== false;
  $("navIconProducts").checked = navIcons.products !== false;
  $("navIconServices").checked = navIcons.services !== false;
  $("navIconOrders").checked = navIcons.orders !== false;
  $("navIconAccount").checked = navIcons.account !== false;
  $("navIconCart").checked = navIcons.cart !== false;
}

// Typography rendering
function renderTypographyEditor() {
  const typography = appearanceSettings.typography || {};

  $("typographyDisplayFont").value = typography.displayFont?.family || "Fraunces";
  $("typographyUIFont").value = typography.uiFont?.family || "Inter";
  $("typographyDisplayFontCustom").hidden = $("typographyDisplayFont").value !== "custom";
  $("typographyUIFontCustom").hidden = $("typographyUIFont").value !== "custom";
  $("typographyDisplayFontCustom").querySelector("input").value = typography.displayFont?.customUrl || "";
  $("typographyUIFontCustom").querySelector("input").value = typography.uiFont?.customUrl || "";
  $("typographyBaseSize").value = typography.scale?.base || "1rem";
  $("typographyRatio").value = typography.scale?.ratio || 1.25;
  $("typographyFluid").checked = typography.scale?.fluid !== false;
  $("typographyClampMin").value = typography.scale?.clampMin || "0.875rem";
  $("typographyClampMax").value = typography.scale?.clampMax || "1.25rem";

  const headings = typography.headings || {};
  ["h1", "h2", "h3"].forEach(h => {
    const hData = headings[h] || {};
    $(`typography${h.toUpperCase()}Size`).value = hData.size || "";
    $(`typography${h.toUpperCase()}Weight`).value = hData.weight || 700;
    $(`typography${h.toUpperCase()}LineHeight`).value = hData.lineHeight || 1.2;
    $(`typography${h.toUpperCase()}LetterSpacing`).value = hData.letterSpacing || "0";
  });

  const body = typography.body || {};
  $("typographyBodySize").value = body.size || "";
  $("typographyBodyLineHeight").value = body.lineHeight || 1.65;
  $("typographyBodyLetterSpacing").value = body.letterSpacing || "0";

  const buttons = typography.buttons || {};
  $("typographyButtonSize").value = buttons.size || "0.88rem";
  $("typographyButtonWeight").value = buttons.weight || 750;
  $("typographyButtonLetterSpacing").value = buttons.letterSpacing || "0";
}

// Product display rendering
function renderProductDisplayEditor() {
  const settings = appearanceSettings.productDisplay || {};

  $("productLayout").value = settings.layout || "grid";
  $("productCardsPerRowDesktop").value = settings.cardsPerRow?.desktop || 3;
  $("productCardsPerRowTablet").value = settings.cardsPerRow?.tablet || 2;
  $("productCardsPerRowMobile").value = settings.cardsPerRow?.mobile || 1;
  $("productCardsPerRowWide").value = settings.cardsPerRow?.wide || 4;
  $("productCount").value = Number(settings.productCount || 0);

  $("productImageAspectRatio").value = settings.imageAspectRatio || "1:1";
  $("productCardStyle").value = settings.cardStyle || "paper";
  $("productHoverEffect").value = settings.hoverEffect || "lift";

  const show = settings.show || {};
  $("showPrice").checked = show.price !== false;
  $("showOldPrice").checked = show.oldPrice !== false;
  $("showBadge").checked = show.badge !== false;
  $("showWishlist").checked = show.wishlist !== false;
  $("showBrand").checked = show.brand || false;
  $("showRating").checked = show.rating || false;

  $("askPriceText").value = settings.askPriceText || "Ask price";
  $("askPriceProductPageText").value = settings.askPriceProductPageText || "Price on request";
  $("quickViewEnabled").checked = settings.quickViewEnabled !== false;
}

// Footer rendering
function renderFooterEditor() {
  const footer = appearanceSettings.footer || {};
  const brand = footer.brand || {};

  $("footerLogoAlt").value = brand.logoAlt || "ALFA SYSTEMS";
  $("footerTagline").value = brand.tagline || "Weighing solutions and professional service support from Palikkunnu, Thrissur.";
  $("footerCopyright").value = footer.copyright || "© ALFA SYSTEMS";
  $("footerDisclaimer").value = footer.disclaimer || "Product delivery details are confirmed based on product and location.";
  $("footerEnabled").checked = footer.enabled !== false;
  $("footerPhone").value = footer.contact?.phone || "+919846500877";
  $("footerEmail").value = footer.contact?.email || "kunjalanali35@gmail.com";
  $("footerAddress").value = footer.contact?.address || "Palikkunnu, P.O. Pady, Kodaly, Thrissur, Kerala";
  const logoPreview = $("footerLogoPreview");
  const logoUrl = getAppearanceImageUrl(brand.logoUrl);
  logoPreview.style.backgroundImage = logoUrl ? "url(" + JSON.stringify(logoUrl) + ")" : "none";

  $("footerBgColor").value = footer.styles?.backgroundColor || "#040a1c";
  $("footerTextColor").value = footer.styles?.textColor || "#f3f6ff";
  $("footerLinkColor").value = footer.styles?.linkColor || "#e8e0df";
  $("footerLinkHoverColor").value = footer.styles?.linkHoverColor || "#ffffff";
  $("footerBorderColor").value = /^#[0-9a-f]{6}$/i.test(footer.styles?.borderColor || "") ? footer.styles.borderColor : "#ffffff";
  const columns = $("footerColumns");
  columns.replaceChildren();
  const defaultColumns = [
    { title: "Explore", links: [{ text: "Products", url: "products.html" }, { text: "Services", url: "services.html" }, { text: "Orders", url: "orders.html" }, { text: "About ALFA", url: "about.html" }] },
    { title: "Contact", links: [{ text: "Contact ALFA SYSTEMS", url: "contact.html" }] },
    { title: "Visit / write", links: [{ text: "Contact ALFA SYSTEMS", url: "contact.html" }] }
  ];
  (Array.isArray(footer.columns) ? footer.columns : defaultColumns).forEach((column, index) => {
    columns.appendChild(createFooterColumnEditor(column, index));
  });
  const socials = $("footerSocialIcons");
  socials.replaceChildren();
  (Array.isArray(footer.socialLinks) ? footer.socialLinks : []).forEach(item => {
    socials.appendChild(createSocialLinkEditor(item));
  });
}

function createFooterLinkEditor(link) {
  const row = document.createElement("div");
  row.className = "column-link-row";
  const text = document.createElement("input");
  text.type = "text";
  text.placeholder = "Link text";
  text.value = link.text || "";
  text.dataset.footerLinkText = "true";
  const url = document.createElement("input");
  url.type = "url";
  url.placeholder = "Link URL";
  url.value = link.url || "";
  url.dataset.footerLinkUrl = "true";
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "button button-secondary";
  remove.textContent = "Remove";
  remove.dataset.removeFooterLink = "true";
  row.append(text, url, remove);
  return row;
}

function createFooterColumnEditor(column, index) {
  const panel = document.createElement("div");
  panel.className = "footer-column-editor";
  const heading = document.createElement("div");
  heading.className = "column-link-row";
  const title = document.createElement("input");
  title.type = "text";
  title.placeholder = "Column heading";
  title.value = column.title || "";
  title.dataset.footerColumnTitle = "true";
  const addLink = document.createElement("button");
  addLink.type = "button";
  addLink.className = "button button-secondary";
  addLink.textContent = "Add link";
  addLink.dataset.addFooterLink = String(index);
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "button button-secondary";
  remove.textContent = "Remove column";
  remove.dataset.removeFooterColumn = "true";
  heading.append(title, addLink, remove);
  const links = document.createElement("div");
  links.className = "column-links-list";
  (Array.isArray(column.links) ? column.links : []).forEach(link => links.appendChild(createFooterLinkEditor(link)));
  panel.append(heading, links);
  return panel;
}

function createSocialLinkEditor(item) {
  const row = document.createElement("div");
  row.className = "social-icon-row";
  const platform = document.createElement("select");
  platform.dataset.socialPlatform = "true";
  ["Instagram", "Facebook", "YouTube", "WhatsApp", "LinkedIn", "Other"].forEach(name => {
    const option = document.createElement("option");
    option.value = name.toLowerCase();
    option.textContent = name;
    platform.appendChild(option);
  });
  platform.value = item.platform || "instagram";
  const url = document.createElement("input");
  url.type = "url";
  url.placeholder = "https://...";
  url.value = item.url || "";
  url.dataset.socialUrl = "true";
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "button button-secondary";
  remove.textContent = "Remove";
  remove.dataset.removeSocialLink = "true";
  row.append(platform, url, remove);
  return row;
}

async function uploadImageToCloudinary(file) {
  if (!file.type.startsWith("image/")) {
    throw new Error("Choose an image file.");
  }
  const cloudName = localStorage.getItem(CLOUD_NAME_KEY) || CLOUD_NAME_DEFAULT;
  const preset = localStorage.getItem(UPLOAD_PRESET_KEY) || UPLOAD_PRESET_DEFAULT;
  const data = new FormData();
  data.append("file", file);
  data.append("upload_preset", preset);
  const response = await fetch("https://api.cloudinary.com/v1_1/" + encodeURIComponent(cloudName) + "/image/upload", {
    method: "POST",
    body: data
  });
  const result = await response.json();
  if (!response.ok || !result.secure_url) {
    throw new Error(result.error?.message || "Image upload failed (HTTP " + response.status + ").");
  }
  return result.secure_url;
}

async function uploadAppearanceLogo(event, section) {
  const file = event.target.files?.[0];
  if (!file) return;
  event.target.value = "";
  try {
    const url = await uploadImageToCloudinary(file);
    if (section === "header") {
      appearanceSettings.header.navbar = { ...(appearanceSettings.header.navbar || {}), logoUrl: url };
      $("headerLogoPreview").style.backgroundImage = "url(" + JSON.stringify(url) + ")";
    } else {
      appearanceSettings.footer.brand = { ...(appearanceSettings.footer.brand || {}), logoUrl: url };
      $("footerLogoPreview").style.backgroundImage = "url(" + JSON.stringify(url) + ")";
    }
    renderLivePreview();
    setGlobalMessage("Logo uploaded. Save the draft to keep this change.");
  } catch (error) {
    setGlobalMessage(error.message || "Logo upload failed.", true);
  }
}

async function uploadCarouselSlideImage(event, slideId) {
  const file = event.target.files?.[0];
  if (!file) return;
  event.target.value = "";
  try {
    const url = await uploadImageToCloudinary(file);
    const slide = appearanceSettings.carousel.slides.find(item => Number(item.id) === slideId);
    if (!slide) throw new Error("Carousel slide no longer exists.");
    const response = await adminFetch("/api/admin/appearance/carousel/slides/" + slideId, {
      method: "PATCH",
      body: JSON.stringify({ image_url: url, image_alt: slide.image_alt || slide.title || "Carousel slide" })
    });
    if (!response.ok) throw new Error(await apiErrorMessage(response, "save carousel image"));
    setGlobalMessage("Slide image uploaded. Save the draft to publish it.");
    await loadCarouselSlides();
  } catch (error) {
    setGlobalMessage(error.message || "Carousel image upload failed.", true);
  }
}

// Live preview rendering
function renderLivePreview() {
  const previewFrame = $("previewFrame");
  const statusEl = $("previewStatus");
  const mode = appearanceSettings.preview?.mode || "draft";

  if (statusEl) {
    statusEl.textContent = mode === "draft" ? "Draft" : "Published";
    statusEl.className = "preview-status " + mode;
  }

  if (previewFrame?.contentWindow) {
    if (window.location.origin === "null") return;
    const targetOrigin = window.location.origin;
    const previewSettings = mode === "draft"
      ? {
          landing: appearanceSettings.landing,
          carousel: appearanceSettings.carousel,
          header: appearanceSettings.header,
          theme: appearanceSettings.theme,
          typography: appearanceSettings.typography,
          productDisplay: appearanceSettings.productDisplay,
          footer: appearanceSettings.footer
        }
      : appearanceSettings.publishedPreview || {};
    previewFrame.contentWindow.postMessage({
      type: "ALFA_APPEARANCE_PREVIEW",
      mode,
      settings: previewSettings
    }, targetOrigin);
  }
}

async function loadPublishedAppearancePreview() {
  const sections = ["landing", "carousel", "header", "theme", "typography", "product-display", "footer"];
  const entries = await Promise.all(sections.map(async section => {
    const response = await fetch(API_URL + "/api/appearance/" + section);
    if (!response.ok) throw new Error("Could not load published " + section + " settings (HTTP " + response.status + ").");
    const key = section === "product-display" ? "productDisplay" : section;
    return [key, await response.json()];
  }));
  appearanceSettings.publishedPreview = Object.fromEntries(entries);
  renderLivePreview();
}

function refreshAppearancePreviewFromEditor(target) {
  const module = target.closest(".sub-view");
  if (!module) return;
  const id = module.id;
  if (id === "appearance-landingView") collectLandingEditor();
  else if (id === "appearance-headerView") collectHeaderEditor();
  else if (id === "appearance-themeView") collectThemeEditor();
  else if (id === "appearance-typographyView") collectTypographyEditor();
  else if (id === "appearance-product-displayView") collectProductDisplayEditor();
  else if (id === "appearance-footerView") collectFooterEditor();
  renderLivePreview();
}

// Add appearance event handlers after the existing event handlers
async function initAppearanceView() {
  $("appearanceView")?.addEventListener("click", event => {
    const card = event.target.closest(".appearance-module-card[data-view]");
    if (card) switchView(card.dataset.view);
  });
  $("previewFrame")?.addEventListener("load", renderLivePreview);
  document.addEventListener("input", event => refreshAppearancePreviewFromEditor(event.target));
  document.addEventListener("change", event => refreshAppearancePreviewFromEditor(event.target));
  ["typographyDisplayFont", "typographyUIFont"].forEach(id => {
    $(id)?.addEventListener("change", () => {
      const targetId = id === "typographyDisplayFont" ? "typographyDisplayFontCustom" : "typographyUIFontCustom";
      $(targetId).hidden = $(id).value !== "custom";
    });
  });

  $("landingSectionOrder")?.addEventListener("click", event => {
    const button = event.target.closest("[data-order-move]");
    if (!button) return;
    const item = button.closest("li");
    const neighbor = Number(button.dataset.orderMove) < 0 ? item.previousElementSibling : item.nextElementSibling;
    if (!neighbor) return;
    if (Number(button.dataset.orderMove) < 0) item.parentElement.insertBefore(item, neighbor);
    else item.parentElement.insertBefore(neighbor, item);
    collectLandingEditor();
    renderLivePreview();
  });

  $("addAnnouncement")?.addEventListener("click", () => {
    collectHeaderEditor();
    appearanceSettings.header.announcement.messages.push({ text: "", url: "" });
    renderAnnouncementMessages();
  });
  $("announcementMessages")?.addEventListener("click", event => {
    const button = event.target.closest("[data-remove-announcement]");
    if (!button) return;
    collectHeaderEditor();
    appearanceSettings.header.announcement.messages.splice(Number(button.dataset.removeAnnouncement), 1);
    renderAnnouncementMessages();
    renderLivePreview();
  });

  $("addFooterColumn")?.addEventListener("click", () => {
    collectFooterEditor();
    appearanceSettings.footer.columns.push({ title: "", links: [] });
    renderFooterEditor();
  });
  $("footerColumns")?.addEventListener("click", event => {
    const addLink = event.target.closest("[data-add-footer-link]");
    const removeLink = event.target.closest("[data-remove-footer-link]");
    const removeColumn = event.target.closest("[data-remove-footer-column]");
    if (!addLink && !removeLink && !removeColumn) return;
    collectFooterEditor();
    if (addLink) appearanceSettings.footer.columns[Number(addLink.dataset.addFooterLink)].links.push({ text: "", url: "" });
    if (removeColumn) {
      const index = Array.from($("footerColumns").children).indexOf(removeColumn.closest(".footer-column-editor"));
      appearanceSettings.footer.columns.splice(index, 1);
    }
    if (removeLink) {
      const row = removeLink.closest(".column-link-row");
      const index = Array.from(row.parentElement.children).indexOf(row);
      const columnIndex = Array.from($("footerColumns").children).indexOf(row.closest(".footer-column-editor"));
      appearanceSettings.footer.columns[columnIndex].links.splice(index, 1);
    }
    renderFooterEditor();
    renderLivePreview();
  });
  $("addSocialIcon")?.addEventListener("click", () => {
    collectFooterEditor();
    appearanceSettings.footer.socialLinks.push({ platform: "instagram", url: "" });
    renderFooterEditor();
  });
  $("footerSocialIcons")?.addEventListener("click", event => {
    const button = event.target.closest("[data-remove-social-link]");
    if (!button) return;
    const index = Array.from($("footerSocialIcons").children).indexOf(button.closest(".social-icon-row"));
    collectFooterEditor();
    appearanceSettings.footer.socialLinks.splice(index, 1);
    renderFooterEditor();
    renderLivePreview();
  });

  $("headerLogoUploadBtn")?.addEventListener("click", () => $("headerLogoUpload").click());
  $("footerLogoUploadBtn")?.addEventListener("click", () => $("footerLogoUpload").click());
  $("headerLogoUpload")?.addEventListener("change", event => uploadAppearanceLogo(event, "header"));
  $("footerLogoUpload")?.addEventListener("change", event => uploadAppearanceLogo(event, "footer"));

  $("landingSaveDraft")?.addEventListener("click", async () => {
    const saved = await saveAppearanceDraft("landing", collectLandingEditor());
    if (saved) setGlobalMessage("Draft saved");
  });
  $("landingPublish")?.addEventListener("click", async () => {
    collectLandingEditor();
    const published = await publishAppearance("landing");
    if (published) setGlobalMessage("Published");
  });
  $("landingHistory")?.addEventListener("click", async () => {
    const history = await loadAppearanceHistory("landing");
    if (history) {
      const items = history.history.map(h => "- v" + h.version + (h.description ? ": " + h.description : "")).join("\n");
      alert("Version " + history.latestVersion + "\n" + items);
    }
  });

  // Carousel event handlers
  $("carouselAddSlide")?.addEventListener("click", createCarouselSlide);
  $("carouselSaveDraft")?.addEventListener("click", async () => {
    const saved = await saveAppearanceDraft("carousel", { slides: appearanceSettings.carousel.slides });
    if (saved) setGlobalMessage("Draft saved");
  });
  $("carouselPublish")?.addEventListener("click", async () => {
    appearanceSettings.carousel.settings = { slides: appearanceSettings.carousel.slides };
    const published = await publishAppearance("carousel");
    if (published) setGlobalMessage("Published");
  });
  $("carouselHistory")?.addEventListener("click", async () => {
    const history = await loadAppearanceHistory("carousel");
    if (history) {
      const items = history.history.map(h => "- v" + h.version + (h.description ? ": " + h.description : "")).join("\n");
      alert("Version " + history.latestVersion + "\n" + items);
    }
  });

  // Header event handlers
  $("headerSaveDraft")?.addEventListener("click", async () => {
    const saved = await saveAppearanceDraft("header", collectHeaderEditor());
    if (saved) setGlobalMessage("Draft saved");
  });
  $("headerPublish")?.addEventListener("click", async () => {
    collectHeaderEditor();
    const published = await publishAppearance("header");
    if (published) setGlobalMessage("Published");
  });
  $("headerHistory")?.addEventListener("click", async () => {
    const history = await loadAppearanceHistory("header");
    if (history) {
      const items = history.history.map(h => "- v" + h.version + (h.description ? ": " + h.description : "")).join("\n");
      alert("Version " + history.latestVersion + "\n" + items);
    }
  });

  // Theme event handlers
  $("themeSaveDraft")?.addEventListener("click", async () => {
    const saved = await saveAppearanceDraft("theme", collectThemeEditor());
    if (saved) setGlobalMessage("Draft saved");
  });
  $("themePublish")?.addEventListener("click", async () => {
    collectThemeEditor();
    const published = await publishAppearance("theme");
    if (published) setGlobalMessage("Published");
  });
  $("themeHistory")?.addEventListener("click", async () => {
    const history = await loadAppearanceHistory("theme");
    if (history) {
      const items = history.history.map(h => "- v" + h.version + (h.description ? ": " + h.description : "")).join("\n");
      alert("Version " + history.latestVersion + "\n" + items);
    }
  });
  $("themeExport")?.addEventListener("click", () => {
    const data = JSON.stringify(appearanceSettings.theme || {}, null, 2);
    const blob = new Blob([data], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "theme-settings.json";
    a.click();
    URL.revokeObjectURL(url);
  });

  // Typography event handlers
  $("typographySaveDraft")?.addEventListener("click", async () => {
    const saved = await saveAppearanceDraft("typography", collectTypographyEditor());
    if (saved) setGlobalMessage("Draft saved");
  });
  $("typographyPublish")?.addEventListener("click", async () => {
    collectTypographyEditor();
    const published = await publishAppearance("typography");
    if (published) setGlobalMessage("Published");
  });
  $("typographyHistory")?.addEventListener("click", async () => {
    const history = await loadAppearanceHistory("typography");
    if (history) {
      const items = history.history.map(h => "- v" + h.version + (h.description ? ": " + h.description : "")).join("\n");
      alert("Version " + history.latestVersion + "\n" + items);
    }
  });

  // Product display event handlers
  $("productDisplaySaveDraft")?.addEventListener("click", async () => {
    const saved = await saveAppearanceDraft("product-display", collectProductDisplayEditor());
    if (saved) setGlobalMessage("Draft saved");
  });
  $("productDisplayPublish")?.addEventListener("click", async () => {
    collectProductDisplayEditor();
    const published = await publishAppearance("product-display");
    if (published) setGlobalMessage("Published");
  });
  $("productDisplayHistory")?.addEventListener("click", async () => {
    const history = await loadAppearanceHistory("product-display");
    if (history) {
      const items = history.history.map(h => "- v" + h.version + (h.description ? ": " + h.description : "")).join("\n");
      alert("Version " + history.latestVersion + "\n" + items);
    }
  });

  // Footer event handlers
  $("footerSaveDraft")?.addEventListener("click", async () => {
    const saved = await saveAppearanceDraft("footer", collectFooterEditor());
    if (saved) setGlobalMessage("Draft saved");
  });
  $("footerPublish")?.addEventListener("click", async () => {
    collectFooterEditor();
    const published = await publishAppearance("footer");
    if (published) setGlobalMessage("Published");
  });
  $("footerHistory")?.addEventListener("click", async () => {
    const history = await loadAppearanceHistory("footer");
    if (history) {
      const items = history.history.map(h => "- v" + h.version + (h.description ? ": " + h.description : "")).join("\n");
      alert("Version " + history.latestVersion + "\n" + items);
    }
  });

  // Preview event handlers
  $("previewToggleDraft")?.addEventListener("click", async () => {
    const mode = appearanceSettings.preview?.mode === "draft" ? "published" : "draft";
    if (mode === "published") {
      try {
        await loadPublishedAppearancePreview();
      } catch (error) {
        setGlobalMessage(error.message || "Could not load published preview settings.", true);
        return;
      }
    }
    appearanceSettings.preview.mode = mode;
    renderLivePreview();
  });
  $("previewReload")?.addEventListener("click", () => {
    if ($("previewFrame")) $("previewFrame").contentWindow?.location.reload();
  });
  $("previewExit")?.addEventListener("click", () => {
    switchView("dashboard");
  });
  $("previewViewport")?.addEventListener("change", async () => {
    const vp = $("previewViewport").value;
    if ($("previewFrame")) {
      if (vp === "mobile") {
        $("previewFrame").className = "preview-frame mobile";
      } else if (vp === "tablet") {
        $("previewFrame").className = "preview-frame tablet";
      } else {
        $("previewFrame").className = "preview-frame";
      }
    }
  });

  $("themePresets")?.addEventListener("click", event => {
    const card = event.target.closest(".palette-preset-card");
    if (!card) return;
    const preset = loadThemePresets().find(item => item.id === Number(card.dataset.presetId));
    if (!preset) return;
    appearanceSettings.theme = {
      ...(appearanceSettings.theme || {}),
      presetId: preset.id,
      custom: { ...(appearanceSettings.theme?.custom || {}), variables: { ...getThemeVariables(), ...preset.colors } }
    };
    renderThemeCustomizer();
    renderLivePreview();
    setGlobalMessage(preset.name + " preset selected");
  });
}

// Call initAppearanceView after DOM is ready
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initAppearanceView);
} else {
  initAppearanceView();
}

async function restoreSession() {
  if (!adminPw) return;
  try {
    const res = await fetch(API_URL + "/api/admin/check", { headers: { "x-admin-password": adminPw } });
    if (!res.ok) {
      showLogin("");
      return;
    }
    $("loginView").hidden = true;
    $("appView").hidden = false;
    switchView("dashboard");
    await Promise.all([loadProducts(), loadOrders(), loadOrderSummary()]);
    await loadCategories();
  } catch (err) {
    showLogin("");
  }
}

restoreSession();

// Notification and Offer integration

async function loadNotifications() {
  try {
    const res = await adminFetch("/api/admin/notifications");
    if (!res.ok) throw new Error("Could not load notifications");
    const notifications = await res.json();
    renderNotifications(notifications);
  } catch (err) {
    setGlobalMessage("Could not load notifications.", true);
  }
}

function renderNotifications(notifications) {
  const list = $("notificationsList");
  const unreadCount = $("notificationsUnreadCount");
  const state = $("notificationsState");

  // Count unread
  const unread = notifications.filter(n => !n.is_read).length;
  unreadCount.textContent = unread > 0 ? unread + " new" : "";
  unreadCount.hidden = unread === 0;

  list.replaceChildren();
  state.hidden = true;

  if (!notifications.length) {
    list.innerHTML = '<span class="muted">No notifications</span>';
    return;
  }

  notifications.forEach(function (notif) {
    const item = el("article", null, "notification-item");
    const header = el("div", null, "notification-head");
    const title = el("strong", notif.title);
    const time = el("small", formatOrderDate(notif.createdAt), "muted-text");
    header.append(title, time);

    const body = el("p", notif.message || "", "notification-body");
    item.append(header, body);

    const footer = el("div", null, "notification-foot");
    const readStatus = el("span", notif.is_read ? "Read" : "Unread", "muted-text");
    const actions = el("div", null, "notification-actions");
    const markRead = el("button", "Mark read", "button button-subtle");
    markRead.type = "button";

    markRead.addEventListener("click", async function () {
      try {
        const response = await adminFetch("/api/admin/notifications/" + notif.id + "/read", {
          method: "PATCH",
        });
        if (!response.ok) {
          setGlobalMessage("Could not mark notification as read.", true);
          return;
        }
        loadNotifications(); // Refresh
        setGlobalMessage("Notification marked as read.", false);
      } catch (err) {
        setGlobalMessage("Could not mark notification as read.", true);
      }
    });

    const deleteBtn = el("button", "Delete", "button button-danger button-subtle");
    deleteBtn.type = "button";
    deleteBtn.addEventListener("click", async function () {
      if (confirm("Delete this notification?")) {
        try {
          const response = await adminFetch("/api/admin/notifications/" + notif.id, {
            method: "DELETE",
          });
          if (!response.ok) {
            setGlobalMessage("Could not delete notification.", true);
            return;
          }
          loadNotifications(); // Refresh
          setGlobalMessage("Notification deleted.", false);
        } catch (err) {
          setGlobalMessage("Could not delete notification.", true);
        }
      }
    });

    actions.append(markRead, deleteBtn);
    footer.append(readStatus, actions);
    item.append(footer);
    list.appendChild(item);
  });
}

async function loadOffers() {
  try {
    const res = await adminFetch("/api/admin/offers");
    if (!res.ok) throw new Error("Could not load offers");
    const offers = await res.json();
    renderOffers(offers);
    $("emptyOffers").hidden = offers.length > 0;
    $("offersTableWrap").hidden = false;
  } catch (err) {
    setGlobalMessage("Could not load offers.", true);
  }
}

function renderOffers(offers) {
  const body = $("offersBody");
  body.replaceChildren();

  if (!offers.length) {
    $("emptyOffers").hidden = false;
    $("offersTableWrap").hidden = true;
    return;
  }

  $("emptyOffers").hidden = true;
  $("offersTableWrap").hidden = false;

  offers.forEach(function (offer) {
    const row = el("tr", null, "offer-row");

    const codeCell = el("td", offer.code);
    const nameCell = el("td", offer.name || "");

    const discountValue = Number(offer.discount_value || 0);
    const discountType = offer.discount_type || "percentage";
    const discountCell = el("td", discountType === "percentage" ? discountValue + "%" : "₹" + discountValue.toFixed(2));

    const typeCell = el("td", discountType);

    const minCell = el("td", offer.min_order_amount ? "₹" + offer.min_order_amount.toFixed(2) : "-");

    const usesCell = el("td", offer.current_uses + "/" + (offer.max_uses || "∞"));

    const statusCell = el("td", offer.is_active ? "Active" : "Inactive");

    const actionsCell = el("td");
    const editBtn = el("button", "Edit", "button button-subtle");
    editBtn.type = "button";
    editBtn.addEventListener("click", function () {
      openOfferEditor(offer);
    });

    const toggleBtn = el("button", offer.is_active ? "Deactivate" : "Activate", "button button-primary");
    toggleBtn.type = "button";
    toggleBtn.addEventListener("click", async function () {
      try {
        const response = await adminFetch("/api/admin/offers/" + offer.id + "/toggle", {
          method: "PATCH",
        });
        if (!response.ok) {
          setGlobalMessage("Could not toggle offer.", true);
          return;
        }
        const data = await response.json();
        renderOffers([data]); // Refresh just this one
        setGlobalMessage("Offer " + (data.is_active ? "activated" : "deactivated") + ".", false);
      } catch (err) {
        setGlobalMessage("Could not toggle offer.", true);
      }
    });

    actions.append(editBtn, toggleBtn);

    row.append(codeCell, nameCell, discountCell, typeCell, minCell, usesCell, statusCell, actionsCell);
    body.appendChild(row);
  });
}

function formatOrderDate(dateString) {
  if (!dateString) return "—";
  const d = new Date(dateString);
  if (isNaN(d)) return dateString;
  return d.toLocaleDateString();
}

// Open offer editor modal
function openOfferEditor(offer) {
  $("editorTitle").textContent = offer.id ? "Edit offer" : "Add offer";
  $("productId").value = offer.id || "";
  $("productName").value = offer.code || "";
  $("productCategory").value = offer.name || "";
  $("productPrice").value = offer.discount_value || "";
  $("productUsedFor").value = offer.description || "";
  $("editorModal").hidden = false;
}

// Close offer editor
function closeOfferEditor() {
  $("editorModal").hidden = true;
  $("productId").value = "";
  $("productName").value = "";
  $("productCategory").value = "";
  $("productPrice").value = "";
  $("productUsedFor").value = "";
}

// Save offer
async function saveOffer(event) {
  event.preventDefault();
  const offerId = $("productId").value;
  const code = $("productName").value;
  const name = $("productCategory").value;
  const description = $("productUsedFor").value;
  const discountValue = Number($("productPrice").value);
  const discountType = $("uploadPreset").value || "percentage";
  const minOrderAmount = 0;

  if (!code) {
    setGlobalMessage("Offer code is required.", true);
    return;
  }
  if (!name) {
    setGlobalMessage("Offer name is required.", true);
    return;
  }
  if (discountValue <= 0) {
    setGlobalMessage("Discount value must be positive.", true);
    return;
  }

  try {
    let response;
    if (offerId) {
      response = await adminFetch("/api/admin/offers/" + offerId, {
        method: "PATCH",
        body: JSON.stringify({ code, name, description, discountValue, discountType, min_order_amount: minOrderAmount }),
      });
    } else {
      const timestampCode = code + Date.now().toString(36).padStart(6, '0').toUpperCase();
      response = await adminFetch("/api/admin/offers", {
        method: "POST",
        body: JSON.stringify({ code: timestampCode, name, description, discountValue, discountType, min_order_amount: minOrderAmount }),
      });
    }
    if (!response.ok) {
      setGlobalMessage("Could not save offer.", true);
      return;
    }
    const data = await response.json();
    closeOfferEditor();
    loadOffers();
    setGlobalMessage("Offer " + (offerId ? "updated" : "created") + ".", false);
  } catch (err) {
    setGlobalMessage("Could not save offer.", true);
  }
}

// Add offer save to productForm submit
$("productForm").addEventListener("submit", saveOffer);

// Modal close button
$("closeEditor").addEventListener("click", closeOfferEditor);

// Close on overlay click
$("editorModal").addEventListener("click", function (e) {
  if (e.target === this) closeOfferEditor();
});
