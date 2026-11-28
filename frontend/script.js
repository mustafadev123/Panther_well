/* ==========================================================
   script.js
   Theme switcher, shared by every page on the site.
   Idea comes from the dev.to dark theme tutorial: toggle a
   class on the body, then remember the choice in localStorage.
   ========================================================== */

// the key we use to save the theme in the browser
var THEME_KEY = 'website_theme';

// grab the button so we can listen for clicks on it
var theme_toggler = document.querySelector('#theme_toggler');

// keeps the button text and aria state in sync with the current theme
// a moon to switch to dark, a sun to switch back to light
var MOON_ICON = '<svg class="icon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
var SUN_ICON = '<svg class="icon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';

function update_button() {
  var is_dark = document.body.classList.contains('dark_mode');
  theme_toggler.innerHTML = (is_dark ? SUN_ICON : MOON_ICON) + '<span>' + (is_dark ? 'Light mode' : 'Dark mode') + '</span>';
  theme_toggler.setAttribute('aria-label', is_dark ? 'Switch to light mode' : 'Switch to dark mode');
  theme_toggler.title = is_dark ? 'Switch to light mode' : 'Switch to dark mode'; // tooltip, since only the icon shows on wide screens
  theme_toggler.setAttribute('aria-pressed', is_dark);
}

// look up the saved theme and put it on the page
function retrieve_theme() {
  var theme = null;

  // some browsers block storage (private mode, strict settings), so be careful
  try {
    theme = localStorage.getItem(THEME_KEY);
  } catch (e) {
    theme = null;
  }

  // nothing saved yet means we keep the default light look
  if (theme !== null) {
    document.body.classList.remove('default', 'dark_mode');
    document.body.classList.add(theme);
  }
  update_button();
}

// remember what the student picked so it survives a reload
function save_theme() {
  var value = document.body.classList.contains('dark_mode') ? 'dark_mode' : 'default';
  try {
    localStorage.setItem(THEME_KEY, value);
  } catch (e) {
    // if saving fails the theme still works, it just will not stick
  }
}

// flip the theme whenever the button is clicked
theme_toggler.addEventListener('click', function () {
  document.body.classList.toggle('dark_mode');
  save_theme();
  update_button();
});

// if the theme changes in another tab, follow along here
window.addEventListener('storage', function () {
  retrieve_theme();
}, false);

// run once on load so the saved theme shows up right away
retrieve_theme();

/* ----------------------------------------------------------
   Icons
   One small set of line icons (24 x 24, drawn with the text
   colour) used in the nav, buttons and empty states.
   ---------------------------------------------------------- */
var ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  therapists: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  wellness: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  journal: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
  events: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  forum: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  support: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/><path d="m4.93 4.93 4.24 4.24M14.83 14.83l4.24 4.24M14.83 9.17l4.24-4.24M4.93 19.07l4.24-4.24"/>',
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  admin: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  profile: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  login: '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3"/>',
  register: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  eye_off: '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61M2 2l20 20"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  sparkle: '<path d="M12 3l1.9 5.8L20 10.7l-6.1 1.9L12 18.5l-1.9-5.9L4 10.7l6.1-1.9z"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>'
};

// returns an inline SVG icon; aria-hidden because the text next to it already says what it is
function pw_icon(name, size) {
  var s = size || 18;
  return '<svg class="icon" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
         'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
}

/* ----------------------------------------------------------
   Navigation and logged in state
   Asks the server who is logged in, then draws the right links
   for that role (or for a visitor who is not logged in), plus a
   greeting, Profile and Log out. The server decides who can
   open each page; this only decides which links to show.
   ---------------------------------------------------------- */

// the main links for each kind of visitor (backend/servermysqlsimple.js has the same lists for /profile)
var NAV_LINKS = {
  student: [['/index.html', 'Home', 'home'], ['/appointments.html', 'Therapists', 'therapists'], ['/wellness.html', 'Wellness', 'wellness'],
            ['/journal.html', 'Journal', 'journal'], ['/events.html', 'Events', 'events'], ['/forum.html', 'Forum', 'forum'],
            ['/support.html', 'Support', 'support']],
  therapist: [['/therapist.html', 'Dashboard', 'dashboard'], ['/events.html', 'Events', 'events'], ['/forum.html', 'Forum', 'forum']],
  admin: [['/admin.html', 'Admin', 'admin'], ['/events.html', 'Events', 'events'], ['/forum.html', 'Forum', 'forum']],
  guest: [['/events.html', 'Events', 'events'], ['/forum.html', 'Forum', 'forum'], ['/login.html', 'Log in', 'login'],
          ['/register.html', 'Register', 'register']]
};

