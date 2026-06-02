require('dotenv').config();
const path = require('path');
const express = require('express');
const bodyParser = require('body-parser');
const { sendText, sendButtons, sendList } = require('./messaging');
const menu = require('./menu');

const app = express();
app.use(bodyParser.json());
app.use(express.static('public'));

const PORT            = process.env.PORT || 3000;
const RESTAURANT_PHONE = process.env.RESTAURANT_PHONE || '+201009133352';
const BASE_URL        = process.env.BASE_URL || 'https://foodbotauc-production.up.railway.app';
const FEE             = 5;

// ─── Storage ──────────────────────────────────────────────────────────────────

const sessions   = {};   // phone → session
const orders     = [];   // confirmed orders
const lastOrders = {};   // phone → { restaurant, items, total }

// ─── Utilities ────────────────────────────────────────────────────────────────

function log(msg) {
  console.log(`[${new Date().toISOString()}] ${msg}`);
}

function stripPhone(p) { return (p || '').replace(/\D/g, ''); }

function isRestaurantPhone(phone) {
  return stripPhone(phone) === stripPhone(RESTAURANT_PHONE);
}

function generateOrderId() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function getCartTotal(cart) {
  return cart.reduce((s, i) => s + i.price, 0);
}

function buildItemLines(items) {
  return items.map(i => `• ${i.emoji ? i.emoji + ' ' : ''}${i.name} — ${i.price} EGP`).join('\n');
}

// Maps typed numbers to button/list IDs based on the current step
function resolveInput(input, step) {
  if (step === 'SELECT_RESTAURANT') {
    if (input === '1') return 'rest_cilantro';
    if (input === '2') return 'rest_tbs';
    if (input === '3') return 'rest_butchers';
  }
  if (step === 'CONFIRM_ORDER') {
    if (input === '1') return 'confirm_order';
    if (input === '2') return 'cancel_order';
  }
  if (step === 'PAYMENT_CHOICE') {
    if (input === '1') return 'pay_card';
    if (input === '2') return 'pay_cash';
  }
  if (step === 'RETURNING') {
    if (input === '1') return 'reorder';
    if (input === '2') return 'new_order';
  }
  return input;
}

// Finds an item by direct ID (interactive) or position number (text fallback)
function findItem(restaurant, input) {
  for (const cat of restaurant.categories) {
    const found = cat.items.find(i => i.id === input);
    if (found) return found;
  }
  const num = parseInt(input, 10);
  if (!isNaN(num) && num > 0) {
    let pos = 1;
    for (const cat of restaurant.categories) {
      for (const item of cat.items) {
        if (item.available) {
          if (pos === num) return item;
          pos++;
        }
      }
    }
  }
  return null;
}

// ─── Senders ──────────────────────────────────────────────────────────────────

async function sendRestaurantWelcome(phone) {
  await sendList(
    phone,
    'Welcome to AUC FoodBot!',
    'Skip the queue — order now, pick up when ready.\n\nWhich restaurant today?',
    'See restaurants',
    [{
      title: 'Open Now',
      rows: [
        { id: 'rest_cilantro', title: 'Cilantro',        description: 'Campus Center — Coffee & sandwiches' },
        { id: 'rest_tbs',      title: 'TBS',             description: 'Prince Alwaleed Hall — Sandwiches & pies' },
        { id: 'rest_butchers', title: 'Butchers Burger', description: 'Americana Food Court — Burgers & sides' }
      ]
    }]
  );
}

async function sendMenuList(phone, restaurant) {
  const sections = [];
  const soldOut  = [];

  for (const cat of restaurant.categories) {
    const available = cat.items.filter(i => i.available);
    if (available.length > 0) {
      sections.push({
        title: cat.name,
        rows: available.map(item => ({
          id: item.id,
          title: `${item.emoji} ${item.name}`.substring(0, 24),
          description: `${item.price} EGP`
        }))
      });
    }
    cat.items.filter(i => !i.available).forEach(i => soldOut.push(i.name));
  }

  let body = 'Tap an item to add to your cart.';
  if (soldOut.length) body += `\n\nNot available today: ${soldOut.join(', ')}`;

  await sendList(phone, `${restaurant.name} ${restaurant.emoji}`, body, 'See menu', sections);
}

