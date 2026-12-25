'use strict';
const $ = id => document.getElementById(id);
const socket = io();
const INTERESTS = ['music','movies','cricket','gaming','travel','food','books','tech','fitness','anime'];
const picked = new Set();
for (const name of INTERESTS) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'chip'; b.textContent = name;
  b.onclick = () => { picked.has(name) ? picked.delete(name) : picked.add(name); b.classList.toggle('on'); };
  $('interests').appendChild(b);
}

/* Keep the full-screen chat exactly as tall as the visible viewport, so the
   composer stays above the mobile keyboard instead of being covered by it. */
function fitViewport() {
  const h = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  document.documentElement.style.setProperty('--app-height', h + 'px');
  scrollMessages();
}
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', fitViewport);
  window.visualViewport.addEventListener('scroll', fitViewport);
}
window.addEventListener('resize', fitViewport);
window.addEventListener('orientationchange', fitViewport);

socket.on('counts', ({ online, waiting }) => {
  const text = `${online} online · ${waiting} waiting to chat`;
  $('counts').textContent = text;
  $('chat-counts').textContent = text;
});

function scrollMessages() { const m = $('messages'); m.scrollTop = m.scrollHeight; }
function sys(text) {
  const d = document.createElement('div'); d.className = 'msg sys'; d.textContent = text;
  $('messages').appendChild(d); scrollMessages();
}
function bubble(text, cls) {
  const d = document.createElement('div'); d.className = 'msg ' + cls; d.textContent = text;
  $('messages').appendChild(d); scrollMessages();
}

/* Chat screen states: searching -> matched -> ended (partner left / reported).
   Landing/filters stay hidden the whole time the chat screen is open. */
let inChat = false;
let matched = false;
let lastProfile = null;
let needsRejoin = false;

function setState(state) {
  matched = state === 'matched';
  $('searching').hidden = state !== 'searching';
  $('messages').hidden = state === 'searching';
  $('chat-actions').hidden = state !== 'ended';
  if (state !== 'matched') $('typing').hidden = true;
  $('input').disabled = !matched;
  $('send-btn').disabled = !matched;
  $('input').placeholder = matched ? 'Say something…' : 'Waiting for a stranger…';
  $('report-btn').disabled = !matched;
  $('skip-btn').disabled = state === 'searching';
  if (state === 'searching') $('chat-status').textContent = 'Searching…';
  if (state === 'matched') $('chat-status').textContent = 'Connected · anonymous';
  scrollMessages();
}

function openChatScreen() {
  inChat = true;
  $('home').hidden = true;
  $('chat').hidden = false;
  document.body.classList.add('in-chat');
  fitViewport();
  if (location.hash !== '#chat') history.pushState({ vibeknotChat: true }, '', '#chat');
}

function closeChatScreen() {
  inChat = false;
  matched = false;
  socket.emit('cancel'); // leave queue / disconnect from partner server-side
  socket.emit('typing', false);
  $('chat').hidden = true;
  $('home').hidden = false;
  document.body.classList.remove('in-chat');
  $('messages').innerHTML = '';
  $('input').value = '';
  window.scrollTo(0, 0);
}

/* Back/End returns home; browser back does the same via popstate. */
function endChat() {
  if (!inChat) return;
  if (location.hash === '#chat') history.back(); // popstate closes the screen
  else closeChatScreen();
}
window.addEventListener('popstate', () => { if (inChat) closeChatScreen(); });

function startSearching() {
  $('messages').innerHTML = '';
  $('input').value = '';
  setState('searching');
}

$('join-form').addEventListener('submit', e => {
  e.preventDefault();
  if (!$('adult').checked) { $('form-error').textContent = 'Please confirm you are 18 or older.'; return; }
  $('form-error').textContent = '';
  openChatScreen();
  startSearching();
  lastProfile = {
    adult: true, gender: $('gender').value, lookingFor: $('lookingFor').value,
    age: $('age').value, interests: [...picked],
  };
  needsRejoin = false;
  socket.emit('join', lastProfile);
});

socket.on('waiting', () => { needsRejoin = false; if (inChat && !matched) setState('searching'); });
socket.on('matched', ({ shared, icebreaker }) => {
  if (!inChat) return;
  setState('matched');
  sys('You are now chatting with a random stranger. Say hi!');
  if (shared && shared.length) sys('You both like: ' + shared.join(', '));
  if (icebreaker) sys('Icebreaker: ' + icebreaker);
  if (window.matchMedia('(hover: hover)').matches) $('input').focus();
});
socket.on('message', ({ text }) => { $('typing').hidden = true; bubble(text, 'them'); });
socket.on('typing', on => { $('typing').hidden = !on || !matched; scrollMessages(); });
socket.on('partner-left', () => {
  if (!inChat) return;
  setState('ended');
  $('chat-status').textContent = 'Stranger left';
  sys('Stranger disconnected.');
});
socket.on('error-msg', msg => {
  if (inChat) { if (!matched) { needsRejoin = true; setState('ended'); } sys(msg); }
  else $('form-error').textContent = msg;
});
socket.on('reported', () => {
  if (!inChat) return;
  setState('ended');
  $('chat-status').textContent = 'Reported';
  sys('Reported. You will not be matched with them again.');
});

$('send-form').addEventListener('submit', e => {
  e.preventDefault();
  const text = $('input').value.trim();
  if (!text || !matched) return;
  socket.emit('message', text);
  bubble(text, 'me');
  $('input').value = '';
  socket.emit('typing', false);
  $('input').focus();
});
let typingTimer;
$('input').addEventListener('input', () => {
  if (!matched) return;
  socket.emit('typing', true);
  clearTimeout(typingTimer);
  typingTimer = setTimeout(() => socket.emit('typing', false), 1500);
});
$('input').addEventListener('focus', () => setTimeout(scrollMessages, 250));

function findNew() {
  startSearching();
  if (needsRejoin && lastProfile) { needsRejoin = false; socket.emit('join', lastProfile); }
  else socket.emit('skip'); // server blocks rematching the same person
}
$('skip-btn').onclick = findNew;
$('find-new-btn').onclick = findNew;
$('report-btn').onclick = () => { if (matched) $('report-dialog').showModal(); };
$('report-dialog').addEventListener('close', () => {
  const v = $('report-dialog').returnValue;
  if (v && v !== 'cancel') socket.emit('report', v);
});
$('end-btn').onclick = endChat;
$('end-chat-btn').onclick = endChat;
$('cancel-search-btn').onclick = endChat;

fitViewport();
