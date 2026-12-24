const messages = document.querySelector("#messages");
const form = document.querySelector("#chat-form");
const input = document.querySelector("#chat-input");
const cartNode = document.querySelector("#cart");
const preferences = document.querySelector("#preferences");
const recommendations = document.querySelector("#recommendations");
const activeOrder = document.querySelector("#active-order");
const ordersContent = document.querySelector("#orders-content");
const authStorageKeys = ["twiggy_token", "twiggy_email", "twiggy_name", "twiggy_location"];
authStorageKeys.forEach((key) => localStorage.removeItem(key));
let token = sessionStorage.getItem("twiggy_token");
let accountEmail = sessionStorage.getItem("twiggy_email");
let accountName = sessionStorage.getItem("twiggy_name");
let accountLocation = sessionStorage.getItem("twiggy_location");
let authMode = "login";
let streamArticle = null;
let orderPollTimer = null;
let currentConfirmation = null;
let currentProfile = null;

function resetOrders() {
  activeOrder.hidden = true;
  activeOrder.innerHTML = "";
  ordersContent.innerHTML = `
    <div class="orders-empty">
      <span>▦</span>
      <h3>No orders yet</h3>
      <p>Your placed orders will appear here.</p>
    </div>`;
}

function resetChatSession() {
  if (orderPollTimer) clearInterval(orderPollTimer);
  orderPollTimer = null;
  streamArticle = null;
  currentConfirmation = null;
  currentProfile = null;
  messages.innerHTML = `
    <article class="assistant">
      Hi! Tell me what you want to eat, and I’ll find a safe match.
    </article>`;
  recommendations.hidden = true;
  recommendations.innerHTML = "";
  cartNode.textContent = "Your cart is empty.";
  preferences.textContent = "Your preferences appear after sign-in.";
  input.value = "";
}

function clearSession() {
  token = null;
  accountEmail = null;
  accountName = null;
  accountLocation = null;
  authStorageKeys.forEach((key) => sessionStorage.removeItem(key));
  updateAccountControls();
  updateLocation(null);
  resetOrders();
  resetChatSession();
}

