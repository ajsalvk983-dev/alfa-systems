const Whatsapp_nmbr = "919846500877";
const CART_KEY = "alfaCart";
let storefrontAppearance = {};
let productDisplayResizeBound = false;

function load(key) {
  try {
    return JSON.parse(localStorage.getItem(key)) || [];
  } catch (e) {
    return [];
  }
}

function save(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function esc(text) {
  const d = document.createElement("div");
  d.textContent = text;
  return d.innerHTML;
}

// price can be a number (1200 -> ₹1,200, 1249.5 -> ₹1,249 with small .50) or text ("From ₹900", "₹1,200 + GST")
function formatPrice(v) {
  if (typeof v !== "number") return esc(String(v));
  const paiseTotal = Math.round(v * 100);
  const rupees = Math.floor(paiseTotal / 100);
  const paise = paiseTotal % 100;
  let html = "\u20B9" + rupees.toLocaleString("en-IN");
  if (paise) html += "<sup>." + String(paise).padStart(2, "0") + "</sup>";
  return html;
}

// Cloudinary delivers a smaller, modern-format copy of a photo when asked (f_auto = best format, q_auto = best quality, w_ = width)
function cld(url, w) {
  if (!url || url.indexOf("/image/upload/") === -1) return url;
  return url.replace("/image/upload/", "/image/upload/f_auto,q_auto,c_pad,ar_1:1,w_" + w + ",b_auto/");
}

function initProductImages(root) {
  const images = root.querySelectorAll("img:not([data-alfa-image-ready])");
  images.forEach(function (img) {
    img.dataset.alfaImageReady = "true";
    const tile = img.closest(".card-img-wrap,.category-image,.pd-photo,.pd-thumb,.pd-related-img,.lens,.search-product-image,.cart-item-image,.order-item-image,.checkout-item-image");
    const source = img.getAttribute("src");
    if (!tile || !source) return;

    function applyColor(color) {
      tile.style.backgroundColor = color;
      tile.classList.remove("image-loading");
    }

    function sampleColor() {
      if (!img.naturalWidth || !img.naturalHeight) {
        applyColor("#fff");
        return;
      }
      const cacheKey = "alfaImageColor:" + img.currentSrc;
      try {
        const cached = sessionStorage.getItem(cacheKey);
        if (cached && /^#[0-9a-f]{6}$/i.test(cached)) {
          applyColor(cached);
          return;
        }
      } catch (error) {
        // Storage can be unavailable in private browsing; sampling still works.
      }
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 10;
        canvas.height = 10;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) throw new Error("Canvas context unavailable");
        context.drawImage(img, 0, 0, 10, 10);
        const pixels = context.getImageData(0, 0, 10, 10).data;
        const samples = [];
        for (let offset = 0; offset < 10; offset += 1) {
          [0, 1, 8, 9].forEach(function (edge) {
            [edge * 10 + offset, offset * 10 + edge].forEach(function (index) {
              const pixel = index * 4;
              samples.push([pixels[pixel], pixels[pixel + 1], pixels[pixel + 2]]);
            });
          });
        }
        const channels = [0, 1, 2].map(function (channel) {
          const values = samples.map(function (rgb) { return rgb[channel]; }).sort(function (a, b) { return a - b; });
          return Math.round((values[values.length / 2 - 1] + values[values.length / 2]) / 2);
        });
        const color = "#" + channels.map(function (value) { return value.toString(16).padStart(2, "0"); }).join("");
        try {
          sessionStorage.setItem(cacheKey, color);
        } catch (error) {
          // A full or disabled session store should not prevent image rendering.
        }
        applyColor(color);
      } catch (error) {
        applyColor("#fff");
      }
    }

    tile.classList.add("image-loading");
    img.addEventListener("load", sampleColor, { once: true });
    img.addEventListener("error", function () { applyColor("#fff"); }, { once: true });
    img.crossOrigin = "anonymous";
    img.src = source;
    if (img.complete && img.naturalWidth) sampleColor();
  });
}

