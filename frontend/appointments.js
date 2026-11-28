/* ==========================================================
   appointments.js
   Runs the "Find a therapist" page: filtering, sorting, the
   booking popup, and the student's list of appointments.
   Everything comes from the database through these routes in
   backend/servermysqlsimple.js:
     GET    /api/therapists               therapist cards
     GET    /api/therapists/:id/slots     open times for the popup
     GET    /api/appointments             Read the student's bookings
     POST   /api/appointments             Create a booking request
     PUT    /api/appointments/:id         Update (new time, type or note)
     PUT    /api/appointments/:id/cancel  cancel it
     DELETE /api/appointments/:id         Delete a closed one from the list
   ========================================================== */

// filled in from the server
var therapists = [];
var appointments = [];

// ---------- little lookup tables ----------
var DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
var FORMAT_LABELS = { 'video': 'Video call', 'in-person': 'In person' };
var STATUS_LABELS = { requested: 'Waiting for therapist', confirmed: 'Confirmed', rejected: 'Declined', cancelled: 'Cancelled' };

// ---------- grab the page elements once ----------
var form = document.querySelector('#filters');
var results = document.querySelector('#results');
var result_count = document.querySelector('#result_count');
var empty_state = document.querySelector('#empty_state');
var reset_btn = document.querySelector('#reset_filters');
var my_appointments = document.querySelector('#my_appointments');
var dialog = document.querySelector('#booking_dialog');
var booking_form = document.querySelector('#booking_form');
var dialog_title = document.querySelector('#dialog_title');
var dialog_slots = document.querySelector('#dialog_slots');
var dialog_formats = document.querySelector('#dialog_formats');
var dialog_error = document.querySelector('#dialog_error');
var dialog_submit = document.querySelector('#dialog_submit');
var toast = document.querySelector('#toast');

// which therapist the popup is open for, and which appointment if we are changing one
var current_therapist = null;
var editing = null;

/* ---------- talking to the server ---------- */

