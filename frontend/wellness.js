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

// the score formula lives in script.js (pw_score) so the dashboard and therapist view use the same one
function wellness_score(log) {
  return pw_score(log);
}

function score_label(score) {
  return pw_band(score).label;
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

// "2026-11-27" for n days before today
function day_iso(days_back) {
  var d = new Date();
  d.setDate(d.getDate() - days_back);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// the score ring, sparkline and averages at the top, based on the 7 most recent logs
function render_stats() {
  var recent = logs.slice(0, 7);
  var has_data = recent.length > 0;
  document.querySelector('#hero_ring').innerHTML =
    pw_ring(has_data ? Math.round(average(recent, wellness_score)) : null, 170, has_data ? undefined : 'No data yet');
  document.querySelector('#hero_spark').innerHTML = has_data
    ? pw_sparkline(recent.slice().reverse().map(wellness_score), 260, 48, 0, 100) +
      '<p class="muted small">Score of each of your last ' + recent.length + ' check-ins, newest on the right</p>'
    : '<p class="muted">Save your first check-in and your score shows up here.</p>';
  document.querySelector('#stat_sleep').textContent =
    has_data ? average(recent, function (l) { return l.sleep_hours; }).toFixed(1) + ' h' : '-';
  document.querySelector('#stat_exercise').textContent =
    has_data ? Math.round(average(recent, function (l) { return l.exercise_minutes; })) + ' min' : '-';
  document.querySelector('#stat_meditation').textContent =
    has_data ? Math.round(average(recent, function (l) { return l.meditation_minutes; })) + ' min' : '-';
  document.querySelector('#stat_stress').textContent =
    has_data ? average(recent, function (l) { return l.stress_level; }).toFixed(1) + ' / 10' : '-';
}

/* ---------- trend chart ---------- */
// one line, one y axis, days without a log leave a gap; hover (or tap) shows that day's numbers

var chart_controls = document.querySelector('#chart_controls');
var chart_range = 30;
var METRICS = {
  score: { label: 'Wellness score', unit: '', pick: wellness_score, max: function () { return 100; }, step: 25 },
  sleep_hours: { label: 'Sleep', unit: ' h', pick: function (l) { return l.sleep_hours; }, max: function (m) { return Math.max(10, Math.ceil(m / 2) * 2); }, step: 2 },
  stress_level: { label: 'Stress', unit: ' / 10', pick: function (l) { return l.stress_level; }, max: function () { return 10; }, step: 2 },
  exercise_minutes: { label: 'Exercise', unit: ' min', pick: function (l) { return l.exercise_minutes; }, max: function (m) { return Math.max(60, Math.ceil(m / 30) * 30); }, step: 30 },
  meditation_minutes: { label: 'Meditation', unit: ' min', pick: function (l) { return l.meditation_minutes; }, max: function (m) { return Math.max(20, Math.ceil(m / 10) * 10); }, step: 10 }
};

function render_trend() {
  var metric = METRICS[chart_controls.elements['metric'].value];
  var by_date = {};
  logs.forEach(function (l) { by_date[l.log_date] = l; });

  // one slot per day, oldest first
  var days = [];
  for (var i = chart_range - 1; i >= 0; i--) {
    var d = day_iso(i);
    days.push({ date: d, log: by_date[d] || null, value: by_date[d] ? Number(metric.pick(by_date[d])) : null });
  }
  var present = days.filter(function (d) { return d.value !== null; });
  if (present.length === 0) {
    trend.innerHTML = '<p class="empty">' + pw_icon('wellness', 28) + '<br>No check-ins in the last ' + chart_range + ' days yet.</p>';
    return;
  }

  var W = Math.max(280, trend.clientWidth), H = 230;
  var m = { left: 40, right: 14, top: 14, bottom: 30 };
  var top_value = metric.max(Math.max.apply(null, present.map(function (d) { return d.value; })));
  var x = function (i) { return m.left + (days.length === 1 ? 0 : i * (W - m.left - m.right) / (days.length - 1)); };
  var y = function (v) { return m.top + (1 - v / top_value) * (H - m.top - m.bottom); };

  var svg = '<svg class="line-chart" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' +
            metric.label + ' over the last ' + chart_range + ' days">';
  // grid lines and y labels
  for (var t = 0; t <= top_value; t += metric.step) {
    svg += '<line class="grid" x1="' + m.left + '" x2="' + (W - m.right) + '" y1="' + y(t) + '" y2="' + y(t) + '"/>' +
           '<text class="axis" x="' + (m.left - 8) + '" y="' + (y(t) + 4) + '" text-anchor="end">' + t + '</text>';
  }
  // x labels: every day for a week, about every 7th day for a month
  var every = chart_range <= 7 ? 1 : 7;
  days.forEach(function (d, i) {
    if ((days.length - 1 - i) % every !== 0) return;
    var label = chart_range <= 7
      ? new Date(d.date + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short' })
      : nice_date(d.date, true);
    // the last label ends at the right edge so it is never cut off
    var anchor = i === days.length - 1 && chart_range > 7 ? 'end' : 'middle';
    svg += '<text class="axis" x="' + x(i) + '" y="' + (H - 8) + '" text-anchor="' + anchor + '">' + label + '</text>';
  });
  // the line, broken where a day has no log
  var path = '', pen = false;
  days.forEach(function (d, i) {
    if (d.value === null) { pen = false; return; }
    path += (pen ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(d.value).toFixed(1) + ' ';
    pen = true;
  });
  svg += '<path class="series" d="' + path + '"/>';
  days.forEach(function (d, i) {
    if (d.value !== null) svg += '<circle class="point" cx="' + x(i).toFixed(1) + '" cy="' + y(d.value).toFixed(1) + '" r="4"/>';
  });
  // hover layer: crosshair + highlighted point, moved by the mouse handler below
  svg += '<line class="crosshair" y1="' + m.top + '" y2="' + (H - m.bottom) + '" visibility="hidden"/>' +
         '<circle class="point-hover" r="6" visibility="hidden"/>' +
         '<rect class="hit" x="' + m.left + '" y="0" width="' + (W - m.left - m.right) + '" height="' + H + '" fill="transparent"/></svg>' +
         '<div class="chart-tip" hidden></div>';
  trend.innerHTML = svg;

  var hit = trend.querySelector('.hit'), cross = trend.querySelector('.crosshair');
  var dot = trend.querySelector('.point-hover'), tip = trend.querySelector('.chart-tip');
  function show(client_x) {
    var box = trend.querySelector('svg').getBoundingClientRect();
    var px = (client_x - box.left) * (W / box.width);
    var i = Math.round((px - m.left) / ((W - m.left - m.right) / Math.max(1, days.length - 1)));
    i = Math.max(0, Math.min(days.length - 1, i));
    var d = days[i];
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
    if (d.value !== null) {
      dot.setAttribute('cx', x(i)); dot.setAttribute('cy', y(d.value)); dot.setAttribute('visibility', 'visible');
    } else dot.setAttribute('visibility', 'hidden');
    tip.hidden = false;
    tip.innerHTML = '<strong>' + nice_date(d.date) + '</strong><br>' + (d.value === null ? 'No check-in'
      : metric.label + ': ' + d.value + metric.unit + (metric === METRICS.score ? ' (' + score_label(d.value) + ')' : ''));
    var left = (x(i) / W) * box.width;
    tip.style.left = Math.min(Math.max(left, 70), box.width - 70) + 'px';
  }
  function hide() { cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); tip.hidden = true; }
  hit.addEventListener('mousemove', function (e) { show(e.clientX); });
  hit.addEventListener('touchstart', function (e) { show(e.touches[0].clientX); }, { passive: true });
  hit.addEventListener('mouseleave', hide);
}

chart_controls.addEventListener('change', render_trend);
chart_controls.addEventListener('click', function (event) {
  var b = event.target.closest('[data-range]');
  if (!b) return;
  chart_range = Number(b.getAttribute('data-range'));
  chart_controls.querySelectorAll('[data-range]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
  render_trend();
});
var resize_timer = null;
window.addEventListener('resize', function () { clearTimeout(resize_timer); resize_timer = setTimeout(render_trend, 150); });

// builds one log card, textContent is used for the notes so typed html is never run
function log_card(log) {
  var score = wellness_score(log);
  var card = document.createElement('article');
  card.className = 'log';
  card.innerHTML = `
    <div class="log-head">
      <h3>${nice_date(log.log_date)}</h3>
      <span class="score score-${pw_band(score).cls}">${score} <small>${score_label(score)}</small></span>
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
  log_form.elements['exercise_minutes'].max = 180;
  log_form.elements['meditation_minutes'].max = 60;
  log_form.elements['sleep_hours'].max = 14;
  log_form.elements['log_date'].value = today_iso();
  log_form.elements['log_date'].max = today_iso(); // no logging the future
  update_outputs();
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
  ['sleep_hours', 'exercise_minutes', 'meditation_minutes', 'stress_level'].forEach(function (name) {
    var slider = log_form.elements[name];
    // an older log can be above the slider's normal range, so stretch the slider instead of cutting the value
    if (Number(log[name]) > Number(slider.max)) slider.max = log[name];
    slider.value = log[name];
  });
  log_form.elements['notes'].value = log.notes || '';
  update_outputs();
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

// keep the numbers next to the sliders and the score preview in step with the sliders
function update_outputs() {
  var el = log_form.elements;
  document.querySelector('#sleep_out').textContent = el['sleep_hours'].value;
  document.querySelector('#exercise_out').textContent = el['exercise_minutes'].value;
  document.querySelector('#meditation_out').textContent = el['meditation_minutes'].value;
  stress_out.textContent = el['stress_level'].value;
  // each slider fills up to its thumb, so it is easy to see how far along it is
  ['sleep_hours', 'exercise_minutes', 'meditation_minutes', 'stress_level'].forEach(function (name) {
    var s = el[name];
    s.style.setProperty('--fill', ((s.value - s.min) / (s.max - s.min) * 100) + '%');
  });
  document.querySelector('#preview_ring').innerHTML = pw_ring(wellness_score({
    sleep_hours: el['sleep_hours'].value, exercise_minutes: el['exercise_minutes'].value,
    meditation_minutes: el['meditation_minutes'].value, stress_level: el['stress_level'].value
  }), 96);
}

log_form.addEventListener('input', function (event) {
  if (event.target.type === 'range') update_outputs();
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