function showToast(message) {
  let toast = document.getElementById("toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "toast";
    toast.className = "toast-msg";
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(function () {
    toast.classList.remove("show");
  }, 1800);
}

function confirmAction(message, onConfirm) {
  const dialog = document.createElement("div");
  dialog.className = "site-confirm-backdrop";
  dialog.innerHTML =
    '<section class="site-confirm" role="dialog" aria-modal="true" aria-labelledby="confirmTitle">' +
    "<h2 id=\"confirmTitle\">Please confirm</h2>" +
    '<p class="site-confirm-message"></p>' +
    '<div class="site-confirm-actions"><button type="button" class="site-confirm-cancel">Cancel</button><button type="button" class="site-confirm-accept">Continue</button></div>' +
    "</section>";
  dialog.querySelector(".site-confirm-message").textContent = message;
  document.body.appendChild(dialog);
  const cancel = dialog.querySelector(".site-confirm-cancel");
  const accept = dialog.querySelector(".site-confirm-accept");
  function close() {
    dialog.remove();
  }
  cancel.addEventListener("click", close);
  accept.addEventListener("click", function () {
    close();
    onConfirm();
  });
  dialog.addEventListener("click", function (event) {
    if (event.target === dialog) close();
  });
  cancel.focus();
}

function updateBadge() {
  const badge = document.getElementById("cartCount");
  if (!badge) return;
  const count = load(CART_KEY).reduce(function (sum, item) {
    return sum + getSafeQuantity(item && item.qty);
  }, 0);
  badge.textContent = count;
  badge.hidden = count === 0;
}

const WISHLIST_KEY = "alfaWishlist";
const wishlistProductIds = new Set();
let wishlistSyncUserId = null;

function localWishlistIds() {
  const entries = load(WISHLIST_KEY);
  return entries.map(function (entry) {
    return String(entry && typeof entry === "object" ? entry.id || "" : entry || "");
  }).filter(Boolean);
}

function isProductWishlisted(id) {
  const key = String(id || "");
  return currentUser ? wishlistProductIds.has(key) : localWishlistIds().includes(key);
}

function updateWishlistButtons() {
  document.querySelectorAll(".card-wishlist").forEach(function (button) {
    const saved = isProductWishlisted(button.dataset.wishlistId);
    button.textContent = saved ? "♥" : "♡";
    button.setAttribute("aria-pressed", saved ? "true" : "false");
    button.setAttribute("aria-label", (saved ? "Remove " : "Add ") + (button.dataset.wishlistName || "product") + (saved ? " from" : " to") + " wishlist");
  });
}

async function syncWishlistForUser(user) {
  if (!user || wishlistSyncUserId === String(user.id)) return;
  const pending = localWishlistIds();
  for (const id of pending) {
    const response = await authFetch("/api/auth/wishlist/" + encodeURIComponent(id), { method: "POST" });
    if (response.status === 404) continue;
    if (!response.ok) throw new Error("Could not sync your saved products.");
  }
  if (pending.length) save(WISHLIST_KEY, []);
  const response = await authFetch("/api/auth/wishlist");
  if (!response.ok) throw new Error("Could not load your saved products.");
  const products = await response.json();
  if (!Array.isArray(products)) throw new Error("The wishlist API returned an invalid response.");
  wishlistProductIds.clear();
  products.forEach(function (product) { wishlistProductIds.add(String(product.id)); });
  wishlistSyncUserId = String(user.id);
  updateWishlistButtons();
}

async function toggleWishlist(button) {
  const id = button.dataset.wishlistId;
  if (!id) return;
  try {
    const user = currentUser || await getUser();
    if (user) {
      await syncWishlistForUser(user);
      const saved = wishlistProductIds.has(String(id));
      const response = await authFetch("/api/auth/wishlist/" + encodeURIComponent(id), {
        method: saved ? "DELETE" : "POST",
      });
      if (!response.ok) throw new Error("Could not update your wishlist.");
      if (saved) wishlistProductIds.delete(String(id));
      else wishlistProductIds.add(String(id));
    } else {
      const ids = localWishlistIds();
      const saved = ids.includes(String(id));
      save(WISHLIST_KEY, saved ? ids.filter(function (value) { return value !== String(id); }) : ids.concat(String(id)).slice(-200));
    }
    updateWishlistButtons();
    showToast(isProductWishlisted(id) ? "Saved to your wishlist" : "Removed from your wishlist");
  } catch (error) {
    showToast(error.message || "Could not update your wishlist.");
  }
}

window.addEventListener("alfa-auth-change", function (event) {
  if (!event.detail) {
    wishlistProductIds.clear();
    wishlistSyncUserId = null;
    updateWishlistButtons();
    return;
  }
  syncWishlistForUser(event.detail).catch(function (error) {
    showToast(error.message || "Could not sync your wishlist.");
  });
});

function getNumericPrice(value) {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const price = Number(value);
  return Number.isFinite(price) && price >= 0 ? price : null;
}

function getDiscount(product) {
  if (!product || typeof product.price !== "number" || typeof product.oldPrice !== "number") return null;
  if (!Number.isFinite(product.price) || !Number.isFinite(product.oldPrice) || product.price < 0 || product.oldPrice <= 0 || product.oldPrice <= product.price) return null;
  return {
    amount: product.oldPrice - product.price,
    percent: Math.round((product.oldPrice - product.price) / product.oldPrice * 100)
  };
}

function getSafeQuantity(value) {
  const quantity = Number(value);
  return Number.isFinite(quantity) ? Math.min(Math.max(Math.floor(quantity), 1), 99) : 1;
}

function cartItemFromProduct(product, quantity) {
  const numericPrice = getNumericPrice(product.price);
  return {
    id: product.id || "",
    name: product.name || "Product",
    image: product.image || "",
    price: numericPrice,
    priceText: numericPrice === null && typeof product.price === "string" ? product.price : "",
    oldPrice: typeof product.oldPrice === "number" ? getNumericPrice(product.oldPrice) : null,
    brand: product.brand || "",
    category: product.category || "",
    qty: getSafeQuantity(quantity)
  };
}

function findCatalogueProduct(item) {
  if (typeof products === "undefined" || !Array.isArray(products)) return null;
  return products.find(function (product) {
    return item.id && String(product.id) === String(item.id);
  }) || products.find(function (product) {
    return item.name && String(product.name).toLowerCase() === String(item.name).toLowerCase();
  }) || null;
}

function mergeCatalogueData(item, product) {
  if (!product) return item;
  if (!item.id) item.id = product.id || "";
  if (!item.name) item.name = product.name || "Product";
  if (!item.image) item.image = product.image || "";
  if (!item.brand) item.brand = product.brand || "";
  if (!item.category) item.category = product.category || "";

  const productPrice = getNumericPrice(product.price);
  item.price = productPrice;

  const productOldPrice = typeof product.oldPrice === "number" ? getNumericPrice(product.oldPrice) : null;
  item.oldPrice = productOldPrice;
  item.priceText = typeof product.price === "string" && productPrice === null ? product.price : "";
  return item;
}

function addToCart(btn, e) {
  if (e) e.stopPropagation();
  const card = btn.closest(".alfa-card-home");
  const name = card.querySelector(".card-title").textContent.trim();
  const id = card.dataset.id;
  const product = findCatalogueProduct({ id: id, name: name }) || {
    id: id,
    name: name,
    image: card.querySelector(".card-img-top").src
  };

  const cart = load(CART_KEY);
  const existing = cart.find(function (item) {
  return item && ((id && String(item.id) === String(id)) || item.name === name);
  });

  if (existing) {
    mergeCatalogueData(existing, product);
    existing.qty = Math.min(getSafeQuantity(existing.qty) + 1, 99);
  } else {
    cart.push(cartItemFromProduct(product, 1));
  }

  save(CART_KEY, cart);
  updateBadge();
  if (btn) {
    const originalText = btn.dataset.originalText || btn.textContent;
    btn.dataset.originalText = originalText;
    btn.textContent = "✓ Added";
    btn.classList.add("added");
    btn.disabled = true;
    setTimeout(function () {
      btn.textContent = originalText;
      btn.classList.remove("added");
      btn.disabled = false;
    }, 1100);
  }
  showToast(name + " added to cart");
}

let activeCategory = "all";
let searchText = "";

function applyFilters() {
  const cards = document.querySelectorAll(".alfa-card-home");
  if (!cards.length) return;
  let visible = 0;
  cards.forEach(function (card) {
    const title = card.querySelector(".card-title").textContent;
    const desc = card.querySelector(".card-text").textContent;
    const matchText = (title + " " + desc).toLowerCase().includes(searchText);
    const matchCategory = activeCategory === "all" || card.dataset.category === activeCategory;
    const show = matchText && matchCategory;
    card.style.display = show ? "flex" : "none";
    if (show) visible++;
  });
  const empty = document.getElementById("noResults");
  if (empty) empty.hidden = visible > 0;
}

const searchInput = document.querySelector(".search");
if (searchInput) {
  searchInput.addEventListener("input", function () {
    searchText = this.value.trim().toLowerCase();
    applyFilters();
  });
}

document.querySelectorAll(".chip").forEach(function (chip) {
  chip.addEventListener("click", function () {
    document.querySelectorAll(".chip").forEach(function (c) {
      c.classList.remove("active");
      c.setAttribute("aria-pressed", "false");
    });
    chip.classList.add("active");
    chip.setAttribute("aria-pressed", "true");
    activeCategory = chip.dataset.filter;
    applyFilters();
  });
});

function renderCart() {
  const list = document.getElementById("cartList");
  const summary = document.getElementById("cartSummary");
  if (!list) return;

  const count = document.getElementById("cartItemsCount");
  const layout = list.closest(".cart-layout");
  const cart = load(CART_KEY).filter(function (item) {
    return item && typeof item === "object";
  });
  cart.forEach(function (item) {
    const product = findCatalogueProduct(item);
    if (product) mergeCatalogueData(item, product);
    else {
      item.price = null;
      item.oldPrice = null;
      item.priceText = "";
    }
    item.price = getNumericPrice(item.price);
    item.oldPrice = typeof item.oldPrice === "number" ? getNumericPrice(item.oldPrice) : null;
    item.qty = getSafeQuantity(item.qty);
  });
  save(CART_KEY, cart);

  if (cart.length === 0) {
    if (count) count.textContent = "";
    if (layout) layout.classList.add("cart-empty");
    if (summary) summary.hidden = true;
    list.innerHTML =
      '<div class="empty-state">' +
      '<i class="fa-solid fa-cart-shopping"></i>' +
      "<h2>Your cart is empty</h2>" +
      "<p>You haven't added any products yet. Explore our weighing and business equipment to get started.</p>" +
      '<a href="products.html" class="btn btn-primary">Browse products</a>' +
      "</div>";
    summary.innerHTML = "";
    return;
  }
  if (layout) layout.classList.remove("cart-empty");
  if (summary) summary.hidden = false;

  const totalQuantity = cart.reduce(function (sum, item) {
    return sum + item.qty;
  }, 0);
  const itemsWithPrice = cart.filter(function (item) {
    return getNumericPrice(item.price) !== null;
  });
  const itemsWithoutPrice = cart.length - itemsWithPrice.length;
  const pricedSubtotal = itemsWithPrice.reduce(function (sum, item) {
    return sum + getNumericPrice(item.price) * item.qty;
  }, 0);
  const discountTotal = cart.reduce(function (sum, item) {
    const discount = getDiscount(item);
    return discount ? sum + discount.amount * item.qty : sum;
  }, 0);
  const totalLabel = itemsWithoutPrice
    ? formatPrice(pricedSubtotal) + "+"
    : formatPrice(pricedSubtotal);
  const categoryLabels = {
    platform: "Platform scales",
    counter: "Counter scales",
    label: "Label printing",
    portable: "Portable & precision",
    sealing: "Sealing machines"
  };
  if (count) {
    count.textContent = cart.length + (cart.length === 1 ? " product" : " products") +
      " · " + totalQuantity + (totalQuantity === 1 ? " item" : " items");
  }

  list.innerHTML = cart
    .map(function (item, i) {
      const price = getNumericPrice(item.price);
      const discount = getDiscount(item);
      const category = categoryLabels[item.category] || item.category;
      const brandCategory = [item.brand, category].filter(Boolean).map(esc).join(" <span aria-hidden=\"true\">·</span> ");

      return (
        '<div class="cart-item">' +
        (item.image
          ? '<span class="cart-item-image"><img src="' + esc(cld(item.image, 220)) + '" alt="' + esc(item.name || "Product image") + '" /></span>'
          : '<div class="cart-image-placeholder" aria-hidden="true"><i class="fa-solid fa-box-open"></i></div>') +
        '<div class="cart-info">' +
        '<strong class="cart-name">' + esc(item.name || "Product") + "</strong>" +
        (brandCategory ? '<div class="cart-meta">' + brandCategory + "</div>" : "") +
        '<div class="cart-price">' +
          (price === null ? esc(item.priceText || "Ask price") : formatPrice(price)) +
          (discount ? ' <s>' + formatPrice(price + discount.amount) + '</s><span class="discount-label">' + discount.percent + '% off</span>' : "") +
          "</div>" +
        '<div class="qty-box">' +
        '<button type="button" data-cart-action="decrease" data-index="' + i + '" aria-label="Decrease quantity of ' + esc(item.name || "product") + '"' + (item.qty <= 1 ? " disabled" : "") + '>&minus;</button>' +
        '<span aria-label="Quantity">' + item.qty + "</span>" +
        '<button type="button" data-cart-action="increase" data-index="' + i + '" aria-label="Increase quantity of ' + esc(item.name || "product") + '"' + (item.qty >= 99 ? " disabled" : "") + '>+</button>' +
        "</div>" +
        "</div>" +
        '<div class="cart-item-side">' +
        '<div class="cart-line-subtotal">Subtotal: <strong>' +
          (price === null ? esc(item.priceText || "Ask price") : formatPrice(price * item.qty)) + "</strong></div>" +
        '<button type="button" class="remove-btn" data-cart-action="remove" data-index="' + i + '" aria-label="Remove ' + esc(item.name || "product") + ' from cart">' +
        '<i class="fa-solid fa-trash" aria-hidden="true"></i><span>Remove</span></button>' +
        "</div>" +
        "</div>"
      );
    })
    .join("");

  summary.innerHTML =
    '<div class="cart-summary">' +
    "<h2>Order Summary</h2>" +
    '<div class="cart-summary-row"><span>Total items</span><strong>' + totalQuantity + "</strong></div>" +
    '<div class="cart-summary-row"><span>Products</span><strong>' + cart.length + "</strong></div>" +
    (discountTotal > 0
      ? '<div class="cart-summary-row cart-summary-discount"><span>You save</span><strong>&minus;' + formatPrice(discountTotal) + "</strong></div>"
      : "") +
    '<div class="cart-summary-row"><span>Product subtotal</span><strong>' + totalLabel + "</strong></div>" +
    '<div class="cart-summary-row"><span>Delivery charge</span><strong>To be confirmed</strong></div>' +
    '<div class="cart-summary-row cart-summary-total"><span>Final total</span><strong>To be confirmed</strong></div>' +
    (itemsWithoutPrice
      ? '<p class="cart-summary-note">' + itemsWithoutPrice + (itemsWithoutPrice === 1 ? " product has" : " products have") + ' no fixed price. The team will confirm the final price.</p>'
      : '<p class="cart-summary-note">Delivery charges are confirmed based on your location and order.</p>') +
    '<div class="cart-actions">' +
    '<a href="checkout.html" class="btn btn-primary checkout-link"><i class="fa-solid fa-arrow-right" aria-hidden="true"></i> Proceed to checkout</a>' +
    '<button type="button" class="btn checkout-whatsapp" data-cart-action="order"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> Order on WhatsApp</button>' +
    '<a href="products.html" class="cart-continue"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i> Continue shopping</a>' +
    '<button type="button" class="cart-clear" data-cart-action="clear">Clear cart</button>' +
    "</div>" +
    "</div>";
}

function setupCartControls() {
  const list = document.getElementById("cartList");
  const summary = document.getElementById("cartSummary");

  if (list) {
    list.addEventListener("click", function (event) {
      const button = event.target.closest("[data-cart-action]");
      if (!button) return;

      const index = Number(button.dataset.index);
      if (button.dataset.cartAction === "decrease") changeQty(index, -1);
      if (button.dataset.cartAction === "increase") changeQty(index, 1);
      if (button.dataset.cartAction === "remove") removeFromCart(index);
    });
  }

  if (summary) {
    summary.addEventListener("click", function (event) {
      const button = event.target.closest("[data-cart-action]");
      if (!button) return;

      if (button.dataset.cartAction === "clear") clearCart();
      if (button.dataset.cartAction === "order") placeOrder();
    });
  }
}

function changeQty(i, delta) {
  const cart = load(CART_KEY);
  if (!cart[i]) return;
  cart[i].qty = Math.min(Math.max(getSafeQuantity(cart[i].qty) + delta, 1), 99);
  save(CART_KEY, cart);
  updateBadge();
  renderCart();
}

function safeAppearanceUrl(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const url = new URL(value.trim(), window.location.href);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return "";
    return url.href;
  } catch {
    return "";
  }
}

