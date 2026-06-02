# AUC FoodBot (Wassenger)

WhatsApp chatbot for AUC campus pre-ordering, built with Node.js, Express, and the Wassenger API.

---

## Setup

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment variables
```bash
cp .env.example .env
```
Open `.env` and fill in:
```
WASSENGER_API_TOKEN=your_wassenger_api_token
WASSENGER_DEVICE_ID=your_device_id
WASSENGER_PHONE=+201009133352
PORT=3000
```
- **WASSENGER_API_TOKEN** — found in your Wassenger dashboard under API → Tokens
- **WASSENGER_DEVICE_ID** — the device ID of your connected WhatsApp number (Wassenger dashboard → Devices)
- **WASSENGER_PHONE** — the restaurant/admin phone that receives order notifications and sends READY replies

### 3. Run
```bash
# Development (auto-restart on changes)
npm run dev

# Production
npm start
```

---

## Endpoints

| Method | Path | Description |
|--------|------|-------------|
| POST | `/webhook` | Wassenger incoming message webhook |
| GET | `/orders` | Returns all orders as JSON |
| GET | `/health` | Returns `{ status, orders }` |
| POST | `/orders/:id/ready` | Manually mark an order ready |

---

## Conversation Flow

1. **Any message** → Welcome + restaurant menu (1/2/3)
2. **1, 2, or 3** → Show restaurant menu with numbered items
3. **Item number** → Add to cart, show running total
4. **DONE** → Show order summary + convenience fee (5 EGP), ask YES/NO
5. **YES** → Confirm order, notify restaurant phone
6. **Restaurant replies `READY 1234`** → Bot notifies customer
7. **NO** → Cancel order

**Reorder:** Returning customers see their last order and can reply `REORDER` to skip straight to confirmation.

---

## Test Locally with curl

### Simulate a new customer
```bash
curl -s -X POST http://localhost:3000/webhook \
  -H "Content-Type: application/json" \
  -d '{"event":"message:in:new","data":{"fromNumber":"+201000000001","body":"hi","id":"msg1"}}'
```

### Select Cilantro (restaurant 1)
```bash
curl -s -X POST http://localhost:3000/webhook \
  -H "Content-Type: application/json" \
  -d '{"event":"message:in:new","data":{"fromNumber":"+201000000001","body":"1","id":"msg2"}}'
```

### Add Cappuccino (item 1) to cart
```bash
curl -s -X POST http://localhost:3000/webhook \
  -H "Content-Type: application/json" \
  -d '{"event":"message:in:new","data":{"fromNumber":"+201000000001","body":"1","id":"msg3"}}'
```

### Checkout
```bash
curl -s -X POST http://localhost:3000/webhook \
  -H "Content-Type: application/json" \
  -d '{"event":"message:in:new","data":{"fromNumber":"+201000000001","body":"done","id":"msg4"}}'
```

### Confirm order
```bash
curl -s -X POST http://localhost:3000/webhook \
  -H "Content-Type: application/json" \
  -d '{"event":"message:in:new","data":{"fromNumber":"+201000000001","body":"yes","id":"msg5"}}'
```

### Restaurant marks order ready (replace 1234 with real order ID from logs)
```bash
curl -s -X POST http://localhost:3000/webhook \
  -H "Content-Type: application/json" \
  -d '{"event":"message:in:new","data":{"fromNumber":"+201009133352","body":"READY 1234","id":"msg6"}}'
```

### View all orders
```bash
curl -s http://localhost:3000/orders | python3 -m json.tool
```

### Health check
```bash
curl -s http://localhost:3000/health
```

### Manually mark order ready via API
```bash
curl -s -X POST http://localhost:3000/orders/1234/ready
```

---

## Deploy to Railway

### 1. Install Railway CLI
```bash
npm install -g @railway/cli
```

### 2. Login and initialize
```bash
railway login
railway init
```
Choose "Empty project" when prompted.

### 3. Link the project (if already created on Railway dashboard)
```bash
railway link
```

### 4. Set environment variables on Railway
```bash
railway variables set WASSENGER_API_TOKEN=your_token
railway variables set WASSENGER_DEVICE_ID=your_device_id
railway variables set WASSENGER_PHONE=+201009133352
```
Railway sets `PORT` automatically — do not override it.

### 5. Deploy
```bash
railway up
```

### 6. Get your public URL
```bash
railway domain
```
Example output: `https://auc-foodbot-production.up.railway.app`

---

## Update Wassenger Webhook URL

1. Go to [app.wassenger.com](https://app.wassenger.com)
2. Navigate to **Devices** → select your device
3. Click **Webhooks** → **Add webhook**
4. Set the URL to:
   ```
   https://your-railway-domain.up.railway.app/webhook
   ```
5. Select event: **message:in:new**
6. Save — Wassenger will send a test ping. Your server should respond `200 OK`.

> For local development, use [ngrok](https://ngrok.com):
> ```bash
> ngrok http 3000
> ```
> Then set the ngrok HTTPS URL as your webhook in Wassenger.

---

## Project Structure

```
auc-foodbot/
├── server.js        # Main app — all logic, routes, and bot flow
├── package.json
├── .env             # Local secrets (never commit)
├── .env.example     # Template for env vars
├── .gitignore
└── README.md
```
