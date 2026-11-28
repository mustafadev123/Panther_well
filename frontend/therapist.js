/* ==========================================================
   therapist.js
   Runs the therapist dashboard. Talks to the /api/therapist
   routes in backend/servermysqlsimple.js, which only answer for
   therapist accounts.
     profile       GET / PUT    /api/therapist/profile
     weekly hours  GET / POST   /api/therapist/availability
                   DELETE       /api/therapist/availability/:id
     bookings      GET          /api/therapist/appointments
                   PUT          /api/therapist/appointments/:id  (accept, decline, cancel)
     notes         GET / PUT / DELETE /api/therapist/notes/:appointmentId
                   POST         /api/therapist/notes/:appointmentId/summary  (OpenAI)
     shared data   GET          /api/therapist/students/:studentId/wellness
     support       GET          /api/therapist/support
                   PUT          /api/therapist/support/:id/resolve
   ========================================================== */

var DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// Monday first, Sunday last, the way most people read a week
var DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
var FORMAT_LABELS = { 'video': 'Video call', 'in-person': 'In person' };
var STATUS_LABELS = { requested: 'Requested', confirmed: 'Confirmed', rejected: 'Declined', cancelled: 'Cancelled' };

// ---------- grab the page elements once ----------
var hours_form = document.querySelector('#hours_form');
var hours_list = document.querySelector('#hours_list');
var hours_error = document.querySelector('#hours_error');
var requests_list = document.querySelector('#requests_list');
var upcoming_list = document.querySelector('#upcoming_list');
var closed_list = document.querySelector('#closed_list');
var profile_form = document.querySelector('#profile_form');
var profile_error = document.querySelector('#profile_error');
var profile_missing = document.querySelector('#profile_missing');
var toast = document.querySelector('#toast');

var hours = [];
var bookings = [];

/* ---------- talking to the server ---------- */

// sends a request and gives back the json, throws with the server's message if it fails
function api(method, url, body) {
  var options = { method: method, headers: {} };
  if (body) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  return fetch(url, options).then(function (response) {
    if (response.status === 401) {
      window.location.href = 'login.html';
      throw new Error('You are not logged in.');
    }
    return response.json().then(function (data) {
      if (!response.ok) throw new Error(data.error || 'Something went wrong.');
      return data;
    });
  });
}