function setAppearanceColor(element, property, value) {
  if (typeof value === "string" && CSS.supports("color", value)) element.style[property] = value;
}

function applyProductDisplay(settings) {
  storefrontAppearance.productDisplay = settings;
  const grid = document.getElementById("productGrid");
  if (!grid) return;
  const count = Number(settings.productCount);
  if (Number.isInteger(count) && count >= 0) grid.dataset.featuredLimit = String(count);
  const applyColumns = function () {
    const activeSettings = storefrontAppearance.productDisplay || settings;
    const sizes = activeSettings.cardsPerRow || {};
    const key = window.innerWidth <= 480 ? "mobile" : window.innerWidth <= 768 ? "tablet" : window.innerWidth <= 1200 ? "desktop" : "wide";
    const fallback = key === "mobile" ? 1 : key === "tablet" ? 2 : key === "wide" ? 4 : 3;
    const columns = Math.max(1, Math.min(6, Number(sizes[key]) || fallback));
    grid.style.gridTemplateColumns = activeSettings.layout === "list" ? "1fr" : "repeat(" + columns + ", minmax(0, 1fr))";
    grid.style.gap = activeSettings.density === "compact" ? "12px" : activeSettings.density === "spacious" ? "28px" : "";
  };
  applyColumns();
  if (!productDisplayResizeBound) {
    window.addEventListener("resize", applyColumns, { passive: true });
    productDisplayResizeBound = true;
  }
  grid.classList.toggle("product-layout-list", settings.layout === "list");
  if (typeof products !== "undefined" && Number.isInteger(count) && count >= 0) {
    grid.replaceChildren();
    renderProductGrid();
  }
  grid.querySelectorAll(".alfa-card-home").forEach(function (card) {
    card.classList.toggle("appearance-card-minimal", settings.cardStyle === "minimal");
    card.classList.toggle("appearance-card-bordered", settings.cardStyle === "bordered");
    card.classList.toggle("appearance-hover-lift", settings.hoverEffect === "lift");
    card.classList.toggle("appearance-hover-zoom", settings.hoverEffect === "zoom");
    card.classList.toggle("appearance-hover-none", settings.hoverEffect === "none");
    const imageWrap = card.querySelector(".card-img-wrap");
    if (imageWrap) {
      const ratio = settings.imageAspectRatio || "1:1";
      imageWrap.style.aspectRatio = ratio === "auto" ? "" : ratio.replace(":", " / ");
    }
    const show = settings.show || {};
    const price = card.querySelector(".card-price-block");
    const wishlist = card.querySelector(".card-wishlist");
    if (price) price.hidden = show.price === false;
    if (wishlist) wishlist.hidden = show.wishlist === false;
    card.querySelectorAll(".card-old-price").forEach(node => { node.hidden = show.oldPrice === false; });
    card.querySelectorAll(".card-discount, .card-off-text").forEach(node => { node.hidden = show.badge === false; });
    const brand = card.querySelector(".card-brand");
    if (show.brand && !brand && card.dataset.brand) {
      const brandLabel = document.createElement("p");
      brandLabel.className = "card-brand";
      brandLabel.textContent = card.dataset.brand;
      card.querySelector(".card-body")?.insertBefore(brandLabel, card.querySelector(".card-sub"));
    } else if (brand) {
      brand.hidden = show.brand === false;
    }
    const askPrice = card.querySelector(".card-price-ask");
    if (askPrice && settings.askPriceText) askPrice.textContent = settings.askPriceText;
  });
}