async function ensureToken(requireAuth = true) {
  if (!token) {
    if (requireAuth) openAuth("login");
    return false;
  }
  const response = await fetch("/api/profile", {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    clearSession();
    if (requireAuth) openAuth("login");
    return false;
  }
  const profile = await response.json();
  updateLocation(profile.city);
  return true;
}

function updateAccountControls() {
  document.querySelector("#account-label").textContent = accountName ?? accountEmail ?? "Guest";
  document.querySelector("#sign-in-button").hidden = Boolean(accountEmail);
  document.querySelector("#sign-up-button").hidden = Boolean(accountEmail);
  document.querySelector("#sign-out-button").hidden = !accountEmail;
}

function updateLocation(location) {
  accountLocation = location || null;
  const locationLabel = document.querySelector("#location-label");
  locationLabel.textContent = accountLocation ? `⌖ ${accountLocation}` : "";
  locationLabel.hidden = !accountLocation;
  if (accountLocation) {
    sessionStorage.setItem("twiggy_location", accountLocation);
  } else {
    sessionStorage.removeItem("twiggy_location");
  }
}

function openAuth(mode) {
  authMode = mode;
  const signup = mode === "signup";
  document.querySelector("#auth-title").textContent = signup ? "Sign up" : "Sign in";
  document.querySelector("#auth-description").textContent = signup
    ? "Create a profile for safe, personalized ordering."
    : "Use your Twiggy account to keep your cart and orders.";
  document.querySelector("#auth-submit").textContent = signup ? "Create account" : "Sign in";
  document.querySelector("#signup-fields").hidden = !signup;
  document.querySelector("#auth-switch").textContent = signup
    ? "Already have an account? Sign in"
    : "New to Twiggy? Create account";
  document.querySelector("#auth-close").hidden = false;
  document.querySelector("#auth-name").required = signup;
  document.querySelector("#auth-diet").required = signup;
  document.querySelector("#auth-location").required = signup;
  document.querySelector("#auth-address").required = signup;
  document.querySelector("#auth-budget").required = signup;
  document.querySelector("#auth-error").textContent = "";
  document.querySelector("#auth-email").value = "";
  document.querySelector("#auth-password").value = "";
  document.querySelector("#auth-name").value = "";
  document.querySelector("#auth-diet").value = "";
  document.querySelector("#auth-location").value = "";
  document.querySelector("#auth-address").value = "";
  document.querySelector("#auth-allergens").value = "";
  document.querySelector("#auth-budget").value = "";
  document.querySelector("#auth-password").type = "password";
  document.querySelector("#password-toggle").textContent = "👁";
  document.querySelector("#password-toggle").setAttribute("aria-label", "Show password");
  const dialog = document.querySelector("#auth-dialog");
  if (!dialog.open) dialog.showModal();
}

function append(role, text) {
  const article = document.createElement("article");
  article.className = role;
  article.textContent = text;
  messages.append(article);
  messages.scrollTop = messages.scrollHeight;
  return article;
}

function appendThinking(text) {
  const existing = messages.querySelector(".typing");
  if (existing) {
    existing.textContent = text;
    return;
  }
  const article = append("assistant typing", text);
  article.dataset.typing = "true";
}

function appendStream(text) {
  const typing = messages.querySelector(".typing");
  if (typing) typing.remove();
  if (!streamArticle) {
    streamArticle = append("assistant", "");
    streamArticle.dataset.streaming = "true";
  }
  streamArticle.textContent += text;
  messages.scrollTop = messages.scrollHeight;
}

function finishStream() {
  if (streamArticle) {
    delete streamArticle.dataset.streaming;
    streamArticle = null;
  }
  messages.querySelector(".typing")?.remove();
}

function renderPreferences(profile) {
  currentProfile = profile;
  preferences.innerHTML = "";
  const labels = {
    name: "Name",
    diet: "Diet",
    allergens: "Allergens",
    city: "Delivery city",
    address: "Delivery address",
    budget: "Budget",
  };
  for (const [key, label] of Object.entries(labels)) {
    const value = key === "allergens"
      ? profile.allergens?.length ? profile.allergens.join(", ") : "None"
      : key === "budget" ? `₹${profile.budget}` : profile[key];
    const row = document.createElement("div");
    row.className = "preference-row";
    row.innerHTML = `<span>${label}</span><strong>${value ?? "Not set"}</strong>`;
    preferences.append(row);
  }
}

function renderCart(value) {
  if (!value.items?.length) {
    cartNode.textContent = "Your cart is empty.";
    return;
  }
  cartNode.innerHTML = "";
  for (const item of value.items) {
    const row = document.createElement("div");
    row.className = "cart-item";
    const itemDetails = document.createElement("div");
    itemDetails.className = "cart-item-details";
    itemDetails.innerHTML = `<span>${item.quantity} × ${item.dish.name}</span><strong>₹${item.dish.price * item.quantity}</strong>`;
    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.className = "remove-cart-item";
    removeButton.textContent = "Remove";
    removeButton.setAttribute("aria-label", `Remove ${item.dish.name} from cart`);
    removeButton.addEventListener("click", async () => {
      removeButton.disabled = true;
      try {
        const response = await fetch(
          `/api/cart/items/${encodeURIComponent(item.dish_id)}`,
          {
            method: "DELETE",
            headers: { Authorization: `Bearer ${token}` },
          },
        );
        const cart = await response.json();
        if (!response.ok) {
          throw new Error(cart.error || "Could not remove the item");
        }
        renderCart(cart);
      } catch (error) {
        removeButton.disabled = false;
        const errorNode = document.createElement("p");
        errorNode.className = "cart-error";
        errorNode.textContent = error.message;
        row.append(errorNode);
      }
    });
    row.append(itemDetails, removeButton);
    cartNode.append(row);
  }
  const fee = 40;
  const summary = document.createElement("div");
  summary.className = "cart-summary";
  summary.innerHTML = `<div><span>Subtotal</span><strong>₹${value.subtotal}</strong></div><div><span>Delivery fee</span><strong>₹${fee}</strong></div><div class="total"><span>Total</span><strong>₹${value.subtotal + fee}</strong></div>`;
  cartNode.append(summary);
  const previewButton = document.createElement("button");
  previewButton.type = "button";
  previewButton.className = "preview-button";
  previewButton.textContent = "Preview Order";
  previewButton.disabled = Boolean(
    currentProfile && value.subtotal + 40 > currentProfile.budget,
  );
  previewButton.addEventListener("click", () => {
    input.value = "Preview this order";
    form.requestSubmit();
  });
  cartNode.append(previewButton);
}

function renderPreview(confirmation) {
  currentConfirmation = confirmation;
  const details = document.querySelector("#preview-details");
  details.innerHTML = "";
  const restaurant = document.createElement("p");
  restaurant.innerHTML = `<strong>${confirmation.restaurant.name}</strong>`;
  details.append(restaurant);
  for (const item of confirmation.cart.items) {
    const row = document.createElement("div");
    row.className = "preview-row";
    row.innerHTML = `<span>${item.quantity} × ${item.dish.name}</span><strong>₹${item.dish.price * item.quantity}</strong>`;
    details.append(row);
  }
  const fee = document.createElement("div");
  fee.className = "preview-row";
  fee.innerHTML = `<span>Delivery fee</span><strong>₹${confirmation.delivery_fee}</strong>`;
  const total = document.createElement("div");
  total.className = "preview-row preview-total";
  total.innerHTML = `<span>Total payable</span><strong>₹${confirmation.total}</strong>`;
  const address = document.createElement("p");
  address.textContent = `Delivery address: ${confirmation.delivery_address}`;
  const eta = document.createElement("p");
  eta.textContent = `Estimated delivery: ${confirmation.delivery_eta_minutes} minutes`;
  details.append(fee, total, address, eta);
  document.querySelector("#preview-dialog").showModal();
}

function renderRecommendations(items) {
  recommendations.hidden = false;
  recommendations.innerHTML = "";
  const heading = document.createElement("h2");
  heading.textContent = "Genie recommendations";
  recommendations.append(heading);
  for (const item of items) {
    const card = document.createElement("div");
    card.className = "recommendation";
    card.dataset.dishId = item.dish_id;
    card.dataset.dishName = item.name;
    card.innerHTML = `<div class="dish-icon">🍽️</div><div class="dish-details"><h3>${item.name}</h3><p>${item.restaurant_name}</p><div class="dish-meta"><span>₹${item.price}</span><span>⭐ ${item.rating}</span><span>${item.spice_level >= 4 ? "Spicy" : item.spice_level <= 2 ? "Mild" : "Medium"}</span></div><p>${item.veg_type === "veg" ? "Vegetarian" : item.veg_type} · ${item.delivery_eta_minutes} min ETA</p><p class="allergens">${item.allergens.length ? `Allergens: ${item.allergens.join(", ")}` : "No listed allergens"}</p></div>`;
    const quantityControl = document.createElement("div");
    quantityControl.className = "add-to-cart-control";
    const decreaseButton = document.createElement("button");
    decreaseButton.type = "button";
    decreaseButton.className = "quantity-button";
    decreaseButton.textContent = "−";
    decreaseButton.setAttribute("aria-label", `Decrease ${item.name} quantity`);
    const addButton = document.createElement("button");
    addButton.type = "button";
    addButton.className = "add-to-cart";
    addButton.textContent = "Add 1 to cart";
    addButton.setAttribute("aria-label", `Add ${item.name} from ${item.restaurant_name} to cart`);
    const increaseButton = document.createElement("button");
    increaseButton.type = "button";
    increaseButton.className = "quantity-button";
    increaseButton.textContent = "+";
    increaseButton.setAttribute("aria-label", `Increase ${item.name} quantity`);
    let quantity = 1;
    const updateQuantity = () => {
      addButton.textContent = `Add ${quantity} to cart`;
      addButton.setAttribute(
        "aria-label",
        `Add ${quantity} ${item.name} from ${item.restaurant_name} to cart`,
      );
      decreaseButton.disabled = quantity === 1;
    };
    decreaseButton.addEventListener("click", () => {
      quantity = Math.max(1, quantity - 1);
      updateQuantity();
    });
    increaseButton.addEventListener("click", () => {
      quantity = Math.min(99, quantity + 1);
      updateQuantity();
    });
    addButton.addEventListener("click", () => {
      input.value = `Add ${item.name} (${item.dish_id}) to my cart with quantity ${quantity}`;
      form.requestSubmit();
    });
    quantityControl.append(decreaseButton, addButton, increaseButton);
    card.querySelector(".dish-details").append(quantityControl);
    updateQuantity();
    recommendations.append(card);
  }
}

function statusIndex(status) {
  return ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"].indexOf(status);
}

function renderOrder(order) {
  const details = createOrderDetails(order);
  activeOrder.hidden = false;
  activeOrder.replaceChildren(details);
  ordersContent.replaceChildren(details.cloneNode(true));
  if (orderPollTimer) clearInterval(orderPollTimer);
  if (order.status !== "DELIVERED" && order.status !== "CANCELLED") {
    orderPollTimer = setInterval(() => pollOrder(order.id), 3000);
  }
}

function createOrderDetails(order) {
  const details = document.createElement("div");
  const title = document.createElement("h2");
  title.textContent = "Active order";
  const id = document.createElement("p");
  id.className = "order-id";
  id.textContent = `Order ${order.id}`;
  const status = document.createElement("p");
  status.className = "order-status";
  status.textContent = order.status.replaceAll("_", " ");
  const timeline = document.createElement("div");
  timeline.className = "timeline";
  const statuses = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
  const current = statusIndex(order.status);
  for (const [index, value] of statuses.entries()) {
    const step = document.createElement("div");
    step.className = index <= current ? "complete" : "";
    step.textContent = value.replaceAll("_", " ");
    timeline.append(step);
  }
  details.append(title, id, status, timeline);
  return details;
}

async function pollOrder(orderId) {
  try {
    const response = await fetch(`/api/orders/${orderId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) return;
    renderOrder(await response.json());
  } catch {
    return;
  }
}

async function sendChat(text) {
  if (!text) return;
  const isPreviewRequest = text.trim().toLowerCase() === "preview this order";
  if (!isPreviewRequest) append("user", text);
  input.value = "";
  try {
    if (!await ensureToken()) return;
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ text }),
    });
    if (!response.ok) {
      const body = await response.json();
      throw new Error(body.error || "Chat request failed");
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const chunks = buffer.split("\n\n");
      buffer = chunks.pop() ?? "";
      for (const chunk of chunks) {
        if (!chunk.startsWith("data: ")) continue;
        const eventData = JSON.parse(chunk.slice(6));
        if (eventData.type === "thinking" && !isPreviewRequest) {
          appendThinking(eventData.text);
        }
        if (eventData.type === "text" && !isPreviewRequest) {
          appendStream(eventData.text);
        }
        if (eventData.type === "message" && !isPreviewRequest) {
          append("assistant", eventData.text);
        }
        if (eventData.type === "cart") renderCart(eventData.cart);
        if (eventData.type === "recommendations") renderRecommendations(eventData.items);
        if (eventData.type === "preferences") renderPreferences(eventData.profile);
        if (eventData.type === "order") renderOrder(eventData.order);
        if (eventData.type === "preview") renderPreview(eventData.confirmation);
        if (eventData.type === "done") finishStream();
      }
    }
  } catch (error) {
    finishStream();
    append("assistant", `Sorry, I couldn't respond: ${error.message}`);
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  await sendChat(input.value.trim());
});

document.querySelectorAll("[data-prompt]").forEach((button) => {
  button.addEventListener("click", () => {
    input.value = button.dataset.prompt;
    form.requestSubmit();
  });
});

document.querySelector("#sign-in-button").addEventListener("click", () => openAuth("login"));
document.querySelector("#sign-up-button").addEventListener("click", () => openAuth("signup"));
document.querySelector("#profile-button").addEventListener("click", () => {
  const dialog = document.querySelector("#account-dialog");
  if (!dialog.open) dialog.showModal();
});
document.querySelector("#orders-button").addEventListener("click", () => {
  const dialog = document.querySelector("#orders-dialog");
  if (!dialog.open) dialog.showModal();
});
document.querySelector("#orders-close").addEventListener("click", () =>
  document.querySelector("#orders-dialog").close(),
);
document.querySelector("#account-close").addEventListener("click", () =>
  document.querySelector("#account-dialog").close(),
);
document.querySelector("#auth-close").addEventListener("click", () =>
  document.querySelector("#auth-dialog").close(),
);
document.querySelector("#sign-out-button").addEventListener("click", async () => {
  const signedInToken = token;
  clearSession();
  if (signedInToken) {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: { Authorization: `Bearer ${signedInToken}` },
      });
    } catch (error) {
      console.error("Could not clear the server cart during sign-out.", error);
    }
  }
});

