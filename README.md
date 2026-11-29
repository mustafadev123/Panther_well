# PantherWell

PantherWell is a mental wellness hub for Georgia State University students. It brings together, in one site:

- wellness tracking and a private journal
- finding a counselor and booking sessions
- campus wellness events
- a peer support forum
- urgent support requests

It's a full-stack web app built with Node.js, Express and MySQL, with plain HTML, CSS and JavaScript on the front end.

There are three kinds of account, and each has its own screens:

| Role | What they can do |
|---|---|
| **Student** | Track wellness and see a score and trends, keep a private journal, find and book therapists, rate past sessions, share wellness data with a therapist, RSVP to events, use the forum, ask for support |
| **Therapist** | Set weekly hours on a grid, accept or decline bookings, keep private session notes with an AI summary, view wellness data students chose to share, resolve support requests assigned to them, edit their public profile |
| **Admin** | Approve or reject therapist sign-ups, manage accounts, assign support requests, create events, moderate the forum, view overview charts |

Visitors who aren't logged in can read events and the forum. Everything else needs a login.

---

## Contents

- [Features](#features)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Setup](#setup)
- [Sample accounts](#sample-accounts)
- [How login and roles work](#how-login-and-roles-work)
- [Database](#database)
- [API reference](#api-reference)
- [Forum moderation](#forum-moderation)
- [AI session summaries](#ai-session-summaries)
- [Security notes](#security-notes)
- [Assignment requirements](#assignment-requirements)

---

## Features

### Students
- **Home dashboard:**
  - greeting by name
  - today's wellness score ring with a 7-day sparkline
  - check-in streak
  - next session, next event, latest support reply and latest journal entry
- **Wellness tracker:**
  - log sleep, exercise, meditation and stress with sliders, with a live score preview as you drag
  - a score out of 100 (Great / Good / Fair / Low)
  - a trend chart over 7 or 30 days, for any measure
  - create, edit and delete check-ins
- **Journal:** private entries with a mood (shown as a face), search and mood filter. Create, edit, delete.
- **Therapists:**
  - filter by topic, language, session type, day and rating
  - star ratings and the next available slot on each card
  - book a slot as a request, change or cancel it, and rate after a past session
- **Wellness sharing:** choose, per therapist, whether they can see your check-ins. Nothing is shared by default.
- **Events:** month calendar, RSVP, add to your calendar (`.ics` file), and a link to the event on PIN.
- **Forum:** post, comment, like and repost, post anonymously, report posts.
- **Support:** send a request with an urgency level. Crisis numbers are shown first.

### Therapists
- A **Today** strip with today's sessions in time order.
- A **weekly hours grid**: click a half hour to offer it, click again to remove it.
- Booking requests to accept or decline. Each one shows how many past sessions you've had with that student, and their wellness score if they share it.
- **Session notes** for each confirmed session, plus an **AI summary** with a Copy button.
- Support requests assigned to you, which you resolve with a note.

### Admins
- An **Overview** tab with charts (new accounts and bookings per week, open support by urgency) and therapists waiting for approval. Each one shows their licence, a link to Georgia's official licence lookup, and whether their e-mail is a GSU address.
- A **Support** tab to assign requests to a therapist.
- A **Moderation** tab with the queue of reported and crisis-flagged forum posts, plus a log of every action.
- An **Accounts** tab to search, change roles and status, or delete.
- Event management on the Events page.

### Everywhere
- Light and dark themes. Your choice is remembered in your browser.
- Works at phone width; the nav folds into a Menu button.
- Loading placeholders, and motion turned off for people who prefer reduced motion.

---

## Tech stack

| Part | Used |
|---|---|
| Server | Node.js 22.9+ (uses `--env-file-if-exists`), Express 4 |
| Sessions | `express-session` (cookie ends when the browser closes) |
| Database | MySQL 8 via `mysql2` |
| Passwords | PBKDF2-SHA512 with a random salt per user (Node's built-in `crypto`) |
| Front end | HTML, CSS and plain JavaScript, no framework or build step |
| Fonts | Inter and Space Grotesk (Google Fonts) |
| AI | OpenAI Chat Completions API (optional) |

---

## Project structure

```
├── backend/
│   ├── servermysqlsimple.js      Express server: pages, login, roles, every /api route
│   └── database/
│       └── pantherwell.sql       creates all tables and the sample data
├── frontend/                     everything the browser loads
│   ├── styles.css                one stylesheet, colours as variables (light + dark)
│   ├── script.js                 shared: theme, nav, icons, score ring, sparkline, mood faces
│   ├── index.html / home.js      student home dashboard
│   ├── wellness.html / .js       wellness tracker
│   ├── journal.html / .js        private journal
│   ├── appointments.html / .js   find a therapist, bookings, ratings
│   ├── events.html / .js         events, calendar, RSVP
│   ├── forum.html / .js          community forum
│   ├── support.html / .js        support requests
│   ├── therapist.html / .js      therapist dashboard
│   ├── admin.html / .js          admin dashboard
│   ├── register.html / .js       sign-up (shows the licence fields for therapists)
│   └── login.html
├── .env.example                  template for your private settings
├── package.json
└── README.md
```

The profile page (`/profile`) and the short message pages after login or registration are built by the server.

---

## Setup

### 1. Requirements
- Node.js 22.9 or newer
- MySQL 8 running on `localhost:3306`

### 2. Install
```bash
npm install
```

### 3. Create the database
From the project folder:
```bash
mysql -u root -p < backend/database/pantherwell.sql
```
This creates the `pantherwell` database with every table and sample data. Running it again resets everything to the sample data.

### 4. Settings (optional)
Copy `.env.example` to `.env` and fill in what you need:

```
OPENAI_API_KEY=        # turns on "Make AI summary" for therapists
OPENAI_MODEL=gpt-4o-mini
SESSION_SECRET=        # any long random text; keeps people logged in across server restarts
ROOTPASS=              # your MySQL root password, if it has one
```

`.env` is listed in `.gitignore`. **Never put a real key in `.env.example`**, because that file is committed.

### 5. Run
```bash
npm start
```
Open <http://localhost:3000>. To use another port, set `PORT` (for example `PORT=3130 npm start`).

---

## Sample accounts

Every sample password is `pass123`, except the admin's.

| Username | Role | Notes |
|---|---|---|
| `jlee12` | Student | Has check-ins, journal entries, bookings and past sessions to rate |
| `ppatel4`, `mjohnson9`, `sramirez2` | Students | |
| `ecarter` | Therapist | Has bookings, session notes and a student sharing wellness data |
| `aokafor`, `dnguyen`, `shaddad`, `praman`, `lfernandez` | Therapists | |
| `kwilliams` | Therapist | **Pending**: waiting for admin approval, so can't log in yet |
| `admin` | Admin | Password `admin123` |

New sign-ups choose **Student** (active straight away) or **Therapist** (pending until an admin approves). Nobody can sign up as an admin.

**Therapist licence check:**
- Therapists must give their licence type (LPC, LAPC, LCSW, LMSW, LMFT, Psychologist or Psychiatrist), licence number and issuing state when they sign up. The server checks all three.
- One licence can only belong to one account. A unique key on the licence columns enforces this, so someone can't sign up again with a real therapist's licence.
- The admin verifies the licence with the state board before approving. The server refuses to make any therapist active without a licence on file.
- The sample therapists' licence numbers are made up.

---

## How login and roles work

- **Logging in** checks the password against its PBKDF2 hash, then starts a new session. The session stores the user's id, name and role.
- **The session cookie has no expiry date**, so you stay logged in until the browser closes or you click Log out. The cookie is `httpOnly` and `SameSite=Lax`.
- **Every request reloads the user's role and status** from the database. If an admin disables an account or changes its role, it takes effect on that person's next click.
- **Pages** are protected on the server before the file is sent:
  - not logged in: redirected to the login page
  - wrong role: a 403 "Not allowed" page
- **API routes** use `requireLogin` (401 when not logged in) and `requireRole(...)` (403 for the wrong role).
- **Ownership:** every query that changes data also checks `user_id = <the logged-in user>`. So a student can never edit or delete another student's data, even by calling the API directly.

| Page | Visitor | Student | Therapist | Admin |
|---|---|---|---|---|
| Events, Forum | read only | ✓ | ✓ | ✓ (+ manage) |
| Home, Wellness, Journal, Therapists, Support | → login | ✓ | 403 | 403 |
| Therapist dashboard | → login | 403 | ✓ | 403 |
| Admin dashboard | → login | 403 | 403 | ✓ |
| Profile | → login | ✓ | ✓ | ✓ |

---

## Database

The database has 17 tables. Every child table uses `ON DELETE CASCADE`, so deleting an account also removes that person's data.

| Table | Holds |
|---|---|
| `users` | accounts, password hash and salt, role, status (active / pending / rejected / disabled), therapist licence (type, number, state; unique) |
| `wellness_logs` | one check-in per student per day |
| `journal_entries` | private journal entries |
| `therapist_profiles` | public profile (topics and session types use MySQL `SET` columns) |
| `therapist_availability` | weekly hours, one row per 50-minute slot |
| `appointments` | bookings; a generated column plus a unique key make **double booking impossible**, even if two people book at the same moment |
| `therapist_ratings` | 1 to 5 stars, one rating per student per therapist |
| `session_notes` | therapist notes per appointment, plus the AI summary |
| `wellness_shares` | which therapists a student shares wellness data with |
| `support_requests` | student requests, the assigned therapist and the resolution |
| `events`, `event_rsvps` | wellness events and who is going |
| `forum_posts`, `forum_comments`, `post_likes` | the forum (a repost is a post with `repost_of` set) |
| `forum_reports`, `moderation_log` | reports and every moderation action |

---

## API reference

All routes return JSON. "Login" means 401 without a session; a listed role means 403 for any other role.

### Accounts
| Method | Route | Who |
|---|---|---|
| POST | `/register`, `/login` | anyone (form posts) |
| GET | `/logout`, `/me`, `/profile` | anyone / logged in |

### Student data (CRUD)
| Method | Route | Who |
|---|---|---|
| GET POST | `/api/wellness` | student |
| PUT DELETE | `/api/wellness/:id` | student (own) |
| GET | `/api/wellness/shares` | student |
| PUT DELETE | `/api/wellness/shares/:therapistId` | student |
| GET POST | `/api/journal` | student |
| PUT DELETE | `/api/journal/:id` | student (own) |
| GET POST | `/api/support` | student |
| PUT DELETE | `/api/support/:id` | student (own, while open) |

### Therapists and bookings
| Method | Route | Who |
|---|---|---|
| GET | `/api/therapists`, `/api/therapists/:id/slots` | logged in / student |
| GET POST | `/api/appointments` | student |
| PUT DELETE | `/api/appointments/:id` | student (own) |
| PUT | `/api/appointments/:id/cancel` | student (own) |
| PUT DELETE | `/api/ratings/:therapistId` | student, after a past session |
| GET PUT | `/api/therapist/profile` | therapist |
| GET POST | `/api/therapist/availability` | therapist |
| DELETE | `/api/therapist/availability/:id` | therapist (own) |
| GET | `/api/therapist/appointments` | therapist |
| PUT | `/api/therapist/appointments/:id` | therapist (accept, decline, cancel) |
| GET PUT DELETE | `/api/therapist/notes/:appointmentId` | therapist (own sessions) |
| POST | `/api/therapist/notes/:appointmentId/summary` | therapist (calls OpenAI) |
| GET | `/api/therapist/students/:studentId/wellness` | therapist, only if the student shares |
| GET | `/api/therapist/support` | therapist |
| PUT | `/api/therapist/support/:id/resolve` | therapist (assigned to them) |

### Events and forum
| Method | Route | Who |
|---|---|---|
| GET | `/api/events` | anyone |
| POST | `/api/events` | admin |
| PUT DELETE | `/api/events/:id` | admin |
| POST DELETE | `/api/events/:id/rsvp` | logged in |
| GET | `/api/forum/posts`, `/api/forum/posts/:id/comments` | anyone |
| POST | `/api/forum/posts`, `/api/forum/posts/:id/comments`, `/api/forum/posts/:id/repost` | logged in |
| PUT DELETE | `/api/forum/posts/:id`, `/api/forum/comments/:id` | owner (admins can delete any) |
| POST DELETE | `/api/forum/posts/:id/like` | logged in |
| POST | `/api/forum/posts/:id/report`, `/api/forum/comments/:id/report` | logged in |

### Admin
| Method | Route | Who |
|---|---|---|
| GET | `/api/admin/users`, `/api/admin/stats`, `/api/admin/support` | admin |
| PUT DELETE | `/api/admin/users/:id` | admin (not their own account) |
| PUT | `/api/admin/support/:id/assign` | admin |
| GET | `/api/admin/moderation`, `/api/admin/moderation/log` | admin |
| PUT | `/api/admin/moderation/:type/:id` | admin (hide, unhide, lock, unlock, dismiss, disable_author) |

---

## Forum moderation

- **Report:** any logged-in user can report someone else's post or comment once, with a reason.
- **Auto-hide:** **3 open reports** hide an item until an admin reviews it. Its author still sees it, with a note that it's under review.
- **Crisis check:** posts and comments with phrases such as "want to die" or "hurting myself" still go up. The author immediately sees support resources (988, Crisis Text Line, 911, support request), and the post goes to the top of the admin queue. Crisis posts are never silently blocked.
- **Blocked:** telling someone to hurt themselves ("kys", "kill yourself"…), and more than 3 links in one message. The list is `blockedPatterns` in the server.
- **Rate limit:** at most 5 posts, reposts or comments per person per minute.
- **Admin actions:** hide or unhide, lock or unlock comments, dismiss reports (or mark a crisis item as reviewed), delete, and disable the author. Each action, including automatic hides, is written to `moderation_log`.
- **Anonymous posts:** other students see "Anonymous". Admins see the real name so they can moderate.

---

## AI session summaries

- **How it works:** a therapist saves notes for a confirmed session and clicks **Make AI summary**. The server sends **only the notes text** (not the student's name) to OpenAI, and saves the 3 to 5 bullet summary next to the notes.
- **Settings:** the key comes from `OPENAI_API_KEY` in `.env` and never reaches the browser or the logs. The default model is `gpt-4o-mini`; change it with `OPENAI_MODEL`.
- **Cost:** calls happen only when the button is clicked. Each is capped at 350 output tokens with a 30-second timeout.
- **Without a key:** everything else still works; the button explains how to turn summaries on.
- **Out of date:** if the notes change after a summary was made, the page says so.

---

## Security notes

- **Passwords:** never stored as plain text (PBKDF2-SHA512, 100,000 rounds, a salt per user), and compared with `timingSafeEqual`.
- **SQL:** every query uses `?` placeholders, so user input never becomes SQL.
- **Displayed text:** anything a user typed is escaped or set with `textContent` before display. AI output is shown as plain text.
- **Sessions:** the session id is regenerated at login, and the cookie is `httpOnly` and `SameSite=Lax`.
- **Caching:** private pages are sent with `Cache-Control: no-store`, so the back button doesn't show them after logging out.
- **Admins:** an admin can't change, disable or delete their own account.
- **Therapists:** a therapist can't log in, appear in the therapist list or be booked until an admin approves them, and approval needs a licence on file.
- **Event links:** must be `http(s)` links, so a `javascript:` link can't be added.

---

## Assignment requirements

| Requirement | Where |
|---|---|
| Uses a database | MySQL, 17 tables (`backend/database/pantherwell.sql`) |
| Styled with CSS and JavaScript | `frontend/styles.css`; every page has its own script |
| At least 6 pages | 11 HTML pages plus the server-built profile page |
| Some pages only for logged-in users | Home, Wellness, Journal, Therapists, Support, Therapist and Admin dashboards, Profile |
| CRUD for logged-in users | Wellness tracker and Journal (and bookings, forum, support, events, accounts) |
| Shows the user's name when logged in | "Hi, Jordan" in the nav, plus the dashboard greeting and profile |
| Stays logged in until the browser closes or you log out | session cookie with no expiry, plus `/logout` |
| No add, change or delete without logging in | every write route returns 401 without a session, and private pages redirect to login |

**To show it in a demo:** log out, then try to like a forum post (the server answers "You must be logged in to do that.") or open `/journal.html` (you're redirected to the login page).