function applyAppearanceSettings(settings) {
    if (!settings || typeof settings !== "object") return;

    const themeVars = settings.theme?.custom?.variables;
    if (themeVars && typeof themeVars === "object") {
      Object.entries(themeVars).forEach(function ([name, value]) {
        if (/^--[a-z0-9-]+$/i.test(name) && typeof value === "string") {
          document.documentElement.style.setProperty(name, value);
        }
      });
    }

    const typography = settings.typography;
    if (typography) {
      const familyValue = family => typeof family === "string" && /^[a-z0-9 ,'-]+$/i.test(family) ? '"' + family.replace(/"/g, "") + '"' : "";
      const resolveFontFamily = function (key, setting, fallback) {
        const family = setting?.family;
        const linkId = "alfa-font-" + key;
        const existingLink = document.getElementById(linkId);
        if (family === "custom") {
          try {
            const fontUrl = new URL(setting.customUrl);
            if (fontUrl.origin !== "https://fonts.googleapis.com" || !/^\/css2?$/.test(fontUrl.pathname)) return fallback;
            let link = existingLink;
            if (!link) {
              link = document.createElement("link");
              link.id = linkId;
              link.rel = "stylesheet";
              document.head.appendChild(link);
            }
            link.href = fontUrl.href;
            const name = fontUrl.searchParams.get("family") || "";
            return name.split(":")[0].replace(/\+/g, " ").trim() || fallback;
          } catch {
            return fallback;
          }
        }
        existingLink?.remove();
        return family || fallback;
      };
      const displayFont = familyValue(resolveFontFamily("display", typography.displayFont, "Fraunces"));
      const uiFont = familyValue(resolveFontFamily("ui", typography.uiFont, "Inter"));
      if (displayFont) document.documentElement.style.setProperty("--font-display", displayFont + ", Georgia, serif");
      if (uiFont) document.documentElement.style.setProperty("--font-ui", uiFont + ", Arial, sans-serif");
      const setIfValid = (element, property, value, support) => {
        if (typeof value === "string" && CSS.supports(support, value)) element.style[property] = value;
      };
      const scale = typography.scale || {};
      const base = typeof scale.base === "string" && CSS.supports("font-size", scale.base) ? scale.base : "";
      const ratio = Number(scale.ratio);
      const fluidClamp = function (value, factor) {
        if (!scale.fluid) return "";
        const minimum = String(scale.clampMin || "0.875rem").match(/^([0-9]*\.?[0-9]+)(rem|em|px)$/);
        const maximum = String(scale.clampMax || "1.25rem").match(/^([0-9]*\.?[0-9]+)(rem|em|px)$/);
        if (!minimum || !maximum || minimum[2] !== maximum[2] || Number(minimum[1]) >= Number(maximum[1])) return "";
        const min = (Number(minimum[1]) * factor).toFixed(3) + minimum[2];
        const max = (Number(maximum[1]) * factor).toFixed(3) + maximum[2];
        const clamp = "clamp(" + min + ", calc(" + value + " + 1vw), " + max + ")";
        return CSS.supports("font-size", clamp) ? clamp : "";
      };
      ["h1", "h2", "h3"].forEach(function (tag) {
        const style = typography.headings?.[tag];
        const exponent = tag === "h1" ? 3 : tag === "h2" ? 2 : 1;
        let scaledSize = "";
        const parsedBase = base.match(/^([0-9]*\.?[0-9]+)(rem|em|px)$/);
        if (parsedBase && Number.isFinite(ratio) && ratio >= 1.1 && ratio <= 2) {
          const middle = (Number(parsedBase[1]) * Math.pow(ratio, exponent)).toFixed(3) + parsedBase[2];
          scaledSize = fluidClamp(middle, Math.pow(ratio, exponent)) || middle;
        }
        document.querySelectorAll(tag).forEach(function (heading) {
          setIfValid(heading, "fontSize", style?.size || scaledSize, "font-size");
          if (!style) return;
          if (Number(style.weight) >= 100 && Number(style.weight) <= 900) heading.style.fontWeight = String(style.weight);
          if (Number(style.lineHeight) > 0 && Number(style.lineHeight) <= 5) heading.style.lineHeight = String(style.lineHeight);
          setIfValid(heading, "letterSpacing", style.letterSpacing, "letter-spacing");
        });
      });
      if (typography.body) {
        setIfValid(document.body, "fontSize", typography.body.size || fluidClamp(base, 1) || base, "font-size");
        if (Number(typography.body.lineHeight) > 0 && Number(typography.body.lineHeight) <= 5) document.body.style.lineHeight = String(typography.body.lineHeight);
        setIfValid(document.body, "letterSpacing", typography.body.letterSpacing, "letter-spacing");
      }
      if (typography.buttons) {
        document.querySelectorAll("button, .site-button-primary, .site-button-secondary").forEach(function (button) {
          setIfValid(button, "fontSize", typography.buttons.size, "font-size");
          if (Number(typography.buttons.weight) >= 100 && Number(typography.buttons.weight) <= 900) button.style.fontWeight = String(typography.buttons.weight);
          setIfValid(button, "letterSpacing", typography.buttons.letterSpacing, "letter-spacing");
        });
      }
    }

    const landing = settings.landing;
    if (landing) {
      const heroEyebrow = document.querySelector(".home-hero .slide-eyebrow");
      const heroHeading = document.querySelector(".home-hero .slide-title");
      const heroDescription = document.querySelector(".home-hero .slide-sub");
      const heroCta = document.querySelector(".home-hero .slide-actions .slide-btn");
      if (heroEyebrow && landing.hero?.eyebrow !== undefined) heroEyebrow.textContent = landing.hero.eyebrow;
      if (heroHeading && landing.hero?.heading !== undefined) heroHeading.textContent = landing.hero.heading;
      if (heroDescription && landing.hero?.description !== undefined) heroDescription.textContent = landing.hero.description;
      if (heroCta) {
        if (landing.hero?.ctaText !== undefined) heroCta.textContent = landing.hero.ctaText;
        if (landing.hero?.ctaUrl !== undefined) heroCta.setAttribute("href", safeAppearanceUrl(landing.hero.ctaUrl) || "#");
      }

      const about = document.querySelector("#about");
      if (about && landing.about) {
        const heading = about.querySelector("h2");
        const copy = about.querySelector(".why-copy > p:not(.site-eyebrow)");
        const cta = about.querySelector(".why-copy a");
        if (heading && landing.about.heading !== undefined) heading.textContent = landing.about.heading;
        if (copy && landing.about.description !== undefined) copy.textContent = landing.about.description;
        if (cta && landing.about.ctaText !== undefined) cta.textContent = landing.about.ctaText;
        if (cta && landing.about.ctaUrl !== undefined) cta.setAttribute("href", safeAppearanceUrl(landing.about.ctaUrl) || "#");
      }
      if (landing.sections) {
        const sectionMap = {
          products: document.querySelector("#products"),
          trust: document.querySelector(".trust-row"),
          categories: document.querySelector(".category-grid")?.closest("section"),
          services: document.querySelector(".home-services"),
          about: document.querySelector("#about")
        };
        Object.entries(sectionMap).forEach(function ([key, section]) {
          if (section && Object.prototype.hasOwnProperty.call(landing.sections, key)) {
            section.hidden = landing.sections[key] === false;
          }
        });
        if (Array.isArray(landing.sectionOrder)) {
          const orderMap = {
            products: sectionMap.products,
            trust: sectionMap.trust,
            categories: sectionMap.categories,
            about: sectionMap.about,
            services: sectionMap.services
          };
          const main = document.querySelector("main");
          const hero = main?.querySelector(".home-hero");
          let insertionPoint = hero?.nextElementSibling || main?.firstElementChild;
          landing.sectionOrder.forEach(function (key) {
            const section = orderMap[key];
            if (!main || !section || !section.isConnected) return;
            if (section !== insertionPoint) main.insertBefore(section, insertionPoint);
            insertionPoint = section.nextElementSibling;
          });
        }
      }
      if (Number.isInteger(Number(landing.featuredProductCount))) {
        const grid = document.getElementById("productGrid");
        if (grid) {
          grid.dataset.featuredLimit = String(Math.max(0, Number(landing.featuredProductCount)));
          grid.innerHTML = "";
          renderProductGrid();
        }
      }
    }

    const header = settings.header;
    if (header) {
      const topBar = document.querySelector(".top-info-bar");
      if (topBar) topBar.hidden = header.topBar?.showOffer === false && header.topBar?.showPhone === false && header.topBar?.showWhatsApp === false && header.topBar?.showShopNow === false;
      const phone = topBar?.querySelector('a[href^="tel:"]');
      const whatsapp = topBar?.querySelector('a[href^="https://wa.me"]');
      const offer = topBar?.querySelector(".top-offer");
      const shop = topBar?.querySelector(".top-shop-link");
      if (phone) {
        phone.hidden = header.topBar?.showPhone === false;
        if (header.topBar?.phone) {
          phone.href = "tel:" + header.topBar.phone;
          phone.lastChild.textContent = " " + header.topBar.phone;
        }
      }
      if (whatsapp) {
        whatsapp.hidden = header.topBar?.showWhatsApp === false;
        if (header.topBar?.whatsapp) {
          whatsapp.href = "https://wa.me/" + header.topBar.whatsapp.replace(/[^0-9]/g, "");
        }
      }
      if (offer) {
        offer.hidden = header.topBar?.showOffer === false;
        if (header.topBar?.offerText) offer.textContent = header.topBar.offerText;
      }
      if (shop) {
        shop.hidden = header.topBar?.showShopNow === false;
        if (header.topBar?.shopNowText) shop.firstChild.textContent = header.topBar.shopNowText + " ";
        if (header.topBar?.shopNowUrl) {
          const shopUrl = safeAppearanceUrl(header.topBar.shopNowUrl);
          if (shopUrl) shop.setAttribute("href", shopUrl);
          else shop.removeAttribute("href");
        }
      }
      const navbarBrand = document.querySelector(".navbar-brand img");
      if (navbarBrand && header.navbar?.logoUrl) {
        const logoUrl = safeAppearanceUrl(header.navbar.logoUrl);
        if (logoUrl) navbarBrand.src = logoUrl;
        navbarBrand.alt = header.navbar.logoAlt || "ALFA SYSTEMS";
      }
      const search = document.querySelector(".navbar .search");
      if (search && header.navbar?.searchPlaceholder) search.placeholder = header.navbar.searchPlaceholder;
      const navLinks = { home: "alfa.html", products: "products.html", services: "services.html", orders: "orders.html", account: "account.html", cart: "cart.html" };
      Object.entries(navLinks).forEach(function ([key, href]) {
        const link = document.querySelector(".nav-icons a[href='" + href + "']");
        if (link && header.navbar?.navIcons && Object.prototype.hasOwnProperty.call(header.navbar.navIcons, key)) {
          link.hidden = header.navbar.navIcons[key] === false;
        }
      });

      const announcement = header.announcement;
      let bar = document.getElementById("alfaAnnouncementBar");
      if (announcement?.enabled && Array.isArray(announcement.messages) && announcement.messages.length) {
        if (!bar) {
          bar = document.createElement("div");
          bar.id = "alfaAnnouncementBar";
          bar.className = "alfa-announcement-bar";
          const anchor = document.createElement("a");
          bar.appendChild(anchor);
          const topBarElement = document.querySelector(".top-info-bar");
          if (topBarElement?.parentElement) topBarElement.parentElement.insertBefore(bar, topBarElement.nextSibling);
          else document.querySelector(".navbar")?.before(bar);
        }
        const message = announcement.messages.find(item => item && typeof item.text === "string" && item.text.trim());
        const anchor = bar.querySelector("a");
        if (message && anchor) {
          anchor.textContent = message.text;
          const safeUrl = safeAppearanceUrl(message.url);
          if (safeUrl) {
            anchor.href = safeUrl;
            anchor.removeAttribute("aria-disabled");
          } else {
            anchor.removeAttribute("href");
            anchor.setAttribute("aria-disabled", "true");
          }
          setAppearanceColor(bar, "backgroundColor", announcement.backgroundColor);
          setAppearanceColor(bar, "color", announcement.textColor);
          bar.hidden = false;
        } else {
          bar.hidden = true;
        }
      } else if (bar) {
        bar.hidden = true;
      }
    }

    const carousel = settings.carousel;
    if (carousel && Array.isArray(carousel.slides)) {
      const inner = document.querySelector(".alfa-carousel .carousel-inner");
      const indicators = document.querySelector(".alfa-carousel .carousel-indicators");
      if (inner && indicators) {
        const activeSlides = carousel.slides.filter(slide => slide.is_active !== false);
        indicators.innerHTML = activeSlides.map(function (_, index) {
          return '<li data-target="#carouselExampleIndicators" data-slide-to="' + index + '" class="' + (index === 0 ? "active" : "") + '" aria-label="Slide ' + (index + 1) + '"></li>';
        }).join("");
        inner.replaceChildren();
        activeSlides.forEach(function (slide, index) {
          const item = document.createElement("article");
          item.className = "carousel-item" + (index === 0 ? " active" : "");
          item.setAttribute("aria-label", (index + 1) + " of " + activeSlides.length);
          const panel = document.createElement("div");
          panel.className = "alfa-slide";
          if (CSS.supports("color", slide.bg_gradient_1 || "")) panel.style.setProperty("--bg1", slide.bg_gradient_1);
          if (CSS.supports("color", slide.bg_gradient_2 || "")) panel.style.setProperty("--bg2", slide.bg_gradient_2);
          const copy = document.createElement("div");
          copy.className = "slide-copy";
          const eyebrow = document.createElement("p");
          eyebrow.className = "slide-eyebrow";
          eyebrow.textContent = slide.eyebrow || "";
          const title = document.createElement("h2");
          title.className = "slide-title";
          title.textContent = slide.title || "";
          const subtitle = document.createElement("p");
          subtitle.className = "slide-sub";
          subtitle.textContent = slide.subtitle || "";
          const actions = document.createElement("div");
          actions.className = "slide-actions";
          [[slide.cta_primary_text, slide.cta_primary_url, "slide-btn"], [slide.cta_secondary_text, slide.cta_secondary_url, "slide-btn slide-btn-ghost glass"]].forEach(function (cta) {
            const href = safeAppearanceUrl(cta[1] || "");
            if (!cta[0] || !href) return;
            const link = document.createElement("a");
            link.className = cta[2];
            link.href = href;
            link.textContent = cta[0];
            actions.appendChild(link);
          });
          copy.append(eyebrow, title, subtitle);
          if (actions.childElementCount) copy.appendChild(actions);
          const media = document.createElement("div");
          media.className = "slide-media";
          const lens = document.createElement("div");
          lens.className = "lens";
          const imageUrl = safeAppearanceUrl(slide.image_url || "");
          if (imageUrl) {
            const image = document.createElement("img");
            image.className = "slide-img";
            image.src = imageUrl;
            image.alt = slide.image_alt || slide.title || "Carousel image";
            image.loading = "lazy";
            lens.appendChild(image);
          }
          media.appendChild(lens);
          if (slide.bubble_text) {
            const bubble = document.createElement("span");
            bubble.className = "slide-bubble";
            bubble.textContent = slide.bubble_text;
            media.appendChild(bubble);
          }
          if (slide.callout_1 || slide.callout_2) {
            const callouts = document.createElement("div");
            callouts.className = "slide-callouts";
            [slide.callout_1, slide.callout_2].filter(Boolean).forEach(function (text) {
              const callout = document.createElement("span");
              callout.textContent = text;
              callouts.appendChild(callout);
            });
            media.appendChild(callouts);
          }
          panel.append(copy, media);
          item.appendChild(panel);
          inner.appendChild(item);
        });
        setupCarouselSwipe();
      }
    }

    const landingHero = settings.landing?.hero;
    if (landingHero) {
      const hero = document.querySelector(".home-hero");
      const eyebrow = hero?.querySelector(".slide-eyebrow");
      const heading = hero?.querySelector(".slide-title");
      const description = hero?.querySelector(".slide-sub");
      const cta = hero?.querySelector(".slide-actions .slide-btn");
      if (eyebrow && landingHero.eyebrow !== undefined) eyebrow.textContent = landingHero.eyebrow;
      if (heading && landingHero.heading !== undefined) heading.textContent = landingHero.heading;
      if (description && landingHero.description !== undefined) description.textContent = landingHero.description;
      if (cta) {
        if (landingHero.ctaText !== undefined) cta.textContent = landingHero.ctaText;
        if (landingHero.ctaUrl !== undefined) cta.href = safeAppearanceUrl(landingHero.ctaUrl) || "#";
      }
    }

    const productDisplay = settings.productDisplay;
    if (productDisplay) {
      applyProductDisplay(productDisplay);
    }

    const footer = settings.footer;
    if (footer) {
      const footerEl = document.querySelector(".site-footer");
      if (footerEl) {
        footerEl.hidden = footer.enabled === false;
        setAppearanceColor(footerEl, "backgroundColor", footer.styles?.backgroundColor);
        setAppearanceColor(footerEl, "color", footer.styles?.textColor);
        setAppearanceColor(footerEl, "borderColor", footer.styles?.borderColor);
        if (typeof footer.styles?.linkHoverColor === "string" && CSS.supports("color", footer.styles.linkHoverColor)) {
          footerEl.style.setProperty("--footer-link-hover", footer.styles.linkHoverColor);
        }
        footerEl.querySelectorAll("a").forEach(function (link) {
          setAppearanceColor(link, "color", footer.styles?.linkColor);
        });
        const tagline = footerEl.querySelector(".footer-brand p");
        const copyright = footerEl.querySelector(".footer-bottom span:first-child");
        const disclaimer = footerEl.querySelector(".footer-bottom span:last-child");
        const logo = footerEl.querySelector(".footer-brand img");
        if (tagline && footer.brand?.tagline !== undefined) tagline.textContent = footer.brand.tagline;
        if (copyright && footer.copyright !== undefined) copyright.textContent = footer.copyright;
        if (disclaimer && footer.disclaimer !== undefined) disclaimer.textContent = footer.disclaimer;
        if (logo && footer.brand?.logoUrl) {
          const logoUrl = safeAppearanceUrl(footer.brand.logoUrl);
          if (logoUrl) logo.src = logoUrl;
          logo.alt = footer.brand.logoAlt || "ALFA SYSTEMS";
        }
        if (Array.isArray(footer.columns)) {
          const grid = footerEl.querySelector(".footer-grid");
          const brandColumn = grid?.querySelector(".footer-brand");
          if (grid && brandColumn) {
            grid.querySelectorAll(".footer-col").forEach(column => column.remove());
            footer.columns.forEach(function (column) {
              const block = document.createElement("div");
              block.className = "footer-col";
              const heading = document.createElement("h2");
              heading.textContent = column.title || "";
              block.appendChild(heading);
              (Array.isArray(column.links) ? column.links : []).forEach(function (item) {
                const url = safeAppearanceUrl(item.url);
                if (!url || !item.text) return;
                const link = document.createElement("a");
                link.href = url;
                link.textContent = item.text;
                block.appendChild(link);
              });
              grid.appendChild(block);
            });
          }
        }
        if (footer.contact) {
          const contact = footerEl.querySelectorAll(".footer-col")[1];
          if (contact) {
            const values = [
              ["Phone: " + (footer.contact.phone || ""), footer.contact.phone ? "tel:" + footer.contact.phone : ""],
              [footer.contact.email || "", footer.contact.email ? "mailto:" + footer.contact.email : ""],
              [footer.contact.address || "", ""]
            ];
            contact.querySelectorAll("a[data-appearance-contact], address[data-appearance-contact]").forEach(node => node.remove());
            values.forEach(function ([text, href]) {
              if (!text.trim()) return;
              const node = href ? document.createElement("a") : document.createElement("address");
              node.dataset.appearanceContact = "true";
              if (href) node.setAttribute("href", href);
              node.textContent = text;
              contact.appendChild(node);
            });
          }
        }
        if (Array.isArray(footer.socialLinks)) {
          let socials = footerEl.querySelector(".footer-social-links");
          if (!socials) {
            socials = document.createElement("div");
            socials.className = "footer-social-links";
            footerEl.querySelector(".footer-brand")?.appendChild(socials);
          }
          socials.replaceChildren();
          footer.socialLinks.forEach(function (item) {
            const url = safeAppearanceUrl(item.url);
            if (!url) return;
            const link = document.createElement("a");
            link.href = url;
            link.textContent = item.platform || "Social";
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            socials.appendChild(link);
          });
        }
      }
    }
  }

  async function loadPublishedAppearance() {
    const sections = ["landing", "carousel", "header", "theme", "typography", "product-display", "footer"];
    const settings = {};
    await Promise.all(sections.map(async function (section) {
      try {
        const response = await fetch(API_URL + "/api/appearance/" + section);
        if (!response.ok) return;
        const data = await response.json();
        const key = section === "product-display" ? "productDisplay" : section;
        settings[key] = data;
      } catch (error) {
        console.warn("Could not load published appearance section:", section, error);
      }
    }));
    applyAppearanceSettings(settings);
  }

  window.addEventListener("message", function (event) {
    if (window.location.origin === "null") return;
    if (event.origin !== window.location.origin) return;
    if (event.source !== window.parent) return;
    if (!event.data || event.data.type !== "ALFA_APPEARANCE_PREVIEW") return;
    if (event.data.mode !== "draft" && event.data.mode !== "published") return;
    if (!event.data.settings || typeof event.data.settings !== "object") return;
    applyAppearanceSettings(event.data.settings);
  });

