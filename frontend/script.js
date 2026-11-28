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
function update_button() {
  var is_dark = document.body.classList.contains('dark_mode');
  theme_toggler.textContent = is_dark ? 'Switch to light theme' : 'Switch to dark theme';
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
   Navigation and logged in state
   Asks the server who is logged in, then draws the right links
   for that role (or for a visitor who is not logged in), plus a
   greeting, Profile and Log out. The server decides who can
   open each page; this only decides which links to show.
   ---------------------------------------------------------- */

// the main links for each kind of visitor (backend/servermysqlsimple.js has the same lists for /profile)
var NAV_LINKS = {
  student: [['/index.html', 'Home'], ['/appointments.html', 'Therapists'], ['/wellness.html', 'Wellness'],
            ['/journal.html', 'Journal'], ['/events.html', 'Events'], ['/forum.html', 'Forum'], ['/support.html', 'Support']],
  therapist: [['/therapist.html', 'Dashboard'], ['/events.html', 'Events'], ['/forum.html', 'Forum']],
  admin: [['/admin.html', 'Admin'], ['/events.html', 'Events'], ['/forum.html', 'Forum']],
  guest: [['/events.html', 'Events'], ['/forum.html', 'Forum'], ['/login.html', 'Log in'], ['/register.html', 'Register']]
};

// makes one nav link, underlined when it is the page we are on
function nav_link(href, text) {
  var a = document.createElement('a');
  a.href = href;
  a.textContent = text;
  if (window.location.pathname === href) a.setAttribute('aria-current', 'page');
  return a;
}

// user is what /me sent back: { username, name, role }, or { username: null } for a visitor
function update_nav(user) {
  // any element with data-user-name shows the user's first name (used in page headings)
  document.querySelectorAll('[data-user-name]').forEach(function (el) {
    if (user.name) el.textContent = user.name;
  });

  var nav = document.querySelector('.nav');
  if (!nav) return;

  var links = NAV_LINKS[user.username ? user.role : 'guest'] || [];
  nav.innerHTML = '';
  links.forEach(function (link) { nav.appendChild(nav_link(link[0], link[1])); });

  if (!user.username) return; // visitors just get the public links

  // textContent, not innerHTML, so a strange name cannot inject html
  var greeting = document.createElement('span');
  greeting.className = 'greeting';
  greeting.textContent = 'Hi, ' + user.name;
  nav.appendChild(greeting);
  nav.appendChild(nav_link('/profile', 'Profile'));
  nav.appendChild(nav_link('/logout', 'Log out'));
}

// fetch fails if the page was opened as a file instead of through the server, that is fine
fetch('/me')
  .then(function (response) { return response.json(); })
  .then(function (data) { update_nav(data); })
  .catch(function () {});
