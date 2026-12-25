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
socket.on('counts', ({ online, waiting }) => {
  $('counts').textContent = `${online} online · ${waiting} waiting to chat`;
});
function sys(text) {
  const d = document.createElement('div'); d.className = 'msg sys'; d.textContent = text;
  $('messages').appendChild(d); $('messages').scrollTop = 1e9;
}
function bubble(text, cls) {
  const d = document.createElement('div'); d.className = 'msg ' + cls; d.textContent = text;
  $('messages').appendChild(d); $('messages').scrollTop = 1e9;
}
$('join-form').addEventListener('submit', e => {
  e.preventDefault();
  if (!$('adult').checked) { $('form-error').textContent = 'Please confirm you are 18 or older.'; return; }
  $('form-error').textContent = '';
  $('home').hidden = true; $('chat').hidden = false;
  $('messages').innerHTML = ''; $('chat-status').textContent = 'Searching for a stranger…';
  sys('Looking for someone…');
  socket.emit('join', {
    adult: true, gender: $('gender').value, lookingFor: $('lookingFor').value,
    age: $('age').value, interests: [...picked],
  });
});
socket.on('waiting', () => { $('chat-status').textContent = 'Waiting for a stranger…'; });
socket.on('matched', ({ shared, icebreaker }) => {
  $('chat-status').textContent = 'Connected to a stranger';
  sys('You are now chatting with a random stranger. Say hi!');
  if (shared && shared.length) sys('You both like: ' + shared.join(', '));
  if (icebreaker) sys('Icebreaker: ' + icebreaker);
  $('input').focus();
});
socket.on('message', ({ text }) => { $('typing').hidden = true; bubble(text, 'them'); });
socket.on('typing', on => { $('typing').hidden = !on; });
socket.on('partner-left', () => {
  $('chat-status').textContent = 'Stranger left';
  sys('Stranger disconnected. Tap Skip to find someone new.');
});
socket.on('error-msg', msg => {
  if (!$('chat').hidden) sys(msg); else $('form-error').textContent = msg;
});
socket.on('reported', () => { sys('Reported. You will not be matched with them again. Tap Skip for someone new.'); });

$('send-form').addEventListener('submit', e => {
  e.preventDefault();
  const text = $('input').value.trim();
  if (!text) return;
  socket.emit('message', text);
  bubble(text, 'me');
  $('input').value = '';
  socket.emit('typing', false);
});
let typingTimer;
$('input').addEventListener('input', () => {
  socket.emit('typing', true);
  clearTimeout(typingTimer);
  typingTimer = setTimeout(() => socket.emit('typing', false), 1500);
});
$('skip-btn').onclick = () => {
  $('messages').innerHTML = '';
  $('chat-status').textContent = 'Searching for a stranger…';
  sys('Looking for someone new…');
  socket.emit('skip');
};
$('report-btn').onclick = () => $('report-dialog').showModal();
$('report-dialog').addEventListener('close', () => {
  const v = $('report-dialog').returnValue;
  if (v && v !== 'cancel') socket.emit('report', v);
});