if (window.parent === window) loadPublishedAppearance();

function removeFromCart(i) {
  const cart = load(CART_KEY);
  cart.splice(i, 1);
  save(CART_KEY, cart);
  updateBadge();
  renderCart();
}

function clearCart() {
  confirmAction("Remove all items from your cart?", function () {
    save(CART_KEY, []);
    updateBadge();
    renderCart();
  });
}

function placeOrder() {
  const cart = load(CART_KEY);
  if (cart.length === 0) {
    showToast("Cart is empty");
    return;
  }

  const lines = cart.map(function (item, i) {
    return i + 1 + ". " + item.name + " x " + item.qty;
  });
  const message = "Hello, I want to order:\n" + lines.join("\n");
  save(CART_KEY, []);
  updateBadge();

  window.open("https://wa.me/" + Whatsapp_nmbr + "?text=" + encodeURIComponent(message), "_blank");
  window.location.href = "orders.html";
}

function detailOfProduct(card) {
  const id = card.dataset.id;
  if (!id) return;
  window.location.href = "product.html?id=" + encodeURIComponent(id);
}

const SEARCH_CATEGORY_LABELS = {
  platform: "Platform scales",
  counter: "Counter scales",
  label: "Label printing",
  portable: "Portable & precision",
  sealing: "Sealing machines"
};