async function sendCartButtons(phone, session) {
  const last  = session.cart[session.cart.length - 1];
  const total = getCartTotal(session.cart);
  const lines = buildItemLines(session.cart);

  await sendButtons(phone,
    `${last.emoji} ${last.name} added to your cart!\n\n` +
    `Your cart:\n${lines}\n` +
    `──────────────\n` +
    `Subtotal: ${total} EGP\n\n` +
    `Add more or checkout?`,
    [
      { id: 'add_more', title: 'Add more items' },
      { id: 'checkout', title: 'Checkout' }
    ]
  );
}

async function sendCheckoutSummary(phone, session) {
  const lines = buildItemLines(session.cart);
  await sendButtons(phone,
    `Your order from ${session.restaurant.name}:\n\n` +
    `${lines}\n` +
    `──────────────\n` +
    `Food total:       ${session.orderTotal} EGP\n` +
    `Convenience fee:  ${FEE} EGP\n` +
    `──────────────\n` +
    `TOTAL:            ${session.grandTotal} EGP\n\n` +
    `Confirm your order?`,
    [
      { id: 'confirm_order', title: 'Confirm order' },
      { id: 'cancel_order',  title: 'Cancel' }
    ]
  );
}

async function sendPaymentButtons(phone, orderId, grandTotal) {
  await sendButtons(phone,
    `Order #${orderId} placed!\n\nTotal: ${grandTotal} EGP\n\nHow would you like to pay?`,
    [
      { id: 'pay_card', title: 'Pay by card' },
      { id: 'pay_cash', title: 'Cash on pickup' }
    ]
  );
}

async function sendWelcomeBack(phone, prev) {
  const lines = prev.items.map(i => `• ${i.name}`).join('\n');
  await sendButtons(phone,
    `Welcome back!\n\nYour last order:\n${prev.restaurant.name}\n${lines}\n${prev.total} EGP\n\nWhat would you like to do?`,
    [
      { id: 'reorder',   title: 'Reorder same' },
      { id: 'new_order', title: 'New order' }
    ]
  );
}

// ─── Restaurant READY Handler ─────────────────────────────────────────────────

async function handleRestaurantReady(phone, text) {
  const parts = text.trim().split(/\s+/);
  if (parts.length < 2) return;

  const orderId = parts[1];
  const order   = orders.find(o => o.id === orderId);

  if (!order) {
    await sendText(phone, `Order #${orderId} not found.`);
    return;
  }

  order.status  = 'ready';
  order.readyAt = new Date().toISOString();

  const lines   = buildItemLines(order.items);
  const payLine = order.paymentMethod === 'card' ? 'Paid online' : `${order.grandTotal} EGP cash`;

  await sendText(order.phone,
    `YOUR ORDER IS READY!\n\n` +
    `Come to the express pickup counter.\nShow this message.\n\n` +
    `Order #${order.id}\n${order.restaurant.name}\n\n${lines}\n\n${payLine}\n\n` +
    `Thank you for using AUC FoodBot!`
  );

  log(`ORDER #${orderId} marked ready, student notified`);
}

// ─── Payment Page HTML ────────────────────────────────────────────────────────