document.querySelector("#auth-switch").addEventListener("click", () =>
  openAuth(authMode === "login" ? "signup" : "login"),
);

document.querySelector("#password-toggle").addEventListener("click", () => {
  const password = document.querySelector("#auth-password");
  const toggle = document.querySelector("#password-toggle");
  const show = password.type === "password";
  password.type = show ? "text" : "password";
  toggle.textContent = show ? "🙈" : "👁";
  toggle.setAttribute("aria-label", show ? "Hide password" : "Show password");
});

document.querySelector("#preview-close").addEventListener("click", () =>
  document.querySelector("#preview-dialog").close(),
);
document.querySelector("#cancel-preview").addEventListener("click", () =>
  document.querySelector("#preview-dialog").close(),
);
document.querySelector("#confirm-preview").addEventListener("click", () => {
  if (!currentConfirmation) return;
  document.querySelector("#preview-dialog").close();
  document.querySelector("#payment-error").textContent = "";
  document.querySelector("#payment-dialog").showModal();
});

function closePaymentAndReturnToPreview() {
  document.querySelector("#payment-dialog").close();
  document.querySelector("#preview-dialog").showModal();
}

document.querySelector("#payment-close").addEventListener("click", closePaymentAndReturnToPreview);
document.querySelector("#cancel-payment").addEventListener("click", closePaymentAndReturnToPreview);

