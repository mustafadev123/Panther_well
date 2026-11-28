/* ==========================================================
   support.js
   Runs the student's support page.
     Create -> POST   /api/support
     Read   -> GET    /api/support
     Update -> PUT    /api/support/:id   (only while still open)
     Delete -> DELETE /api/support/:id   (while open, or once resolved)
   ========================================================== */

var URGENCY_LABELS = { low: 'Low', medium: 'Medium', high: 'High', urgent: 'Urgent' };
var STATUS_LABELS = { open: 'Waiting for an admin', assigned: 'A therapist is on it', resolved: 'Resolved' };

var requests = [];
var editing_id = null;

var support_form = document.querySelector('#support_form');
var support_error = document.querySelector('#support_error');
var support_save = document.querySelector('#support_save');
var support_cancel = document.querySelector('#support_cancel');
var requests_box = document.querySelector('#requests');
var toast = document.querySelector('#toast');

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

function esc(text) {
  return String(text == null ? '' : text).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function nice_when(timestamp) {
  return new Date(timestamp).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/* ---------- drawing ---------- */

function request_card(r) {
  var buttons = r.status === 'open'
    ? '<button class="toggle-btn" type="button" data-edit="' + r.request_id + '">Edit</button>' +
      '<button class="danger-btn" type="button" data-delete="' + r.request_id + '">Delete</button>'
    : r.status === 'resolved'
      ? '<button class="toggle-btn" type="button" data-delete="' + r.request_id + '">Remove</button>' : '';
  return `
    <article class="log request status-is-${r.status}">
      <div class="log-head">
        <h3>${esc(r.subject)}</h3>
        <span class="urgency urgency-${r.urgency}">${URGENCY_LABELS[r.urgency]}</span>
      </div>
      <p class="muted small">Sent ${nice_when(r.created_at)} &middot; <strong>${STATUS_LABELS[r.status]}</strong>
        ${r.therapist_name ? ' &middot; ' + esc(r.therapist_name) : ''}</p>
      <p class="entry-body">${esc(r.message)}</p>
      ${r.preferred_contact ? '<p class="details small">Contact: ' + esc(r.preferred_contact) + '</p>' : ''}
      ${r.resolution_note ? '<p class="resolution"><strong>From ' + esc(r.therapist_name || 'your therapist') + ':</strong> ' + esc(r.resolution_note) + '</p>' : ''}
      ${buttons ? '<div class="log-actions">' + buttons + '</div>' : ''}
    </article>`;
}

function render() {
  requests_box.innerHTML = requests.map(request_card).join('') ||
    '<p class="empty">No requests yet. Use the form whenever you need someone to talk to.</p>';
}

// READ
function load_requests() {
  return api('GET', '/api/support')
    .then(function (data) { requests = data; render(); })
    .catch(function (err) { requests_box.innerHTML = '<p class="error">' + esc(err.message) + '</p>'; });
}

/* ---------- form ---------- */

function reset_form() {
  editing_id = null;
  support_form.reset();
  document.querySelector('#support_form_title').textContent = 'New request';
  support_save.textContent = 'Send request';
  support_cancel.hidden = true;
  support_error.textContent = '';
  update_hint();
}

function update_hint() {
  document.querySelector('#urgent_hint').hidden = support_form.querySelector('[name=urgency]:checked').value !== 'urgent';
}

support_form.addEventListener('change', update_hint);
support_cancel.addEventListener('click', reset_form);

// CREATE or UPDATE
support_form.addEventListener('submit', function (event) {
  event.preventDefault();
  var el = support_form.elements;
  var body = {
    subject: el['subject'].value,
    urgency: support_form.querySelector('[name=urgency]:checked').value,
    message: el['message'].value,
    preferred_contact: el['preferred_contact'].value
  };
  var was_editing = editing_id !== null;
  support_save.disabled = true;
  (was_editing ? api('PUT', '/api/support/' + editing_id, body) : api('POST', '/api/support', body))
    .then(function () {
      reset_form();
      show_toast(was_editing ? 'Request updated' : 'Request sent. We will be in touch.');
      return load_requests();
    })
    .catch(function (err) { support_error.textContent = err.message; })
    .then(function () { support_save.disabled = false; });
});

requests_box.addEventListener('click', function (event) {
  var b = event.target.closest('button');
  if (!b) return;
  var id = Number(b.getAttribute('data-edit') || b.getAttribute('data-delete'));
  var r = requests.filter(function (x) { return x.request_id === id; })[0];
  if (!r) return;

  if (b.hasAttribute('data-edit')) {
    editing_id = id;
    var el = support_form.elements;
    el['subject'].value = r.subject;
    el['message'].value = r.message;
    el['preferred_contact'].value = r.preferred_contact || '';
    support_form.querySelector('[name=urgency][value="' + r.urgency + '"]').checked = true;
    document.querySelector('#support_form_title').textContent = 'Edit request';
    support_save.textContent = 'Update request';
    support_cancel.hidden = false;
    update_hint();
    el['subject'].focus();
    support_form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }

  // DELETE
  if (!confirm('Delete "' + r.subject + '"?')) return;
  api('DELETE', '/api/support/' + id)
    .then(function () { if (editing_id === id) reset_form(); show_toast('Request deleted'); return load_requests(); })
    .catch(function (err) { show_toast(err.message); });
});

var toast_timer = null;

function show_toast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toast_timer);
  toast_timer = setTimeout(function () { toast.classList.remove('show'); }, 3000);
}

reset_form();
load_requests();
