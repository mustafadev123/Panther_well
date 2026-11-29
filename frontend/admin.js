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

// Georgia's official licence lookup (Secretary of State); other states have their own board sites
var GA_LOOKUP = 'https://verify.sos.ga.gov/verification/';

// true for gsu.edu and its sub-domains, like student.gsu.edu
function is_gsu_email(email) {
  return /@([a-z0-9-]+\.)*gsu\.edu$/i.test(email || '');
}

// what the admin checks before approving: the licence, where to verify it, and the e-mail domain
function license_checks(u) {
  var license = u.license_number
    ? '<span class="check-item">Licence: <strong>' + esc(u.license_type) + ' ' + esc(u.license_number) + '</strong> (' + esc(u.license_state) + ')</span>' +
      (u.license_state === 'GA'
        ? '<a class="check-item" href="' + GA_LOOKUP + '" target="_blank" rel="noopener">Look it up on the Georgia licence site</a>'
        : '<span class="check-item muted">Check it with the ' + esc(u.license_state) + ' licensing board</span>')
    : '<span class="check-item check-bad">No licence on file, cannot be approved</span>';
  var email = is_gsu_email(u.email)
    ? '<span class="check-item check-good">GSU e-mail address</span>'
    : '<span class="check-item check-warn">Not a GSU e-mail address</span>';
  return '<div class="license-checks">' + license + email + '</div>';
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
          ${license_checks(u)}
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
      load_overview();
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
      load_overview();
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
  var open_support = support_requests.filter(function (s) { return s.status === 'open'; }).length;
  document.querySelector('#count_support').textContent = open_support;
  set_badge('#badge_support', open_support);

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


/* ---------- tabs ---------- */
// the tab is kept in the address (#support, #moderation...) so a refresh or a link opens the same tab

var TABS = ['overview', 'support', 'moderation', 'accounts'];

function show_tab(name, focus) {
  if (TABS.indexOf(name) === -1) name = 'overview';
  TABS.forEach(function (t) {
    var tab = document.querySelector('#tab_' + t);
    var on = t === name;
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
    document.querySelector('#panel_' + t).hidden = !on;
    if (on && focus) tab.focus();
  });
  if (location.hash !== '#' + name) history.replaceState(null, '', '#' + name);
  // charts measure their width, so draw them again once their tab is showing
  if (name === 'overview') document.querySelectorAll('.bar-chart').forEach(draw_bars);
}

document.querySelector('.tabs').addEventListener('click', function (event) {
  var tab = event.target.closest('[data-tab]');
  if (tab) show_tab(tab.getAttribute('data-tab'));
});

// arrow keys move between tabs, like a desktop tab bar
document.querySelector('.tabs').addEventListener('keydown', function (event) {
  var at = TABS.indexOf(document.activeElement.getAttribute('data-tab'));
  if (at === -1) return;
  if (event.key === 'ArrowRight') { show_tab(TABS[(at + 1) % TABS.length], true); event.preventDefault(); }
  if (event.key === 'ArrowLeft') { show_tab(TABS[(at + TABS.length - 1) % TABS.length], true); event.preventDefault(); }
});

window.addEventListener('hashchange', function () { show_tab(location.hash.slice(1)); });
show_tab(location.hash.slice(1));

function set_badge(id, n) {
  var badge = document.querySelector(id);
  badge.hidden = !n;
  badge.textContent = n;
}

/* ---------- moderation queue ---------- */

var mod_list = document.querySelector('#mod_list');
var mod_items = [];
var REASON_LABELS = { harassment: 'Harassment', hate: 'Hate', 'self-harm': 'Someone may be in danger', spam: 'Spam',
                      misinformation: 'Harmful advice', other: 'Other' };
var ACTION_LABELS = { hide: 'Hid', unhide: 'Unhid', lock: 'Locked', unlock: 'Unlocked', dismiss: 'Dismissed reports on',
                      'delete': 'Deleted', 'auto-hide': 'Auto-hid', disable_author: 'Disabled the account of' };

function mod_card(it) {
  var badges = '<span class="tag">' + (it.type === 'post' ? (it.repost_of ? 'Repost' : 'Post') : 'Comment') + '</span>' +
    (it.crisis ? ' <span class="urgency urgency-urgent">Crisis words</span>' : '') +
    (it.open_reports ? ' <span class="urgency urgency-high">' + it.open_reports + (it.open_reports === 1 ? ' report' : ' reports') + '</span>' : '') +
    (it.is_hidden ? ' <span class="tag">' + pw_icon('eye_off', 13) + ' Hidden' + (it.hidden_reason === 'reports' ? ' by reports' : '') + '</span>' : '') +
    (it.is_locked ? ' <span class="tag tag-lock">' + pw_icon('lock', 13) + ' Locked</span>' : '');
  var reports = it.reports.map(function (r) {
    return '<li><strong>' + REASON_LABELS[r.reason] + '</strong> <span class="muted">from ' + esc(r.reporter.trim()) + '</span>' +
      (r.details ? ': ' + esc(r.details) : '') + '</li>';
  }).join('');
  var key = 'data-type="' + it.type + '" data-id="' + it.id + '"';
  var actions =
    (it.open_reports || it.crisis ? '<button class="toggle-btn" type="button" data-act="dismiss" ' + key + '>' + (it.crisis && !it.open_reports ? 'Mark reviewed' : 'Dismiss reports') + '</button>' : '') +
    '<button class="toggle-btn" type="button" data-act="' + (it.is_hidden ? 'unhide' : 'hide') + '" ' + key + '>' + (it.is_hidden ? 'Unhide' : 'Hide') + '</button>' +
    (it.type === 'post' && !it.repost_of ? '<button class="toggle-btn" type="button" data-act="' + (it.is_locked ? 'unlock' : 'lock') + '" ' + key + '>' + (it.is_locked ? 'Unlock' : 'Lock comments') + '</button>' : '') +
    '<button class="danger-btn" type="button" data-act="delete" ' + key + '>Delete</button>' +
    (it.author_role !== 'admin' && it.author_status === 'active' ? '<button class="danger-btn" type="button" data-act="disable_author" ' + key + '>Disable author</button>' : '');
  return '<article class="mod-item' + (it.crisis ? ' is-crisis' : '') + '">' +
    '<div class="mod-head">' + badges + '</div>' +
    '<p class="mod-title"><strong>' + (it.type === 'comment' ? 'Comment on "' + esc(it.title) + '"' : esc(it.title || '(repost)')) + '</strong></p>' +
    '<p class="entry-body">' + esc(it.body) + '</p>' +
    '<p class="muted small">By ' + esc(it.author) + (it.is_anonymous ? ' (posted anonymously)' : '') +
    (it.author_status !== 'active' ? ' &middot; account ' + it.author_status : '') + ' &middot; ' +
    new Date(it.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) +
    ' &middot; <a href="/forum.html">Open forum</a></p>' +
    (reports ? '<ul class="report-list">' + reports + '</ul>' : '') +
    (it.crisis ? '<p class="mod-banner crisis small">' + pw_icon('support', 14) + 'Consider reaching out to this student directly, or assigning a therapist through Support.</p>' : '') +
    '<div class="row-actions">' + actions + '</div></article>';
}

function load_moderation() {
  return Promise.all([api('GET', '/api/admin/moderation'), api('GET', '/api/admin/moderation/log')])
    .then(function (r) {
      var data = r[0];
      mod_items = data.items;
      var open = mod_items.filter(function (i) { return i.crisis || i.open_reports; }).length;
      document.querySelector('#count_moderation').textContent = open;
      set_badge('#badge_moderation', open);
      document.querySelector('#mod_summary').innerHTML =
        '<span class="chip">' + data.counts.crisis + ' crisis-flagged</span><span class="chip">' + data.counts.reported +
        ' reported</span><span class="chip">' + data.counts.hidden + ' hidden</span>';
      mod_list.innerHTML = mod_items.map(mod_card).join('') ||
        '<p class="empty">' + pw_icon('admin', 28) + '<br>Nothing to review. Reported and crisis-flagged posts will show up here.</p>';
      document.querySelector('#mod_log').innerHTML = r[1].map(function (l) {
        return '<tr><td>' + new Date(l.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) +
          '</td><td>' + esc(l.admin_name) + '</td><td>' + (ACTION_LABELS[l.action] || esc(l.action)) + '</td><td>' + l.target_type + ' #' + l.target_id +
          '</td><td class="wrap-cell">' + esc(l.note || '') + '</td></tr>';
      }).join('') || '<tr><td colspan="5" class="muted">No moderation actions yet.</td></tr>';
    })
    .catch(function (err) { mod_list.innerHTML = '<p class="error">' + esc(err.message) + '</p>'; });
}

mod_list.addEventListener('click', function (event) {
  var b = event.target.closest('[data-act]');
  if (!b) return;
  var act = b.getAttribute('data-act'), type = b.getAttribute('data-type'), id = b.getAttribute('data-id');
  var it = mod_items.filter(function (x) { return x.type === type && String(x.id) === id; })[0];
  var request;
  if (act === 'delete') {
    if (!confirm('Delete this ' + type + ' for good?')) return;
    request = api('DELETE', '/api/forum/' + (type === 'post' ? 'posts/' : 'comments/') + id);
  } else {
    if (act === 'disable_author' && !confirm('Disable the account of ' + it.author + '? They will be logged out and cannot log in until an admin turns it back on.')) return;
    request = api('PUT', '/api/admin/moderation/' + type + '/' + id, { action: act });
  }
  b.disabled = true;
  var done = { dismiss: 'Reports dismissed', hide: 'Hidden', unhide: 'Visible again', lock: 'Comments locked', unlock: 'Comments unlocked',
               'delete': 'Deleted', disable_author: 'Account disabled' };
  request
    .then(function () {
      show_toast(done[act]);
      var reloads = [load_moderation()];
      if (act === 'disable_author') reloads.push(load_users());
      return Promise.all(reloads);
    })
    .catch(function (err) { show_toast(err.message); b.disabled = false; });
});

// first draw when the page opens (support needs the therapist list from load_users)
/* ---------- overview charts ---------- */
// GET /api/admin/stats gives 8 weeks of sign-ups and bookings, open support by urgency, and a few totals

// one bar per week, one colour, hover (or tap) a bar for its exact number
function bar_chart(title, rows, noun) {
  var id = 'chart_' + Math.random().toString(36).slice(2, 8);
  var total = rows.reduce(function (s, r) { return s + r.value; }, 0);
  return '<article class="panel chart-card"><h3>' + title + '</h3>' +
    '<p class="muted small">' + total + ' ' + noun + ' in the last 8 weeks</p>' +
    '<div class="bar-chart" id="' + id + '" data-rows=\'' + JSON.stringify(rows).replace(/'/g, '&#39;') + '\' data-noun="' + noun + '"></div></article>';
}

function draw_bars(box) {
  var rows = JSON.parse(box.getAttribute('data-rows'));
  var noun = box.getAttribute('data-noun');
  var W = Math.max(260, box.clientWidth), H = 190;
  var m = { left: 30, right: 6, top: 12, bottom: 26 };
  var max = Math.max(4, Math.max.apply(null, rows.map(function (r) { return r.value; })));
  var step = Math.ceil(max / 4);
  max = step * 4;
  var slot = (W - m.left - m.right) / rows.length;
  var bw = Math.max(6, slot - 8); // leaves a gap between bars
  var y = function (v) { return m.top + (1 - v / max) * (H - m.top - m.bottom); };
  var svg = '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' +
    rows.map(function (r) { return r.label + ': ' + r.value; }).join(', ') + '">';
  for (var t = 0; t <= max; t += step) {
    svg += '<line class="grid" x1="' + m.left + '" x2="' + (W - m.right) + '" y1="' + y(t) + '" y2="' + y(t) + '"/>' +
           '<text class="axis" x="' + (m.left - 6) + '" y="' + (y(t) + 4) + '" text-anchor="end">' + t + '</text>';
  }
  rows.forEach(function (r, i) {
    var x = m.left + i * slot + (slot - bw) / 2;
    var top = y(r.value), base = y(0);
    var h = base - top;
    // a bar with 4px rounded top corners, flat on the baseline
    if (h > 0) {
      var rr = Math.min(4, h, bw / 2);
      svg += '<path class="bar" d="M' + x + ' ' + base + 'V' + (top + rr) + 'Q' + x + ' ' + top + ' ' + (x + rr) + ' ' + top +
        'H' + (x + bw - rr) + 'Q' + (x + bw) + ' ' + top + ' ' + (x + bw) + ' ' + (top + rr) + 'V' + base + 'Z"/>';
    }
    // a taller invisible target so thin bars are easy to hover
    svg += '<rect class="bar-hit" data-i="' + i + '" x="' + (m.left + i * slot) + '" y="' + m.top + '" width="' + slot + '" height="' + (H - m.top - m.bottom) + '" fill="transparent"/>';
    if (i % 2 === rows.length % 2 || rows.length <= 4)
      svg += '<text class="axis" x="' + (x + bw / 2) + '" y="' + (H - 8) + '" text-anchor="middle">' + r.label + '</text>';
  });
  box.innerHTML = svg + '</svg><div class="chart-tip" hidden></div>';
  var tip = box.querySelector('.chart-tip');
  box.querySelectorAll('.bar-hit').forEach(function (hit) {
    var show = function () {
      var r = rows[Number(hit.getAttribute('data-i'))];
      tip.hidden = false;
      tip.innerHTML = '<strong>Week of ' + r.label + '</strong><br>' + r.value + ' ' + noun;
      var bx = box.getBoundingClientRect(), hx = hit.getBoundingClientRect();
      tip.style.left = Math.min(Math.max(hx.left - bx.left + hx.width / 2, 60), bx.width - 60) + 'px';
    };
    hit.addEventListener('mouseenter', show);
    hit.addEventListener('touchstart', show, { passive: true });
    hit.addEventListener('mouseleave', function () { tip.hidden = true; });
  });
}

function load_overview() {
  return api('GET', '/api/admin/stats')
    .then(function (s) {
      var label = function (d) { return new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
      var signups = s.weeks.map(function (w) { return { label: label(w.start), value: w.signups }; });
      var bookings = s.weeks.map(function (w) { return { label: label(w.start), value: w.bookings }; });
      var max = Math.max(1, Math.max.apply(null, s.support_by_urgency.map(function (u) { return u.count; })));
      var urgency = '<article class="panel chart-card"><h3>Open support by urgency</h3>' +
        '<p class="muted small">Requests not resolved yet</p><ul class="meter-list">' +
        s.support_by_urgency.map(function (u) {
          return '<li><span class="meter-label">' + u.urgency.charAt(0).toUpperCase() + u.urgency.slice(1) + '</span>' +
            '<span class="meter"><span class="meter-fill urgency-fill-' + u.urgency + '" style="width:' + (u.count / max * 100) + '%"></span></span>' +
            '<span class="meter-value">' + u.count + '</span></li>';
        }).join('') + '</ul><a class="link-btn" href="#support">Go to support requests</a></article>';
      var t = s.totals;
      var now = '<article class="panel chart-card"><h3>Right now</h3><dl class="now-list">' +
        '<div><dt>Upcoming confirmed sessions</dt><dd>' + t.upcoming_sessions + '</dd></div>' +
        '<div><dt>Booking requests waiting</dt><dd>' + t.waiting_requests + '</dd></div>' +
        '<div><dt>Upcoming events</dt><dd>' + t.upcoming_events + '</dd></div>' +
        '<div><dt>Forum posts this week</dt><dd>' + t.posts_this_week + '</dd></div></dl></article>';
      document.querySelector('#overview_charts').innerHTML =
        bar_chart('New accounts per week', signups, 'new accounts') +
        bar_chart('Sessions booked per week', bookings, 'bookings') + urgency + now;
      document.querySelectorAll('.bar-chart').forEach(draw_bars);
    })
    .catch(function (err) { document.querySelector('#overview_charts').innerHTML = '<p class="error">' + esc(err.message) + '</p>'; });
}

var bars_timer = null;
window.addEventListener('resize', function () {
  clearTimeout(bars_timer);
  bars_timer = setTimeout(function () { document.querySelectorAll('.bar-chart').forEach(draw_bars); }, 150);
});

load_users().then(load_support);
load_moderation();
load_overview();
