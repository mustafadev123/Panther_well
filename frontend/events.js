/* ==========================================================
   events.js
   Runs the events page. Anyone can see events; the buttons
   shown depend on who is looking:
     visitor -> "Log in to RSVP"
     logged in -> RSVP / cancel RSVP   (POST / DELETE /api/events/:id/rsvp)
     admin -> also Add, Edit, Delete    (POST / PUT / DELETE /api/events)
   The server checks all of this again, the buttons are just a convenience.
   ========================================================== */

var events = [];
var can_manage = false;
var logged_in = false;
var editing_id = null;

var list_box = document.querySelector('#events');
var event_count = document.querySelector('#event_count');
var event_filters = document.querySelector('#event_filters');
var event_form = document.querySelector('#event_form');
var event_error = document.querySelector('#event_error');
var event_save = document.querySelector('#event_save');
var new_event = document.querySelector('#new_event');
var toast = document.querySelector('#toast');

/* ---------- talking to the server ---------- */

// sends a request and gives back the json, throws with the server's message if it fails
function api(method, url, body) {
  var options = { method: method, headers: {} };
  if (body) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  return fetch(url, options).then(function (response) {
    return response.json().then(function (data) {
      if (!response.ok) throw new Error(data.error || 'Something went wrong.');
      return data;
    });
  });
}

