'use strict';
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const PORT = process.env.PORT || 3000;
const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  next();
});
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));
app.get('/healthz', (_req, res) => res.json({ ok: true, online: io.engine.clientsCount }));

const server = http.createServer(app);
const allowed = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
const io = new Server(server, {
  cors: allowed.length ? { origin: allowed } : { origin: true },
  maxHttpBufferSize: 16 * 1024,
});

// ---- In-memory state only. No messages are stored, logged, or written to disk. ----
const queue = [];                 // sockets waiting for a match
const partners = new Map();       // socketId -> partner socketId
const profiles = new Map();       // socketId -> {gender, lookingFor, age, interests:Set}
const blockedPairs = new Map();   // socketId -> Set of socketIds never to rematch (skip/report)
const reportCounts = new Map();   // socketId -> count (in-memory; resets on restart)
const ICEBREAKERS = [
  'Two truths and a lie — go.',
  'Best thing that happened this week?',
  'Pineapple on pizza: yes or absolutely not?',
  'What song is stuck in your head right now?',
  'If you could teleport anywhere for dinner tonight, where?',
  'Unpopular opinion you will defend?',
  'What are you procrastinating on?',
  'Describe your day in three words.',
];

const GENDERS = ['female', 'male', 'nonbinary', 'prefer-not'];
const LOOKING = ['any', 'female', 'male', 'nonbinary'];
const AGES = ['18-24', '25-34', '35-44', '45+'];
const clean = (v, list, fallback) => (list.includes(v) ? v : fallback);

// Block sharing phone numbers, emails, and common off-platform handles/links.
function containsContact(text) {
  const t = text.replace(/[\s().-]/g, '');
  if (/(\+?\d){10,}/.test(t)) return true;                       // phone-like digit run
  if (/[^\s@]+@[^\s@]+\.[^\s@]+/.test(text)) return true;        // email
  if (/(https?:\/\/|www\.)\S+/i.test(text)) return true;         // links
  if (/\b(instagram|insta|whatsapp|telegram|snapchat|snap|discord)\b\s*[:@]?\s*\S+/i.test(text)) return true;
  return false;
}

function broadcastCounts() {
  io.emit('counts', { online: io.engine.clientsCount, waiting: queue.length });
}
function blockPair(a, b) {
  for (const [x, y] of [[a, b], [b, a]]) {
    if (!blockedPairs.has(x)) blockedPairs.set(x, new Set());
    blockedPairs.get(x).add(y);
  }
}
function compatible(a, b) {
  if (blockedPairs.get(a.id)?.has(b.id)) return false;
  const pa = profiles.get(a.id), pb = profiles.get(b.id);
  if (!pa || !pb) return false;
  // Age bands must match if both set one (keeps 18+ bands from mixing widely).
  if (pa.age !== pb.age) return false;
  const wants = (p, other) => p.lookingFor === 'any' || p.lookingFor === other.gender || other.gender === 'prefer-not';
  return wants(pa, pb) && wants(pb, pa);
}
function sharedInterests(a, b) {
  const pa = profiles.get(a.id), pb = profiles.get(b.id);
  return [...pa.interests].filter(i => pb.interests.has(i));
}
function tryMatch(socket) {
  // Prefer a partner sharing an interest; otherwise first compatible stranger.
  let fallback = null;
  for (const other of queue) {
    if (other.id === socket.id || !compatible(socket, other)) continue;
    if (sharedInterests(socket, other).length) { fallback = other; break; }
    fallback = fallback || other;
  }
  if (!fallback) {
    if (!queue.includes(socket)) queue.push(socket);
    socket.emit('waiting');
    broadcastCounts();
    return;
  }
  queue.splice(queue.indexOf(fallback), 1);
  partners.set(socket.id, fallback.id);
  partners.set(fallback.id, socket.id);
  const shared = sharedInterests(socket, fallback);
  const icebreaker = ICEBREAKERS[Math.floor(Math.random() * ICEBREAKERS.length)];
  socket.emit('matched', { shared, icebreaker });
  fallback.emit('matched', { shared, icebreaker });
  broadcastCounts();
}
function leaveChat(socket, notifyPartner = true) {
  const pid = partners.get(socket.id);
  partners.delete(socket.id);
  if (pid) {
    partners.delete(pid);
    if (notifyPartner) io.to(pid).emit('partner-left');
  }
  const qi = queue.indexOf(socket);
  if (qi >= 0) queue.splice(qi, 1);
  return pid;
}

// Simple per-socket rate limiting.
function rateLimited(socket, key, limit, windowMs) {
  const now = Date.now();
  socket.data.rates = socket.data.rates || {};
  const hits = (socket.data.rates[key] || []).filter(t => now - t < windowMs);
  hits.push(now);
  socket.data.rates[key] = hits;
  return hits.length > limit;
}

io.on('connection', (socket) => {
  broadcastCounts();

  socket.on('join', (raw = {}) => {
    if (rateLimited(socket, 'join', 10, 60000)) return socket.emit('error-msg', 'Slow down a moment.');
    if (raw.adult !== true) return socket.emit('error-msg', 'You must confirm you are 18 or older.');
    leaveChat(socket);
    profiles.set(socket.id, {
      gender: clean(raw.gender, GENDERS, 'prefer-not'),
      lookingFor: clean(raw.lookingFor, LOOKING, 'any'),
      age: clean(raw.age, AGES, '18-24'),
      interests: new Set((Array.isArray(raw.interests) ? raw.interests : [])
        .filter(i => typeof i === 'string').map(i => i.slice(0, 24).toLowerCase()).slice(0, 6)),
    });
    tryMatch(socket);
  });

  socket.on('message', (raw) => {
    const pid = partners.get(socket.id);
    if (!pid || typeof raw !== 'string') return;
    if (rateLimited(socket, 'msg', 30, 10000)) return socket.emit('error-msg', 'You are sending too fast.');
    const text = raw.trim().slice(0, 1000);
    if (!text) return;
    if (containsContact(text)) {
      return socket.emit('error-msg', 'For safety, phone numbers, emails and links are blocked.');
    }
    io.to(pid).emit('message', { text }); // relayed only — never stored
  });

  socket.on('typing', (isTyping) => {
    const pid = partners.get(socket.id);
    if (pid && !rateLimited(socket, 'typing', 60, 10000)) io.to(pid).emit('typing', !!isTyping);
  });

  socket.on('skip', () => {
    const pid = leaveChat(socket);
    if (pid) blockPair(socket.id, pid); // never rematch the same person
    if (profiles.has(socket.id)) tryMatch(socket);
    broadcastCounts();
  });

  socket.on('report', (reason) => {
    const pid = leaveChat(socket);
    if (pid) {
      blockPair(socket.id, pid);
      const n = (reportCounts.get(pid) || 0) + 1;
      reportCounts.set(pid, n);
      console.log(`report reason=${String(reason || 'unspecified').slice(0, 40)} count=${n}`); // no content/identity logged
      if (n >= 3) io.sockets.sockets.get(pid)?.disconnect(true);
    }
    socket.emit('reported');
    broadcastCounts();
  });

  socket.on('cancel', () => { leaveChat(socket); broadcastCounts(); });

  socket.on('disconnect', () => {
    leaveChat(socket);
    profiles.delete(socket.id);
    blockedPairs.delete(socket.id);
    reportCounts.delete(socket.id);
    broadcastCounts();
  });
});

if (require.main === module) {
  server.listen(PORT, () => console.log(`VibeKnot listening on http://localhost:${PORT}`));
}
module.exports = { server, io, containsContact };
