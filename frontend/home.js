/* ==========================================================
   home.js
   The student's home dashboard. It only reads data (all the
   changes happen on the other pages), using the same routes:
     GET /api/wellness      score ring, sparkline, streak
     GET /api/appointments  next session
     GET /api/events        next event you are going to
     GET /api/support       latest support request
     GET /api/journal       latest journal entry
   pw_ring, pw_sparkline, pw_score and pw_icon come from script.js.
   ========================================================== */

var STATUS_LABELS = { requested: 'Waiting for therapist', confirmed: 'Confirmed' };
var SUPPORT_LABELS = { open: 'Waiting for an admin', assigned: 'A therapist is on it', resolved: 'Resolved' };

function esc(text) {
  return String(text == null ? '' : text).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

// GET a route; any failure becomes null so one broken card never blanks the whole page
function get(url) {
  return fetch(url).then(function (r) {
    if (r.status === 401) { window.location.href = 'login.html'; return null; }
    return r.ok ? r.json() : null;
  }).catch(function () { return null; });
}

/* ---------- dates ---------- */

function iso(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function days_ago(n) {
  var d = new Date();
  d.setDate(d.getDate() - n);
  return iso(d);
}

function nice_day(dateString) {
  return new Date(dateString + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
}

function nice_time(time) {
  var p = time.split(':'), h = Number(p[0]);
  return (h % 12 || 12) + ':' + p[1] + (h < 12 ? ' AM' : ' PM');
}

// "today", "tomorrow" or "in 5 days"
function how_soon(dateString) {
  var diff = Math.round((new Date(dateString + 'T12:00:00') - new Date(iso(new Date()) + 'T12:00:00')) / 86400000);
  if (diff <= 0) return 'today';
  if (diff === 1) return 'tomorrow';
  return 'in ' + diff + ' days';
}

function time_ago(timestamp) {
  var s = (Date.now() - new Date(timestamp)) / 1000;
  if (s < 3600) return Math.max(1, Math.floor(s / 60)) + ' min ago';
  if (s < 86400) return Math.floor(s / 3600) + ' h ago';
  var d = Math.floor(s / 86400);
  return d === 1 ? 'yesterday' : d + ' days ago';
}

function empty(icon, text, href, action) {
  return '<div class="dash-empty">' + pw_icon(icon, 28) + '<p>' + text + '</p>' +
    (href ? '<a class="toggle-btn" href="' + href + '">' + action + '</a>' : '') + '</div>';
}

/* ---------- cards ---------- */

function render_score(logs) {
  var box = document.querySelector('#dash_score');
  if (!logs) { box.innerHTML = '<p class="error">Could not load your check-ins.</p>'; return; }
  if (logs.length === 0) {
    box.innerHTML = '<div class="score-row">' + pw_ring(null, 132) +
      '<div><p>No check-ins yet.</p><a class="primary-btn" href="wellness.html">Do your first check-in</a></div></div>';
    return;
  }
  var latest = logs[0]; // newest first from the server
  var is_today = latest.log_date === iso(new Date());
  var recent = logs.slice(0, 7);
  var avg = Math.round(recent.reduce(function (s, l) { return s + pw_score(l); }, 0) / recent.length);

  // last 7 days in order, empty days stay empty so the line shows the gaps
  var by_date = {};
  logs.forEach(function (l) { by_date[l.log_date] = pw_score(l); });
  var week = [];
  for (var i = 6; i >= 0; i--) week.push(by_date[days_ago(i)] === undefined ? null : by_date[days_ago(i)]);

  box.innerHTML = '<div class="score-row">' + pw_ring(pw_score(latest), 132) +
    '<div class="score-side">' +
      '<p class="score-when">' + (is_today ? 'Today\'s check-in' : 'Last check-in: ' + esc(nice_day(latest.log_date))) + '</p>' +
      '<p class="muted small">7-day average <strong>' + avg + '</strong></p>' +
      pw_sparkline(week, 150, 40, 0, 100) +
      '<p class="muted small">Last 7 days</p>' +
    '</div></div>';

  var checkin = document.querySelector('#dash_checkin');
  if (is_today) checkin.innerHTML = pw_icon('wellness', 18) + 'Update today\'s check-in';
}

function render_streak(logs) {
  var box = document.querySelector('#dash_streak');
  if (!logs) { box.innerHTML = '<p class="error">Could not load your check-ins.</p>'; return; }
  var dates = {};
  logs.forEach(function (l) { dates[l.log_date] = true; });
  // count back from today; if today is not logged yet the streak can still continue from yesterday
  var start = dates[days_ago(0)] ? 0 : 1;
  var streak = 0;
  while (dates[days_ago(start + streak)]) streak++;

  var dots = '';
  for (var i = 6; i >= 0; i--) {
    var day = days_ago(i);
    var label = new Date(day + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'narrow' });
    dots += '<li class="' + (dates[day] ? 'done' : '') + (i === 0 ? ' today' : '') + '" title="' +
      nice_day(day) + (dates[day] ? ': checked in' : ': no check-in') + '"><span class="dot"></span>' + label + '</li>';
  }
  var hint = streak === 0 ? 'Check in today to start a streak.'
    : !dates[days_ago(0)] ? 'Check in today to keep it going.' : 'Nice, you checked in today.';
  box.innerHTML = '<div class="streak">' + pw_icon('flame', 30) + '<span class="streak-num">' + streak + '</span>' +
    '<span class="streak-unit">' + (streak === 1 ? 'day' : 'days') + '</span></div>' +
    '<ol class="week-dots" aria-label="Check-ins over the last 7 days">' + dots + '</ol>' +
    '<p class="muted small">' + hint + '</p>';
}

function render_appt(list) {
  var box = document.querySelector('#dash_appt');
  if (!list) { box.innerHTML = '<p class="error">Could not load your sessions.</p>'; return; }
  var next = list.filter(function (a) { return (a.status === 'requested' || a.status === 'confirmed') && !a.is_past; })[0];
  if (!next) { box.innerHTML = empty('therapists', 'No upcoming sessions.', 'appointments.html', 'Find a therapist'); return; }
  box.innerHTML = '<p class="big-line">' + esc(next.therapist_name) + '</p>' +
    '<p>' + pw_icon('clock', 16) + ' ' + esc(nice_day(next.appt_date)) + ' at ' + nice_time(next.start_time) +
    ' <span class="muted">(' + how_soon(next.appt_date) + ')</span></p>' +
    '<p><span class="status status-' + next.status + '">' + STATUS_LABELS[next.status] + '</span> ' +
    '<span class="muted small">' + (next.format === 'video' ? 'Video call' : 'In person') + '</span></p>' +
    '<a class="link-btn" href="appointments.html">Manage sessions</a>';
}

function render_event(data) {
  var box = document.querySelector('#dash_event');
  if (!data) { box.innerHTML = '<p class="error">Could not load events.</p>'; return; }
  var upcoming = data.events.filter(function (e) { return !e.is_past; });
  var mine = upcoming.filter(function (e) { return e.going; })[0];
  var e = mine || upcoming[0];
  if (!e) { box.innerHTML = empty('events', 'No events coming up right now.', 'events.html', 'See past events'); return; }
  var start = e.starts_at.split('T');
  box.innerHTML = '<p class="eyebrow">' + (mine ? 'You are going' : 'Suggested for you') + '</p>' +
    '<p class="big-line">' + esc(e.title) + '</p>' +
    '<p>' + pw_icon('events', 16) + ' ' + esc(nice_day(start[0])) + ' at ' + nice_time(start[1]) + '</p>' +
    '<p class="muted small">' + esc(e.location) + '</p>' +
    '<a class="link-btn" href="events.html">' + (mine ? 'All events' : 'RSVP on the events page') + '</a>';
}

function render_support(list) {
  var box = document.querySelector('#dash_support');
  if (!list) { box.innerHTML = '<p class="error">Could not load support requests.</p>'; return; }
  if (list.length === 0) { box.innerHTML = empty('support', 'Need someone to talk to? A therapist will reach out.', 'support.html', 'Ask for support'); return; }
  var latest = list.slice().sort(function (a, b) { return new Date(b.created_at) - new Date(a.created_at); })[0];
  box.innerHTML = '<p class="big-line">' + esc(latest.subject) + '</p>' +
    '<p><span class="status status-' + (latest.status === 'resolved' ? 'confirmed' : 'requested') + '">' + SUPPORT_LABELS[latest.status] + '</span></p>' +
    (latest.resolution_note ? '<p class="resolution small">' + esc(latest.resolution_note) + '</p>' : '<p class="muted small">Sent ' + time_ago(latest.created_at) + '</p>') +
    '<a class="link-btn" href="support.html">View your requests</a>';
}

function render_journal(list) {
  var box = document.querySelector('#dash_journal');
  if (!list) { box.innerHTML = '<p class="error">Could not load your journal.</p>'; return; }
  if (list.length === 0) { box.innerHTML = empty('journal', 'Nothing written yet. Only you can read it.', 'journal.html', 'Write an entry'); return; }
  var last = list[0];
  box.innerHTML = '<p class="journal-last">' + pw_face(last.mood, 26) + '<span><strong>' + esc(last.title) + '</strong><br>' +
    '<span class="muted small">' + time_ago(last.created_at) + ' &middot; ' + list.length + (list.length === 1 ? ' entry' : ' entries') + '</span></span></p>' +
    '<a class="link-btn" href="journal.html">Write an entry</a>';
}

function render_shortcuts() {
  var tiles = [
    ['appointments.html', 'therapists', 'Therapists', 'Book, change and rate sessions'],
    ['wellness.html', 'wellness', 'Wellness', 'Daily check-ins and trends'],
    ['journal.html', 'journal', 'Journal', 'Private, only you can read it'],
    ['events.html', 'events', 'Events', 'Wellness events on campus'],
    ['forum.html', 'forum', 'Forum', 'Talk with other Panthers'],
    ['support.html', 'support', 'Support', 'Ask GSU Wellness for help']
  ];
  document.querySelector('#shortcuts').innerHTML = tiles.map(function (t) {
    return '<a class="shortcut" href="' + t[0] + '">' + pw_icon(t[1], 22) + '<span><strong>' + t[2] + '</strong><span class="muted small">' + t[3] + '</span></span></a>';
  }).join('');
}

/* ---------- greeting ---------- */

var hour = new Date().getHours();
document.querySelector('#dash_greeting').textContent = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
document.querySelector('#dash_date').textContent = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
document.querySelector('#dash_checkin').insertAdjacentHTML('afterbegin', pw_icon('plus', 18));
render_shortcuts();

Promise.all([get('/api/wellness'), get('/api/appointments'), get('/api/events'), get('/api/support'), get('/api/journal')])
  .then(function (r) {
    render_score(r[0]);
    render_streak(r[0]);
    render_appt(r[1]);
    render_event(r[2]);
    render_support(r[3]);
    render_journal(r[4]);
  });