// makes one nav link with its icon, underlined when it is the page we are on
function nav_link(href, text, icon) {
  var a = document.createElement('a');
  a.href = href;
  a.innerHTML = pw_icon(icon, 17) + '<span></span>';
  a.querySelector('span').textContent = text;
  if (window.location.pathname === href) a.setAttribute('aria-current', 'page');
  return a;
}

// on narrow screens the nav folds away behind a Menu button
function add_menu_button() {
  var header = document.querySelector('.site-header');
  var nav = document.querySelector('.nav');
  if (!header || !nav || header.querySelector('.menu-btn')) return;
  nav.id = nav.id || 'main_nav';
  var button = document.createElement('button');
  button.type = 'button';
  button.className = 'menu-btn';
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', nav.id);
  button.innerHTML = pw_icon('menu', 20) + '<span>Menu</span>';
  button.addEventListener('click', function () {
    var open = header.classList.toggle('nav-open');
    button.setAttribute('aria-expanded', String(open));
    button.innerHTML = pw_icon(open ? 'close' : 'menu', 20) + '<span>' + (open ? 'Close' : 'Menu') + '</span>';
  });
  header.insertBefore(button, nav);
}

// the person who is logged in, filled in once /me answers (pages can listen for 'pw:user')
var PW_USER = null;

// user is what /me sent back: { username, name, role }, or { username: null } for a visitor
function update_nav(user) {
  PW_USER = user;
  // any element with data-user-name shows the user's first name (used in page headings)
  document.querySelectorAll('[data-user-name]').forEach(function (el) {
    if (user.name) el.textContent = user.name;
  });
  document.dispatchEvent(new CustomEvent('pw:user', { detail: user }));

  var nav = document.querySelector('.nav');
  if (!nav) return;

  var links = NAV_LINKS[user.username ? user.role : 'guest'] || [];
  nav.innerHTML = '';
  links.forEach(function (link) { nav.appendChild(nav_link(link[0], link[1], link[2])); });

  if (!user.username) return; // visitors just get the public links

  // textContent, not innerHTML, so a strange name cannot inject html
  var greeting = document.createElement('span');
  greeting.className = 'greeting';
  greeting.textContent = 'Hi, ' + user.name;
  nav.appendChild(greeting);
  nav.appendChild(nav_link('/profile', 'Profile', 'profile'));
  nav.appendChild(nav_link('/logout', 'Log out', 'logout'));
}

add_menu_button();

// fetch fails if the page was opened as a file instead of through the server, that is fine
fetch('/me')
  .then(function (response) { return response.json(); })
  .then(function (data) { update_nav(data); })
  .catch(function () {});

/* ----------------------------------------------------------
   Wellness score, shared by the student pages and the
   therapist's view of shared data.
   Sleep 40 points, exercise 20, meditation 15, low stress 25.
   ---------------------------------------------------------- */
function pw_score(log) {
  var hours = Number(log.sleep_hours);
  var sleep;
  if (hours < 7) sleep = (hours / 7) * 40;          // too little sleep
  else if (hours <= 9) sleep = 40;                   // 7 to 9 hours is the goal
  else sleep = Math.max(0, 40 - (hours - 9) * 10);   // a lot more than 9 also loses points
  var exercise = Math.min(Number(log.exercise_minutes) / 30, 1) * 20;
  var meditation = Math.min(Number(log.meditation_minutes) / 10, 1) * 15;
  var stress = ((10 - Number(log.stress_level)) / 9) * 25;
  return Math.round(sleep + exercise + meditation + stress);
}

// the word and colour that go with a score (the word is always shown, so colour is never the only signal)
function pw_band(score) {
  if (score >= 80) return { label: 'Great', cls: 'good' };
  if (score >= 60) return { label: 'Good', cls: 'good' };
  if (score >= 40) return { label: 'Fair', cls: 'fair' };
  return { label: 'Low', cls: 'low' };
}

/* ----------------------------------------------------------
   Score ring: a circular gauge that fills to the score
   ---------------------------------------------------------- */