function esc(text) {
  return String(text == null ? '' : text).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

/* ---------- dates ---------- */

// "2026-12-01T14:30" is a local time from the database, read it as one
function to_date(value) {
  var p = value.split(/[-T:]/).map(Number);
  return new Date(p[0], p[1] - 1, p[2], p[3], p[4]);
}

function nice_time(d) {
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

// "Monday, December 1 · 2:30 PM to 4:00 PM"
function when_text(e) {
  var start = to_date(e.starts_at);
  var text = start.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) + ' · ' + nice_time(start);
  if (e.ends_at) {
    var end = to_date(e.ends_at);
    text += ' to ' + (end.toDateString() === start.toDateString() ? nice_time(end)
      : end.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ' ' + nice_time(end));
  }
  return text;
}

/* ---------- drawing ---------- */

function event_card(e) {
  var start = to_date(e.starts_at);
  var going = e.going_count === 1 ? '1 person going' : e.going_count + ' people going';

  var rsvp = '';
  if (e.is_past) rsvp = '<span class="muted">This event has ended</span>';
  else if (!logged_in) rsvp = '<a class="toggle-btn" href="/login.html">Log in to RSVP</a>';
  else if (e.going) rsvp = '<button class="primary-btn" type="button" data-unrsvp="' + e.event_id + '">Going &#10003;</button>' +
                           '<span class="muted small">Click to cancel</span>';
  else rsvp = '<button class="toggle-btn" type="button" data-rsvp="' + e.event_id + '">I am going</button>';

  // rel="noopener" stops the new tab from controlling this one
  var pin = e.pin_url ? '<a class="link-out" href="' + esc(e.pin_url) + '" target="_blank" rel="noopener noreferrer">View on PIN</a>' : '';
  var admin = can_manage
    ? '<button class="toggle-btn" type="button" data-edit="' + e.event_id + '">Edit</button>' +
      '<button class="danger-btn" type="button" data-delete="' + e.event_id + '">Delete</button>'
    : '';

  return `
    <article class="event-card${e.is_past ? ' is-past' : ''}">
      <div class="date-block" aria-hidden="true">
        <span class="date-month">${start.toLocaleDateString('en-US', { month: 'short' })}</span>
        <span class="date-day">${start.getDate()}</span>
        <span class="date-weekday">${start.toLocaleDateString('en-US', { weekday: 'short' })}</span>
      </div>
      <div class="event-main">
        <span class="tag">${esc(e.category)}</span>
        <h3>${esc(e.title)}</h3>
        <p class="details">${when_text(e)}</p>
        <p class="details">${esc(e.location)}</p>
        ${e.description ? '<p>' + esc(e.description) + '</p>' : ''}
        <p class="muted small">${going}</p>
        <div class="row-actions event-actions">${rsvp}${pin}${admin}</div>
      </div>
    </article>`;
}

function render() {
  var f = event_filters.elements;
  var search = f['search'].value.trim().toLowerCase();
  var list = events.filter(function (e) {
    if (!f['past'].checked && e.is_past) return false;
    if (f['category'].value !== 'all' && e.category !== f['category'].value) return false;
    if (search && (e.title + ' ' + e.location + ' ' + (e.description || '')).toLowerCase().indexOf(search) === -1) return false;
    return true;
  });
  list_box.innerHTML = list.map(event_card).join('') ||
    '<p class="empty">No events match. Try another category, or show past events.</p>';
  var upcoming = events.filter(function (e) { return !e.is_past; }).length;
  event_count.textContent = upcoming + (upcoming === 1 ? ' upcoming event' : ' upcoming events');
}

// READ
function load_events() {
  return api('GET', '/api/events')
    .then(function (data) {
      events = data.events;
      can_manage = data.canManage;
      logged_in = data.loggedIn;
      document.querySelector('#admin_tools').hidden = !can_manage;
      document.querySelector('#guest_hint').hidden = logged_in;
      render();
    })
    .catch(function (err) { event_count.textContent = err.message; });
}

/* ---------- admin form ---------- */

function open_form(e) {
  editing_id = e ? e.event_id : null;
  event_form.reset();
  event_error.textContent = '';
  document.querySelector('#event_form_title').textContent = e ? 'Edit event' : 'New event';
  event_save.textContent = e ? 'Update event' : 'Save event';
  if (e) {
    var el = event_form.elements;
    el['title'].value = e.title;
    el['category'].value = e.category;
    el['location'].value = e.location;
    el['starts_at'].value = e.starts_at;
    el['ends_at'].value = e.ends_at || '';
    el['pin_url'].value = e.pin_url || '';
    el['description'].value = e.description || '';
  }
  event_form.hidden = false;
  new_event.hidden = true;
  event_form.elements['title'].focus();
  event_form.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function close_form() {
  event_form.hidden = true;
  new_event.hidden = false;
  editing_id = null;
}

new_event.addEventListener('click', function () { open_form(null); });
document.querySelector('#event_cancel').addEventListener('click', close_form);

// CREATE or UPDATE
event_form.addEventListener('submit', function (event) {
  event.preventDefault();
  var el = event_form.elements;
  var body = {
    title: el['title'].value, category: el['category'].value, location: el['location'].value,
    starts_at: el['starts_at'].value, ends_at: el['ends_at'].value,
    pin_url: el['pin_url'].value, description: el['description'].value
  };
  var was_editing = editing_id !== null;
  event_save.disabled = true;
  (was_editing ? api('PUT', '/api/events/' + editing_id, body) : api('POST', '/api/events', body))
    .then(function () {
      close_form();
      show_toast(was_editing ? 'Event updated' : 'Event added');
      return load_events();
    })
    .catch(function (err) { event_error.textContent = err.message; })
    .then(function () { event_save.disabled = false; });
});

/* ---------- buttons on the cards ---------- */

list_box.addEventListener('click', function (event) {
  var b = event.target.closest('button');
  if (!b) return;
  var id = Number(b.getAttribute('data-rsvp') || b.getAttribute('data-unrsvp') || b.getAttribute('data-edit') || b.getAttribute('data-delete'));
  var e = events.filter(function (x) { return x.event_id === id; })[0];
  if (!e) return;

  if (b.hasAttribute('data-edit')) { open_form(e); return; }

  var request;
  if (b.hasAttribute('data-rsvp')) request = api('POST', '/api/events/' + id + '/rsvp').then(function () { show_toast('See you there!'); });
  else if (b.hasAttribute('data-unrsvp')) request = api('DELETE', '/api/events/' + id + '/rsvp').then(function () { show_toast('RSVP cancelled'); });
  else if (b.hasAttribute('data-delete')) {
    if (!confirm('Delete "' + e.title + '"? Everyone\'s RSVPs for it will be removed too.')) return;
    request = api('DELETE', '/api/events/' + id).then(function () { show_toast('Event deleted'); });
  }
  b.disabled = true;
  request.then(load_events).catch(function (err) { show_toast(err.message); b.disabled = false; });
});

event_filters.addEventListener('input', render);
event_filters.addEventListener('submit', function (event) { event.preventDefault(); });

/* ---------- small toast message ---------- */

var toast_timer = null;

function show_toast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toast_timer);
  toast_timer = setTimeout(function () { toast.classList.remove('show'); }, 3000);
}

load_events();