function highlightMatch(text, q) {
  const i = text.toLowerCase().indexOf(q);
  if (i < 0) return esc(text);
  return esc(text.slice(0, i)) + "<b>" + esc(text.slice(i, i + q.length)) + "</b>" + esc(text.slice(i + q.length));
}

function setupSearchDropdown() {
  const host = document.querySelector(".yt-search");
  const input = document.querySelector(".search");
  const navbar = host && host.closest(".navbar");
  if (!host || !input || !navbar || typeof products === "undefined") return;

  const panel = document.createElement("div");
  panel.className = "search-panel";
  panel.hidden = true;
  document.body.appendChild(panel);
  const clear = document.createElement("button");
  clear.type = "button";
  clear.className = "search-clear";
  clear.setAttribute("aria-label", "Clear search or close search");
  clear.textContent = "×";
  clear.hidden = true;
  host.appendChild(clear);
  const homePage = document.body.classList.contains("home-page");
  const previousBodyOverflow = document.body.style.overflow;

  function setSearchOpen(open) {
    if (open) {
      navbar.classList.add("search-open");
    } else {
      navbar.classList.remove("search-open");
      input.blur();
    }
    panel.hidden = !open || !input.value.trim();
    document.body.style.overflow = open ? "hidden" : previousBodyOverflow;
  }

  function positionPanel() {
    if (panel.hidden) return;
    const bounds = input.getBoundingClientRect();
    const mobile = window.matchMedia("(max-width: 600px)").matches;
    const navBounds = navbar.getBoundingClientRect();
    const viewport = window.visualViewport;
    const viewportTop = viewport ? viewport.offsetTop : 0;
    const viewportLeft = viewport ? viewport.offsetLeft : 0;
    const viewportWidth = viewport ? viewport.width : window.innerWidth;
    const viewportHeight = viewport ? viewport.height : window.innerHeight;
    const viewportBottom = viewportTop + viewportHeight;
    const width = mobile ? Math.max(0, viewportWidth - 16) : Math.min(viewportWidth - 16, Math.max(bounds.width, 360));
    const left = mobile ? viewportLeft + 8 : Math.max(viewportLeft + 8, Math.min(bounds.left, viewportLeft + viewportWidth - width - 8));
    const anchor = mobile ? navBounds.bottom + 8 : bounds.bottom + 8;
    const top = Math.max(anchor, viewportTop + 8);
    panel.style.left = left + "px";
    panel.style.top = top + "px";
    panel.style.width = width + "px";
    panel.style.maxHeight = Math.max(0, viewportBottom - top - 12) + "px";
  }

  function goToResults(categoryValue) {
    setSearchOpen(false);
    const query = input.value.trim();
    if (homePage) {
      if (categoryValue) {
        input.value = "";
        clear.hidden = true;
        document.querySelectorAll(".chip[data-filter]").forEach(function (chip) {
          const selected = chip.dataset.filter === categoryValue;
          chip.classList.toggle("active", selected);
          chip.setAttribute("aria-pressed", selected ? "true" : "false");
        });
        activeCategory = categoryValue;
      }
      searchText = query.toLowerCase();
      applyFilters();
      const productsSection = document.getElementById("products");
      if (productsSection) productsSection.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    const params = new URLSearchParams();
    if (categoryValue) params.set("category", categoryValue);
    else if (query) params.set("q", query);
    window.location.href = "products.html" + (params.toString() ? "?" + params.toString() : "");
  }

  function render() {
    const q = input.value.trim().toLowerCase();
    clear.hidden = !input.value && !navbar.classList.contains("search-open");
    if (!q) {
      panel.hidden = true;
      return;
    }

    const matches = products.filter(function (p) {
      return [p.name, p.brand, p.category, p.usedFor, p.description, p.capacity, p.accuracy].join(" ").toLowerCase().includes(q);
    });

    const seen = Object.create(null);
    const suggestions = [];
    function add(label, type, value) {
      if (label && label.toLowerCase().includes(q) && !seen[label.toLowerCase()]) {
        seen[label.toLowerCase()] = true;
        suggestions.push({ label: label, type: type, value: value });
      }
    }
    Object.keys(SEARCH_CATEGORY_LABELS).forEach(function (key) {
      add(SEARCH_CATEGORY_LABELS[key], "chip", key);
    });
    products.forEach(function (p) { add(p.brand, "text", p.brand); });
    products.forEach(function (p) { add(p.name, "text", p.name); });

    const suggestionHtml = suggestions
      .slice(0, 8)
      .map(function (s) {
        return '<button type="button" class="search-sugg" data-type="' + s.type + '" data-value="' + esc(s.value) + '">' + highlightMatch(s.label, q) + "</button>";
      })
      .join("");

    const productHtml = matches
      .slice(0, 6)
      .map(function (p) {
        const discount = getDiscount(p);
        return (
          '<a class="search-product" href="product.html?id=' + encodeURIComponent(p.id) + '">' +
          '<span class="search-product-image"><img src="' + esc(cld(p.image, 120)) + '" alt="" crossorigin="anonymous" /></span>' +
          '<span class="search-product-copy"><span>' + highlightMatch(String(p.name || "Product"), q) + "</span>" +
          (p.price ? "<b>" + formatPrice(p.price) + "</b>" : "") +
          (discount ? '<small class="search-discount">' + discount.percent + "% off</small>" : "") +
          "</span></a>"
        );
      })
      .join("");

    const quickCategories = [
      ["Platform", "platform"],
      ["Counter", "counter"],
      ["Label Printing", "label"],
      ["Sealing", "sealing"]
    ];
    const emptyHtml = '<p class="search-empty">No products found for &quot;' + esc(input.value.trim()) + '&quot;</p>' +
      '<div class="search-quick-chips">' + quickCategories.map(function (item) {
        return '<button type="button" class="search-sugg" data-type="chip" data-value="' + item[1] + '">' + item[0] + "</button>";
      }).join("") + '</div><a class="search-whatsapp" href="https://wa.me/' + Whatsapp_nmbr + '?text=' +
      encodeURIComponent("Hello, I couldn't find " + input.value.trim() + " on the ALFA SYSTEMS website.") +
      '" target="_blank" rel="noopener">Ask on WhatsApp</a>';
    panel.innerHTML =
      '<section class="search-results"><h2>Products</h2>' + (matches.length ? productHtml : emptyHtml) + "</section>" +
      (matches.length && suggestions.length ? '<section class="search-suggestions"><h2>Suggestions</h2><div>' + suggestionHtml + "</div></section>" : "") +
      (matches.length ? '<div class="search-foot"><button type="button" class="search-all">View all results</button></div>' : "");
    panel.hidden = false;
    positionPanel();
    initProductImages(panel);
  }

  panel.addEventListener("click", function (e) {
    const sugg = e.target.closest(".search-sugg");
    if (sugg) {
      if (sugg.dataset.type === "chip") {
        goToResults(sugg.dataset.value);
      } else {
        input.value = sugg.dataset.value;
        searchText = input.value.trim().toLowerCase();
        goToResults();
      }
      return;
    }
    if (e.target.closest(".search-all")) goToResults();
  });

  input.addEventListener("input", render);
  input.addEventListener("focus", render);
  input.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      setSearchOpen(false);
      input.blur();
    } else if (e.key === "Enter") {
      goToResults();
    }
    if (e.key === "ArrowDown" && !panel.hidden) {
      const firstResult = panel.querySelector(".search-product, .search-sugg, .search-all");
      if (firstResult) {
        e.preventDefault();
        firstResult.focus();
      }
    } else if (e.key === "ArrowUp" && !panel.hidden) {
      const entries = panel.querySelectorAll(".search-product, .search-sugg, .search-all");
      if (entries.length) {
        e.preventDefault();
        entries[entries.length - 1].focus();
      }
    }
  });
  panel.addEventListener("keydown", function (e) {
    const entries = Array.from(panel.querySelectorAll(".search-product, .search-sugg, .search-all"));
    const current = entries.indexOf(document.activeElement);
    if (e.key === "Escape") {
      e.preventDefault();
      setSearchOpen(false);
      input.blur();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      const next = current < 0 ? 0 : (current + step + entries.length) % entries.length;
      if (entries[next]) entries[next].focus();
    } else if (e.key === "Enter" && current >= 0) {
      e.preventDefault();
      entries[current].click();
    }
  });

  const icon = host.querySelector(".search-icon");
  if (icon) icon.addEventListener("click", function () {
    if (window.matchMedia("(max-width: 600px)").matches && !navbar.classList.contains("search-open")) {
      setSearchOpen(true);
      input.focus();
      return;
    }
    goToResults();
  });
  clear.addEventListener("click", function () {
    if (!input.value) {
      setSearchOpen(false);
      input.blur();
      return;
    }
    input.value = "";
    searchText = "";
    panel.hidden = true;
    clear.hidden = true;
    applyFilters();
    input.focus();
  });
  function closeOnOutsidePointer(e) {
    if (!navbar.contains(e.target) && !panel.contains(e.target)) setSearchOpen(false);
  }
  document.addEventListener(window.PointerEvent ? "pointerdown" : "click", closeOnOutsidePointer);
  function closeForNavigation() {
    setSearchOpen(false);
  }
  window.addEventListener("resize", positionPanel);
  window.addEventListener("orientationchange", positionPanel);
  window.addEventListener("scroll", positionPanel, true);
  window.addEventListener("pagehide", closeForNavigation);
  window.addEventListener("beforeunload", closeForNavigation);
  window.addEventListener("popstate", closeForNavigation);
  window.addEventListener("hashchange", closeForNavigation);
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", positionPanel);
    window.visualViewport.addEventListener("scroll", positionPanel);
  }
}

