// Caipirão Gostoso — tiny orders backend (v1)
// Zero dependencies, Node built-ins only.
// Storage is in-memory: a restart loses the day's orders.
// The WhatsApp message remains the source of truth.
const http = require('http');

const PORT = parseInt(process.env.PORT || '3000', 10);
const PANEL_PIN = process.env.PANEL_PIN || '';

const STATUSES = ['novo', 'em_preparo', 'pronto', 'entregue'];

let orders = [];
let seq = 0;

function makeId() {
  seq += 1;
  return Date.now().toString(36) + seq.toString(36) + Math.random().toString(36).slice(2, 6);
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Panel-Pin',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function sendCorsPreflight(res) {
  res.writeHead(204, {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Panel-Pin',
    'Content-Length': 0,
  });
  res.end();
}

function checkPin(req) {
  const pin = req.headers['x-panel-pin'];
  return PANEL_PIN !== '' && pin === PANEL_PIN;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1e6) {
        req.destroy();
        reject(new Error('body too large'));
      }
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch (e) {
        reject(new Error('invalid json'));
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname;

    if (req.method === 'OPTIONS') {
      return sendCorsPreflight(res);
    }

    if (req.method === 'GET' && path === '/health') {
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'POST' && path === '/orders') {
      const body = await readBody(req);
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return sendJson(res, 400, { error: 'invalid body' });
      }
      const order = {
        id: makeId(),
        createdAt: new Date().toISOString(),
        status: 'novo',
        customerName: body.customerName || '',
        address: body.address || '',
        reference: body.reference || '',
        fulfillment: body.fulfillment || '',
        payment: body.payment || '',
        items: Array.isArray(body.items) ? body.items : [],
        subtotal: typeof body.subtotal === 'number' ? body.subtotal : 0,
        deliveryFee: typeof body.deliveryFee === 'number' ? body.deliveryFee : 0,
        total: typeof body.total === 'number' ? body.total : 0,
        notes: body.notes || '',
      };
      orders.push(order);
      return sendJson(res, 201, order);
    }

    if (req.method === 'GET' && path === '/orders') {
      if (!checkPin(req)) {
        return sendJson(res, 401, { error: 'unauthorized' });
      }
      return sendJson(res, 200, [...orders].reverse());
    }

    const patchMatch = path.match(/^\/orders\/([^/]+)$/);
    if (req.method === 'PATCH' && patchMatch) {
      if (!checkPin(req)) {
        return sendJson(res, 401, { error: 'unauthorized' });
      }
      const id = decodeURIComponent(patchMatch[1]);
      const body = await readBody(req);
      if (!body || !STATUSES.includes(body.status)) {
        return sendJson(res, 400, { error: 'invalid status' });
      }
      const order = orders.find((o) => o.id === id);
      if (!order) {
        return sendJson(res, 404, { error: 'order not found' });
      }
      order.status = body.status;
      return sendJson(res, 200, order);
    }

    return sendJson(res, 404, { error: 'not found' });
  } catch (e) {
    if (e && e.message === 'invalid json') {
      return sendJson(res, 400, { error: 'invalid json' });
    }
    return sendJson(res, 500, { error: 'internal error' });
  }
});

server.listen(PORT, () => {
  console.log(`caipirao-pedidos-backend listening on port ${PORT}`);
});