function buildPaymentPage(order) {
  const itemRows = order.items.map(i =>
    `<div class="item-row">
      <span>${i.emoji ? i.emoji + ' ' : ''}${i.name}</span>
      <span>${i.price} EGP</span>
    </div>`
  ).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Secure Payment — AUC FoodBot</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: #0D1B2A;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    }
    .card {
      background: #fff;
      border-radius: 18px;
      padding: 32px 28px;
      max-width: 420px;
      width: 100%;
      box-shadow: 0 25px 80px rgba(0,0,0,.55);
    }
    .logo-row { display: flex; align-items: center; gap: 10px; margin-bottom: 24px; }
    .logo-icon { font-size: 28px; }
    .logo-name { font-size: 18px; font-weight: 800; color: #0D1B2A; line-height: 1.2; }
    .logo-sub  { font-size: 10px; color: #aaa; letter-spacing: 1px; text-transform: uppercase; }

    .order-box {
      background: #f7f9fc;
      border: 1px solid #e5e9f0;
      border-radius: 12px;
      padding: 14px 16px;
      margin-bottom: 24px;
    }
    .order-tag    { font-size: 11px; color: #999; text-transform: uppercase; letter-spacing: 0.8px; }
    .order-amount { font-size: 28px; font-weight: 800; color: #0D1B2A; margin-top: 4px; }
    .order-rest   { font-size: 13px; color: #666; margin-top: 3px; }
    .item-row     { display: flex; justify-content: space-between; font-size: 13px; color: #555; padding: 3px 0; }

    .divider { border: none; border-top: 1px solid #edf0f5; margin: 20px 0; }
    .section-label { font-size: 11px; font-weight: 700; color: #999; text-transform: uppercase; letter-spacing: 0.8px; margin-bottom: 14px; }

    .card-logos { display: flex; gap: 8px; margin-bottom: 18px; }
    .cl { padding: 5px 11px; border: 1.5px solid #e5e9f0; border-radius: 6px; font-size: 12px; font-weight: 800; }
    .cl-visa { color: #1A1F71; font-style: italic; letter-spacing: 1px; }
    .cl-mc   { color: #eb001b; }
    .cl-mz   { color: #333; }

    .field { margin-bottom: 16px; }
    .field label { display: block; font-size: 11px; font-weight: 700; color: #555; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 6px; }
    .field input {
      width: 100%; padding: 13px 14px;
      border: 1.5px solid #dde2eb; border-radius: 10px;
      font-size: 16px; color: #0D1B2A; background: #fff; outline: none;
      transition: border-color .15s, box-shadow .15s;
      -webkit-appearance: none;
    }
    .field input:focus { border-color: #2563EB; box-shadow: 0 0 0 3px rgba(37,99,235,.1); }
    .field-row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }

    .pay-btn {
      width: 100%; padding: 16px; margin-top: 8px;
      background: linear-gradient(135deg, #27ae60, #2ECC71);
      border: none; border-radius: 12px;
      font-size: 17px; font-weight: 700; color: #fff;
      cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 10px;
      transition: opacity .2s, transform .1s;
    }
    .pay-btn:hover:not(:disabled) { opacity: .92; }
    .pay-btn:active:not(:disabled) { transform: scale(.98); }
    .pay-btn:disabled { opacity: .65; cursor: not-allowed; }

    .spinner {
      width: 18px; height: 18px;
      border: 2.5px solid rgba(255,255,255,.35);
      border-top-color: #fff;
      border-radius: 50%;
      animation: spin .65s linear infinite;
      display: none;
    }
    .spinner.on { display: block; }

    .secure-row {
      display: flex; align-items: center; justify-content: center;
      gap: 10px; margin-top: 18px; padding-top: 16px;
      border-top: 1px solid #f0f2f5;
      font-size: 12px; color: #aaa;
    }
    .badge-visa { background: #1A1F71; color: #fff; font-size: 10px; font-weight: 900; font-style: italic; letter-spacing: 1.5px; padding: 3px 8px; border-radius: 4px; }
    .test-note  { text-align: center; margin-top: 10px; font-size: 11px; color: #ccc; }

    /* ── Success overlay ── */
    .overlay {
      display: none; position: fixed; inset: 0;
      background: #0D1B2A;
      align-items: center; justify-content: center;
      flex-direction: column; text-align: center; padding: 40px;
      z-index: 100;
    }
    .overlay.show { display: flex; }
    .check-circle {
      width: 90px; height: 90px; border-radius: 50%;
      background: #2ECC71;
      display: flex; align-items: center; justify-content: center;
      font-size: 46px; color: #fff;
      animation: pop .5s cubic-bezier(.17,.67,.38,1.5) forwards;
      margin-bottom: 28px;
    }
    .s-title   { font-size: 28px; font-weight: 800; color: #fff; margin-bottom: 12px; }
    .s-order   { font-size: 16px; color: #4ECDC4; font-weight: 600; margin-bottom: 8px; }
    .s-prepare { font-size: 15px; color: #7A8FA6; margin-bottom: 12px; }
    .s-wa      { font-size: 14px; color: #5a7a96; line-height: 1.7; }

    @keyframes spin { to { transform: rotate(360deg); } }
    @keyframes pop  {
      0%   { transform: scale(0); opacity: 0; }
      60%  { transform: scale(1.15); }
      100% { transform: scale(1); opacity: 1; }
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="logo-row">
      <span class="logo-icon">🍔</span>
      <div>
        <div class="logo-name">AUC FoodBot</div>
        <div class="logo-sub">Secure Checkout</div>
      </div>
    </div>

    <div class="order-box">
      <div class="order-tag">Order #${order.id}</div>
      <div class="order-amount">${order.grandTotal} EGP</div>
      <div class="order-rest">${order.restaurant.name} — ${order.restaurant.location}</div>
      <hr class="divider" style="margin:10px 0 8px">
      ${itemRows}
    </div>

    <div class="section-label">Card Details</div>
    <div class="card-logos">
      <span class="cl cl-visa">VISA</span>
      <span class="cl cl-mc">MC</span>
      <span class="cl cl-mz">Meeza</span>
    </div>

    <form onsubmit="pay(event)">
      <div class="field">
        <label>Card Number</label>
        <input id="cn" type="tel" inputmode="numeric" placeholder="1234 5678 9012 3456"
          maxlength="19" autocomplete="cc-number" oninput="fmtCard(this)">
      </div>
      <div class="field-row">
        <div class="field">
          <label>Expiry</label>
          <input type="tel" inputmode="numeric" placeholder="MM / YY"
            maxlength="7" autocomplete="cc-exp" oninput="fmtExp(this)">
        </div>
        <div class="field">
          <label>CVV</label>
          <input type="tel" inputmode="numeric" placeholder="123"
            maxlength="3" autocomplete="cc-csc">
        </div>
      </div>
      <div class="field">
        <label>Name on Card</label>
        <input type="text" placeholder="Ahmed Mohamed" autocomplete="cc-name">
      </div>
      <button class="pay-btn" type="submit" id="payBtn">
        <span id="btnTxt">Pay ${order.grandTotal} EGP</span>
        <span class="spinner" id="spin"></span>
      </button>
    </form>

    <div class="secure-row">
      🔒 Secured by <span class="badge-visa">VISA</span> & Mastercard
    </div>
    <div class="test-note">🧪 Test mode — no real charge will be made</div>
  </div>

  <div class="overlay" id="successOverlay">
    <div class="check-circle">✓</div>
    <div class="s-title">Payment Successful!</div>
    <div class="s-order">Order #${order.id} confirmed</div>
    <div class="s-prepare">Your food is being prepared 👨‍🍳</div>
    <div class="s-wa">You will receive a WhatsApp message<br>when your order is ready for pickup.</div>
  </div>

  <script>
    function fmtCard(el) {
      let v = el.value.replace(/\D/g,'').slice(0,16);
      el.value = v.replace(/(.{4})/g,'$1 ').trim();
    }
    function fmtExp(el) {
      let v = el.value.replace(/\D/g,'').slice(0,4);
      if (v.length >= 3) v = v.slice(0,2) + ' / ' + v.slice(2);
      el.value = v;
    }
    async function pay(e) {
      e.preventDefault();
      const btn = document.getElementById('payBtn');
      const txt = document.getElementById('btnTxt');
      const sp  = document.getElementById('spin');
      btn.disabled = true;
      txt.textContent = 'Processing...';
      sp.classList.add('on');

      setTimeout(async () => {
        document.getElementById('successOverlay').classList.add('show');
        setTimeout(async () => {
          try { await fetch('/payment-success/${order.id}', { method: 'POST' }); } catch(e) {}
        }, 3000);
      }, 2000);
    }
  </script>
</body>
</html>`;
}

// ─── Main Message Handler ─────────────────────────────────────────────────────

async function handleIncoming(phone, rawInput) {
  const session = sessions[phone];
  const input   = resolveInput(rawInput.toLowerCase().trim(), session?.step);
  log(`IN ← ${phone} [${session?.step || 'new'}]: ${rawInput}${rawInput !== input ? ' → ' + input : ''}`);

  try {
    // ── No session ──────────────────────────────────────────────────────────
    if (!session) {
      const prev = lastOrders[phone];
      if (prev) {
        sessions[phone] = { step: 'RETURNING' };
        await sendWelcomeBack(phone, prev);
      } else {
        sessions[phone] = { step: 'SELECT_RESTAURANT' };
        await sendRestaurantWelcome(phone);
      }
      return;
    }

    // ── RETURNING ───────────────────────────────────────────────────────────
    if (session.step === 'RETURNING') {
      if (input === 'reorder') {
        const prev = lastOrders[phone];
        if (!prev) {
          sessions[phone] = { step: 'SELECT_RESTAURANT' };
          await sendRestaurantWelcome(phone);
          return;
        }
        const orderId    = generateOrderId();
        const grandTotal = prev.total + FEE;
        const order = {
          id: orderId, phone,
          restaurant: prev.restaurant,
          items: prev.items,
          foodTotal: prev.total, convenienceFee: FEE, grandTotal,
          paymentMethod: 'pending', paymentStatus: 'pending',
          status: 'pending', time: new Date().toISOString(), readyAt: null
        };
        orders.push(order);
        sessions[phone] = {
          step: 'PAYMENT_CHOICE',
          restaurant: prev.restaurant,
          cart: prev.items,
          orderTotal: prev.total,
          grandTotal,
          currentOrderId: orderId
        };
        const lines = buildItemLines(prev.items);
        await sendButtons(phone,
          `Reordering from ${prev.restaurant.name}:\n\n` +
          `${lines}\n` +
          `──────────────\n` +
          `Food total:      ${prev.total} EGP\n` +
          `Convenience fee: ${FEE} EGP\n` +
          `──────────────\n` +
          `TOTAL:           ${grandTotal} EGP\n\n` +
          `How would you like to pay?`,
          [
            { id: 'pay_card', title: 'Pay by card' },
            { id: 'pay_cash', title: 'Cash on pickup' }
          ]
        );

      } else if (input === 'new_order') {
        sessions[phone] = { step: 'SELECT_RESTAURANT' };
        await sendRestaurantWelcome(phone);

      } else {
        await sendWelcomeBack(phone, lastOrders[phone]);
      }
      return;
    }

    // ── SELECT_RESTAURANT ───────────────────────────────────────────────────
    if (session.step === 'SELECT_RESTAURANT') {
      const keyMap = { rest_cilantro: 'cilantro', rest_tbs: 'tbs', rest_butchers: 'butchers' };
      const key    = keyMap[input];
      const rest   = menu[key];
      if (!rest) {
        await sendRestaurantWelcome(phone);
        return;
      }
      sessions[phone] = {
        step: 'SELECT_ITEM',
        restaurant: { name: rest.name, location: rest.location, key },
        cart: []
      };
      await sendMenuList(phone, rest);
      return;
    }

    // ── SELECT_ITEM ─────────────────────────────────────────────────────────
    if (session.step === 'SELECT_ITEM') {
      if (input === 'add_more') {
        await sendMenuList(phone, menu[session.restaurant.key]);
        return;
      }

      if (input === 'checkout') {
        if (!session.cart.length) {
          await sendText(phone, 'Your cart is empty. Please add at least one item first.');
          await sendMenuList(phone, menu[session.restaurant.key]);
          return;
        }
        const foodTotal  = getCartTotal(session.cart);
        const grandTotal = foodTotal + FEE;
        session.orderTotal = foodTotal;
        session.grandTotal = grandTotal;
        session.step = 'CONFIRM_ORDER';
        await sendCheckoutSummary(phone, session);
        return;
      }

      const item = findItem(menu[session.restaurant.key], input);
      if (!item) {
        await sendText(phone, 'Item not found. Please choose from the menu.');
        await sendMenuList(phone, menu[session.restaurant.key]);
        return;
      }
      if (!item.available) {
        await sendText(phone, `${item.name} is sold out today. Please choose another item.`);
        return;
      }
      session.cart.push(item);
      await sendCartButtons(phone, session);
      return;
    }

    // ── CONFIRM_ORDER ───────────────────────────────────────────────────────
    if (session.step === 'CONFIRM_ORDER') {
      if (input === 'confirm_order') {
        const orderId = generateOrderId();
        const order = {
          id: orderId, phone,
          restaurant: session.restaurant,
          items: session.cart,
          foodTotal: session.orderTotal, convenienceFee: FEE, grandTotal: session.grandTotal,
          paymentMethod: 'pending', paymentStatus: 'pending',
          status: 'pending', time: new Date().toISOString(), readyAt: null
        };
        orders.push(order);
        session.step = 'PAYMENT_CHOICE';
        session.currentOrderId = orderId;
        await sendPaymentButtons(phone, orderId, session.grandTotal);

      } else if (input === 'cancel_order') {
        delete sessions[phone];
        await sendText(phone, 'Order cancelled. No problem!\n\nReply hi anytime to start a new order.');

      } else {
        await sendCheckoutSummary(phone, session);
      }
      return;
    }

    // ── PAYMENT_CHOICE ──────────────────────────────────────────────────────
    if (session.step === 'PAYMENT_CHOICE') {
      const order = orders.find(o => o.id === session.currentOrderId);
      if (!order) {
        delete sessions[phone];
        sessions[phone] = { step: 'SELECT_RESTAURANT' };
        await sendRestaurantWelcome(phone);
        return;
      }

      const lines = buildItemLines(order.items);

      if (input === 'pay_card') {
        order.paymentMethod = 'card';

        await sendText(RESTAURANT_PHONE,
          `NEW ORDER #${order.id}\n\n${lines}\n` +
          `Total: ${order.grandTotal} EGP\nPayment: Card (online)\n\n` +
          `Reply READY ${order.id} when done`
        );

        const payLink = `${BASE_URL}/pay/${order.id}`;
        await sendText(phone,
          `Pay securely here:\n${payLink}\n\n` +
          `Amount: ${order.grandTotal} EGP\n\n` +
          `Once paid, your order goes straight to the kitchen.\n` +
          `We will WhatsApp you when your food is ready!`
        );

        lastOrders[phone] = { restaurant: session.restaurant, items: session.cart, total: session.orderTotal };
        delete sessions[phone];
        log(`ORDER #${order.id} → card, link sent`);

      } else if (input === 'pay_cash') {
        order.paymentMethod = 'cash';

        await sendText(RESTAURANT_PHONE,
          `NEW ORDER #${order.id}\n\n${lines}\n` +
          `Total: ${order.grandTotal} EGP\nPayment: Cash on pickup\n\n` +
          `Reply READY ${order.id} when done`
        );

        await sendText(phone,
          `Order confirmed! #${order.id}\n\n` +
          `${session.restaurant.name} — ${session.restaurant.location}\n\n` +
          `${lines}\n\n` +
          `Total: ${order.grandTotal} EGP\n` +
          `Pay cash when you collect.\n\n` +
          `We will WhatsApp you the moment your food is ready!`
        );

        lastOrders[phone] = { restaurant: session.restaurant, items: session.cart, total: session.orderTotal };
        delete sessions[phone];
        log(`ORDER #${order.id} → cash, confirmed`);

      } else {
        await sendPaymentButtons(phone, order.id, order.grandTotal);
      }
      return;
    }

    // ── Unknown step — reset ────────────────────────────────────────────────
    delete sessions[phone];
    sessions[phone] = { step: 'SELECT_RESTAURANT' };
    await sendRestaurantWelcome(phone);

  } catch (err) {
    log(`ERROR for ${phone}: ${err.message}`);
    delete sessions[phone];
    sessions[phone] = { step: 'SELECT_RESTAURANT' };
    try { await sendRestaurantWelcome(phone); } catch (_) {}
  }
}

// ─── Routes ───────────────────────────────────────────────────────────────────

app.get('/dashboard', (req, res) => {
  res.sendFile(path.join(__dirname, 'dashboard.html'));
});

app.get('/webhook', (req, res) => {
  const mode      = req.query['hub.mode'];
  const token     = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if (mode === 'subscribe' && token === process.env.VERIFY_TOKEN) {
    log('Webhook verified');
    res.status(200).send(challenge);
  } else {
    res.sendStatus(403);
  }
});

app.post('/webhook', async (req, res) => {
  res.sendStatus(200);
  console.log('WEBHOOK:', JSON.stringify(req.body, null, 2));
  try {
    const message = req.body.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
    if (!message) return;

    const phone    = message.from;
    const buttonId = message?.interactive?.button_reply?.id;
    const listId   = message?.interactive?.list_reply?.id;
    const textBody = message?.text?.body?.trim() || '';
    const input    = buttonId || listId || textBody;

    if (!phone || !input) return;

    if (isRestaurantPhone(phone) && input.trim().toUpperCase().startsWith('READY ')) {
      await handleRestaurantReady(phone, input.trim().toUpperCase());
      return;
    }

    await handleIncoming(phone, input);
  } catch (err) {
    console.log('Webhook error:', err.message);
  }
});

app.get('/orders', (req, res) => res.json(orders));

app.get('/health', (req, res) => res.json({ status: 'ok', orders: orders.length }));

app.post('/orders/:id/ready', async (req, res) => {
  const order = orders.find(o => o.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });

  order.status  = 'ready';
  order.readyAt = new Date().toISOString();

  const lines   = buildItemLines(order.items);
  const payLine = order.paymentMethod === 'card' ? 'Paid online' : `${order.grandTotal} EGP cash`;

  await sendText(order.phone,
    `YOUR ORDER IS READY!\n\n` +
    `Come to the express pickup counter.\nShow this message.\n\n` +
    `Order #${order.id}\n${order.restaurant.name}\n\n${lines}\n\n${payLine}\n\n` +
    `Thank you for using AUC FoodBot!`
  );

  res.json({ success: true, order });
});

// ─── Payment Page ─────────────────────────────────────────────────────────────

app.get('/pay/:id', (req, res) => {
  const order = orders.find(o => o.id === req.params.id);
  if (!order) {
    return res.status(404).send(`
      <html><body style="background:#0D1B2A;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;text-align:center">
        <div><h2 style="color:#e74c3c">Order not found</h2><p style="color:#7A8FA6;margin-top:8px">This link has expired or is invalid.</p></div>
      </body></html>`);
  }
  if (order.paymentStatus === 'paid') {
    return res.send(`
      <html><body style="background:#0D1B2A;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;text-align:center">
        <div><div style="font-size:72px">✅</div><h2 style="color:#2ECC71;margin-top:16px">Already Paid</h2><p style="color:#7A8FA6;margin-top:8px">Order #${order.id} is confirmed.</p></div>
      </body></html>`);
  }
  res.send(buildPaymentPage(order));
});

app.post('/payment-success/:id', async (req, res) => {
  const order = orders.find(o => o.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.paymentStatus === 'paid') return res.json({ success: true, already: true });

  order.paymentStatus = 'paid';
  order.paidAt = new Date().toISOString();

  await sendText(order.phone,
    `Payment confirmed! ✅\n\n` +
    `Order #${order.id} is now being prepared.\n` +
    `We will WhatsApp you the moment it is ready!`
  );

  log(`ORDER #${order.id} payment confirmed via simulated page`);
  res.json({ success: true });
});

// ─── Test Order (dashboard) ───────────────────────────────────────────────────

app.get('/dashboard/test', (req, res) => {
  const orderId = generateOrderId();
  const isCash  = orders.length % 2 === 0;
  const order   = {
    id: orderId, phone: '201012345678',
    restaurant: { name: 'Cilantro', location: 'Campus Center', key: 'cilantro' },
    items: [
      { name: 'Cappuccino', price: 85, emoji: '☕' },
      { name: 'Club Sandwich', price: 165, emoji: '🥙' }
    ],
    foodTotal: 250, convenienceFee: FEE, grandTotal: 255,
    paymentMethod: isCash ? 'cash' : 'card',
    paymentStatus: isCash ? 'cash' : 'pending',
    status: 'pending', time: new Date().toISOString(), readyAt: null
  };
  orders.push(order);
  log(`TEST ORDER #${orderId} created (${order.paymentMethod})`);
  res.json({ success: true, order });
});

// ─── Start ────────────────────────────────────────────────────────────────────

app.listen(PORT, () => {
  log(`AUC FoodBot running on port ${PORT}`);
  log(`Dashboard:  GET  http://localhost:${PORT}/dashboard`);
  log(`Webhook:    POST http://localhost:${PORT}/webhook`);
  log(`Orders:     GET  http://localhost:${PORT}/orders`);
  log(`Health:     GET  http://localhost:${PORT}/health`);
  log(`Pay page:   GET  http://localhost:${PORT}/pay/:id`);
});