function pw_ring(score, size, caption) {
  var s = size || 140;
  var stroke = Math.max(8, Math.round(s / 12));
  var r = (s - stroke) / 2;
  var c = 2 * Math.PI * r;
  var has = score !== null && score !== undefined && !isNaN(score);
  var value = has ? Math.max(0, Math.min(100, score)) : 0;
  var band = has ? pw_band(value) : { label: 'No data', cls: 'none' };
  var offset = c * (1 - value / 100);
  return '<div class="ring ring-' + band.cls + '" style="width:' + s + 'px;height:' + s + 'px" role="img" aria-label="' +
    (has ? 'Wellness score ' + value + ' out of 100, ' + band.label : 'No wellness score yet') + '">' +
    '<svg width="' + s + '" height="' + s + '" viewBox="0 0 ' + s + ' ' + s + '" aria-hidden="true">' +
    '<circle class="ring-track" cx="' + s / 2 + '" cy="' + s / 2 + '" r="' + r + '" stroke-width="' + stroke + '" fill="none"/>' +
    '<circle class="ring-value" cx="' + s / 2 + '" cy="' + s / 2 + '" r="' + r + '" stroke-width="' + stroke + '" fill="none" ' +
    'stroke-linecap="round" stroke-dasharray="' + c.toFixed(2) + '" stroke-dashoffset="' + offset.toFixed(2) + '" ' +
    'style="--ring-c:' + c.toFixed(2) + ';--ring-off:' + offset.toFixed(2) + '" transform="rotate(-90 ' + s / 2 + ' ' + s / 2 + ')"/>' +
    '</svg><div class="ring-center"><span class="ring-score" style="font-size:' + Math.round(s * 0.26) + 'px">' + (has ? value : '-') + '</span>' +
    '<span class="ring-label">' + (caption || band.label) + '</span></div></div>';
}

/* ----------------------------------------------------------
   Sparkline: a tiny line of recent values, last point marked
   ---------------------------------------------------------- */
function pw_sparkline(values, width, height, min, max) {
  var w = width || 140, h = height || 36, pad = 4;
  var missing = function (v) { return v === null || v === undefined; };
  var pts = values.filter(function (v) { return !missing(v); });
  if (pts.length === 0) return '<span class="muted small">No check-ins yet</span>';
  var lo = min === undefined ? Math.min.apply(null, pts) : min;
  var hi = max === undefined ? Math.max.apply(null, pts) : max;
  if (hi === lo) hi = lo + 1;
  var step = values.length > 1 ? (w - pad * 2) / (values.length - 1) : 0;
  var xy = function (v, i) { return [pad + i * step, h - pad - ((v - lo) / (hi - lo)) * (h - pad * 2)]; };

  // the line breaks where a value is missing, so a gap never looks like a trend
  var line = '', pen = false, dots = '', last = null;
  values.forEach(function (v, i) {
    if (missing(v)) { pen = false; return; }
    var p = xy(v, i);
    line += (pen ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1) + ' ';
    pen = true;
    dots += '<circle class="spark-pt" cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="2.5"/>';
    last = p;
  });
  // a soft fill under the line, only when there are no gaps to misrepresent
  var area = '';
  if (pts.length === values.length && values.length >= 4) {
    var first = xy(values[0], 0);
    area = '<path class="spark-area" d="' + line + 'L' + last[0].toFixed(1) + ' ' + (h - pad) + ' L' + first[0].toFixed(1) + ' ' + (h - pad) + ' Z"/>';
  }
  return '<svg class="spark" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true">' +
    area + '<path class="spark-line" d="' + line + '"/>' + dots +
    '<circle class="spark-dot" cx="' + last[0].toFixed(1) + '" cy="' + last[1].toFixed(1) + '" r="4"/></svg>';
}

/* ----------------------------------------------------------
   Mood faces, used by the journal
   ---------------------------------------------------------- */
var MOOD_MOUTHS = {
  great: 'M7.5 13.5c1.8 3 7.2 3 9 0',
  good: 'M8 14.5c1.5 1.6 6.5 1.6 8 0',
  okay: 'M8.5 15h7',
  low: 'M8 16.2c1.5-1.4 6.5-1.4 8 0',
  bad: 'M7.5 17.2c1.8-2.6 7.2-2.6 9 0'
};

function pw_face(mood, size) {
  var s = size || 22;
  return '<svg class="face face-' + mood + '" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/>' +
    '<circle cx="9" cy="9.5" r="1.1" fill="currentColor" stroke="none"/><circle cx="15" cy="9.5" r="1.1" fill="currentColor" stroke="none"/>' +
    '<path d="' + (MOOD_MOUTHS[mood] || MOOD_MOUTHS.okay) + '"/></svg>';
}

/* ----------------------------------------------------------
   Skeleton placeholders shown while a list loads
   ---------------------------------------------------------- */
function pw_skeleton(count) {
  var html = '';
  for (var i = 0; i < (count || 3); i++) {
    html += '<div class="skeleton-card" aria-hidden="true"><span class="sk sk-title"></span><span class="sk sk-line"></span><span class="sk sk-line short"></span></div>';
  }
  return html;
}

// any element marked data-skeleton="3" shows placeholders until the page's own script fills it
document.querySelectorAll('[data-skeleton]').forEach(function (el) {
  if (!el.children.length) el.innerHTML = pw_skeleton(Number(el.getAttribute('data-skeleton')) || 3);
});
