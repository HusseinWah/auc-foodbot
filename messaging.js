require('dotenv').config();
const axios = require('axios');

const PHONE_ID = process.env.WHATSAPP_PHONE_NUMBER_ID;
const TOKEN    = process.env.WHATSAPP_TOKEN;
const BASE     = `https://graph.facebook.com/v18.0/${PHONE_ID}/messages`;

function log(msg) {
  console.log(`[${new Date().toISOString()}] [MSG] ${msg}`);
}

const HEADERS = () => ({
  Authorization: `Bearer ${TOKEN}`,
  'Content-Type': 'application/json'
});

async function sendText(phone, text) {
  try {
    await axios.post(BASE, {
      messaging_product: 'whatsapp',
      to: phone,
      type: 'text',
      text: { body: text }
    }, { headers: HEADERS() });
    log(`TEXT → ${phone}: ${text.substring(0, 60).replace(/\n/g, ' ')}`);
  } catch (err) {
    log(`TEXT FAILED → ${phone}: ${JSON.stringify(err.response?.data) || err.message}`);
  }
}

async function sendButtons(phone, bodyText, buttons) {
  try {
    await axios.post(BASE, {
      messaging_product: 'whatsapp',
      to: phone,
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: bodyText },
        action: {
          buttons: buttons.map(b => ({
            type: 'reply',
            reply: { id: b.id, title: b.title }
          }))
        }
      }
    }, { headers: HEADERS() });
    log(`BUTTONS → ${phone}: ${bodyText.substring(0, 60).replace(/\n/g, ' ')}`);
  } catch (err) {
    log(`BUTTONS FAILED → ${phone}: ${JSON.stringify(err.response?.data) || err.message}`);
    await sendText(phone,
      bodyText + '\n\n' +
      buttons.map((b, i) => `${i + 1}. ${b.title}`).join('\n') +
      '\n\nReply with a number to choose.'
    );
  }
}

async function sendList(phone, header, body, buttonLabel, sections) {
  try {
    await axios.post(BASE, {
      messaging_product: 'whatsapp',
      to: phone,
      type: 'interactive',
      interactive: {
        type: 'list',
        header: { type: 'text', text: header },
        body: { text: body },
        footer: { text: 'AUC FoodBot — Skip the queue' },
        action: { button: buttonLabel, sections }
      }
    }, { headers: HEADERS() });
    log(`LIST → ${phone}: ${header}`);
  } catch (err) {
    log(`LIST FAILED → ${phone}: ${JSON.stringify(err.response?.data) || err.message}`);
    await sendText(phone,
      header + '\n\n' + body + '\n\n' +
      sections.flatMap(s => s.rows).map((r, i) => `${i + 1}. ${r.title}`).join('\n') +
      '\n\nReply with a number to choose.'
    );
  }
}

module.exports = { sendText, sendButtons, sendList };