function createProductCard(p) {
  const currentPrice = getNumericPrice(p.price);
  const discount = getDiscount(p);
  const price = currentPrice !== null
    ? '<span class="card-price">' + formatPrice(currentPrice) + "</span>" +
      (discount ? '<s class="card-old-price">' + formatPrice(currentPrice + discount.amount) + "</s>" : "")
    : '<span class="card-price card-price-ask">' + (typeof p.price === "string" && p.price.trim() ? formatPrice(p.price) : "Ask price") + "</span>";
  const discountBadge = discount ? '<span class="card-discount">' + discount.percent + "% off</span>" : "";
  const facts = [];
  if (p.capacity && String(p.capacity).indexOf("XX") === -1) facts.push(esc(p.capacity) + " capacity");
  if (p.accuracy && String(p.accuracy).indexOf("XX") === -1) facts.push(esc(p.accuracy) + " accuracy");
  const specs = facts.length
    ? '<div class="card-specs">' + facts.map(function (fact) { return "<span>" + fact + "</span>"; }).join("") + "</div>"
    : "";
  const searchText = [p.description, p.brand, p.usedFor, p.category, p.capacity, p.accuracy].join(" ");
  const card = document.createElement("article");
  card.className = "alfa-card-home";
  card.dataset.id = p.id || "";
  card.dataset.category = p.category || "";
  card.dataset.brand = p.brand || "";
  card.innerHTML =
    '<button type="button" class="card-wishlist" onclick="toggleWishlist(this)" data-wishlist-id="' + esc(p.id || "") + '" data-wishlist-name="' + esc(p.name || "product") + '" aria-pressed="' + (isProductWishlisted(p.id) ? "true" : "false") + '" aria-label="' + (isProductWishlisted(p.id) ? "Remove " : "Add ") + esc(p.name || "product") + (isProductWishlisted(p.id) ? " from" : " to") + ' wishlist">' + (isProductWishlisted(p.id) ? "♥" : "♡") + "</button>" +
    '<div class="card-img-wrap">' + discountBadge + '<img src="' + esc(cld(p.image, 500)) + '" class="card-img-top" alt="' + esc(p.name || "Product image") + '" loading="lazy" /></div>' +
    '<div class="card-body">' +
    '<div class="card-row"><h2 class="card-title"><a href="product.html?id=' + encodeURIComponent(p.id) + '">' + esc(p.name || "Product") + "</a></h2>" +
    '<div class="card-price-block">' + price + (discount ? '<span class="card-off-text">' + discount.percent + "% off</span>" : "") + "</div></div>" +
    '<p class="card-sub">' + esc(p.usedFor || p.description || "") + "</p>" + specs +
    '<p class="card-text card-search-text">' + esc(searchText) + "</p>" +
    '<div class="card-actions"><button class="btn btn-primary" type="button" onclick="addToCart(this, event)">Add to Cart</button></div></div>';
  return card;
}

