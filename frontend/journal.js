/* ==========================================================
   journal.js
   Runs the private journal page. Every change goes through the
   /api/journal routes in backend/servermysqlsimple.js, which save it in
   the journal_entries table.
     Create -> POST   /api/journal
     Read   -> GET    /api/journal
     Update -> PUT    /api/journal/:id
     Delete -> DELETE /api/journal/:id
   ========================================================== */

var MOOD_LABELS = { great: 'Great', good: 'Good', okay: 'Okay', low: 'Low', bad: 'Bad' };
// long entries are cut to this many characters until "Read more" is clicked
var PREVIEW_LENGTH = 280;

// ---------- grab the page elements once ----------
var entry_form = document.querySelector('#entry_form');
var entry_form_title = document.querySelector('#entry_form_title');
var entry_error = document.querySelector('#entry_error');
var entry_save = document.querySelector('#entry_save');
var entry_cancel = document.querySelector('#entry_cancel');
var entry_filters = document.querySelector('#entry_filters');
var entry_count = document.querySelector('#entry_count');
var entries_box = document.querySelector('#entries');
var toast = document.querySelector('#toast');

var entries = [];
var editing_id = null;
// ids of entries the student has opened with "Read more"
var expanded = [];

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

// the server sends times like "2026-11-27T18:42:55.000Z", this shows them in the student's own time
function nice_when(timestamp) {
  return new Date(timestamp).toLocaleString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit'
  });
}

/* ---------- drawing the entries ---------- */

// builds one entry card; textContent is used for anything the student typed
function entry_card(e) {
  var card = document.createElement('article');
  card.className = 'log entry';
  var edited = new Date(e.updated_at) - new Date(e.created_at) > 60000; // changed more than a minute after writing
  card.innerHTML = `
    <div class="log-head">
      <h3></h3>
      <span class="mood mood-${e.mood}">${pw_face(e.mood, 18)}${MOOD_LABELS[e.mood]}</span>
    </div>
    <p class="muted small">${nice_when(e.created_at)}${edited ? ' &middot; edited ' + nice_when(e.updated_at) : ''}</p>
    <p class="entry-body"></p>
    <div class="log-actions">
      <button class="toggle-btn" type="button" data-edit="${e.entry_id}">Edit</button>
      <button class="danger-btn" type="button" data-delete="${e.entry_id}">Delete</button>
    </div>`;
  card.querySelector('h3').textContent = e.title;

  var body = card.querySelector('.entry-body');
  var is_long = e.body.length > PREVIEW_LENGTH;
  var open = expanded.indexOf(e.entry_id) !== -1;
  body.textContent = is_long && !open ? e.body.slice(0, PREVIEW_LENGTH).trim() + '...' : e.body;
  if (is_long) {
    var more = document.createElement('button');
    more.type = 'button';
    more.className = 'link-btn';
    more.setAttribute('data-toggle', e.entry_id);
    more.textContent = open ? 'Show less' : 'Read more';
    body.after(more);
  }
  return card;
}

// applies the search and mood filter, then redraws
function render_entries() {
  var search = entry_filters.elements['search'].value.trim().toLowerCase();
  var mood = entry_filters.elements['mood'].value;
  var list = entries.filter(function (e) {
    if (mood !== 'all' && e.mood !== mood) return false;
    if (search && (e.title + ' ' + e.body).toLowerCase().indexOf(search) === -1) return false;
    return true;
  });

  entries_box.innerHTML = '';
  list.forEach(function (e) { entries_box.appendChild(entry_card(e)); });

  if (entries.length === 0) {
    entry_count.textContent = '';
    entries_box.innerHTML = '<p class="empty">No entries yet. Write your first one with the form.</p>';
  } else if (list.length === 0) {
    entry_count.textContent = 'No entries match that search.';
  } else {
    entry_count.textContent = list.length === entries.length
      ? (entries.length === 1 ? '1 entry' : entries.length + ' entries')
      : 'Showing ' + list.length + ' of ' + entries.length + ' entries';
  }
}

// READ: get every entry for this student
function load_entries() {
  return api('GET', '/api/journal')
    .then(function (data) { entries = data; render_entries(); })
    .catch(function (err) { entry_count.textContent = err.message; });
}

/* ---------- the write / edit form ---------- */

function reset_form() {
  editing_id = null;
  entry_form.reset();
  entry_form_title.textContent = 'New entry';
  entry_save.textContent = 'Save entry';
  entry_cancel.hidden = true;
  entry_error.textContent = '';
}

function start_edit(id) {
  var e = entries.filter(function (x) { return x.entry_id === id; })[0];
  if (!e) return;
  editing_id = id;
  entry_form.elements['title'].value = e.title;
  entry_form.elements['body'].value = e.body;
  entry_form.querySelector('[name=mood][value="' + e.mood + '"]').checked = true;
  entry_form_title.textContent = 'Edit entry';
  entry_save.textContent = 'Update entry';
  entry_cancel.hidden = false;
  entry_error.textContent = '';
  entry_form.elements['title'].focus();
  entry_form.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// CREATE or UPDATE depending on whether we are editing
entry_form.addEventListener('submit', function (event) {
  event.preventDefault();
  var body = {
    title: entry_form.elements['title'].value,
    body: entry_form.elements['body'].value,
    mood: entry_form.querySelector('[name=mood]:checked').value
  };
  if (!body.title.trim()) { entry_error.textContent = 'Please give your entry a title.'; return; }
  if (!body.body.trim()) { entry_error.textContent = 'Please write something in your entry.'; return; }

  var was_editing = editing_id !== null;
  var request = was_editing ? api('PUT', '/api/journal/' + editing_id, body) : api('POST', '/api/journal', body);

  entry_save.disabled = true;
  request
    .then(function () {
      reset_form();
      show_toast(was_editing ? 'Entry updated' : 'Entry saved');
      return load_entries();
    })
    .catch(function (err) { entry_error.textContent = err.message; })
    .then(function () { entry_save.disabled = false; });
});

entry_cancel.addEventListener('click', reset_form);

// Read more, Edit and Delete buttons on the cards
entries_box.addEventListener('click', function (event) {
  var toggle = event.target.closest('[data-toggle]');
  if (toggle) {
    var tid = Number(toggle.getAttribute('data-toggle'));
    var at = expanded.indexOf(tid);
    if (at === -1) expanded.push(tid); else expanded.splice(at, 1);
    render_entries();
    return;
  }

  var edit = event.target.closest('[data-edit]');
  if (edit) {
    start_edit(Number(edit.getAttribute('data-edit')));
    return;
  }

  var del = event.target.closest('[data-delete]');
  if (!del) return;
  var id = Number(del.getAttribute('data-delete'));
  var e = entries.filter(function (x) { return x.entry_id === id; })[0];
  if (!e || !confirm('Delete "' + e.title + '"? This cannot be undone.')) return;

  // DELETE
  api('DELETE', '/api/journal/' + id)
    .then(function () {
      if (editing_id === id) reset_form();
      show_toast('Entry deleted');
      return load_entries();
    })
    .catch(function (err) { show_toast(err.message); });
});

// filter as the student types
entry_filters.addEventListener('input', render_entries);
entry_filters.addEventListener('submit', function (event) { event.preventDefault(); });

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

// put a face next to each mood word in the picker (pw_face is in script.js)
entry_form.querySelectorAll('.mood-options input').forEach(function (input) {
  input.nextElementSibling.insertAdjacentHTML('afterbegin', pw_face(input.value, 22));
});

// first draw when the page opens
load_entries();
