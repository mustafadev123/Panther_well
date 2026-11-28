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
  var ics = e.is_past ? '' : '<button class="toggle-btn btn-icon" type="button" data-ics="' + e.event_id + '">' + pw_icon('download', 16) + 'Add to calendar</button>';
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
        <div class="row-actions event-actions">${rsvp}${ics}${pin}${admin}</div>
      </div>
    </article>`;
}

function render() {
  var f = event_filters.elements;
  var search = f['search'].value.trim().toLowerCase();
  var list = events.filter(function (e) {
    if (selected_day) return e.starts_at.slice(0, 10) === selected_day; // a picked day shows everything on it, past or not
    if (!f['past'].checked && e.is_past) return false;
    if (f['category'].value !== 'all' && e.category !== f['category'].value) return false;
    if (search && (e.title + ' ' + e.location + ' ' + (e.description || '')).toLowerCase().indexOf(search) === -1) return false;
    return true;
  });
  list_box.innerHTML = list.map(event_card).join('') ||
    '<p class="empty">No events match. Try another category, or show past events.</p>';
  var upcoming = events.filter(function (e) { return !e.is_past; }).length;
  event_count.textContent = upcoming + (upcoming === 1 ? ' upcoming event' : ' upcoming events');
  var note = document.querySelector('#day_note');
  note.hidden = !selected_day;
  if (selected_day) note.innerHTML = 'Showing ' + list.length + (list.length === 1 ? ' event' : ' events') + ' on <strong>' +
    to_date(selected_day + 'T00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) +
    '</strong> <button class="link-btn" type="button" id="clear_day">Show all days</button>';
  render_calendar();
}

/* ---------- month calendar ---------- */

var cal_month = new Date(); cal_month.setDate(1);
var selected_day = null;

function day_key(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function render_calendar() {
  document.querySelector('#cal_title').textContent = cal_month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  var days_with = {};
  events.forEach(function (e) {
    var k = e.starts_at.slice(0, 10);
    days_with[k] = days_with[k] || { count: 0, going: false };
    days_with[k].count++;
    if (e.going) days_with[k].going = true;
  });
  var today = day_key(new Date());
  // weeks start on Monday; blank cells before the 1st
  var first = new Date(cal_month.getFullYear(), cal_month.getMonth(), 1);
  var blanks = (first.getDay() + 6) % 7;
  var days_in = new Date(cal_month.getFullYear(), cal_month.getMonth() + 1, 0).getDate();
  var html = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(function (d) { return '<span class="cal-dow" aria-hidden="true">' + d + '</span>'; }).join('');
  for (var b = 0; b < blanks; b++) html += '<span></span>';
  for (var d = 1; d <= days_in; d++) {
    var date = new Date(cal_month.getFullYear(), cal_month.getMonth(), d);
    var k = day_key(date);
    var info = days_with[k];
    var label = date.toLocaleDateString('en-US', { month: 'long', day: 'numeric' }) +
      (info ? ', ' + info.count + (info.count === 1 ? ' event' : ' events') + (info.going ? ', you are going' : '') : ', no events');
    html += '<button type="button" class="cal-day' + (k === today ? ' today' : '') + (k === selected_day ? ' selected' : '') +
      (info ? ' has' : '') + '" data-day="' + k + '" aria-label="' + label + '" aria-pressed="' + (k === selected_day) + '"' +
      (info ? '' : ' disabled') + '>' + d + (info ? '<span class="cal-dot' + (info.going ? ' going' : '') + '"></span>' : '') + '</button>';
  }
  document.querySelector('#calendar').innerHTML = html;
}

document.querySelector('#calendar').addEventListener('click', function (event) {
  var b = event.target.closest('[data-day]');
  if (!b) return;
  var k = b.getAttribute('data-day');
  selected_day = selected_day === k ? null : k;
  render();
});
document.querySelector('#cal_prev').addEventListener('click', function () { cal_month.setMonth(cal_month.getMonth() - 1); render_calendar(); });
document.querySelector('#cal_next').addEventListener('click', function () { cal_month.setMonth(cal_month.getMonth() + 1); render_calendar(); });
document.querySelector('#day_note').addEventListener('click', function (event) {
  if (event.target.id === 'clear_day') { selected_day = null; render(); }
});

/* ---------- add to calendar (.ics file) ---------- */

// "2026-12-01T14:30" turns into "20261201T143000" (a local time, which calendar apps accept)
function ics_time(value) {
  return value.replace(/[-:]/g, '') + '00';
}

// .ics text needs backslashes, commas, semicolons and line breaks escaped
function ics_text(value) {
  return String(value || '').replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\r?\n/g, '\\n');
}

// events without an end time get one hour
function event_end(e) {
  if (e.ends_at) return e.ends_at;
  var d = to_date(e.starts_at);
  d.setHours(d.getHours() + 1);
  return day_key(d) + 'T' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

function download_ics(e) {
  var lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PantherWell//Events//EN', 'BEGIN:VEVENT',
    'UID:pantherwell-event-' + e.event_id + '@pantherwell',
    'DTSTAMP:' + new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z',
    'DTSTART:' + ics_time(e.starts_at), 'DTEND:' + ics_time(event_end(e)),
    'SUMMARY:' + ics_text(e.title), 'LOCATION:' + ics_text(e.location),
    'DESCRIPTION:' + ics_text((e.description || '') + (e.pin_url ? '\n' + e.pin_url : '')),
    'END:VEVENT', 'END:VCALENDAR'];
  var link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar' }));
  link.download = e.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '.ics';
  document.body.appendChild(link);
  link.click();
  setTimeout(function () { URL.revokeObjectURL(link.href); link.remove(); }, 1000);
  show_toast('Calendar file downloaded');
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
  var id = Number(b.getAttribute('data-rsvp') || b.getAttribute('data-unrsvp') || b.getAttribute('data-edit') || b.getAttribute('data-delete') || b.getAttribute('data-ics'));
  var e = events.filter(function (x) { return x.event_id === id; })[0];
  if (!e) return;

  if (b.hasAttribute('data-edit')) { open_form(e); return; }
  if (b.hasAttribute('data-ics')) { download_ics(e); return; }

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