// sends a request and gives back the json, throws with the server's message if it fails
function api(method, url, body) {
  var options = { method: method, headers: {} };
  if (body) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  return fetch(url, options).then(function (response) {
    // 401 means the session ended, so go log in again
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

// names and notes come from other people, so escape them before putting them in html
function esc(text) {
  return String(text == null ? '' : text).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

/* ---------- date and time helpers ---------- */

// "14:30" turns into "2:30 PM"
function nice_time(time) {
  var parts = time.split(':');
  var hours = Number(parts[0]);
  return (hours % 12 || 12) + ':' + parts[1] + (hours < 12 ? ' AM' : ' PM');
}

// "2026-11-30" turns into "Monday, November 30"
// the T12:00 keeps the date from sliding a day in other time zones
function nice_date(iso) {
  return new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
}

/* ---------- filling the dropdowns ---------- */

// build the topic and language dropdowns from the data so they never go out of date
function fill_select(select_name, field) {
  var select = form.elements[select_name];
  var keep = select.options[0]; // the "Any ..." option
  select.innerHTML = '';
  select.appendChild(keep);

  var seen = [];
  therapists.forEach(function (t) {
    t[field].forEach(function (value) {
      if (seen.indexOf(value) === -1) seen.push(value);
    });
  });
  seen.sort().forEach(function (value) {
    var option = document.createElement('option');
    option.value = value;
    option.textContent = value;
    select.appendChild(option);
  });
}

/* ---------- filtering and sorting ---------- */

// read whatever the student has picked in the filter form
function get_filters() {
  return {
    search: form.elements['search'].value.trim().toLowerCase(),
    specialty: form.elements['specialty'].value,
    language: form.elements['language'].value,
    format: form.elements['format'].value,
    day: form.elements['day'].value,
    rating: Number(form.elements['rating'].value),
    accepting: form.elements['accepting'].checked,
    sort: form.elements['sort'].value
  };
}

// true if this therapist passes every filter
function matches(t, f) {
  if (f.search) {
    var text = (t.name + ' ' + t.title + ' ' + t.specialties.join(' ')).toLowerCase();
    if (text.indexOf(f.search) === -1) return false;
  }
  if (f.specialty !== 'all' && t.specialties.indexOf(f.specialty) === -1) return false;
  if (f.language !== 'all' && t.languages.indexOf(f.language) === -1) return false;
  if (f.format !== 'all' && t.formats.indexOf(f.format) === -1) return false;
  if (f.day !== 'all' && !t.availability[f.day]) return false;
  if (t.rating < f.rating) return false;
  if (f.accepting && !t.accepting) return false;
  return true;
}

// order the list the way the student asked
function sort_list(list, sort) {
  list.sort(function (a, b) {
    if (sort === 'experience') return b.years - a.years;
    if (sort === 'name') return a.name.localeCompare(b.name);
    return b.rating - a.rating || b.reviews - a.reviews;
  });
  return list;
}

/* ---------- drawing the therapist cards ---------- */

// "Amara Okafor" turns into "AO"
function initials(name) {
  var parts = name.split(' ');
  return parts[0].charAt(0) + parts[parts.length - 1].charAt(0);
}

// the same name always gets the same avatar colour (one of six)
function avatar_class(name) {
  var sum = 0;
  for (var i = 0; i < name.length; i++) sum += name.charCodeAt(i);
  return 'av-' + (sum % 6);
}

// five stars, gold filled up to the rating (4.5 fills four and a half); the number is written next to them too
function stars_html(rating) {
  return '<span class="stars" role="img" aria-label="' + rating.toFixed(1) + ' out of 5 stars">' +
    '<span class="stars-base" aria-hidden="true">★★★★★</span>' +
    '<span class="stars-fill" aria-hidden="true" style="width:' + (rating / 5 * 100) + '%">★★★★★</span></span>';
}

// "Tue, Dec 1 at 2:00 PM"
function next_text(slot) {
  return new Date(slot.date + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) +
    ' at ' + nice_time(slot.time);
}

// builds the html for one card
function card_html(t) {
  var tags = t.specialties.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
  var days = Object.keys(t.availability).map(function (d) { return DAY_NAMES[d]; }).join(', ') || 'No hours set yet';
  var formats = t.formats.map(function (f) { return FORMAT_LABELS[f]; }).join(' or ');
  var rating = t.reviews
    ? stars_html(t.rating) + ' <span class="rating">' + t.rating.toFixed(1) + '</span> <span class="muted">from ' + t.reviews +
      (t.reviews === 1 ? ' review' : ' reviews') + '</span>'
    : '<span class="muted">No reviews yet</span>';
  var next = !t.accepting ? ''
    : t.next_available ? '<span class="chip chip-next">' + pw_icon('clock', 14) + 'Next available: ' + next_text(t.next_available) + '</span>'
    : '<span class="chip">Fully booked for the next two weeks</span>';

  // therapists with a full caseload get a note instead of a booking button
  var action = t.accepting
    ? '<button class="primary-btn" type="button" data-book="' + t.id + '">Book a session</button>'
    : '<span class="muted">Not taking new students right now</span>';

  return `
    <article class="therapist">
      <div class="avatar ${avatar_class(t.name)}" aria-hidden="true">${esc(initials(t.name))}</div>
      <div>
        <h3>${esc(t.name)} <span class="creds">${esc(t.credentials)}</span></h3>
        <p class="details">${esc(t.title)}, ${t.years} years of experience</p>
        <p class="rating-line">${rating}</p>
        ${next}
        <ul class="tags">${tags}</ul>
        ${t.bio ? '<p>' + esc(t.bio) + '</p>' : ''}
        <p class="details">Speaks ${esc(t.languages.join(', '))}</p>
        <p class="details">Offers ${formats}</p>
        <p class="details">Open on ${days}</p>
        <div class="action">${action}</div>
      </div>
    </article>`;
}

// applies the filters and redraws the list
function render_results() {
  var f = get_filters();
  var list = sort_list(therapists.filter(function (t) { return matches(t, f); }), f.sort);

  results.innerHTML = list.map(card_html).join('');
  result_count.textContent = 'Showing ' + list.length + ' of ' + therapists.length + ' therapists';
  empty_state.hidden = list.length !== 0;
}

// asks the server for every therapist, then draws the cards
function load_therapists() {
  return api('GET', '/api/therapists')
    .then(function (data) {
      therapists = data;
      fill_select('specialty', 'specialties');
      fill_select('language', 'languages');
      render_results();
    })
    .catch(function (err) {
      result_count.textContent = err.message;
    });
}

/* ---------- the student's appointments ---------- */

// true while the appointment still holds a time in the future
function is_open(a) {
  return (a.status === 'requested' || a.status === 'confirmed') && !a.is_past;
}

// draws the "Your appointments" box, open ones first
function render_appointments() {
  if (appointments.length === 0) {
    my_appointments.innerHTML = '<p class="muted">Nothing booked yet. Pick a therapist to get started.</p>';
    return;
  }
  var list = appointments.filter(is_open).concat(appointments.filter(function (a) { return !is_open(a); }));

  my_appointments.innerHTML = list.map(function (a) {
    // a requested or confirmed session whose day has gone by is just "Past"
    var label = a.is_past && (a.status === 'requested' || a.status === 'confirmed') ? 'Past' : STATUS_LABELS[a.status];
    // a session that really happened can be rated
    var can_rate = a.is_past && a.status === 'confirmed';
    var rate = can_rate
      ? '<button class="toggle-btn" type="button" data-rate="' + a.appointment_id + '">' + (a.my_stars ? 'Edit rating' : 'Rate') + '</button>'
      : '';
    var buttons = is_open(a)
      ? '<button class="toggle-btn" type="button" data-change="' + a.appointment_id + '">Change</button>' +
        '<button class="danger-btn" type="button" data-cancel="' + a.appointment_id + '">Cancel</button>'
      : rate + '<button class="toggle-btn" type="button" data-remove="' + a.appointment_id + '">Remove</button>';
    return `
      <div class="appt">
        <div>
          <strong>${esc(a.therapist_name)}</strong>
          <span class="status status-${is_open(a) ? a.status : 'closed'}">${label}</span><br>
          <span class="muted">${nice_date(a.appt_date)} at ${nice_time(a.start_time)}<br>${FORMAT_LABELS[a.format]}</span>
          ${a.student_note ? '<p class="appt-note">' + esc(a.student_note) + '</p>' : ''}
          ${can_rate && a.my_stars ? '<p class="appt-note">You rated ' + stars_text(a.my_stars) + '</p>' : ''}
        </div>
        <div class="appt-actions">${buttons}</div>
      </div>`;
  }).join('');
}

// READ: ask the server for this student's appointments
function load_appointments() {
  return api('GET', '/api/appointments')
    .then(function (data) {
      appointments = data;
      render_appointments();
    })
    .catch(function (err) {
      my_appointments.innerHTML = '<p class="error">' + esc(err.message) + '</p>';
    });
}

function find_appointment(id) {
  return appointments.filter(function (a) { return a.appointment_id === id; })[0];
}

// 4 turns into "★★★★☆"
function stars_text(n) {
  return '★'.repeat(n) + '☆'.repeat(5 - n);
}

/* ---------- the rating popup ---------- */

var rating_dialog = document.querySelector('#rating_dialog');
var rating_form = document.querySelector('#rating_form');
var rating_error = document.querySelector('#rating_error');
var rating_for = null; // the appointment the popup is open for

function open_rating(a) {
  rating_for = a;
  rating_form.reset();
  rating_error.textContent = '';
  document.querySelector('#rating_title').textContent = 'Rate your sessions with ' + a.therapist_name;
  if (a.my_stars) rating_form.querySelector('[name=stars][value="' + a.my_stars + '"]').checked = true;
  rating_form.elements['comment'].value = a.my_comment || '';
  document.querySelector('#rating_delete').hidden = !a.my_stars;
  rating_dialog.showModal();
}

// CREATE or UPDATE the rating (one per therapist)
rating_form.addEventListener('submit', function (event) {
  event.preventDefault();
  var stars = rating_form.querySelector('[name=stars]:checked');
  if (!stars) { rating_error.textContent = 'Please pick how many stars.'; return; }
  api('PUT', '/api/ratings/' + rating_for.therapist_id, { stars: stars.value, comment: rating_form.elements['comment'].value })
    .then(function () { rating_dialog.close(); show_toast('Thanks for your rating'); return Promise.all([load_appointments(), load_therapists()]); })
    .catch(function (err) { rating_error.textContent = err.message; });
});

// DELETE the rating
document.querySelector('#rating_delete').addEventListener('click', function () {
  if (!confirm('Delete your rating of ' + rating_for.therapist_name + '?')) return;
  api('DELETE', '/api/ratings/' + rating_for.therapist_id)
    .then(function () { rating_dialog.close(); show_toast('Rating deleted'); return Promise.all([load_appointments(), load_therapists()]); })
    .catch(function (err) { rating_error.textContent = err.message; });
});

document.querySelector('#rating_cancel').addEventListener('click', function () { rating_dialog.close(); });

/* ---------- the booking popup ---------- */

// opens the popup for a new booking (appointment is null) or to change an existing one
function open_booking(therapist, appointment) {
  current_therapist = therapist;
  editing = appointment || null;

  dialog_title.textContent = (editing ? 'Change your session with ' : 'Book a session with ') + therapist.name;
  dialog_submit.textContent = editing ? 'Save changes' : 'Request session';
  dialog_error.textContent = '';
  booking_form.elements['student_note'].value = editing ? (editing.student_note || '') : '';
  dialog_slots.innerHTML = '<p class="muted">Loading open times...</p>';

  // only offer the formats this therapist actually has
  var chosen_format = editing ? editing.format : therapist.formats[0];
  dialog_formats.innerHTML = therapist.formats.map(function (f) {
    return '<label><input type="radio" name="session_format" value="' + f + '"' +
           (f === chosen_format ? ' checked' : '') + '><span>' + FORMAT_LABELS[f] + '</span></label>';
  }).join('');

  dialog.showModal();

  api('GET', '/api/therapists/' + therapist.id + '/slots')
    .then(function (slots) {
      if (slots.length === 0) {
        dialog_slots.innerHTML = '<p class="muted">No open times in the next two weeks.</p>';
        return;
      }
      var mine = editing ? editing.appt_date + ' ' + editing.start_time : '';
      var html = '';
      var last_date = '';
      slots.forEach(function (s) {
        var key = s.date + ' ' + s.time;
        if (s.date !== last_date) {
          if (last_date !== '') html += '</div>';
          html += '<p class="slot-date">' + nice_date(s.date) + '</p><div class="slots">';
          last_date = s.date;
        }
        // the slot this appointment already has counts as free when changing it
        var taken = s.taken && key !== mine;
        html += '<label class="slot"><input type="radio" name="slot" value="' + key + '"' +
                (taken ? ' disabled' : '') + (key === mine ? ' checked' : '') + '>' +
                '<span>' + nice_time(s.time) + '</span></label>';
      });
      dialog_slots.innerHTML = html + '</div>';
    })
    .catch(function (err) {
      dialog_slots.innerHTML = '<p class="error">' + esc(err.message) + '</p>';
    });
}

// CREATE or UPDATE when the student presses the button in the popup
booking_form.addEventListener('submit', function (event) {
  event.preventDefault();

  var slot = booking_form.querySelector('input[name="slot"]:checked');
  var format = booking_form.querySelector('input[name="session_format"]:checked');
  if (!slot) {
    dialog_error.textContent = 'Please pick a time first.';
    return;
  }

  var parts = slot.value.split(' ');
  var body = {
    therapist_id: current_therapist.id,
    appt_date: parts[0],
    start_time: parts[1],
    format: format.value,
    student_note: booking_form.elements['student_note'].value
  };
  var request = editing
    ? api('PUT', '/api/appointments/' + editing.appointment_id, body)
    : api('POST', '/api/appointments', body);

  dialog_submit.disabled = true;
  request
    .then(function (data) {
      dialog.close();
      if (!editing) show_toast('Request sent to ' + current_therapist.name);
      else if (data.status === 'requested' && editing.status === 'confirmed') show_toast('New time sent for approval');
      else show_toast('Appointment updated');
      return load_appointments();
    })
    .catch(function (err) {
      dialog_error.textContent = err.message;
    })
    .then(function () {
      dialog_submit.disabled = false;
    });
});

// the cancel button just closes the popup
document.querySelector('#dialog_cancel').addEventListener('click', function () {
  dialog.close();
});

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

/* ---------- wiring everything together ---------- */

// redraw the list every time any filter changes
form.addEventListener('input', render_results);
form.addEventListener('submit', function (event) { event.preventDefault(); });

// put every filter back to its starting value
reset_btn.addEventListener('click', function () {
  form.reset();
  render_results();
});

// one click listener for all "Book a session" buttons, even ones drawn later
results.addEventListener('click', function (event) {
  var button = event.target.closest('[data-book]');
  if (!button) return;
  var id = Number(button.getAttribute('data-book'));
  var t = therapists.filter(function (item) { return item.id === id; })[0];
  if (t) open_booking(t, null);
});

// Change, Cancel and Remove buttons in the appointments box
my_appointments.addEventListener('click', function (event) {
  var rate_btn = event.target.closest('[data-rate]');
  if (rate_btn) {
    var rated = find_appointment(Number(rate_btn.getAttribute('data-rate')));
    if (rated) open_rating(rated);
    return;
  }
  var change = event.target.closest('[data-change]');
  var cancel = event.target.closest('[data-cancel]');
  var remove = event.target.closest('[data-remove]');
  var button = change || cancel || remove;
  if (!button) return;
  var attribute = change ? 'data-change' : cancel ? 'data-cancel' : 'data-remove';
  var a = find_appointment(Number(button.getAttribute(attribute)));
  if (!a) return;

  if (change) {
    var t = therapists.filter(function (item) { return item.id === a.therapist_id; })[0];
    if (!t) {
      show_toast('That therapist is not available any more.');
      return;
    }
    open_booking(t, a);
    return;
  }

  var when = nice_date(a.appt_date) + ' at ' + nice_time(a.start_time);
  if (cancel) {
    if (!confirm('Cancel your session with ' + a.therapist_name + ' on ' + when + '?')) return;
    api('PUT', '/api/appointments/' + a.appointment_id + '/cancel')
      .then(function () { show_toast('Appointment cancelled'); return load_appointments(); })
      .catch(function (err) { show_toast(err.message); });
    return;
  }

  // DELETE
  if (!confirm('Remove your ' + when + ' appointment with ' + a.therapist_name + ' from your list?')) return;
  api('DELETE', '/api/appointments/' + a.appointment_id)
    .then(function () { show_toast('Removed from your list'); return load_appointments(); })
    .catch(function (err) { show_toast(err.message); });
});

// first draw when the page opens
load_therapists();
load_appointments();