const paymentMethodInputs = document.querySelectorAll('input[name="payment-method"]');
const upiDetails = document.querySelector("#upi-details");
const cardDetails = document.querySelector("#card-details");
paymentMethodInputs.forEach((input) => {
  input.addEventListener("change", () => {
    upiDetails.hidden = input.value !== "upi" || !input.checked;
    cardDetails.hidden = input.value !== "card" || !input.checked;
    document.querySelector("#payment-error").textContent = "";
  });
});

document.querySelector("#payment-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentConfirmation) return;
  const confirmationId = currentConfirmation.id;
  const paymentMethod = document.querySelector(
    'input[name="payment-method"]:checked',
  ).value;
  const upiId = document.querySelector("#upi-id").value.trim();
  const accountHolder = document.querySelector("#upi-name").value.trim();
  const cardHolder = document.querySelector("#card-holder").value.trim();
  const cardNumber = document.querySelector("#card-number").value.replace(/\D/g, "");
  const cardExpiry = document.querySelector("#card-expiry").value.trim();
  const cardCvv = document.querySelector("#card-cvv").value.trim();
  const errorNode = document.querySelector("#payment-error");
  errorNode.textContent = "";
  if (paymentMethod === "upi") {
    if (!/^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/.test(upiId)) {
      errorNode.textContent = "Enter a valid UPI ID, such as name@bank.";
      return;
    }
    if (accountHolder.length < 2) {
      errorNode.textContent = "Enter the account holder name.";
      return;
    }
  }
  if (paymentMethod === "card") {
    if (cardHolder.length < 2) {
      errorNode.textContent = "Enter the card holder name.";
      return;
    }
    if (!/^\d{13,19}$/.test(cardNumber) || !isValidCardNumber(cardNumber)) {
      errorNode.textContent = "Enter a valid card number.";
      return;
    }
    if (!isValidCardExpiry(cardExpiry)) {
      errorNode.textContent = "Enter a valid future expiry date in MM/YY format.";
      return;
    }
    if (!/^\d{3,4}$/.test(cardCvv)) {
      errorNode.textContent = "Enter a valid 3 or 4 digit CVV.";
      return;
    }
  }
  document.querySelector("#place-order").disabled = true;
  try {
    const response = await fetch("/api/orders", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        confirmation_id: confirmationId,
        payment_method: paymentMethod,
        payment_details: paymentMethod === "upi"
          ? { upi_id: upiId, account_holder: accountHolder }
          : paymentMethod === "card"
            ? {
              card_holder: cardHolder,
              card_number: cardNumber,
              card_expiry: cardExpiry,
              card_cvv: cardCvv,
            }
            : undefined,
      }),
    });

    function isValidCardNumber(cardNumber) {
      let sum = 0;
      let doubleDigit = false;
      for (let index = cardNumber.length - 1; index >= 0; index--) {
        let digit = Number(cardNumber[index]);
        if (doubleDigit) {
          digit *= 2;
          if (digit > 9) digit -= 9;
        }
        sum += digit;
        doubleDigit = !doubleDigit;
      }
      return sum % 10 === 0;
    }

    function isValidCardExpiry(expiry) {
      const match = /^(\d{2})\/(\d{2})$/.exec(expiry);
      if (!match) return false;
      const month = Number(match[1]);
      const year = 2000 + Number(match[2]);
      if (month < 1 || month > 12) return false;
      const now = new Date();
      return year > now.getFullYear()
        || (year === now.getFullYear() && month >= now.getMonth() + 1);
    }
    const order = await response.json();
    if (!response.ok) {
      throw new Error(order.error || "Could not place the order");
    }
    currentConfirmation = null;
    document.querySelector("#payment-dialog").close();
    renderOrder(order);
    showOrderConfirmed(order.id);
  } catch (error) {
    errorNode.textContent = error.message;
  } finally {
    document.querySelector("#place-order").disabled = false;
  }
});