// student names and notes are typed by other people, so escape them
function esc(text) {
  return String(text == null ? '' : text).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

// "14:30" turns into "2:30 PM"
function nice_time(time) {
  var parts = time.split(':');
  var h = Number(parts[0]);
  return (h % 12 || 12) + ':' + parts[1] + (h < 12 ? ' AM' : ' PM');
}

// "2026-11-30" turns into "Mon, Nov 30"
function nice_date(iso) {
  return new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

/* ---------- weekly hours ---------- */

// fills the start time dropdown with every half hour from 7:00 AM to 8:00 PM
function fill_times() {
  var select = hours_form.elements['start_time'];
  for (var minutes = 7 * 60; minutes <= 20 * 60; minutes += 30) {
    var value = String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
    var option = document.createElement('option');
    option.value = value;
    option.textContent = nice_time(value);
    if (value === '10:00') option.selected = true;
    select.appendChild(option);
  }
}

// the list of hours, grouped by day, each with a remove button
function render_hours() {
  document.querySelector('#count_hours').textContent = hours.length;
  if (hours.length === 0) {
    hours_list.innerHTML = '<p class="muted">No hours yet. Students cannot book you until you add some.</p>';
    return;
  }
  hours_list.innerHTML = DAY_ORDER.map(function (day) {
    var times = hours.filter(function (h) { return h.day_of_week === day; });
    if (times.length === 0) return '';
    return '<div class="hours-day"><strong>' + DAY_NAMES[day] + '</strong><div class="slots">' +
      times.map(function (h) {
        return '<span class="hour-chip">' + nice_time(h.start_time) +
               '<button type="button" data-remove-hour="' + h.availability_id + '" aria-label="Remove ' +
               DAY_NAMES[day] + ' ' + nice_time(h.start_time) + '">&times;</button></span>';
      }).join('') + '</div></div>';
  }).join('');
}

function load_hours() {
  return api('GET', '/api/therapist/availability')
    .then(function (data) { hours = data; render_hours(); })
    .catch(function (err) { hours_error.textContent = err.message; });
}

// CREATE: add a weekly time
hours_form.addEventListener('submit', function (event) {
  event.preventDefault();
  hours_error.textContent = '';
  api('POST', '/api/therapist/availability', {
    day_of_week: hours_form.elements['day_of_week'].value,
    start_time: hours_form.elements['start_time'].value
  })
    .then(function () { show_toast('Time added'); return load_hours(); })
    .catch(function (err) { hours_error.textContent = err.message; });
});

// DELETE: remove a weekly time
hours_list.addEventListener('click', function (event) {
  var button = event.target.closest('[data-remove-hour]');
  if (!button) return;
  api('DELETE', '/api/therapist/availability/' + button.getAttribute('data-remove-hour'))
    .then(function () { show_toast('Time removed'); return load_hours(); })
    .catch(function (err) { show_toast(err.message); });
});

/* ---------- bookings ---------- */

// one booking as a row; buttons depend on where it is in its life
function booking_html(b, buttons) {
  return `
    <div class="pending-item">
      <div>
        <strong>${esc(b.student_name)}</strong>
        <span class="status status-${b.status}">${STATUS_LABELS[b.status]}</span><br>
        <span class="muted">${nice_date(b.appt_date)} at ${nice_time(b.start_time)} &middot; ${FORMAT_LABELS[b.format]}
          &middot; ${esc(b.student_email)}</span>
        ${b.student_note ? '<p class="appt-note">&ldquo;' + esc(b.student_note) + '&rdquo;</p>' : ''}
      </div>
      ${buttons ? '<div class="row-actions">' + buttons + '</div>' : ''}
    </div>`;
}

// notes for any confirmed session, and wellness data if the student shared it
function extra_buttons(b) {
  return '<button class="toggle-btn" type="button" data-notes="' + b.appointment_id + '">' + (b.has_notes ? 'Notes &#10003;' : 'Notes') + '</button>' +
    (b.wellness_shared ? '<button class="toggle-btn" type="button" data-wellness="' + b.student_id + '">Wellness data</button>' : '');
}

function render_bookings() {
  var requests = bookings.filter(function (b) { return b.status === 'requested' && !b.is_past; });
  var upcoming = bookings.filter(function (b) { return b.status === 'confirmed' && !b.is_past; });
  var closed = bookings.filter(function (b) { return requests.indexOf(b) === -1 && upcoming.indexOf(b) === -1; }).reverse();

  document.querySelector('#count_requests').textContent = requests.length;
  document.querySelector('#count_upcoming').textContent = upcoming.length;

  requests_list.innerHTML = requests.map(function (b) {
    return booking_html(b,
      '<button class="primary-btn" type="button" data-set="confirmed" data-id="' + b.appointment_id + '">Accept</button>' +
      '<button class="danger-btn" type="button" data-set="rejected" data-id="' + b.appointment_id + '">Decline</button>');
  }).join('') || '<p class="muted">No requests right now.</p>';

  upcoming_list.innerHTML = upcoming.map(function (b) {
    return booking_html(b, extra_buttons(b) +
      '<button class="danger-btn" type="button" data-set="cancelled" data-id="' + b.appointment_id + '">Cancel session</button>');
  }).join('') || '<p class="muted">Nothing confirmed yet.</p>';

  closed_list.innerHTML = closed.map(function (b) { return booking_html(b, b.status === 'confirmed' ? extra_buttons(b) : ''); }).join('') ||
    '<p class="muted">Nothing here yet.</p>';
}

function load_bookings() {
  return api('GET', '/api/therapist/appointments')
    .then(function (data) { bookings = data; render_bookings(); })
    .catch(function (err) { requests_list.innerHTML = '<p class="error">' + esc(err.message) + '</p>'; });
}

// UPDATE: accept, decline or cancel (one listener covers all three lists)
document.querySelector('.layout').addEventListener('click', function (event) {
  var notes_btn = event.target.closest('[data-notes]');
  if (notes_btn) { open_notes(Number(notes_btn.getAttribute('data-notes'))); return; }
  var wellness_btn = event.target.closest('[data-wellness]');
  if (wellness_btn) { open_wellness(Number(wellness_btn.getAttribute('data-wellness'))); return; }

  var button = event.target.closest('[data-set]');
  if (!button) return;
  var status = button.getAttribute('data-set');
  var b = bookings.filter(function (x) { return x.appointment_id === Number(button.getAttribute('data-id')); })[0];
  if (!b) return;
  if (status === 'rejected' && !confirm('Decline the request from ' + b.student_name + '?')) return;
  if (status === 'cancelled' && !confirm('Cancel your session with ' + b.student_name + ' on ' + nice_date(b.appt_date) + '?')) return;

  button.disabled = true;
  api('PUT', '/api/therapist/appointments/' + b.appointment_id, { status: status })
    .then(function () {
      show_toast({ confirmed: 'Session confirmed', rejected: 'Request declined', cancelled: 'Session cancelled' }[status]);
      return load_bookings();
    })
    .catch(function (err) { show_toast(err.message); return load_bookings(); });
});

/* ---------- session notes + AI summary ---------- */

var notes_dialog = document.querySelector('#notes_dialog');
var notes_form = document.querySelector('#notes_form');
var notes_error = document.querySelector('#notes_error');
var ai_button = document.querySelector('#ai_button');
var ai_hint = document.querySelector('#ai_hint');
var ai_summary = document.querySelector('#ai_summary');
var notes_for = null; // the booking the notes popup is open for
var notes_saved = false;

function show_summary(data) {
  ai_summary.textContent = data.ai_summary || ''; // textContent: the AI's answer is shown as plain text
  ai_summary.hidden = !data.ai_summary;
  if (!data.ai_enabled) {
    ai_button.disabled = true;
    ai_hint.textContent = 'AI summaries are off. The server owner adds OPENAI_API_KEY to the .env file to turn them on.';
  } else {
    ai_button.disabled = !notes_saved;
    if (!notes_saved) ai_hint.textContent = 'Save your notes first, then make a summary.';
    else if (data.stale) ai_hint.textContent = 'Your notes changed after this summary was made. Make a new one to update it.';
    else if (data.ai_summary) ai_hint.textContent = 'Made from your saved notes by OpenAI. Check it before relying on it.';
    else ai_hint.textContent = "Sends your saved notes (not the student's name) to OpenAI and shows a short summary.";
  }
  ai_button.textContent = data.ai_summary ? 'Make a new summary' : 'Make AI summary';
}

// READ the notes for one appointment
function open_notes(id) {
  notes_for = bookings.filter(function (b) { return b.appointment_id === id; })[0];
  if (!notes_for) return;
  notes_form.reset();
  notes_error.textContent = '';
  ai_summary.textContent = '';
  ai_hint.textContent = '';
  document.querySelector('#notes_title').textContent =
    'Notes: ' + notes_for.student_name + ', ' + nice_date(notes_for.appt_date) + ' at ' + nice_time(notes_for.start_time);
  notes_dialog.showModal();
  reload_notes(true).catch(function (err) { notes_error.textContent = err.message; });
}

// loads the saved notes and summary (fill_text puts the notes into the box too)
function reload_notes(fill_text) {
  return api('GET', '/api/therapist/notes/' + notes_for.appointment_id).then(function (data) {
    if (fill_text) notes_form.elements['notes'].value = data.notes;
    notes_saved = Boolean(data.notes);
    document.querySelector('#notes_delete').hidden = !data.notes;
    show_summary(data);
  });
}

// CREATE or UPDATE the notes
notes_form.addEventListener('submit', function (event) {
  event.preventDefault();
  notes_error.textContent = '';
  api('PUT', '/api/therapist/notes/' + notes_for.appointment_id, { notes: notes_form.elements['notes'].value })
    .then(function () { show_toast('Notes saved'); load_bookings(); return reload_notes(false); })
    .catch(function (err) { notes_error.textContent = err.message; });
});

// DELETE the notes (and their summary)
document.querySelector('#notes_delete').addEventListener('click', function () {
  if (!confirm('Delete these notes and their summary?')) return;
  api('DELETE', '/api/therapist/notes/' + notes_for.appointment_id)
    .then(function () { notes_form.reset(); show_toast('Notes deleted'); load_bookings(); return reload_notes(true); })
    .catch(function (err) { notes_error.textContent = err.message; });
});

// ask the server to get a summary from OpenAI (the key stays on the server)
ai_button.addEventListener('click', function () {
  notes_error.textContent = '';
  ai_button.disabled = true;
  ai_hint.textContent = 'Asking OpenAI for a summary...';
  api('POST', '/api/therapist/notes/' + notes_for.appointment_id + '/summary')
    .then(function () { show_toast('Summary ready'); return reload_notes(false); })
    .catch(function (err) { notes_error.textContent = err.message; return reload_notes(false); });
});

document.querySelector('#notes_close').addEventListener('click', function () { notes_dialog.close(); });

/* ---------- wellness data a student shared ---------- */

var wellness_dialog = document.querySelector('#wellness_dialog');

// same score as the student's own wellness page (sleep 40, exercise 20, meditation 15, low stress 25)
function wellness_score(log) {
  var sleep = log.sleep_hours < 7 ? (log.sleep_hours / 7) * 40
            : log.sleep_hours <= 9 ? 40 : Math.max(0, 40 - (log.sleep_hours - 9) * 10);
  return Math.round(sleep + Math.min(log.exercise_minutes / 30, 1) * 20 +
                    Math.min(log.meditation_minutes / 10, 1) * 15 + ((10 - log.stress_level) / 9) * 25);
}

function open_wellness(student_id) {
  var body = document.querySelector('#wellness_body');
  document.querySelector('#wellness_title').textContent = 'Shared wellness data';
  body.innerHTML = '<p class="muted">Loading...</p>';
  wellness_dialog.showModal();
  api('GET', '/api/therapist/students/' + student_id + '/wellness')
    .then(function (data) {
      document.querySelector('#wellness_title').textContent = 'Wellness data from ' + data.name;
      if (data.logs.length === 0) { body.innerHTML = '<p class="muted">No logs yet.</p>'; return; }
      var avg = function (pick) { return data.logs.reduce(function (s, l) { return s + pick(l); }, 0) / data.logs.length; };
      body.innerHTML = '<p class="muted small">Last ' + data.logs.length + ' logs. Average score ' + Math.round(avg(wellness_score)) +
        ' / 100, sleep ' + avg(function (l) { return l.sleep_hours; }).toFixed(1) + ' h, stress ' +
        avg(function (l) { return l.stress_level; }).toFixed(1) + ' / 10.</p>' +
        '<div class="table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>Score</th><th>Sleep</th><th>Exercise</th>' +
        '<th>Meditation</th><th>Stress</th><th>Notes</th></tr></thead><tbody>' +
        data.logs.map(function (l) {
          return '<tr><td>' + nice_date(l.log_date) + '</td><td><strong>' + wellness_score(l) + '</strong></td><td>' + l.sleep_hours +
            ' h</td><td>' + l.exercise_minutes + ' min</td><td>' + l.meditation_minutes + ' min</td><td>' + l.stress_level +
            '/10</td><td class="wrap-cell">' + esc(l.notes || '') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    })
    .catch(function (err) { body.innerHTML = '<p class="error">' + esc(err.message) + '</p>'; });
}

document.querySelector('#wellness_close').addEventListener('click', function () { wellness_dialog.close(); });

/* ---------- support requests assigned to me ---------- */

var support_list = document.querySelector('#support_list');
var support_requests = [];
var URGENCY_LABELS = { low: 'Low', medium: 'Medium', high: 'High', urgent: 'Urgent' };

function render_support() {
  var open = support_requests.filter(function (s) { return s.status === 'assigned'; });
  document.querySelector('#count_support').textContent = open.length;
  support_list.innerHTML = support_requests.map(function (s) {
    var done = s.status === 'resolved';
    return '<div class="pending-item support-item"><div>' +
      '<strong>' + esc(s.subject) + '</strong> <span class="urgency urgency-' + s.urgency + '">' + URGENCY_LABELS[s.urgency] + '</span>' +
      (done ? ' <span class="status status-closed">Resolved</span>' : '') +
      '<br><span class="muted small">' + esc(s.student_name.trim()) + ' &middot; ' + esc(s.student_email) +
      (s.preferred_contact ? ' &middot; prefers: ' + esc(s.preferred_contact) : '') + '</span>' +
      '<p class="entry-body">' + esc(s.message) + '</p>' +
      (done ? '<p class="resolution"><strong>Your note:</strong> ' + esc(s.resolution_note) + '</p>'
            : '<form class="resolve-form" data-resolve="' + s.request_id + '"><label class="field"><span>How did you follow up?</span>' +
              '<textarea name="resolution_note" rows="2" maxlength="2000" required></textarea></label>' +
              '<button class="primary-btn" type="submit">Mark resolved</button></form>') +
      '</div></div>';
  }).join('') || '<p class="muted">Nothing assigned to you right now.</p>';
}

function load_support() {
  return api('GET', '/api/therapist/support')
    .then(function (data) { support_requests = data; render_support(); })
    .catch(function (err) { support_list.innerHTML = '<p class="error">' + esc(err.message) + '</p>'; });
}

// UPDATE: resolve a request with a short note
support_list.addEventListener('submit', function (event) {
  event.preventDefault();
  var form = event.target;
  api('PUT', '/api/therapist/support/' + form.getAttribute('data-resolve') + '/resolve',
      { resolution_note: form.elements['resolution_note'].value })
    .then(function () { show_toast('Marked as resolved'); return load_support(); })
    .catch(function (err) { show_toast(err.message); });
});

/* ---------- public profile ---------- */

// fills the form with what is saved (or leaves it blank the first time)
function fill_profile(profile, options) {
  document.querySelector('#specialty_options').innerHTML = options.map(function (s) {
    return '<label><input type="checkbox" name="specialties" value="' + s + '"><span>' + s + '</span></label>';
  }).join('');

  profile_missing.hidden = Boolean(profile);
  var p = profile || { credentials: '', title: '', years_experience: '', bio: '', specialties: [],
                       languages: 'English', formats: ['video'], accepting_new: true };
  var el = profile_form.elements;
  el['credentials'].value = p.credentials;
  el['title'].value = p.title;
  el['years_experience'].value = p.years_experience;
  el['bio'].value = p.bio || '';
  el['languages'].value = p.languages;
  el['accepting_new'].checked = p.accepting_new;
  profile_form.querySelectorAll('[name=specialties]').forEach(function (box) {
    box.checked = p.specialties.indexOf(box.value) !== -1;
  });
  profile_form.querySelectorAll('[name=formats]').forEach(function (box) {
    box.checked = p.formats.indexOf(box.value) !== -1;
  });
}

function checked_values(name) {
  return Array.prototype.map.call(profile_form.querySelectorAll('[name=' + name + ']:checked'), function (box) {
    return box.value;
  });
}

// CREATE the first time, UPDATE after that (the server handles both with one route)
profile_form.addEventListener('submit', function (event) {
  event.preventDefault();
  profile_error.textContent = '';
  var el = profile_form.elements;
  api('PUT', '/api/therapist/profile', {
    credentials: el['credentials'].value,
    title: el['title'].value,
    years_experience: el['years_experience'].value,
    bio: el['bio'].value,
    specialties: checked_values('specialties'),
    languages: el['languages'].value,
    formats: checked_values('formats'),
    accepting_new: el['accepting_new'].checked
  })
    .then(function () {
      profile_missing.hidden = true;
      show_toast('Profile saved');
    })
    .catch(function (err) { profile_error.textContent = err.message; });
});

function load_profile() {
  return api('GET', '/api/therapist/profile')
    .then(function (data) { fill_profile(data.profile, data.specialtyOptions); })
    .catch(function (err) { profile_error.textContent = err.message; });
}

/* ---------- small toast message ---------- */

var toast_timer = null;

function show_toast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toast_timer);
  toast_timer = setTimeout(function () {
    toast.classList.remove('show');
  }, 3000);
}

// first draw when the page opens
fill_times();
load_hours();
load_bookings();
load_profile();
load_support();
