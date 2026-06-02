require('dotenv').config();
const axios = require('axios');

function log(msg) {
  console.log(`[${new Date().toISOString()}] [PAYMOB] ${msg}`);
}

async function createPaymentLink(amountEGP, customerPhone, merchantOrderId) {
  try {
    // Step 1: Authenticate
    log('Step 1: Authenticating...');
    const authRes = await axios.post('https://accept.paymob.com/api/auth/tokens', {
      api_key: process.env.PAYMOB_API_KEY
    });
    const token = authRes.data.token;
    log('Step 1: Auth token received');

    // Step 2: Create Order
    log('Step 2: Creating Paymob order...');
    const orderBody = {
      auth_token: token,
      delivery_needed: false,
      amount_cents: amountEGP * 100,
      currency: 'EGP',
      items: []
    };
    if (merchantOrderId) orderBody.merchant_order_id = String(merchantOrderId);
    const orderRes = await axios.post('https://accept.paymob.com/api/ecommerce/orders', orderBody);
    const paymobOrderId = orderRes.data.id;
    log(`Step 2: Paymob order created — id=${paymobOrderId}`);

    // Step 3: Get Payment Key
    log('Step 3: Getting payment key...');
    const phone = (customerPhone || '').replace(/\D/g, '') || '01000000000';
    const keyRes = await axios.post('https://accept.paymob.com/api/acceptance/payment_keys', {
      auth_token: token,
      amount_cents: amountEGP * 100,
      expiration: 3600,
      order_id: paymobOrderId,
      currency: 'EGP',
      integration_id: parseInt(process.env.PAYMOB_INTEGRATION_ID),
      billing_data: {
        first_name: 'AUC',
        last_name: 'Student',
        email: 'student@aucegypt.edu',
        phone_number: phone,
        apartment: 'NA', floor: 'NA',
        street: 'AUC New Cairo', building: 'NA',
        shipping_method: 'NA', postal_code: 'NA',
        city: 'Cairo', country: 'EG', state: 'Cairo'
      }
    });
    const paymentKey = keyRes.data.token;
    log('Step 3: Payment key received');

    const url = `https://accept.paymob.com/api/acceptance/iframes/${process.env.PAYMOB_IFRAME_ID}?payment_token=${paymentKey}`;
    log(`Payment URL ready for order ${merchantOrderId}`);
    return url;

  } catch (err) {
    const detail = err.response?.data ? JSON.stringify(err.response.data) : err.message;
    log(`ERROR: ${detail}`);
    return null;
  }
}

module.exports = { createPaymentLink };