function showOrderConfirmed(orderId) {
  document.querySelector("#order-confirmed-id").textContent = `Order ${orderId}`;
  document.querySelector("#order-confirmed-dialog").showModal();
}

document.querySelector("#order-confirmed-close").addEventListener("click", () => {
  document.querySelector("#order-confirmed-dialog").close();
});

document.querySelector("#auth-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const email = document.querySelector("#auth-email").value.trim();
  const password = document.querySelector("#auth-password").value;
  const errorNode = document.querySelector("#auth-error");
  errorNode.textContent = "";
  const signup = authMode === "signup";
  const body = signup ? {
    email,
    password,
    profile: {
      name: document.querySelector("#auth-name").value.trim(),
      diet: document.querySelector("#auth-diet").value,
      allergens: document.querySelector("#auth-allergens").value
        .split(",").map((value) => value.trim()).filter(Boolean),
      city: document.querySelector("#auth-location").value.trim(),
      address: document.querySelector("#auth-address").value.trim(),
      budget: Number(document.querySelector("#auth-budget").value),
    },
  } : { email, password };
  try {
    const response = await fetch(signup ? "/api/auth/signup" : "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Authentication failed");
    token = result.token;
    accountEmail = email;
    accountName = signup ? body.profile.name : result.profile?.name ?? null;
    updateLocation(signup ? body.profile.city : result.profile?.city);
    sessionStorage.setItem("twiggy_token", token);
    sessionStorage.setItem("twiggy_email", email);
    if (accountName) sessionStorage.setItem("twiggy_name", accountName);
    else sessionStorage.removeItem("twiggy_name");
    updateAccountControls();
    document.querySelector("#auth-dialog").close();
    append("assistant", signup ? "Account created. You're signed in." : "Signed in.");
  } catch (error) {
    errorNode.textContent = error.message;
  }
});

updateAccountControls();
updateLocation(accountLocation);
ensureToken(false).catch(() => clearSession());
