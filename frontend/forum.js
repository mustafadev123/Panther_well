/* ==========================================================
   forum.js
   Runs the community forum. Reading needs no login; every
   change goes through /api/forum and the server checks that
   you are logged in (and that the post or comment is yours,
   unless you are an admin). If a visitor somehow presses a
   button, the server's "You must be logged in" is shown.
     posts     GET / POST /api/forum/posts, PUT / DELETE /api/forum/posts/:id
     reposts   POST /api/forum/posts/:id/repost
     likes     POST / DELETE /api/forum/posts/:id/like
     comments  GET / POST /api/forum/posts/:id/comments, PUT / DELETE /api/forum/comments/:id
   ========================================================== */

var posts = [];
var logged_in = false;
// posts whose comments are open, and the comments loaded for them
var open_comments = {};
// what the popup is doing: { mode: 'repost' | 'edit', post }
var dialog_state = null;

var posts_box = document.querySelector('#posts');
var post_count = document.querySelector('#post_count');
var post_form = document.querySelector('#post_form');
var post_error = document.querySelector('#post_error');
var forum_filters = document.querySelector('#forum_filters');
var dialog = document.querySelector('#post_dialog');
var dialog_form = document.querySelector('#dialog_form');
var dialog_error = document.querySelector('#dialog_error');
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