function renderProductGrid() {
  const grid = document.getElementById("productGrid");
  if (!grid || typeof products === "undefined") return;
  const featuredLimit = Number(grid.dataset.featuredLimit);
  const visibleProducts = featuredLimit > 0 ? products.slice(0, featuredLimit) : products;
  visibleProducts.forEach(function (product) {
    grid.appendChild(createProductCard(product));
  });
  if (storefrontAppearance.productDisplay) {
    applyProductDisplay({ ...storefrontAppearance.productDisplay, productCount: undefined });
  }
}

function setupStickyNav() {
  const navbar = document.querySelector(".navbar");
  if (!navbar) return;
  const updateScrolledState = function () {
    navbar.classList.toggle("scrolled", window.scrollY > 24);
  };
  updateScrolledState();
  window.addEventListener("scroll", updateScrolledState, { passive: true });
}

const carouselControllers = new WeakMap();

function setupCarouselSwipe() {
  const carousel = document.querySelector(".alfa-carousel");
  if (!carousel) return;
  const heroZone = document.querySelector(".hero-zone");
  let controller = carouselControllers.get(carousel);
  if (!controller) {
    let slides = [];
    let indicators = [];
    let activeIndex = 0;
    let autoplayTimer = null;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    function updatePalette(index) {
      const slide = slides[index]?.querySelector(".alfa-slide");
      if (!slide) return;
      const colors = window.getComputedStyle(slide);
      ["bg1", "bg2", "accent", "ink"].forEach(function (name) {
        const value = colors.getPropertyValue("--" + name).trim();
        if (value) document.documentElement.style.setProperty("--search-" + name.replace(/[0-9]/g, "-$&"), value);
      });
      if (heroZone) heroZone.dataset.slide = String(index + 1);
      document.documentElement.dataset.palette = String(index + 1);
      try {
        sessionStorage.setItem("alfaPalette", String(index + 1));
      } catch (error) {
        console.warn("Could not save the selected colour palette.", error);
      }
    }

    function showSlide(index) {
      if (!slides.length) return;
      activeIndex = (index + slides.length) % slides.length;
      slides.forEach(function (slide, position) {
        const active = position === activeIndex;
        slide.classList.toggle("active", active);
        slide.setAttribute("aria-hidden", active ? "false" : "true");
      });
      indicators.forEach(function (indicator, position) {
        const active = position === activeIndex;
        indicator.classList.toggle("active", active);
        indicator.setAttribute("aria-current", active ? "true" : "false");
      });
      updatePalette(activeIndex);
    }

    function stopAutoplay() {
      if (autoplayTimer !== null) {
        clearInterval(autoplayTimer);
        autoplayTimer = null;
      }
    }

    function startAutoplay() {
      stopAutoplay();
      if (reducedMotion || document.hidden || slides.length < 2) return;
      autoplayTimer = setInterval(function () { showSlide(activeIndex + 1); }, 5500);
    }

    carousel.addEventListener("click", function (event) {
      const control = event.target.closest("[data-slide], [data-slide-to]");
      if (!control) return;
      if (control.hasAttribute("data-slide")) {
        event.preventDefault();
        showSlide(activeIndex + (control.dataset.slide === "next" ? 1 : -1));
      } else {
        showSlide(Number(control.dataset.slideTo));
      }
      startAutoplay();
    });
    carousel.addEventListener("keydown", function (event) {
      const indicator = event.target.closest("[data-slide-to]");
      if (!indicator || (event.key !== "Enter" && event.key !== " ")) return;
      event.preventDefault();
      showSlide(Number(indicator.dataset.slideTo));
      startAutoplay();
    });
    carousel.addEventListener("mouseenter", stopAutoplay);
    carousel.addEventListener("mouseleave", startAutoplay);
    carousel.addEventListener("focusin", stopAutoplay);
    carousel.addEventListener("focusout", function (event) {
      if (!carousel.contains(event.relatedTarget)) startAutoplay();
    });
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) stopAutoplay();
      else startAutoplay();
    });
    window.addEventListener("pagehide", stopAutoplay);

    let startX = 0;
    let startY = 0;
    carousel.addEventListener("touchstart", function (event) {
      const touch = event.changedTouches[0];
      startX = touch.clientX;
      startY = touch.clientY;
    }, { passive: true });
    carousel.addEventListener("touchend", function (event) {
      const touch = event.changedTouches[0];
      const deltaX = touch.clientX - startX;
      const deltaY = touch.clientY - startY;
      if (Math.abs(deltaX) < 48 || Math.abs(deltaX) <= Math.abs(deltaY)) return;
      showSlide(activeIndex + (deltaX < 0 ? 1 : -1));
      startAutoplay();
    }, { passive: true });

    controller = {
      refresh() {
        slides = Array.from(carousel.querySelectorAll(".carousel-item"));
        indicators = Array.from(carousel.querySelectorAll("[data-slide-to]"));
        indicators.forEach(function (indicator) {
          indicator.setAttribute("role", "button");
          indicator.setAttribute("tabindex", "0");
        });
        activeIndex = Math.max(0, slides.findIndex(slide => slide.classList.contains("active")));
        stopAutoplay();
        if (slides.length) {
          showSlide(activeIndex);
          startAutoplay();
        }
      }
    };
    carouselControllers.set(carousel, controller);
  }
  controller.refresh();
}

setupSearchDropdown();
const storefrontProductsReady = typeof loadProducts === "function"
  ? loadProducts()
  : Promise.resolve(false);
storefrontProductsReady.then(function () {
  renderProductGrid();
  renderCart();
  initProductImages(document);
});
new MutationObserver(function (records) {
  records.forEach(function (record) {
    record.addedNodes.forEach(function (node) {
      if (node.nodeType === 1) {
        if (node.matches("img")) initProductImages(node.parentElement || document);
        else initProductImages(node);
      }
    });
  });
}).observe(document.body, { childList: true, subtree: true });
setupStickyNav();
setupCarouselSwipe();
setupCartControls();
updateBadge();
renderCart();
