const http = require('http');
const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');

const server = http.createServer((req, res) => {
  const files = fs.readdirSync(__dirname);
  const htmlFile = files.find(f => f.endsWith('.html'));
  if (!htmlFile) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('HTML file not found');
    return;
  }
  fs.readFile(path.join(__dirname, htmlFile), (err, data) => {
    if (err) { res.writeHead(500); res.end('Error'); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(data);
  });
});

const wss = new WebSocket.Server({ server });
const players = new Map();
const cloudAccounts = new Map(); // Облачная база аккаунтов (ключ: логин в нижнем регистре)
let nextId = 1;

function broadcast(obj) {
  const raw = JSON.stringify(obj);
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) client.send(raw);
  });
}

wss.on('connection', (ws) => {
  const id = 'p_' + (nextId++);
  players.set(id, {
    id, x: 2400, y: 2400, angle: 0, hp: 1000, maxHp: 1000,
    name: 'Player ' + id, title: '', skin: 'default',
    cloak: '#8b2a2a', weapon: 'sword', pvp: true
  });

  ws.send(JSON.stringify({ type: 'init', id }));

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw);
      if (msg.type === 'state' && players.has(id)) {
        Object.assign(players.get(id), msg.data, { id });
      } else if (msg.type === 'pvp_hit') {
        broadcast({ type: 'take_pvp', targetId: msg.targetId, dmg: msg.dmg, from: id });
      } else if (msg.type === 'chat') {
        const text = String(msg.text || '').slice(0, 120).trim();
        if (text) broadcast({ type: 'chat_msg', from: id, name: msg.name || 'Player', text });
      } else if (msg.type === 'trade_send') {
        broadcast({
          type: 'trade_receive',
          fromId: id, fromName: msg.fromName, targetId: msg.targetId,
          gold: msg.gold || 0, item: msg.item || null
        });
      } else if (msg.type === 'cloud_save' && msg.login && msg.pass && msg.account) {
        const key = String(msg.login).trim().toLowerCase();
        const existing = cloudAccounts.get(key);
        if (!existing || existing.pass === msg.pass) {
          cloudAccounts.set(key, { pass: msg.pass, account: msg.account });
          ws.send(JSON.stringify({ type: 'cloud_saved', ok: true }));
        }
      } else if (msg.type === 'cloud_load' && msg.login && msg.pass) {
        const key = String(msg.login).trim().toLowerCase();
        const existing = cloudAccounts.get(key);
        if (!existing) {
          ws.send(JSON.stringify({ type: 'cloud_loaded', ok: false, reason: 'Аккаунт не найден в облаке' }));
        } else if (existing.pass !== msg.pass) {
          ws.send(JSON.stringify({ type: 'cloud_loaded', ok: false, reason: 'Неверный пароль!' }));
        } else {
          ws.send(JSON.stringify({ type: 'cloud_loaded', ok: true, account: existing.account }));
        }
      }
    } catch (e) {}
  });

  ws.on('close', () => players.delete(id));
});

setInterval(() => {
  broadcast({ type: 'world', players: Array.from(players.values()) });
}, 40);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Server running on port ' + PORT));
