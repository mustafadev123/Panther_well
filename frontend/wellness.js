/* ==========================================================
   wellness.js
   Runs the wellness tracker page. Every change goes through
   the /api/wellness routes in backend/servermysqlsimple.js, which save
   it in the wellness_logs table in MySQL.
     Create -> POST   /api/wellness
     Read   -> GET    /api/wellness
     Update -> PUT    /api/wellness/:id
     Delete -> DELETE /api/wellness/:id
   ========================================================== */

// ---------- grab the page elements once ----------
var log_form = document.querySelector('#log_form');
var form_title = document.querySelector('#form_title');
var form_error = document.querySelector('#form_error');
var save_btn = document.querySelector('#save_btn');
var cancel_edit = document.querySelector('#cancel_edit');
var stress_out = document.querySelector('#stress_out');
var logs_box = document.querySelector('#logs');
var log_count = document.querySelector('#log_count');
var empty_logs = document.querySelector('#empty_logs');
var trend = document.querySelector('#trend');
var toast = document.querySelector('#toast');

// every log we got from the server, newest first
var logs = [];
// the id of the log being edited, or null when adding a new one
var editing_id = null;

/* ---------- talking to the server ---------- */

// sends a request and gives back the json, throws with the server's message if it fails
function api(method, url, body) {
  var options = { method: method, headers: {} };
  if (body) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  return fetch(url, options).then(function (response) {
    // 401 means the session ended (logged out in another tab), so go log in again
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

/* ---------- wellness score ---------- */

// turns one day into a score out of 100
// sleep 40 points, exercise 20, meditation 15, low stress 25
function wellness_score(log) {
  var sleep;
  if (log.sleep_hours < 7) sleep = (log.sleep_hours / 7) * 40;        // too little sleep
  else if (log.sleep_hours <= 9) sleep = 40;                           // 7 to 9 hours is the goal
  else sleep = Math.max(0, 40 - (log.sleep_hours - 9) * 10);          // a lot more than 9 also loses points

  var exercise = Math.min(log.exercise_minutes / 30, 1) * 20;          // 30 minutes gets full points
  var meditation = Math.min(log.meditation_minutes / 10, 1) * 15;      // 10 minutes gets full points
  var stress = ((10 - log.stress_level) / 9) * 25;                     // stress 1 is best, 10 is worst

  return Math.round(sleep + exercise + meditation + stress);
}

// a word to go with the score so the number means something
function score_label(score) {
  if (score >= 80) return 'Great';
  if (score >= 60) return 'Good';
  if (score >= 40) return 'Fair';
  return 'Low';
}

/* ---------- drawing the page ---------- */

// "2026-11-27" turns into "Fri, Nov 27, 2026"
// the T12:00 keeps the date from sliding a day in other time zones
function nice_date(iso, short) {
  var options = short ? { month: 'short', day: 'numeric' }
                      : { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' };
  return new Date(iso + 'T12:00:00').toLocaleDateString('en-US', options);
}

function average(list, pick) {
  if (list.length === 0) return 0;
  var total = list.reduce(function (sum, item) { return sum + pick(item); }, 0);
  return total / list.length;
}

// the four numbers at the top of the page, based on the 7 most recent logs
function render_stats() {
  var recent = logs.slice(0, 7);
  var has_data = recent.length > 0;
  document.querySelector('#stat_score').textContent =
    has_data ? Math.round(average(recent, wellness_score)) + ' / 100' : '-';
  document.querySelector('#stat_sleep').textContent =
    has_data ? average(recent, function (l) { return l.sleep_hours; }).toFixed(1) + ' h' : '-';
  document.querySelector('#stat_exercise').textContent =
    has_data ? Math.round(average(recent, function (l) { return l.exercise_minutes; })) + ' min' : '-';
  document.querySelector('#stat_stress').textContent =
    has_data ? average(recent, function (l) { return l.stress_level; }).toFixed(1) + ' / 10' : '-';
}

// one bar per day for the last 14 logs, oldest on the left
function render_trend() {
  var recent = logs.slice(0, 14).reverse();
  trend.innerHTML = '';
  if (recent.length === 0) {
    trend.innerHTML = '<p class="muted">Your trend will show up after your first log.</p>';
    return;
  }
  recent.forEach(function (log) {
    var score = wellness_score(log);
    var bar = document.createElement('div');
    bar.className = 'trend-bar';
    bar.title = nice_date(log.log_date) + ': ' + score + ' out of 100';
    // the bar is score pixels tall (100 at most) with the number sitting right on top of it
    bar.innerHTML = '<span class="trend-track"><span class="trend-num">' + score + '</span>' +
                    '<span class="trend-fill" style="height:' + score + 'px"></span></span>' +
                    '<span class="trend-date">' + nice_date(log.log_date, true) + '</span>';
    trend.appendChild(bar);
  });
}

// builds one log card, textContent is used for the notes so typed html is never run
function log_card(log) {
  var score = wellness_score(log);
  var card = document.createElement('article');
  card.className = 'log';
  card.innerHTML = `
    <div class="log-head">
      <h3>${nice_date(log.log_date)}</h3>
      <span class="score">${score} <small>${score_label(score)}</small></span>
    </div>
    <ul class="tags">
      <li>Sleep ${log.sleep_hours} h</li>
      <li>Exercise ${log.exercise_minutes} min</li>
      <li>Meditation ${log.meditation_minutes} min</li>
      <li>Stress ${log.stress_level}/10</li>
    </ul>
    <p class="details log-notes"></p>
    <div class="log-actions">
      <button class="toggle-btn" type="button" data-edit="${log.log_id}">Edit</button>
      <button class="danger-btn" type="button" data-delete="${log.log_id}">Delete</button>
    </div>`;
  var notes = card.querySelector('.log-notes');
  if (log.notes) notes.textContent = log.notes;
  else notes.remove();
  return card;
}

function render_logs() {
  logs_box.innerHTML = '';
  logs.forEach(function (log) { logs_box.appendChild(log_card(log)); });
  log_count.textContent = logs.length === 1 ? '1 log saved' : logs.length + ' logs saved';
  empty_logs.hidden = logs.length !== 0;
  render_stats();
  render_trend();
}

// READ: ask the server for this user's logs and redraw everything
function load_logs() {
  return api('GET', '/api/wellness')
    .then(function (data) {
      logs = data;
      render_logs();
    })
    .catch(function (err) {
      log_count.textContent = err.message;
    });
}

/* ---------- the add / edit form ---------- */

// today's date in the student's own time zone, for the date picker
function today_iso() {
  var d = new Date();
  var pad = function (n) { return n < 10 ? '0' + n : '' + n; };
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

// puts the form back to "add a new log"
function reset_form() {
  editing_id = null;
  log_form.reset();
  log_form.elements['log_date'].value = today_iso();
  log_form.elements['log_date'].max = today_iso(); // no logging the future
  stress_out.textContent = log_form.elements['stress_level'].value;
  form_title.textContent = "Add today's check-in";
  save_btn.textContent = 'Save check-in';
  cancel_edit.hidden = true;
  form_error.textContent = '';
}

// fills the form with an existing log so it can be changed
function start_edit(id) {
  var log = logs.filter(function (l) { return l.log_id === id; })[0];
  if (!log) return;
  editing_id = id;
  log_form.elements['log_date'].value = log.log_date;
  log_form.elements['sleep_hours'].value = log.sleep_hours;
  log_form.elements['exercise_minutes'].value = log.exercise_minutes;
  log_form.elements['meditation_minutes'].value = log.meditation_minutes;
  log_form.elements['stress_level'].value = log.stress_level;
  log_form.elements['notes'].value = log.notes || '';
  stress_out.textContent = log.stress_level;
  form_title.textContent = 'Edit log for ' + nice_date(log.log_date);
  save_btn.textContent = 'Update log';
  cancel_edit.hidden = false;
  form_error.textContent = '';
  log_form.elements['log_date'].focus();
  log_form.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// reads the form into an object the server understands
function form_values() {
  var el = log_form.elements;
  return {
    log_date: el['log_date'].value,
    sleep_hours: el['sleep_hours'].value,
    exercise_minutes: el['exercise_minutes'].value,
    meditation_minutes: el['meditation_minutes'].value,
    stress_level: el['stress_level'].value,
    notes: el['notes'].value
  };
}

// CREATE or UPDATE depending on whether we are editing
log_form.addEventListener('submit', function (event) {
  event.preventDefault();

  // use the browser's own checks first (required, min, max) and show the first problem
  if (!log_form.checkValidity()) {
    var bad = log_form.querySelector(':invalid');
    form_error.textContent = bad.closest('.field').querySelector('span').textContent + ': ' + bad.validationMessage;
    bad.focus();
    return;
  }

  var was_editing = editing_id !== null;
  var request = was_editing
    ? api('PUT', '/api/wellness/' + editing_id, form_values())
    : api('POST', '/api/wellness', form_values());

  save_btn.disabled = true;
  request
    .then(function () {
      reset_form();
      show_toast(was_editing ? 'Log updated' : 'Check-in saved');
      return load_logs();
    })
    .catch(function (err) {
      form_error.textContent = err.message; // the server explains what was wrong
    })
    .then(function () {
      save_btn.disabled = false;
    });
});

cancel_edit.addEventListener('click', reset_form);

// keep the "5 out of 10" text in step with the slider
log_form.elements['stress_level'].addEventListener('input', function () {
  stress_out.textContent = this.value;
});

/* ---------- edit and delete buttons ---------- */

// one listener for every card, even the ones drawn later
logs_box.addEventListener('click', function (event) {
  var edit = event.target.closest('[data-edit]');
  if (edit) {
    start_edit(Number(edit.getAttribute('data-edit')));
    return;
  }

  var del = event.target.closest('[data-delete]');
  if (!del) return;
  var id = Number(del.getAttribute('data-delete'));
  var log = logs.filter(function (l) { return l.log_id === id; })[0];
  if (!log || !confirm('Delete your log for ' + nice_date(log.log_date) + '? This cannot be undone.')) return;

  // DELETE
  api('DELETE', '/api/wellness/' + id)
    .then(function () {
      if (editing_id === id) reset_form(); // the log being edited is gone
      show_toast('Log deleted');
      return load_logs();
    })
    .catch(function (err) {
      show_toast(err.message);
    });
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

/* ---------- sharing with a therapist ---------- */
// GET /api/wellness/shares lists therapists you have booked; PUT shares, DELETE stops sharing

var share_list = document.querySelector('#share_list');

function load_shares() {
  return api('GET', '/api/wellness/shares')
    .then(function (list) {
      if (list.length === 0) {
        share_list.innerHTML = '<p class="muted small">Book a session on the Therapists page to be able to share.</p>';
        return;
      }
      share_list.innerHTML = '';
      list.forEach(function (t) {
        var row = document.createElement('label');
        row.className = 'check share-row';
        row.innerHTML = '<input type="checkbox" data-share="' + t.therapist_id + '"' + (t.shared ? ' checked' : '') + '><span></span>';
        row.querySelector('span').textContent = t.name; // textContent so a name cannot inject html
        share_list.appendChild(row);
      });
    })
    .catch(function (err) { share_list.textContent = err.message; });
}

share_list.addEventListener('change', function (event) {
  var box = event.target.closest('[data-share]');
  if (!box) return;
  var name = box.nextElementSibling.textContent;
  api(box.checked ? 'PUT' : 'DELETE', '/api/wellness/shares/' + box.getAttribute('data-share'))
    .then(function () { show_toast(box.checked ? 'Now sharing with ' + name : 'Stopped sharing with ' + name); })
    .catch(function (err) { box.checked = !box.checked; show_toast(err.message); });
});

// first draw when the page opens
reset_form();
load_logs();
load_shares();
