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
  $("appearanceView").hidden = !appearance && !appearanceSubView;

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

  const section = view.replace("appearance-", "");
  const settingsKey = section === "product-display" ? "productDisplay" : section;
  try {
    const res = await adminFetch("/api/admin/appearance/" + section);
    if (!res.ok) throw new Error(await apiErrorMessage(res, "load appearance settings"));
    const data = await res.json();
    if (section === "carousel") {
      appearanceSettings.carousel.slides = data.draft?.slides || data.slides || [];
      appearanceSettings.carousel.settings = data.settings || {};
      renderCarouselManager();
    } else {
      const settings = data.draft || data.published;
      if (settings) appearanceSettings[settingsKey] = { ...appearanceSettings[settingsKey], ...settings };
      renderAppearanceSubView(view);
    }
  } catch (err) {
    setGlobalMessage(err.message || "Could not load appearance settings.", true);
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

function getAppearanceApiSection(section) {
  return section === "productDisplay" ? "product-display" : section;
}

// Save draft for a section
async function saveAppearanceDraft(section, settings) {
  const apiSection = getAppearanceApiSection(section);
  const settingsKey = apiSection === "product-display" ? "productDisplay" : apiSection;
  const collectors = {
    landing: collectLandingEditor,
    header: collectHeaderEditor,
    theme: collectThemeEditor,
    typography: collectTypographyEditor,
    productDisplay: collectProductDisplayEditor,
    footer: collectFooterEditor
  };
  if (collectors[settingsKey]) settings = collectors[settingsKey]();
  try {
    const res = await adminFetch("/api/admin/appearance/" + apiSection + "/draft", {
      method: "PATCH",
      body: JSON.stringify({ settings })
    });
    if (res.ok) {
      setGlobalMessage("Draft saved");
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
  const apiSection = getAppearanceApiSection(section);
  try {
    const settingsKey = apiSection === "product-display" ? "productDisplay" : apiSection;
    const collectors = {
      landing: collectLandingEditor,
      header: collectHeaderEditor,
      theme: collectThemeEditor,
      typography: collectTypographyEditor,
      productDisplay: collectProductDisplayEditor,
      footer: collectFooterEditor
    };
    if (collectors[settingsKey]) collectors[settingsKey]();
    const settings = appearanceSettings[settingsKey] || {};
    const res = await adminFetch("/api/admin/appearance/" + apiSection + "/publish", {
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
  const apiSection = getAppearanceApiSection(section);
  try {
    const res = await adminFetch("/api/admin/appearance/" + apiSection + "/history");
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
  const apiSection = getAppearanceApiSection(section);
  try {
    const res = await adminFetch("/api/admin/appearance/" + apiSection + "/rollback", {
      method: "POST",
      body: JSON.stringify({ version })
    });
    if (res.ok) {
      const data = await res.json();
      setGlobalMessage("Version " + data.rolledBackTo + " restored, new draft saved");
      // Reload the section to show new draft
      await loadAppearanceSubView("appearance-" + apiSection);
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

// Carousel rendering
async function loadCarouselSlides() {
  try {
    const res = await adminFetch("/api/admin/appearance/carousel/slides");
    if (!res.ok) throw new Error(await apiErrorMessage(res, "load carousel slides"));
    const data = await res.json();
    if (!Array.isArray(data)) throw new Error("The carousel API returned an invalid response.");
    appearanceSettings.carousel.slides = data;
    renderCarouselManager();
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
    item.dataset.sortOrder = slide.sort_order;
    item.dataset.slideId = slide.id;
    const handle = document.createElement("div");
    handle.className = "sortable-handle";
    handle.title = "Drag to reorder";
    handle.textContent = "≡";
    const image = document.createElement("img");
    image.className = "slide-thumb";
    image.src = getAppearanceImageUrl(slide.image_url) || "";
    image.alt = (slide.title || "Slide") + " " + (index + 1);
    const info = document.createElement("div");
    info.className = "slide-info";
    const title = document.createElement("h4");
    title.className = "slide-title";
    title.textContent = slide.eyebrow || "Slide " + (index + 1);
    const meta = document.createElement("div");
    meta.className = "slide-meta";
    const badge = document.createElement("span");
    badge.className = "slide-badge " + (slide.is_active ? "active" : "inactive");
    badge.textContent = slide.is_active ? "Active" : "Inactive";
    const id = document.createElement("span");
    id.textContent = "#" + slide.id;
    meta.append(badge, id);
    info.append(title, meta);
    const actions = document.createElement("div");
    actions.className = "slide-actions";
    [["edit", "Edit"], ["toggle", slide.is_active ? "Deactivate" : "Activate"], ["delete", "Delete"]].forEach(([action, label]) => {
      const button = document.createElement("button");
      button.className = action === "delete" ? "button button-danger" : "button button-secondary";
      button.type = "button";
      button.dataset.action = action;
      button.dataset.slideId = slide.id;
      button.textContent = label;
      actions.appendChild(button);
    });
    item.append(handle, image, info, actions);
    container.appendChild(item);
  });

  initDragAndDrop(container);
  renderLivePreview();
}

function initDragAndDrop(container) {
  if (container.dataset.dragBound === "true") return;
  container.dataset.dragBound = "true";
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
      try {
        const slides = Array.from(container.querySelectorAll(".sortable-slide-item"));
        const updates = slides.map((item, index) => ({
          id: Number(item.dataset.slideId),
          sort_order: index
        }));
        const response = await adminFetch("/api/admin/appearance/carousel/slides/reorder", {
          method: "PATCH",
          body: JSON.stringify({ slides: updates })
        });
        if (!response.ok) throw new Error(await apiErrorMessage(response, "reorder carousel slides"));
        setGlobalMessage("Slides reordered");
        await loadCarouselSlides();
      } catch (error) {
        setGlobalMessage(error.message || "Could not reorder carousel slides.", true);
      } finally {
        if (dragItem) dragItem.classList.remove("dragging");
      }
    }
    dragItem = null;
  });

  container.addEventListener("dragend", () => {
    if (dragItem) dragItem.classList.remove("dragging");
    dragItem = null;
  });

  // Add click handlers for edit and toggle buttons
  container.querySelectorAll("[data-action]").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      const action = btn.dataset.action;
      const slideId = parseInt(btn.dataset.slideId);
      if (action === "edit") openCarouselSlideEditor(slideId);
      if (action === "toggle") {
        const slide = appearanceSettings.carousel.slides.find(item => Number(item.id) === slideId);
        if (slide) toggleSlideVisibility(slideId, slide.is_active === false);
      }
      if (action === "delete") deleteCarouselSlide(slideId);
    });
  });
}

async function openCarouselSlideEditor(slideId) {
  const slide = appearanceSettings.carousel.slides.find(s => s.id === slideId);
  if (!slide) return;
  const editor = $("carouselSlideEditor");
  editor.replaceChildren();
  editor.hidden = false;
  const heading = document.createElement("h3");
  heading.textContent = "Edit carousel slide";
  editor.appendChild(heading);
  const fields = [
    ["eyebrow", "Eyebrow"], ["title", "Title"], ["subtitle", "Subtitle"],
    ["cta_primary_text", "Primary button text"], ["cta_primary_url", "Primary button URL"],
    ["cta_secondary_text", "Secondary button text"], ["cta_secondary_url", "Secondary button URL"],
    ["image_url", "Image URL"], ["image_alt", "Image alt text"], ["bubble_text", "Bubble text"],
    ["callout_1", "Callout 1"], ["callout_2", "Callout 2"],
    ["bg_gradient_1", "Background color 1"], ["bg_gradient_2", "Background color 2"]
  ];
  const controls = {};
  fields.forEach(([key, label]) => {
    const wrapper = document.createElement("label");
    wrapper.className = "form-field";
    wrapper.textContent = label;
    const input = key === "subtitle" ? document.createElement("textarea") : document.createElement("input");
    if (input.tagName === "INPUT") input.type = key.endsWith("_url") || key === "image_url" ? "url" : "text";
    input.value = slide[key] || "";
    input.dataset.slideField = key;
    wrapper.appendChild(input);
    controls[key] = input;
    editor.appendChild(wrapper);
  });
  const save = document.createElement("button");
  save.type = "button";
  save.className = "button button-primary";
  save.textContent = "Save slide";
  save.addEventListener("click", async () => {
    save.disabled = true;
    const updated = {};
    fields.forEach(([key]) => { updated[key] = controls[key].value.trim(); });
    try {
      const response = await adminFetch("/api/admin/appearance/carousel/slides/" + encodeURIComponent(slideId), {
        method: "PATCH",
        body: JSON.stringify(updated)
      });
      if (!response.ok) throw new Error(await apiErrorMessage(response, "save carousel slide"));
      const result = await response.json();
      Object.assign(slide, result);
      editor.hidden = true;
      renderCarouselManager();
      setGlobalMessage("Slide updated.");
    } catch (error) {
      setGlobalMessage(error.message || "Could not save carousel slide.", true);
    } finally {
      save.disabled = false;
    }
  });
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "button button-secondary";
  cancel.textContent = "Cancel";
  cancel.addEventListener("click", () => { editor.hidden = true; });
  editor.append(save, cancel);
}

async function toggleSlideVisibility(id, visible) {
  try {
    const res = await adminFetch("/api/admin/appearance/carousel/slides/" + id + "/visibility", {
      method: "PATCH",
      body: JSON.stringify({ is_active: visible })
    });
    if (!res.ok) throw new Error(await apiErrorMessage(res, "update carousel slide visibility"));
    setGlobalMessage((visible ? "Activated" : "Deactivated") + " slide #" + id);
    await loadCarouselSlides();
  } catch (err) {
    setGlobalMessage(err.message || "Failed to update slide.", true);
  }
}

async function deleteCarouselSlide(id) {
  const slide = appearanceSettings.carousel.slides.find(item => Number(item.id) === id);
  if (!slide || !confirm('Delete "' + (slide.title || "this slide") + '" from the carousel?')) return;
  try {
    const response = await adminFetch("/api/admin/appearance/carousel/slides/" + encodeURIComponent(id), { method: "DELETE" });
    if (!response.ok) throw new Error(await apiErrorMessage(response, "delete carousel slide"));
    setGlobalMessage("Carousel slide deleted.");
    await loadCarouselSlides();
  } catch (error) {
    setGlobalMessage(error.message || "Could not delete carousel slide.", true);
  }
}

async function createCarouselSlide() {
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
    if (!res.ok) throw new Error("Could not create carousel slide.");
    setGlobalMessage("New slide created");
    await loadCarouselSlides();
  } catch (err) {
    setGlobalMessage(err.message || "Failed to create slide", true);
  }
}

// Theme rendering
function loadThemePresets() {
  const selected = Number(appearanceSettings.theme?.presetId || 1);
  return [
    { id: 1, name: "Default Green", active: selected === 1 },
    { id: 2, name: "Warm Orange", active: selected === 2 },
    { id: 3, name: "Forest Green", active: selected === 3 },
    { id: 4, name: "Deep Magenta", active: selected === 4 }
  ];
}

function getThemePresetVariables(id) {
  const palettes = {
    1: { "--primary": "#176345", "--accent": "#e8e0df", "--bg-1": "#040a1c", "--bg-2": "#0b2152", "--ink": "#f3f6ff" },
    2: { "--primary": "#b94f18", "--accent": "#f2ae54", "--bg-1": "#24170f", "--bg-2": "#653315", "--ink": "#fff7eb" },
    3: { "--primary": "#1c6b50", "--accent": "#a8d5b5", "--bg-1": "#0c2019", "--bg-2": "#17412e", "--ink": "#f0fff4" },
    4: { "--primary": "#8b1e63", "--accent": "#ed78b5", "--bg-1": "#24101f", "--bg-2": "#571844", "--ink": "#fff2fb" }
  };
  return { ...getThemeVariables(), ...(palettes[id] || palettes[1]) };
}

function renderThemeCustomizer() {
  const container = $("themePresets");
  if (!container) return;

  const presets = loadThemePresets();
  container.innerHTML = "";

  presets.forEach(preset => {
    const card = document.createElement("div");
    card.className = "palette-preset-card " + (preset.active ? "active" : "");
    card.dataset.presetId = preset.id;
    card.innerHTML = `
      <div class="preset-colors">
        <div class="preset-color-swatch" style="background:${getThemePresetVariables(preset.id)["--primary"]}"></div>
        <div class="preset-color-swatch" style="background:${getThemePresetVariables(preset.id)["--accent"]}"></div>
        <div class="preset-color-swatch" style="background:${getThemePresetVariables(preset.id)["--bg-1"]}"></div>
        <div class="preset-color-swatch" style="background:${getThemePresetVariables(preset.id)["--bg-2"]}"></div>
      </div>
      <div class="preset-info">
        <h4>${preset.name}</h4>
        <span class="muted">${preset.name} palette</span>
      </div>
      ${preset.active ? '<span class="preset-badge active">ACTIVE</span>' : ''}
    `;
    container.appendChild(card);
  });

  const customFields = $("customPaletteFields");
  if (customFields) {
    customFields.replaceChildren();
    Object.entries(getThemeVariables()).forEach(([name, fallback]) => {
      const value = appearanceSettings.theme?.custom?.variables?.[name] || fallback;
      const field = document.createElement("div");
      field.className = "color-input-group";
      const label = document.createElement("label");
      label.textContent = name;
      const input = document.createElement("input");
      input.type = /^#[0-9a-f]{6}$/i.test(value) ? "color" : "text";
      input.value = value;
      input.dataset.var = name;
      const output = document.createElement("span");
      output.className = "color-value";
      output.textContent = value;
      field.append(label, input, output);
      customFields.appendChild(field);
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

  const root = document.documentElement.style;
  root.setProperty(varName, value);
  updateThemePreview();
}

function updateThemePreview() {
  const preview = $("themeLivePreview");
  if (preview) {
    const root = document.documentElement.style;
    Object.entries(getThemeVariables()).forEach(([name, value]) => {
      const stored = appearanceSettings.theme?.custom?.variables?.[name] || value;
      root.setProperty(name, stored);
    });
  }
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
  const logoUrl = getAppearanceImageUrl(header.navbar?.logoUrl);
  $("headerLogoPreview").style.backgroundImage = logoUrl ? "url(" + JSON.stringify(logoUrl) + ")" : "none";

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
  $("footerTagline").value = brand.tagline || "";
  $("footerEnabled").checked = footer.enabled !== false;
  $("footerPhone").value = footer.contact?.phone || "";
  $("footerEmail").value = footer.contact?.email || "";
  $("footerAddress").value = footer.contact?.address || "";
  $("footerCopyright").value = footer.copyright || "© ALFA SYSTEMS";
  $("footerDisclaimer").value = footer.disclaimer || "";

  $("footerBgColor").value = footer.styles?.backgroundColor || "#040a1c";
  $("footerTextColor").value = footer.styles?.textColor || "#f3f6ff";
  $("footerLinkColor").value = footer.styles?.linkColor || "#e8e0df";
  $("footerLinkHoverColor").value = footer.styles?.linkHoverColor || "#ffffff";
  $("footerBorderColor").value = /^#[0-9a-f]{6}$/i.test(footer.styles?.borderColor || "") ? footer.styles.borderColor : "#ffffff";
  const defaultColumns = [
    { title: "Explore", links: [{ text: "Products", url: "products.html" }, { text: "Services", url: "services.html" }, { text: "Orders", url: "orders.html" }, { text: "About ALFA", url: "about.html" }] },
    { title: "Contact", links: [{ text: "Contact ALFA SYSTEMS", url: "contact.html" }] },
    { title: "Visit / write", links: [{ text: "Contact ALFA SYSTEMS", url: "contact.html" }] }
  ];
  const columns = $("footerColumns");
  columns.replaceChildren();
  (Array.isArray(footer.columns) ? footer.columns : defaultColumns).forEach(column => columns.appendChild(createFooterColumnEditor(column)));
  const socials = $("footerSocialIcons");
  socials.replaceChildren();
  (Array.isArray(footer.socialLinks) ? footer.socialLinks : []).forEach(item => socials.appendChild(createSocialLinkEditor(item)));
}

function createFooterLinkRow(link) {
  const row = document.createElement("div");
  row.className = "column-link-row";
  const text = document.createElement("input");
  text.type = "text";
  text.dataset.footerLinkText = "true";
  text.value = link.text || "";
  text.placeholder = "Link text";
  const url = document.createElement("input");
  url.type = "text";
  url.dataset.footerLinkUrl = "true";
  url.value = link.url || "";
  url.placeholder = "Relative or HTTPS URL";
  const remove = document.createElement("button");
  remove.type = "button";
  remove.dataset.removeFooterLink = "true";
  remove.textContent = "×";
  row.append(text, url, remove);
  return row;
}

function createFooterColumnEditor(column) {
  const wrapper = document.createElement("section");
  wrapper.className = "footer-column-editor";
  const title = document.createElement("input");
  title.type = "text";
  title.dataset.footerColumnTitle = "true";
  title.value = column.title || "";
  title.placeholder = "Column title";
  const links = document.createElement("div");
  links.className = "column-links-list";
  (Array.isArray(column.links) ? column.links : []).forEach(link => links.appendChild(createFooterLinkRow(link)));
  const addLink = document.createElement("button");
  addLink.type = "button";
  addLink.dataset.addFooterLink = "true";
  addLink.textContent = "Add link";
  const remove = document.createElement("button");
  remove.type = "button";
  remove.dataset.removeFooterColumn = "true";
  remove.textContent = "Remove column";
  wrapper.append(title, links, addLink, remove);
  return wrapper;
}

function createSocialLinkEditor(item) {
  const row = document.createElement("div");
  row.className = "social-link-row";
  const platform = document.createElement("select");
  platform.dataset.socialPlatform = "true";
  ["Instagram", "Facebook", "YouTube", "LinkedIn", "X"].forEach(name => {
    const option = document.createElement("option");
    option.value = name;
    option.textContent = name;
    platform.appendChild(option);
  });
  platform.value = item.platform || "Instagram";
  const url = document.createElement("input");
  url.type = "url";
  url.dataset.socialUrl = "true";
  url.value = item.url || "";
  url.placeholder = "https://...";
  const remove = document.createElement("button");
  remove.type = "button";
  remove.dataset.removeSocialLink = "true";
  remove.textContent = "×";
  row.append(platform, url, remove);
  return row;
}

function renderLandingEditor() {
  const landing = appearanceSettings.landing || {};
  const hero = landing.hero || {};
  const about = landing.about || {};
  $("landingHeroEyebrow").value = hero.eyebrow || "";
  $("landingHeroHeading").value = hero.heading || "";
  $("landingHeroDescription").value = hero.description || "";
  $("landingHeroCtaText").value = hero.ctaText || "";
  $("landingHeroCtaUrl").value = hero.ctaUrl || "";
  $("landingAboutHeading").value = about.heading || "";
  $("landingAboutDescription").value = about.description || "";
  $("landingAboutCtaText").value = about.ctaText || "";
  $("landingAboutCtaUrl").value = about.ctaUrl || "";
  const sectionDefaults = { products: true, trust: true, categories: true, services: true, about: true };
  Object.keys(sectionDefaults).forEach(key => {
    $("landingShow" + key[0].toUpperCase() + key.slice(1)).checked = landing.sections?.[key] !== false;
  });
  $("landingFeaturedCount").value = Number(landing.featuredProductCount || 0);
  const list = $("landingSectionOrder");
  list.replaceChildren();
  const order = Array.isArray(landing.sectionOrder) ? landing.sectionOrder : Object.keys(sectionDefaults);
  order.filter(key => Object.prototype.hasOwnProperty.call(sectionDefaults, key)).forEach(key => {
    const item = document.createElement("li");
    item.dataset.section = key;
    const label = document.createElement("span");
    label.textContent = key[0].toUpperCase() + key.slice(1);
    const up = document.createElement("button");
    up.type = "button";
    up.dataset.orderMove = "-1";
    up.setAttribute("aria-label", "Move " + key + " up");
    up.textContent = "↑";
    const down = document.createElement("button");
    down.type = "button";
    down.dataset.orderMove = "1";
    down.setAttribute("aria-label", "Move " + key + " down");
    down.textContent = "↓";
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
  const announcement = appearanceSettings.header?.announcement || {};
  $("announcementEnabled").checked = announcement.enabled === true;
  $("announcementBgColor").value = /^#[0-9a-f]{6}$/i.test(announcement.backgroundColor || "") ? announcement.backgroundColor : "#176345";
  $("announcementTextColor").value = /^#[0-9a-f]{6}$/i.test(announcement.textColor || "") ? announcement.textColor : "#ffffff";
  const list = $("announcementMessages");
  list.replaceChildren();
  (Array.isArray(announcement.messages) ? announcement.messages : []).forEach(message => {
    const row = document.createElement("div");
    row.className = "announcement-message";
    const text = document.createElement("input");
    text.type = "text";
    text.value = message.text || "";
    text.placeholder = "Announcement text";
    text.setAttribute("aria-label", "Announcement text");
    const url = document.createElement("input");
    url.type = "url";
    url.value = message.url || "";
    url.placeholder = "Optional link";
    url.setAttribute("aria-label", "Announcement link");
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Remove";
    remove.dataset.removeAnnouncement = "true";
    row.append(text, url, remove);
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
  const header = appearanceSettings.header || {};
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
      ...(header.navbar || {}),
      logoUrl: header.navbar?.logoUrl || "",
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
      messages: Array.from($("announcementMessages").children).map(row => ({
        text: row.querySelector("input[type='text']").value.trim(),
        url: row.querySelector("input[type='url']").value.trim()
      })).filter(item => item.text)
    }
  };
  return appearanceSettings.header;
}

function collectThemeEditor() {
  const variables = { ...getThemeVariables(), ...(appearanceSettings.theme?.custom?.variables || {}) };
  document.querySelectorAll("#customPaletteFields input[data-var]").forEach(input => {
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
    displayFont: {
      family: $("typographyDisplayFont").value,
      customUrl: $("typographyDisplayFontCustom").querySelector("input").value.trim()
    },
    uiFont: {
      family: $("typographyUIFont").value,
      customUrl: $("typographyUIFontCustom").querySelector("input").value.trim()
    },
    scale: {
      base: $("typographyBaseSize").value.trim(),
      ratio: Number($("typographyRatio").value) || 1.25,
      fluid: $("typographyFluid").checked,
      clampMin: $("typographyClampMin").value.trim(),
      clampMax: $("typographyClampMax").value.trim()
    },
    headings: Object.fromEntries(["h1", "h2", "h3"].map(tag => [tag, {
      size: $("typography" + tag.toUpperCase() + "Size").value.trim(),
      weight: Number($("typography" + tag.toUpperCase() + "Weight").value) || 700,
      lineHeight: Number($("typography" + tag.toUpperCase() + "LineHeight").value) || 1.2,
      letterSpacing: $("typography" + tag.toUpperCase() + "LetterSpacing").value.trim()
    }])),
    body: {
      size: $("typographyBodySize").value.trim(),
      lineHeight: Number($("typographyBodyLineHeight").value) || 1.65,
      letterSpacing: $("typographyBodyLetterSpacing").value.trim()
    },
    buttons: {
      size: $("typographyButtonSize").value.trim(),
      weight: Number($("typographyButtonWeight").value) || 750,
      letterSpacing: $("typographyButtonLetterSpacing").value.trim()
    }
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
  const footer = appearanceSettings.footer || {};
  const columns = Array.from($("footerColumns").children).map(column => ({
    title: column.querySelector("[data-footer-column-title]").value.trim(),
    links: Array.from(column.querySelectorAll(".column-link-row")).map(row => ({
      text: row.querySelector("[data-footer-link-text]").value.trim(),
      url: row.querySelector("[data-footer-link-url]").value.trim()
    })).filter(link => link.text)
  })).filter(column => column.title || column.links.length);
  const socialLinks = Array.from($("footerSocialIcons").children).map(row => ({
    platform: row.querySelector("[data-social-platform]").value,
    url: row.querySelector("[data-social-url]").value.trim()
  })).filter(item => item.url);
  appearanceSettings.footer = {
    ...footer,
    enabled: $("footerEnabled").checked,
    brand: {
      ...(footer.brand || {}),
      logoUrl: footer.brand?.logoUrl || "",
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

// Live preview rendering
// exact origin for the public preview page — must match the deployed preview host
const PUBLIC_PREVIEW_ORIGIN = "https://alfasystemstcr.com";

function renderLivePreview() {
  const previewFrame = $("previewFrame");
  const statusEl = $("previewStatus");
  const mode = appearanceSettings.preview?.mode || "draft";

  if (statusEl) {
    statusEl.textContent = mode === "draft" ? "Draft" : "Published";
    statusEl.className = "preview-status " + mode;
  }

  if (!previewFrame?.contentWindow || window.location.origin === "null") return;
  if (mode === "published" && !appearanceSettings.publishedPreview) {
    loadPublishedAppearancePreview().catch(error => setGlobalMessage(error.message, true));
    return;
  }
  const settings = mode === "draft"
    ? {
        landing: appearanceSettings.landing,
        carousel: appearanceSettings.carousel,
        header: appearanceSettings.header,
        theme: appearanceSettings.theme,
        typography: appearanceSettings.typography,
        productDisplay: appearanceSettings.productDisplay,
        footer: appearanceSettings.footer
      }
    : appearanceSettings.publishedPreview;
  previewFrame.contentWindow.postMessage({
    type: "ALFA_APPEARANCE_PREVIEW",
    mode,
    settings
  }, PUBLIC_PREVIEW_ORIGIN);
}

async function loadPublishedAppearancePreview() {
  const sections = ["landing", "carousel", "header", "theme", "typography", "product-display", "footer"];
  const settings = {};
  await Promise.all(sections.map(async section => {
    const response = await fetch(API_URL + "/api/appearance/" + section);
    if (!response.ok) throw new Error("Could not load published " + section + " settings (HTTP " + response.status + ").");
    const key = section === "product-display" ? "productDisplay" : section;
    settings[key] = await response.json();
  }));
  appearanceSettings.publishedPreview = settings;
  renderLivePreview();
}

function collectAppearanceModule(moduleId) {
  if (moduleId === "appearance-landingView") collectLandingEditor();
  else if (moduleId === "appearance-headerView") collectHeaderEditor();
  else if (moduleId === "appearance-themeView") collectThemeEditor();
  else if (moduleId === "appearance-typographyView") collectTypographyEditor();
  else if (moduleId === "appearance-product-displayView") collectProductDisplayEditor();
  else if (moduleId === "appearance-footerView") collectFooterEditor();
}

function refreshAppearancePreviewFromEditor(target) {
  const module = target.closest(".sub-view");
  if (!module) return;
  collectAppearanceModule(module.id);
  renderLivePreview();
}

function injectPreviewStyles() {
  const theme = appearanceSettings.theme || {};
  const customVars = theme.custom?.variables || getThemeVariables();

  let styleEl = document.getElementById("__claude_preview_styles__");
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = "__claude_preview_styles__";
    document.head.appendChild(styleEl);
  }

  const cssVars = Object.entries(customVars || {}).map(([k, v]) => `${k}: ${v};`).join("\n");
  styleEl.textContent = `:root {\n${cssVars}\n}`;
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
    appearanceSettings.header.announcement.messages.splice(Array.from($("announcementMessages").children).indexOf(button.closest(".announcement-message")), 1);
    renderAnnouncementMessages();
    collectHeaderEditor();
    renderLivePreview();
  });
  $("addFooterColumn")?.addEventListener("click", () => {
    $("footerColumns").appendChild(createFooterColumnEditor({ title: "", links: [] }));
  });
  $("footerColumns")?.addEventListener("click", event => {
    if (event.target.closest("[data-remove-footer-column]")) event.target.closest(".footer-column-editor").remove();
    else if (event.target.closest("[data-remove-footer-link]")) event.target.closest(".column-link-row").remove();
    else if (event.target.closest("[data-add-footer-link]")) {
      event.target.closest(".footer-column-editor").querySelector(".column-links-list").appendChild(createFooterLinkRow({}));
    }
    collectFooterEditor();
    renderLivePreview();
  });
  $("addSocialIcon")?.addEventListener("click", () => {
    $("footerSocialIcons").appendChild(createSocialLinkEditor({}));
  });
  $("footerSocialIcons")?.addEventListener("click", event => {
    if (!event.target.closest("[data-remove-social-link]")) return;
    event.target.closest(".social-link-row").remove();
    collectFooterEditor();
    renderLivePreview();
  });

  $("landingSaveDraft")?.addEventListener("click", async () => {
    if (await saveAppearanceDraft("landing", collectLandingEditor())) setGlobalMessage("Draft saved");
  });
  $("landingPublish")?.addEventListener("click", async () => {
    if (await publishAppearance("landing")) setGlobalMessage("Published");
  });
  $("landingHistory")?.addEventListener("click", async () => {
    const history = await loadAppearanceHistory("landing");
    const items = history.history.map(item => "- v" + item.version + (item.description ? ": " + item.description : "")).join("\n");
    alert("Version " + history.latestVersion + "\n" + items);
  });

  // Carousel event handlers
  $("carouselAddSlide")?.addEventListener("click", createCarouselSlide);
  $("carouselSaveDraft")?.addEventListener("click", async () => {
    const saved = await saveAppearanceDraft("carousel", appearanceSettings.carousel);
    if (saved) setGlobalMessage("Draft saved");
  });
  $("carouselPublish")?.addEventListener("click", async () => {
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
    const saved = await saveAppearanceDraft("header", appearanceSettings.header);
    if (saved) setGlobalMessage("Draft saved");
  });
  $("headerPublish")?.addEventListener("click", async () => {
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
    const saved = await saveAppearanceDraft("theme", appearanceSettings.theme);
    if (saved) setGlobalMessage("Draft saved");
  });
  $("themePublish")?.addEventListener("click", async () => {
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
    const saved = await saveAppearanceDraft("typography", appearanceSettings.typography);
    if (saved) setGlobalMessage("Draft saved");
  });
  $("typographyPublish")?.addEventListener("click", async () => {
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
    const saved = await saveAppearanceDraft("productDisplay", appearanceSettings.productDisplay);
    if (saved) setGlobalMessage("Draft saved");
  });
  $("productDisplayPublish")?.addEventListener("click", async () => {
    const published = await publishAppearance("productDisplay");
    if (published) setGlobalMessage("Published");
  });
  $("productDisplayHistory")?.addEventListener("click", async () => {
    const history = await loadAppearanceHistory("productDisplay");
    if (history) {
      const items = history.history.map(h => "- v" + h.version + (h.description ? ": " + h.description : "")).join("\n");
      alert("Version " + history.latestVersion + "\n" + items);
    }
  });

  // Footer event handlers
  $("footerSaveDraft")?.addEventListener("click", async () => {
    const saved = await saveAppearanceDraft("footer", appearanceSettings.footer);
    if (saved) setGlobalMessage("Draft saved");
  });
  $("footerPublish")?.addEventListener("click", async () => {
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
    appearanceSettings.preview.mode = mode;
    $("previewStatus").textContent = mode === "draft" ? "Draft" : "Published";
    $("previewStatus").className = "preview-status " + mode;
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
    const card = event.target.closest(".palette-preset-card[data-preset-id]");
    if (!card) return;
    const presetId = Number(card.dataset.presetId);
    if (!Number.isInteger(presetId) || presetId < 1 || presetId > 4) return;
    appearanceSettings.theme = {
      ...(appearanceSettings.theme || {}),
      presetId,
      custom: {
        ...(appearanceSettings.theme?.custom || {}),
        variables: getThemePresetVariables(presetId)
      }
    };
    renderThemeCustomizer();
    collectThemeEditor();
    renderLivePreview();
    setGlobalMessage("Theme preset selected. Save the draft to keep this change.");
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
