/* ==========================================================
   admin.js
   Runs the admin dashboard. Talks to the /api/admin routes in
   backend/servermysqlsimple.js, which only answer for admin accounts.
     Read   -> GET    /api/admin/users
     Update -> PUT    /api/admin/users/:id   (role and status)
     Delete -> DELETE /api/admin/users/:id
     Support requests: GET /api/admin/support, PUT /api/admin/support/:id/assign
   ========================================================== */

// ---------- grab the page elements once ----------
var pending_list = document.querySelector('#pending_list');
var user_rows = document.querySelector('#user_rows');
var user_count = document.querySelector('#user_count');
var user_filters = document.querySelector('#user_filters');
var toast = document.querySelector('#toast');

// every account from the server, and the logged in admin's own id
var users = [];
var my_id = null;

var ROLE_LABELS = { student: 'Student', therapist: 'Therapist', admin: 'Admin' };
var STATUS_LABELS = { active: 'Active', pending: 'Pending', rejected: 'Rejected', disabled: 'Disabled' };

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

// names and e-mails come from whoever registered, so escape them before putting them in html
function esc(text) {
  return String(text == null ? '' : text).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function full_name(u) {
  return ((u.first_name || '') + ' ' + (u.last_name || '')).trim() || '(no name given)';
}

// "2026-11-27" turns into "Nov 27, 2026"
function nice_date(iso) {
  return new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function find_user(id) {
  return users.filter(function (u) { return u.user_id === id; })[0];
}

/* ---------- drawing the page ---------- */

function render_counts() {
  var count = function (test) { return users.filter(test).length; };
  document.querySelector('#count_all').textContent = users.length;
  document.querySelector('#count_students').textContent = count(function (u) { return u.role === 'student'; });
  document.querySelector('#count_therapists').textContent =
    count(function (u) { return u.role === 'therapist' && u.status === 'active'; });
  document.querySelector('#count_pending').textContent =
    count(function (u) { return u.role === 'therapist' && u.status === 'pending'; });
}

// the list of therapists waiting for a decision, each with Approve and Reject buttons
function render_pending() {
  var waiting = users.filter(function (u) { return u.role === 'therapist' && u.status === 'pending'; });
  if (waiting.length === 0) {
    pending_list.innerHTML = '<p class="muted">Nobody is waiting. New therapist sign-ups will show up here.</p>';
    return;
  }
  pending_list.innerHTML = waiting.map(function (u) {
    return `
      <div class="pending-item">
        <div>
          <strong>${esc(full_name(u))}</strong>
          <span class="muted">@${esc(u.username)}</span><br>
          <span class="muted">${esc(u.email)} &middot; signed up ${nice_date(u.joined)}</span>
        </div>
        <div class="row-actions">
          <button class="primary-btn" type="button" data-approve="${u.user_id}">Approve</button>
          <button class="danger-btn" type="button" data-reject="${u.user_id}">Reject</button>
        </div>
      </div>`;
  }).join('');
}

// builds a <select> with the current value chosen
function select_html(name, labels, current, disabled) {
  var options = Object.keys(labels).map(function (value) {
    return '<option value="' + value + '"' + (value === current ? ' selected' : '') + '>' + labels[value] + '</option>';
  }).join('');
  return '<select name="' + name + '" aria-label="' + name + '"' + (disabled ? ' disabled' : '') + '>' + options + '</select>';
}

// the table of all accounts, after applying the search and filters
function render_table() {
  var f = user_filters.elements;
  var search = f['search'].value.trim().toLowerCase();
  var list = users.filter(function (u) {
    if (f['role'].value !== 'all' && u.role !== f['role'].value) return false;
    if (f['status'].value !== 'all' && u.status !== f['status'].value) return false;
    if (search) {
      var text = (full_name(u) + ' ' + u.username + ' ' + u.email).toLowerCase();
      if (text.indexOf(search) === -1) return false;
    }
    return true;
  });

  user_count.textContent = 'Showing ' + list.length + ' of ' + users.length + ' accounts';

  user_rows.innerHTML = list.map(function (u) {
    var is_me = u.user_id === my_id;
    // admins cannot change or delete their own account, so they cannot lock themselves out
    var actions = is_me
      ? '<span class="badge">You</span>'
      : '<button class="toggle-btn" type="button" data-save="' + u.user_id + '" disabled>Save</button>' +
        '<button class="danger-btn" type="button" data-delete="' + u.user_id + '">Delete</button>';
    return `
      <tr data-row="${u.user_id}">
        <td>${esc(full_name(u))}</td>
        <td>${esc(u.username)}</td>
        <td>${esc(u.email)}</td>
        <td>${select_html('role', ROLE_LABELS, u.role, is_me)}</td>
        <td>${select_html('status', STATUS_LABELS, u.status, is_me)}</td>
        <td>${nice_date(u.joined)}</td>
        <td><div class="row-actions">${actions}</div></td>
      </tr>`;
  }).join('') || '<tr><td colspan="7" class="muted">No accounts match those filters.</td></tr>';
}

// READ: ask the server for every account and redraw the page
function load_users() {
  return api('GET', '/api/admin/users')
    .then(function (data) {
      users = data.users;
      my_id = data.me;
      render_counts();
      render_pending();
      render_table();
    })
    .catch(function (err) {
      user_count.textContent = err.message;
    });
}

/* ---------- making changes ---------- */

// UPDATE: send the new role and status for one account
function save_user(id, role, status, message) {
  return api('PUT', '/api/admin/users/' + id, { role: role, status: status })
    .then(function () {
      show_toast(message);
      return load_users().then(load_support); // the therapist list in support may have changed
    })
    .catch(function (err) {
      show_toast(err.message);
    });
}

// approve and reject buttons in the waiting list
pending_list.addEventListener('click', function (event) {
  var approve = event.target.closest('[data-approve]');
  var reject = event.target.closest('[data-reject]');
  var button = approve || reject;
  if (!button) return;

  var u = find_user(Number(button.getAttribute(approve ? 'data-approve' : 'data-reject')));
  if (!u) return;
  if (reject && !confirm('Reject ' + full_name(u) + '? They will not be able to log in.')) return;

  button.disabled = true;
  save_user(u.user_id, 'therapist', approve ? 'active' : 'rejected',
            (approve ? 'Approved ' : 'Rejected ') + full_name(u));
});

// turn on a row's Save button as soon as its role or status is changed
user_rows.addEventListener('change', function (event) {
  var row = event.target.closest('tr[data-row]');
  if (!row) return;
  var u = find_user(Number(row.getAttribute('data-row')));
  var changed = row.querySelector('[name=role]').value !== u.role ||
                row.querySelector('[name=status]').value !== u.status;
  row.querySelector('[data-save]').disabled = !changed;
});

// Save and Delete buttons in the table
user_rows.addEventListener('click', function (event) {
  var save = event.target.closest('[data-save]');
  if (save) {
    var row = save.closest('tr');
    var u = find_user(Number(save.getAttribute('data-save')));
    save.disabled = true;
    save_user(u.user_id, row.querySelector('[name=role]').value, row.querySelector('[name=status]').value,
              'Saved changes for ' + full_name(u));
    return;
  }

  var del = event.target.closest('[data-delete]');
  if (!del) return;
  var target = find_user(Number(del.getAttribute('data-delete')));
  if (!target || !confirm('Delete the account for ' + full_name(target) + ' (' + target.username + ')? ' +
                          'All their logs, journal entries and appointments will be deleted too. This cannot be undone.')) return;

  // DELETE
  api('DELETE', '/api/admin/users/' + target.user_id)
    .then(function () {
      show_toast('Deleted ' + full_name(target));
      return load_users().then(load_support); // the therapist list in support may have changed
    })
    .catch(function (err) {
      show_toast(err.message);
    });
});

/* ---------- support requests ---------- */

var support_list = document.querySelector('#support_list');
var support_requests = [];
var URGENCY_LABELS = { low: 'Low', medium: 'Medium', high: 'High', urgent: 'Urgent' };
var SUPPORT_STATUS = { open: 'Needs a therapist', assigned: 'Assigned', resolved: 'Resolved' };

function render_support() {
  var therapists = users.filter(function (u) { return u.role === 'therapist' && u.status === 'active'; });
  document.querySelector('#count_support').textContent =
    support_requests.filter(function (s) { return s.status === 'open'; }).length;

  support_list.innerHTML = support_requests.map(function (s) {
    var picker = '';
    if (s.status !== 'resolved') {
      picker = '<form class="assign-form" data-assign="' + s.request_id + '">' +
        '<label><span class="visually-hidden">Therapist</span><select name="therapist_id">' +
        '<option value="">Choose a therapist</option>' +
        therapists.map(function (t) {
          return '<option value="' + t.user_id + '"' + (t.user_id === s.therapist_id ? ' selected' : '') + '>' + esc(full_name(t)) + '</option>';
        }).join('') + '</select></label>' +
        '<button class="primary-btn" type="submit">' + (s.therapist_id ? 'Reassign' : 'Assign') + '</button></form>';
    }
    return '<div class="pending-item support-item"><div>' +
      '<strong>' + esc(s.subject) + '</strong> <span class="urgency urgency-' + s.urgency + '">' + URGENCY_LABELS[s.urgency] + '</span>' +
      ' <span class="status status-' + (s.status === 'resolved' ? 'closed' : s.status === 'assigned' ? 'confirmed' : 'requested') + '">' +
      SUPPORT_STATUS[s.status] + (s.therapist_name ? ': ' + esc(s.therapist_name) : '') + '</span>' +
      '<br><span class="muted small">' + esc(s.student_name.trim()) + ' &middot; ' + esc(s.student_email) + ' &middot; ' +
      new Date(s.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + '</span>' +
      '<p class="entry-body">' + esc(s.message) + '</p>' +
      (s.resolution_note ? '<p class="resolution"><strong>Resolution:</strong> ' + esc(s.resolution_note) + '</p>' : '') +
      '</div>' + picker + '</div>';
  }).join('') || '<p class="muted">No support requests yet.</p>';
}

function load_support() {
  return api('GET', '/api/admin/support')
    .then(function (data) { support_requests = data; render_support(); })
    .catch(function (err) { support_list.innerHTML = '<p class="error">' + esc(err.message) + '</p>'; });
}

// UPDATE: assign (or reassign) a request
support_list.addEventListener('submit', function (event) {
  event.preventDefault();
  var form = event.target;
  var therapist_id = form.elements['therapist_id'].value;
  if (!therapist_id) { show_toast('Choose a therapist first'); return; }
  api('PUT', '/api/admin/support/' + form.getAttribute('data-assign') + '/assign', { therapist_id: Number(therapist_id) })
    .then(function () { show_toast('Request assigned'); return load_support(); })
    .catch(function (err) { show_toast(err.message); });
});

// redraw the table whenever a filter changes
user_filters.addEventListener('input', render_table);
user_filters.addEventListener('submit', function (event) { event.preventDefault(); });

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

// first draw when the page opens (support needs the therapist list from load_users)
load_users().then(load_support);