// "3 hours ago", "2 days ago", or a date for older posts
function time_ago(timestamp) {
  var seconds = (Date.now() - new Date(timestamp)) / 1000;
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return Math.floor(seconds / 60) + ' min ago';
  if (seconds < 86400) return Math.floor(seconds / 3600) + (seconds < 7200 ? ' hour ago' : ' hours ago');
  if (seconds < 7 * 86400) return Math.floor(seconds / 86400) + (seconds < 2 * 86400 ? ' day ago' : ' days ago');
  return new Date(timestamp).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

// "Jordan L." plus a small badge for therapists and admins
function byline(author, role, timestamp, edited) {
  var badge = role === 'therapist' ? ' <span class="badge badge-active">Therapist</span>'
            : role === 'admin' ? ' <span class="badge">GSU Wellness</span>' : '';
  return '<strong>' + esc(author) + '</strong>' + badge +
         ' <span class="muted small">&middot; ' + time_ago(timestamp) + (edited ? ' &middot; edited' : '') + '</span>';
}

/* ---------- drawing posts ---------- */

function post_card(p) {
  var head, content;
  if (p.repost_of) {
    var o = p.repost_of;
    head = '<p class="repost-line">&#8635; ' + byline(p.author, p.author_role, p.created_at, p.edited) + ' reposted</p>';
    content = (p.body ? '<p class="post-body">' + esc(p.body) + '</p>' : '') +
      '<blockquote class="quoted-post"><p class="post-meta">' + byline(o.author, o.author_role, o.created_at, false) +
      ' <span class="tag">' + esc(o.category) + '</span></p>' +
      '<h3>' + esc(o.title) + '</h3><p class="post-body">' + esc(o.body) + '</p></blockquote>';
  } else {
    head = '<p class="post-meta">' + byline(p.author, p.author_role, p.created_at, p.edited) +
           ' <span class="tag">' + esc(p.category) + '</span></p>';
    content = '<h3>' + esc(p.title) + '</h3><p class="post-body">' + esc(p.body) + '</p>';
  }

  var id = p.post_id;
  var owner = (p.mine ? '<button class="link-btn" type="button" data-edit="' + id + '">Edit</button>' : '') +
              (p.can_delete ? '<button class="link-btn danger-link" type="button" data-delete="' + id + '">Delete</button>' : '');
  var comments_open = Boolean(open_comments[id]);

  return `
    <article class="post" data-post="${id}">
      ${head}
      ${content}
      <div class="post-actions">
        <button class="action-btn${p.liked ? ' is-on' : ''}" type="button" data-like="${id}" aria-pressed="${p.liked}">
          ${p.liked ? '&#9829;' : '&#9825;'} ${p.like_count} <span class="visually-hidden">likes</span></button>
        <button class="action-btn${comments_open ? ' is-on' : ''}" type="button" data-comments="${id}" aria-expanded="${comments_open}">
          &#128172; ${p.comment_count} <span class="visually-hidden">comments</span></button>
        <button class="action-btn${p.reposted ? ' is-on' : ''}" type="button" data-repost="${id}">
          &#8635; ${p.repost_of ? '' : p.repost_count} <span class="visually-hidden">reposts</span></button>
        <span class="post-owner">${owner}</span>
      </div>
      <div class="comments" ${comments_open ? '' : 'hidden'}>${comments_open ? comments_html(id) : ''}</div>
    </article>`;
}

function comments_html(post_id) {
  var list = open_comments[post_id];
  if (list === 'loading') return '<p class="muted small">Loading comments...</p>';
  var html = list.map(function (c) {
    var owner = (c.mine ? '<button class="link-btn" type="button" data-edit-comment="' + c.comment_id + '">Edit</button>' : '') +
                (c.can_delete ? '<button class="link-btn danger-link" type="button" data-delete-comment="' + c.comment_id + '">Delete</button>' : '');
    return '<div class="comment" data-comment="' + c.comment_id + '">' +
           '<p class="post-meta">' + byline(c.author, c.author_role, c.created_at, c.edited) + ' ' + owner + '</p>' +
           '<p class="post-body">' + esc(c.body) + '</p></div>';
  }).join('') || '<p class="muted small">No comments yet.</p>';

  if (logged_in)
    html += '<form class="comment-form" data-comment-form="' + post_id + '">' +
            '<label class="field"><span class="visually-hidden">Write a comment</span>' +
            '<textarea name="body" rows="2" maxlength="2000" placeholder="Write a supportive comment"></textarea></label>' +
            '<div class="comment-form-row"><label class="check"><input type="checkbox" name="is_anonymous"><span>Anonymous</span></label>' +
            '<button class="primary-btn" type="submit">Comment</button></div></form>';
  else
    html += '<p class="muted small"><a href="/login.html">Log in</a> to comment.</p>';
  return html;
}

function render() {
  var f = forum_filters.elements;
  var search = f['search'].value.trim().toLowerCase();
  var category = f['category'].value;
  var list = posts.filter(function (p) {
    var main = p.repost_of || p;
    if (category !== 'all' && main.category !== category) return false;
    if (search && (main.title + ' ' + main.body + ' ' + p.body).toLowerCase().indexOf(search) === -1) return false;
    return true;
  });
  if (f['sort'].value === 'liked') list.sort(function (a, b) { return b.like_count - a.like_count; });
  if (f['sort'].value === 'discussed') list.sort(function (a, b) { return b.comment_count - a.comment_count; });

  posts_box.innerHTML = list.map(post_card).join('') || '<p class="empty">No posts match that search yet.</p>';
  post_count.textContent = list.length === posts.length ? posts.length + ' posts' : 'Showing ' + list.length + ' of ' + posts.length + ' posts';
}

// READ: all posts
function load_posts() {
  return api('GET', '/api/forum/posts')
    .then(function (data) {
      posts = data.posts;
      logged_in = data.loggedIn;
      post_form.hidden = !logged_in;
      document.querySelector('#guest_notice').hidden = logged_in;
      render();
    })
    .catch(function (err) { post_count.textContent = err.message; });
}

// READ: the comments on one post
function load_comments(post_id) {
  return api('GET', '/api/forum/posts/' + post_id + '/comments')
    .then(function (data) { open_comments[post_id] = data; })
    .catch(function (err) { open_comments[post_id] = []; show_toast(err.message); });
}

// reloads posts and any open comments, then redraws
function refresh() {
  var ids = Object.keys(open_comments);
  return Promise.all([load_posts()].concat(ids.map(load_comments))).then(render);
}

function find_post(id) {
  return posts.filter(function (p) { return p.post_id === id; })[0];
}

/* ---------- new post ---------- */

// CREATE
post_form.addEventListener('submit', function (event) {
  event.preventDefault();
  var el = post_form.elements;
  post_error.textContent = '';
  api('POST', '/api/forum/posts', {
    title: el['title'].value, body: el['body'].value, category: el['category'].value, is_anonymous: el['is_anonymous'].checked
  })
    .then(function () { post_form.reset(); show_toast('Posted'); return refresh(); })
    .catch(function (err) { post_error.textContent = err.message; });
});

/* ---------- repost / edit popup ---------- */

function open_dialog(mode, post) {
  dialog_state = { mode: mode, post: post };
  var el = dialog_form.elements;
  var is_repost_text = mode === 'repost' || Boolean(post.repost_of);
  dialog_form.reset();
  dialog_error.textContent = '';
  document.querySelector('#post_dialog_title').textContent = mode === 'repost' ? 'Repost to the forum' : 'Edit your post';
  document.querySelector('#dialog_post_fields').hidden = is_repost_text;
  document.querySelector('#dialog_body_label').textContent = is_repost_text ? 'Add a thought (optional)' : 'Post';
  document.querySelector('#dialog_save').textContent = mode === 'repost' ? 'Repost' : 'Save changes';

  var original = mode === 'repost' ? (post.repost_of || post) : post.repost_of;
  document.querySelector('#dialog_quote').innerHTML = original
    ? '<blockquote class="quoted-post"><h3>' + esc(original.title) + '</h3><p class="post-body">' + esc(original.body) + '</p></blockquote>' : '';

  if (mode === 'edit') {
    el['title'].value = post.title;
    el['category'].value = post.category;
    el['body'].value = post.body;
    el['is_anonymous'].checked = post.is_anonymous;
  }
  dialog.showModal();
}

document.querySelector('#dialog_close').addEventListener('click', function () { dialog.close(); });

// CREATE (repost) or UPDATE (edit)
dialog_form.addEventListener('submit', function (event) {
  event.preventDefault();
  var el = dialog_form.elements;
  var body = { title: el['title'].value, body: el['body'].value, category: el['category'].value, is_anonymous: el['is_anonymous'].checked };
  var p = dialog_state.post;
  var request = dialog_state.mode === 'repost'
    ? api('POST', '/api/forum/posts/' + p.post_id + '/repost', body)
    : api('PUT', '/api/forum/posts/' + p.post_id, body);
  request
    .then(function () { dialog.close(); show_toast(dialog_state.mode === 'repost' ? 'Reposted' : 'Post updated'); return refresh(); })
    .catch(function (err) { dialog_error.textContent = err.message; });
});

/* ---------- buttons on posts and comments ---------- */

posts_box.addEventListener('click', function (event) {
  var b = event.target.closest('button');
  if (!b) return;
  var get = function (name) { return Number(b.getAttribute(name)); };

  if (b.hasAttribute('data-like')) {
    var lp = find_post(get('data-like'));
    api(lp.liked ? 'DELETE' : 'POST', '/api/forum/posts/' + lp.post_id + '/like')
      .then(refresh).catch(function (err) { show_toast(err.message); });
    return;
  }

  if (b.hasAttribute('data-comments')) {
    var cid = get('data-comments');
    if (open_comments[cid]) { delete open_comments[cid]; render(); return; }
    open_comments[cid] = 'loading';
    render();
    load_comments(cid).then(render);
    return;
  }

  if (b.hasAttribute('data-repost')) {
    // visitors get the server's own answer, which proves the server is checking
    if (!logged_in) { api('POST', '/api/forum/posts/' + get('data-repost') + '/repost', {}).catch(function (err) { show_toast(err.message); }); return; }
    open_dialog('repost', find_post(get('data-repost')));
    return;
  }

  if (b.hasAttribute('data-edit')) { open_dialog('edit', find_post(get('data-edit'))); return; }

  if (b.hasAttribute('data-delete')) {
    var dp = find_post(get('data-delete'));
    var label = dp.repost_of ? 'this repost' : '"' + dp.title + '"';
    if (!confirm('Delete ' + label + '? Its comments, likes and reposts will be deleted too.')) return;
    api('DELETE', '/api/forum/posts/' + dp.post_id)
      .then(function () { delete open_comments[dp.post_id]; show_toast('Post deleted'); return refresh(); })
      .catch(function (err) { show_toast(err.message); });
    return;
  }

  if (b.hasAttribute('data-delete-comment')) {
    if (!confirm('Delete this comment?')) return;
    api('DELETE', '/api/forum/comments/' + get('data-delete-comment'))
      .then(function () { show_toast('Comment deleted'); return refresh(); })
      .catch(function (err) { show_toast(err.message); });
    return;
  }

  // edit a comment in place: swap its text for a small form
  if (b.hasAttribute('data-edit-comment')) {
    var box = b.closest('.comment');
    var post_id = Number(b.closest('.post').getAttribute('data-post'));
    var c = open_comments[post_id].filter(function (x) { return x.comment_id === get('data-edit-comment'); })[0];
    box.innerHTML = '<form class="comment-form" data-save-comment="' + c.comment_id + '">' +
      '<label class="field"><span class="visually-hidden">Edit comment</span><textarea name="body" rows="2" maxlength="2000"></textarea></label>' +
      '<div class="comment-form-row"><label class="check"><input type="checkbox" name="is_anonymous"' + (c.is_anonymous ? ' checked' : '') +
      '><span>Anonymous</span></label><span><button class="toggle-btn" type="button" data-cancel-comment>Cancel</button> ' +
      '<button class="primary-btn" type="submit">Save</button></span></div></form>';
    box.querySelector('textarea').value = c.body;
    box.querySelector('textarea').focus();
    return;
  }

  if (b.hasAttribute('data-cancel-comment')) render();
});

// CREATE a comment, or UPDATE one being edited
posts_box.addEventListener('submit', function (event) {
  var form = event.target;
  event.preventDefault();
  var body = { body: form.elements['body'].value, is_anonymous: form.elements['is_anonymous'].checked };
  var request = form.hasAttribute('data-save-comment')
    ? api('PUT', '/api/forum/comments/' + form.getAttribute('data-save-comment'), body)
    : api('POST', '/api/forum/posts/' + form.getAttribute('data-comment-form') + '/comments', body);
  request
    .then(function () { show_toast(form.hasAttribute('data-save-comment') ? 'Comment updated' : 'Comment added'); return refresh(); })
    .catch(function (err) { show_toast(err.message); });
});

forum_filters.addEventListener('input', render);
forum_filters.addEventListener('submit', function (event) { event.preventDefault(); });

/* ---------- small toast message ---------- */

var toast_timer = null;

function show_toast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toast_timer);
  toast_timer = setTimeout(function () { toast.classList.remove('show'); }, 3000);
}

load_posts();
