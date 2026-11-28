const express = require("express"); //imports the express module
const crypto = require("crypto"); //built in module, used to hash passwords
const session = require("express-session"); //remembers who is logged in between pages
const app = express(); //creates the express application object
app.use(express.urlencoded({ extended: true })); //lets us read form fields from req.body
app.use(express.json()); //lets us read the json that fetch() sends from the wellness page

//gives each browser a cookie so we know who they are on the next request
//without SESSION_SECRET set, a new secret is made on every start, which logs everyone out
app.use(session({
	secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex"),
	resave: false,
	saveUninitialized: false, //no cookie until someone actually logs in
	cookie: { httpOnly: true, sameSite: "lax" } //page scripts cannot read the cookie
}));

const mysql = require("mysql2"); //uses new mysql package
//set ROOTPASS if your root user has a password, otherwise it stays blank
const conn = mysql.createConnection(
{host:"localhost",user:"root",password:process.env.ROOTPASS || "",database:"pantherwell",port:3306,
 decimalNumbers:true}); //decimalNumbers gives us 7.5 instead of the string "7.5" for DECIMAL columns

/* ----------------------------------------------------------
   Roles: every user is a student, a therapist or an admin.
   Each role has its own home page, and each locked page lists
   the roles that are allowed to open it.
   ---------------------------------------------------------- */
const roles = ["student", "therapist", "admin"];
//active = can log in, pending = therapist waiting for an admin,
//rejected = therapist the admin turned down, disabled = blocked by an admin
const statuses = ["active", "pending", "rejected", "disabled"];

//where each role lands after logging in
const homePages = { student: "/index.html", therapist: "/therapist.html", admin: "/admin.html" };
function homeFor(role)
{
	return homePages[role] || "/index.html";
}

//pages you have to be logged in to see, and which roles may open them
const pageRoles = {
	"/index.html": ["student"],
	"/appointments.html": ["student"],
	"/wellness.html": ["student"],
	"/journal.html": ["student"],
	"/therapist.html": ["therapist"],
	"/admin.html": ["admin"]
};
//pages that only make sense when you are logged out
const guestPages = ["/register.html", "/login.html"];

//forgets who is logged in, without throwing the session object away
function forgetUser(req)
{
	delete req.session.userId;
	delete req.session.username;
	delete req.session.firstName;
	delete req.session.role;
}

//on every request from a logged in user, reload their role and status from the database
//so if an admin disables someone or changes their role, it takes effect right away
app.use(function(req, res, next)
{
	//css, js and images do not need the check
	if(!req.session.userId || /.(css|js|png|jpg|svg|ico)$/.test(req.path))
		return next();
	let sql = "SELECT username, first_name, role, status FROM users WHERE user_id = ?";
	conn.query(sql, [req.session.userId], function(err, rows)
	{
		if(err)
		{
			console.log("Could not reload the logged in user", err);
			return next(); //keep what the session already has
		}
		if(rows.length === 0 || rows[0].status !== "active")
			forgetUser(req); //account deleted or blocked, so they are logged out
		else
		{
			req.session.username = rows[0].username;
			req.session.firstName = rows[0].first_name;
			req.session.role = rows[0].role;
		}
		next();
	});
});

//the landing page: new visitors start at register, logged in users go to their own home page
app.get("/", function(req, res)
{
	res.redirect(req.session.userId ? homeFor(req.session.role) : "/register.html");
});

//runs before the static files so a locked page is never sent to the wrong person
app.use(function(req, res, next)
{
	let loggedIn = Boolean(req.session.userId);
	let allowed = pageRoles[req.path];
	if(allowed)
	{
		if(!loggedIn)
			return res.redirect("/login.html");
		//logged in, but this page belongs to a different role
		if(!allowed.includes(req.session.role))
			return res.status(403).send(messagePage("Not allowed",
				"This page is only for " + allowed.join(" and ") + " accounts.",
				homeFor(req.session.role), "Go to your home page"));
		//stops the back button showing a cached copy after logging out
		res.set("Cache-Control", "no-store");
	}
	if(guestPages.includes(req.path) && loggedIn)
		return res.redirect(homeFor(req.session.role)); //already logged in, nothing to do here
	next();
});

//index: false so "/" uses the redirect above instead of serving index.html directly
app.use(express.static("public", { index: false }));//register public as the directory for static files

//settings for pbkdf2, the seed data in database/pantherwell.sql uses the same ones
const hashRounds = 100000;
const hashLength = 64; //64 bytes, which is 128 hex characters

conn.connect(function(err)
{
	if(err)
		console.log("Couldnt connect to MySQL",err);
	else
		console.log("Database connection established");
});

//turns a plain password and a salt into the hex hash we store
function hashPassword(plainPass, salt)
{
	return crypto.pbkdf2Sync(plainPass, salt, hashRounds, hashLength, "sha512").toString("hex");
}

//stops anything the user typed from being run as html when we echo it back
function escapeHtml(text)
{
	return String(text).replace(/[&<>"']/g, function(c)
	{
		return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];
	});
}

//how long the success pages wait before moving on by themselves
const redirectSeconds = 3;

//wraps a short message in a page that uses the site styles and theme button
//pass autoRedirect = true to send the user to linkHref after a few seconds
function messagePage(title, message, linkHref, linkText, autoRedirect)
{
	//meta refresh does the redirect without needing any javascript
	let refresh = autoRedirect ? `<meta http-equiv="refresh" content="${redirectSeconds};url=${linkHref}">` : "";
	let countdown = autoRedirect ? `<p class="muted">Taking you there in ${redirectSeconds} seconds...</p>` : "";
	return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  ${refresh}
  <title>${title} | PantherWell</title>
  <link rel="stylesheet" href="/styles.css">
</head>
<body>
  <header class="site-header">
    <a class="brand" href="/">PantherWell</a>
    <button id="theme_toggler" class="toggle-btn" type="button" aria-pressed="false">Switch to dark theme</button>
  </header>
  <main class="auth">
    <section class="panel">
      <h1>${title}</h1>
      <p>${message}</p>
      ${countdown}
      <a class="primary-btn" href="${linkHref}">${linkText}</a>
    </section>
  </main>
  <script src="/script.js"></script>
</body>
</html>`;
}

//register.html posts here
app.post("/register", function(req, res)
{
	//trim so " bob" and "bob" count as the same name
	let firstName = (req.body.first_name || "").trim();
	let lastName = (req.body.last_name || "").trim();
	let username = (req.body.username || "").trim();
	let email = (req.body.email || "").trim();
	let plainPass = req.body.password || ""; //never trimmed, spaces can be part of a password
	let accountType = req.body.account_type || "student";

	//the form has required on every field, but someone could skip the form
	if(!firstName || !lastName || !username || !email || !plainPass)
		return res.status(400).send(messagePage("Registration failed",
			"Please fill in your name, username, e-mail and password.", "register.html", "Back to register"));
	if(firstName.length > 50 || lastName.length > 50)
		return res.status(400).send(messagePage("Registration failed",
			"First and last name can be at most 50 characters each.", "register.html", "Back to register"));
	//nobody can sign themselves up as an admin, an existing admin has to promote them
	if(accountType !== "student" && accountType !== "therapist")
		return res.status(400).send(messagePage("Registration failed",
			"Please choose student or therapist.", "register.html", "Back to register"));

	//therapists wait for an admin to check them before they can log in
	let status = accountType === "therapist" ? "pending" : "active";

	//every user gets their own random salt so matching passwords get different hashes
	let salt = crypto.randomBytes(16).toString("hex");
	let hashedPass = hashPassword(plainPass, salt);

	//the ? placeholders keep user input out of the sql itself
	let sql = `INSERT INTO users (username, first_name, last_name, email, password, salt, role, status)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;
	conn.query(sql, [username, firstName, lastName, email, hashedPass, salt, accountType, status], function(err, result)
	{
		if(err)
		{
			//ER_DUP_ENTRY means the username or e-mail is already in the table
			if(err.code === "ER_DUP_ENTRY")
				return res.status(409).send(messagePage("Registration failed",
					"That username or e-mail is already registered.", "register.html", "Try again"));
			console.log("There was an error registering a user", err);
			return res.status(500).send(messagePage("Registration failed",
				"Something went wrong on our end. Please try again.", "register.html", "Try again"));
		}
		if(status === "pending")
			return res.send(messagePage("Almost there",
				"Thanks, " + escapeHtml(firstName) + ". A GSU Wellness admin needs to approve your therapist account " +
				"before you can log in. Please check back soon.", "login.html", "Go to log in"));
		//it worked, send them to the login page next
		res.send(messagePage("Registered",
			"You have successfully registered, " + escapeHtml(firstName) + ".", "login.html", "Log in here", true));
	});
});

//remembers the user in their session, called by /login once the password checks out
function logIn(req, user, done)
{
	//get a fresh session id first so an old one cannot be reused
	req.session.regenerate(function(err)
	{
		if(err)
		{
			console.log("Could not start a session", err);
			return done(err);
		}
		req.session.userId = user.user_id; //the id links this user to their rows in other tables
		req.session.username = user.username;
		req.session.firstName = user.first_name;
		req.session.role = user.role; //decides which pages they can open
		done(null);
	});
}

//what to tell someone whose password was right but whose account cannot log in yet
const statusMessages = {
	pending: "Your therapist account is still waiting for a GSU Wellness admin to approve it.",
	rejected: "Your therapist account was not approved. Please contact GSU Wellness if you think this is a mistake.",
	disabled: "Your account has been disabled. Please contact GSU Wellness."
};

//login.html posts here
app.post("/login", function(req, res)
{
	let username = (req.body.username || "").trim();
	let plainPass = req.body.password || "";
	//same message for a bad name or a bad password, so nobody can guess which usernames exist
	let failed = messagePage("Login failed",
		"The login credentials were incorrect.", "login.html", "Back to login");

	//look the user up by name first, then check the password against their own salt
	let sql = "SELECT user_id, username, first_name, role, status, password, salt FROM users WHERE username = ?";
	conn.query(sql, [username], function(err, rows)
	{
		if(err)
		{
			console.log("There was an error logging in", err);
			return res.status(500).send(messagePage("Login failed",
				"Something went wrong on our end. Please try again.", "login.html", "Back to login"));
		}
		if(rows.length === 0) //no user with that name
			return res.status(401).send(failed);

		//hash what they typed with their salt and see if it matches what we saved
		let user = rows[0];
		let stored = Buffer.from(user.password, "hex");
		let attempt = Buffer.from(hashPassword(plainPass, user.salt), "hex");
		//timingSafeEqual takes the same time no matter where the hashes differ
		if(stored.length !== attempt.length || !crypto.timingSafeEqual(stored, attempt))
			return res.status(401).send(failed);

		//right password, but the account is pending, rejected or disabled
		if(user.status !== "active")
			return res.status(403).send(messagePage("Cannot log in yet",
				statusMessages[user.status], "login.html", "Back to login"));

		//password matched, remember them and send them to their own home page
		logIn(req, user, function(err)
		{
			if(err)
				return res.status(500).send(messagePage("Login failed",
					"Something went wrong on our end. Please try again.", "login.html", "Back to login"));
			res.send(messagePage("Welcome back",
				"You have logged in successfully, " + escapeHtml(user.first_name || user.username) + ".",
				homeFor(user.role), "Go to home page", true));
		});
	});
});

//script.js calls this on every page to decide what the nav should show
app.get("/me", function(req, res)
{
	res.set("Cache-Control", "no-store");
	if(!req.session.userId)
		return res.json({ username: null });
	res.json({
		username: req.session.username,
		name: req.session.firstName || req.session.username, //the name shown in the nav
		role: req.session.role
	});
});

//the main links for each role, used on pages the server builds (like the profile page)
const navByRole = {
	student: [["/index.html", "Home"], ["/appointments.html", "Find a therapist"], ["/wellness.html", "Wellness tracker"], ["/journal.html", "Journal"]],
	therapist: [["/therapist.html", "Dashboard"]],
	admin: [["/admin.html", "Admin dashboard"]]
};

function navLinks(role)
{
	return (navByRole[role] || []).map(function(link)
	{
		return `<a href="${link[0]}">${link[1]}</a>`;
	}).join("\n      ");
}

//profile page, built by the server from the user's row in the database
app.get("/profile", function(req, res)
{
	//a visitor without a login session must authenticate before seeing a profile
	if(!req.session.userId)
		return res.redirect("/login.html");

	res.set("Cache-Control", "no-store"); //do not show the profile from cache after logout
	let sql = `SELECT username, first_name, last_name, email, role,
		DATE_FORMAT(created_at, '%M %e, %Y') AS joined FROM users WHERE user_id = ?`;
	conn.query(sql, [req.session.userId], function(err, rows)
	{
		if(err || rows.length === 0)
		{
			if(err) console.log("There was an error loading a profile", err);
			return res.status(500).send(messagePage("Profile unavailable",
				"We could not load your profile. Please try again.", homeFor(req.session.role), "Go home"));
		}
		let u = rows[0];
		let fullName = escapeHtml(((u.first_name || "") + " " + (u.last_name || "")).trim() || u.username);
		let roleLabel = { student: "Student", therapist: "Therapist / counselor", admin: "GSU Wellness admin" }[u.role];
		res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Profile | PantherWell</title>
  <link rel="stylesheet" href="/styles.css">
</head>
<body>
  <header class="site-header">
    <a class="brand" href="/">PantherWell</a>
    <nav class="nav" aria-label="Main">
      ${navLinks(u.role)}
      <a href="/profile" aria-current="page">Profile</a>
      <a href="/logout">Log out</a>
    </nav>
    <button id="theme_toggler" class="toggle-btn" type="button" aria-pressed="false">
      Switch to dark theme
    </button>
  </header>
  <main class="auth">
    <section class="panel">
      <h1>${fullName}</h1>
      <dl class="details-list">
        <dt>Username</dt><dd>${escapeHtml(u.username)}</dd>
        <dt>E-mail</dt><dd>${escapeHtml(u.email)}</dd>
        <dt>Account type</dt><dd>${roleLabel}</dd>
        <dt>Member since</dt><dd>${u.joined}</dd>
      </dl>
      <a class="primary-btn" href="/logout">Log out</a>
    </section>
  </main>
  <script src="/script.js"></script>
</body>
</html>`);
	});
});

//forget the user, remove its cookie, and send the visitor back to log in
app.get("/logout", function(req, res)
{
	req.session.destroy(function(err)
	{
		if(err)
			return res.status(500).send(messagePage("Logout failed",
				"We could not log you out. Please try again.", "/profile", "Back to profile"));
		res.clearCookie("connect.sid"); //connect.sid is the cookie name express-session uses
		res.redirect("/login.html");
	});
});

/* ----------------------------------------------------------
   Wellness tracker API (create, read, update, delete)
   wellness.js calls these with fetch() and gets json back.
   Every route goes through requireRole("student") first, so a
   visitor without a login session cannot add, change or delete
   logs, and therapist or admin accounts cannot either.
   ---------------------------------------------------------- */

//stops the request with 401 if nobody is logged in
function requireLogin(req, res, next)
{
	if(!req.session.userId)
		return res.status(401).json({ error: "You must be logged in to do that." });
	res.set("Cache-Control", "no-store"); //this data is private, never cache it
	next();
}

//like requireLogin, but also stops the request with 403 if the user has the wrong role
//use it like: app.get("/api/admin/users", requireRole("admin"), ...)
function requireRole()
{
	let allowed = Array.from(arguments);
	return function(req, res, next)
	{
		requireLogin(req, res, function()
		{
			if(!allowed.includes(req.session.role))
				return res.status(403).json({ error: "Your account type is not allowed to do that." });
			next();
		});
	};
}

//today's date as "2026-11-27", in the server's own time zone
function todayString()
{
	let d = new Date();
	return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

//true if value is a number between min and max (wholeOnly rejects 7.5)
function inRange(value, min, max, wholeOnly)
{
	if(value === "" || value === null || value === undefined)
		return false;
	let n = Number(value);
	if(!Number.isFinite(n) || n < min || n > max)
		return false;
	return wholeOnly ? Number.isInteger(n) : true;
}

//checks the fields from the form, returns { error } or { values } ready for the sql
//the browser checks these too, but someone could send a request without using the page
function readWellnessLog(body)
{
	let logDate = String(body.log_date || "");
	let notes = String(body.notes || "").trim();

	//the date has to be real (no Feb 30) and cannot be in the future
	let parsed = new Date(logDate + "T00:00:00Z"); //Z reads it as UTC so the check below works in any time zone
	if(!/^\d{4}-\d{2}-\d{2}$/.test(logDate) || isNaN(parsed) || parsed.toISOString().slice(0, 10) !== logDate)
		return { error: "Please pick a valid date." };
	if(logDate > todayString())
		return { error: "You cannot log a day that has not happened yet." };
	if(!inRange(body.sleep_hours, 0, 24, false))
		return { error: "Sleep must be between 0 and 24 hours." };
	if(!inRange(body.exercise_minutes, 0, 1440, true))
		return { error: "Exercise must be a whole number of minutes from 0 to 1440." };
	if(!inRange(body.meditation_minutes, 0, 1440, true))
		return { error: "Meditation must be a whole number of minutes from 0 to 1440." };
	if(!inRange(body.stress_level, 1, 10, true))
		return { error: "Stress level must be a whole number from 1 to 10." };
	if(notes.length > 500)
		return { error: "Notes can be at most 500 characters." };

	//round sleep to one decimal so it fits DECIMAL(3,1)
	return { values: [logDate, Math.round(Number(body.sleep_hours) * 10) / 10, Number(body.exercise_minutes),
		Number(body.meditation_minutes), Number(body.stress_level), notes] };
}

//READ: every log that belongs to the logged in user, newest day first
app.get("/api/wellness", requireRole("student"), function(req, res)
{
	//DATE_FORMAT keeps the date as plain text so time zones cannot shift it by a day
	let sql = `SELECT log_id, DATE_FORMAT(log_date, '%Y-%m-%d') AS log_date, sleep_hours, exercise_minutes,
		meditation_minutes, stress_level, notes FROM wellness_logs WHERE user_id = ? ORDER BY log_date DESC`;
	conn.query(sql, [req.session.userId], function(err, rows)
	{
		if(err)
		{
			console.log("There was an error reading wellness logs", err);
			return res.status(500).json({ error: "Could not load your logs. Please try again." });
		}
		res.json(rows);
	});
});

//CREATE: adds a new log for the logged in user
app.post("/api/wellness", requireRole("student"), function(req, res)
{
	let checked = readWellnessLog(req.body);
	if(checked.error)
		return res.status(400).json({ error: checked.error });

	//user_id comes from the session, never from the form, so nobody can write into someone else's account
	let sql = `INSERT INTO wellness_logs (log_date, sleep_hours, exercise_minutes, meditation_minutes, stress_level, notes, user_id)
		VALUES (?, ?, ?, ?, ?, ?, ?)`;
	conn.query(sql, checked.values.concat(req.session.userId), function(err, result)
	{
		if(err)
		{
			//the table only allows one log per user per day
			if(err.code === "ER_DUP_ENTRY")
				return res.status(409).json({ error: "You already have a log for that day. Edit it instead." });
			console.log("There was an error adding a wellness log", err);
			return res.status(500).json({ error: "Could not save your log. Please try again." });
		}
		res.status(201).json({ log_id: result.insertId });
	});
});

//UPDATE: changes one of the logged in user's logs
app.put("/api/wellness/:id", requireRole("student"), function(req, res)
{
	let checked = readWellnessLog(req.body);
	if(checked.error)
		return res.status(400).json({ error: checked.error });

	//"AND user_id = ?" means you can only change your own logs
	let sql = `UPDATE wellness_logs SET log_date = ?, sleep_hours = ?, exercise_minutes = ?, meditation_minutes = ?,
		stress_level = ?, notes = ? WHERE log_id = ? AND user_id = ?`;
	conn.query(sql, checked.values.concat(req.params.id, req.session.userId), function(err, result)
	{
		if(err)
		{
			if(err.code === "ER_DUP_ENTRY")
				return res.status(409).json({ error: "You already have a log for that day." });
			console.log("There was an error updating a wellness log", err);
			return res.status(500).json({ error: "Could not update your log. Please try again." });
		}
		if(result.affectedRows === 0) //no such log, or it belongs to someone else
			return res.status(404).json({ error: "That log was not found." });
		res.json({ updated: true });
	});
});

//DELETE: removes one of the logged in user's logs
app.delete("/api/wellness/:id", requireRole("student"), function(req, res)
{
	let sql = "DELETE FROM wellness_logs WHERE log_id = ? AND user_id = ?";
	conn.query(sql, [req.params.id, req.session.userId], function(err, result)
	{
		if(err)
		{
			console.log("There was an error deleting a wellness log", err);
			return res.status(500).json({ error: "Could not delete your log. Please try again." });
		}
		if(result.affectedRows === 0)
			return res.status(404).json({ error: "That log was not found." });
		res.json({ deleted: true });
	});
});

/* ----------------------------------------------------------
   Admin API: approve therapists and manage every account.
   admin.js calls these. requireRole("admin") means students
   and therapists get 403 even if they call the url directly.
   ---------------------------------------------------------- */

//READ: every user, newest first (passwords and salts are never sent)
app.get("/api/admin/users", requireRole("admin"), function(req, res)
{
	let sql = `SELECT user_id, username, first_name, last_name, email, role, status,
		DATE_FORMAT(created_at, '%Y-%m-%d') AS joined FROM users ORDER BY created_at DESC, user_id DESC`;
	conn.query(sql, function(err, rows)
	{
		if(err)
		{
			console.log("There was an error listing users", err);
			return res.status(500).json({ error: "Could not load users. Please try again." });
		}
		//lets the page mark the admin's own row so they do not lock themselves out
		res.json({ me: req.session.userId, users: rows });
	});
});

//UPDATE: change a user's role and status (approving a therapist sets status to active)
app.put("/api/admin/users/:id", requireRole("admin"), function(req, res)
{
	let id = Number(req.params.id);
	let role = req.body.role;
	let status = req.body.status;

	if(id === req.session.userId)
		return res.status(400).json({ error: "You cannot change your own account here." });
	if(!roles.includes(role))
		return res.status(400).json({ error: "Role must be student, therapist or admin." });
	if(!statuses.includes(status))
		return res.status(400).json({ error: "Status must be active, pending, rejected or disabled." });

	conn.query("UPDATE users SET role = ?, status = ? WHERE user_id = ?", [role, status, id], function(err, result)
	{
		if(err)
		{
			console.log("There was an error updating a user", err);
			return res.status(500).json({ error: "Could not update that user. Please try again." });
		}
		if(result.affectedRows === 0)
			return res.status(404).json({ error: "That user was not found." });
		res.json({ updated: true });
	});
});

//DELETE: remove an account (their logs, journal and appointments go too, because of ON DELETE CASCADE)
app.delete("/api/admin/users/:id", requireRole("admin"), function(req, res)
{
	let id = Number(req.params.id);
	if(id === req.session.userId)
		return res.status(400).json({ error: "You cannot delete your own account." });

	conn.query("DELETE FROM users WHERE user_id = ?", [id], function(err, result)
	{
		if(err)
		{
			console.log("There was an error deleting a user", err);
			return res.status(500).json({ error: "Could not delete that user. Please try again." });
		}
		if(result.affectedRows === 0)
			return res.status(404).json({ error: "That user was not found." });
		res.json({ deleted: true });
	});
});

/* ----------------------------------------------------------
   Therapists and appointments
   Students: browse therapists, book, reschedule, cancel and
   remove appointments. Therapists: edit their profile, set
   weekly hours, and accept or reject requests.
   ---------------------------------------------------------- */

//the topics a therapist can pick, must match the SET in therapist_profiles
const specialtyOptions = ["Academic stress", "Anxiety", "Cultural adjustment", "Depression",
	"Grief and loss", "Relationships", "Sleep", "Trauma"];
const formatOptions = ["video", "in-person"];
//students can book from tomorrow up to this many days ahead
const bookingDays = 14;

//adds days to a "2026-11-27" date string and gives back a new date string
function addDays(dateString, days)
{
	let d = new Date(dateString + "T00:00:00Z");
	d.setUTCDate(d.getUTCDate() + days);
	return d.toISOString().slice(0, 10);
}

//true for a real calendar date written as "2026-11-27"
function isDateString(value)
{
	let d = new Date(String(value) + "T00:00:00Z");
	return /^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(d) && d.toISOString().slice(0, 10) === value;
}

//0 = Sunday ... 6 = Saturday for a date string, the same in every time zone
function dayOfWeek(dateString)
{
	return new Date(dateString + "T00:00:00Z").getUTCDay();
}

//true for a time like "09:00" or "14:30"
function isTimeString(value)
{
	return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value));
}

//SET columns come back as "Anxiety,Sleep", this turns them into ["Anxiety", "Sleep"]
function splitSet(value)
{
	if(Array.isArray(value)) return value;
	return value ? String(value).split(",") : [];
}

//checks that a student may book this therapist at this date and time
//done(null) when it is fine, or done({ status, error }) when it is not
function checkBooking(therapistId, date, time, format, mustBeAccepting, done)
{
	if(!isDateString(date))
		return done({ status: 400, error: "Please pick a valid date." });
	let first = addDays(todayString(), 1);
	let last = addDays(todayString(), bookingDays);
	if(date < first || date > last)
		return done({ status: 400, error: "You can book from tomorrow up to " + bookingDays + " days ahead." });
	if(!isTimeString(time))
		return done({ status: 400, error: "Please pick a time." });
	if(!formatOptions.includes(format))
		return done({ status: 400, error: "Please choose video or in person." });

	let sql = `SELECT p.formats, p.accepting_new FROM users u JOIN therapist_profiles p ON p.therapist_id = u.user_id
		WHERE u.user_id = ? AND u.role = 'therapist' AND u.status = 'active'`;
	conn.query(sql, [therapistId], function(err, rows)
	{
		if(err)
		{
			console.log("There was an error checking a therapist", err);
			return done({ status: 500, error: "Something went wrong. Please try again." });
		}
		if(rows.length === 0)
			return done({ status: 404, error: "That therapist was not found." });
		if(mustBeAccepting && !rows[0].accepting_new)
			return done({ status: 400, error: "That therapist is not taking new students right now." });
		if(!splitSet(rows[0].formats).includes(format))
			return done({ status: 400, error: "That therapist does not offer that kind of session." });

		//the therapist has to actually work at that time on that weekday
		let slotSql = "SELECT 1 FROM therapist_availability WHERE therapist_id = ? AND day_of_week = ? AND start_time = ?";
		conn.query(slotSql, [therapistId, dayOfWeek(date), time + ":00"], function(err, slots)
		{
			if(err)
			{
				console.log("There was an error checking availability", err);
				return done({ status: 500, error: "Something went wrong. Please try again." });
			}
			if(slots.length === 0)
				return done({ status: 400, error: "That therapist is not available at that time." });
			done(null);
		});
	});
}

//every approved therapist with a profile, their weekly hours and their rating
//anyone logged in can see this list (students use it to choose who to book)
app.get("/api/therapists", requireLogin, function(req, res)
{
	let sql = `SELECT u.user_id, u.first_name, u.last_name, p.credentials, p.title, p.years_experience, p.bio,
			p.specialties, p.languages, p.formats, p.accepting_new,
			IFNULL(r.rating, 0) AS rating, IFNULL(r.reviews, 0) AS reviews
		FROM users u
		JOIN therapist_profiles p ON p.therapist_id = u.user_id
		LEFT JOIN (SELECT therapist_id, ROUND(AVG(stars), 1) AS rating, COUNT(*) AS reviews
		           FROM therapist_ratings GROUP BY therapist_id) r ON r.therapist_id = u.user_id
		WHERE u.role = 'therapist' AND u.status = 'active'`;
	conn.query(sql, function(err, therapists)
	{
		if(err)
		{
			console.log("There was an error listing therapists", err);
			return res.status(500).json({ error: "Could not load therapists. Please try again." });
		}
		let hoursSql = `SELECT therapist_id, day_of_week, TIME_FORMAT(start_time, '%H:%i') AS start_time
			FROM therapist_availability ORDER BY day_of_week, start_time`;
		conn.query(hoursSql, function(err, hours)
		{
			if(err)
			{
				console.log("There was an error listing availability", err);
				return res.status(500).json({ error: "Could not load therapists. Please try again." });
			}
			res.json(therapists.map(function(t)
			{
				//availability ends up like { 1: ["10:00", "14:00"], 3: ["11:00"] }
				let availability = {};
				hours.filter(function(h) { return h.therapist_id === t.user_id; }).forEach(function(h)
				{
					(availability[h.day_of_week] = availability[h.day_of_week] || []).push(h.start_time);
				});
				return {
					id: t.user_id,
					name: t.first_name + " " + t.last_name,
					credentials: t.credentials,
					title: t.title,
					years: t.years_experience,
					bio: t.bio,
					specialties: splitSet(t.specialties),
					languages: t.languages.split(",").map(function(l) { return l.trim(); }).filter(Boolean),
					formats: splitSet(t.formats),
					accepting: Boolean(t.accepting_new),
					rating: Number(t.rating),
					reviews: t.reviews,
					availability: availability
				};
			}));
		});
	});
});

//the bookable slots for one therapist over the next two weeks, with taken ones marked
app.get("/api/therapists/:id/slots", requireRole("student"), function(req, res)
{
	let first = addDays(todayString(), 1);
	let last = addDays(todayString(), bookingDays);
	let hoursSql = "SELECT day_of_week, TIME_FORMAT(start_time, '%H:%i') AS start_time FROM therapist_availability WHERE therapist_id = ? ORDER BY start_time";
	conn.query(hoursSql, [req.params.id], function(err, hours)
	{
		if(err)
		{
			console.log("There was an error loading slots", err);
			return res.status(500).json({ error: "Could not load times. Please try again." });
		}
		//holds_slot = 1 means a requested or confirmed booking is using that time
		let takenSql = `SELECT DATE_FORMAT(appt_date, '%Y-%m-%d') AS appt_date, TIME_FORMAT(start_time, '%H:%i') AS start_time
			FROM appointments WHERE therapist_id = ? AND holds_slot = 1 AND appt_date BETWEEN ? AND ?`;
		conn.query(takenSql, [req.params.id, first, last], function(err, taken)
		{
			if(err)
			{
				console.log("There was an error loading booked slots", err);
				return res.status(500).json({ error: "Could not load times. Please try again." });
			}
			let takenKeys = taken.map(function(t) { return t.appt_date + " " + t.start_time; });
			let slots = [];
			for(let i = 1; i <= bookingDays; i++)
			{
				let date = addDays(todayString(), i);
				hours.filter(function(h) { return h.day_of_week === dayOfWeek(date); }).forEach(function(h)
				{
					slots.push({ date: date, time: h.start_time, taken: takenKeys.includes(date + " " + h.start_time) });
				});
			}
			res.json(slots);
		});
	});
});

//READ: the logged in student's appointments, soonest first
app.get("/api/appointments", requireRole("student"), function(req, res)
{
	let sql = `SELECT a.appointment_id, a.therapist_id, DATE_FORMAT(a.appt_date, '%Y-%m-%d') AS appt_date,
			TIME_FORMAT(a.start_time, '%H:%i') AS start_time, a.format, a.status, a.student_note,
			CONCAT(u.first_name, ' ', u.last_name) AS therapist_name, p.credentials,
			a.appt_date < CURDATE() AS is_past
		FROM appointments a
		JOIN users u ON u.user_id = a.therapist_id
		LEFT JOIN therapist_profiles p ON p.therapist_id = a.therapist_id
		WHERE a.student_id = ? ORDER BY a.appt_date, a.start_time`;
	conn.query(sql, [req.session.userId], function(err, rows)
	{
		if(err)
		{
			console.log("There was an error loading appointments", err);
			return res.status(500).json({ error: "Could not load your appointments. Please try again." });
		}
		rows.forEach(function(r) { r.is_past = Boolean(r.is_past); });
		res.json(rows);
	});
});

//CREATE: the student requests a session, the therapist then accepts or rejects it
app.post("/api/appointments", requireRole("student"), function(req, res)
{
	let therapistId = Number(req.body.therapist_id);
	let note = String(req.body.student_note || "").trim();
	if(note.length > 500)
		return res.status(400).json({ error: "Your note can be at most 500 characters." });

	checkBooking(therapistId, req.body.appt_date, req.body.start_time, req.body.format, true, function(problem)
	{
		if(problem)
			return res.status(problem.status).json({ error: problem.error });
		let sql = `INSERT INTO appointments (student_id, therapist_id, appt_date, start_time, format, student_note)
			VALUES (?, ?, ?, ?, ?, ?)`;
		conn.query(sql, [req.session.userId, therapistId, req.body.appt_date, req.body.start_time + ":00",
			req.body.format, note || null], function(err, result)
		{
			if(err)
			{
				//the no_double_booking key stops two people getting the same slot
				if(err.code === "ER_DUP_ENTRY")
					return res.status(409).json({ error: "Someone just booked that time. Please pick another." });
				console.log("There was an error booking", err);
				return res.status(500).json({ error: "Could not book that session. Please try again." });
			}
			res.status(201).json({ appointment_id: result.insertId });
		});
	});
});

//UPDATE: the student changes the time, the session type or the note
//moving to a new time sends it back to "requested" so the therapist can approve the new time
app.put("/api/appointments/:id", requireRole("student"), function(req, res)
{
	let note = String(req.body.student_note || "").trim();
	if(note.length > 500)
		return res.status(400).json({ error: "Your note can be at most 500 characters." });

	let findSql = `SELECT therapist_id, DATE_FORMAT(appt_date, '%Y-%m-%d') AS appt_date, TIME_FORMAT(start_time, '%H:%i') AS start_time, status
		FROM appointments WHERE appointment_id = ? AND student_id = ?`;
	conn.query(findSql, [req.params.id, req.session.userId], function(err, rows)
	{
		if(err)
		{
			console.log("There was an error loading an appointment", err);
			return res.status(500).json({ error: "Could not update that appointment. Please try again." });
		}
		if(rows.length === 0)
			return res.status(404).json({ error: "That appointment was not found." });
		let old = rows[0];
		if(!["requested", "confirmed"].includes(old.status) || old.appt_date <= todayString())
			return res.status(400).json({ error: "Only upcoming requested or confirmed appointments can be changed." });

		checkBooking(old.therapist_id, req.body.appt_date, req.body.start_time, req.body.format, false, function(problem)
		{
			if(problem)
				return res.status(problem.status).json({ error: problem.error });
			let moved = req.body.appt_date !== old.appt_date || req.body.start_time !== old.start_time;
			let sql = `UPDATE appointments SET appt_date = ?, start_time = ?, format = ?, student_note = ?, status = ?
				WHERE appointment_id = ? AND student_id = ?`;
			conn.query(sql, [req.body.appt_date, req.body.start_time + ":00", req.body.format, note || null,
				moved ? "requested" : old.status, req.params.id, req.session.userId], function(err)
			{
				if(err)
				{
					if(err.code === "ER_DUP_ENTRY")
						return res.status(409).json({ error: "That time is already taken. Please pick another." });
					console.log("There was an error updating an appointment", err);
					return res.status(500).json({ error: "Could not update that appointment. Please try again." });
				}
				res.json({ updated: true, status: moved ? "requested" : old.status });
			});
		});
	});
});

//UPDATE: the student cancels, which frees the slot for someone else
app.put("/api/appointments/:id/cancel", requireRole("student"), function(req, res)
{
	let sql = `UPDATE appointments SET status = 'cancelled'
		WHERE appointment_id = ? AND student_id = ? AND status IN ('requested', 'confirmed')`;
	conn.query(sql, [req.params.id, req.session.userId], function(err, result)
	{
		if(err)
		{
			console.log("There was an error cancelling", err);
			return res.status(500).json({ error: "Could not cancel. Please try again." });
		}
		if(result.affectedRows === 0)
			return res.status(404).json({ error: "That appointment was not found or is already closed." });
		res.json({ cancelled: true });
	});
});

//DELETE: removes a cancelled, rejected or past appointment from the student's list
//upcoming ones have to be cancelled first, so the therapist is never left wondering
app.delete("/api/appointments/:id", requireRole("student"), function(req, res)
{
	let sql = `DELETE FROM appointments WHERE appointment_id = ? AND student_id = ?
		AND (status IN ('cancelled', 'rejected') OR appt_date < CURDATE())`;
	conn.query(sql, [req.params.id, req.session.userId], function(err, result)
	{
		if(err)
		{
			console.log("There was an error deleting an appointment", err);
			return res.status(500).json({ error: "Could not remove that appointment. Please try again." });
		}
		if(result.affectedRows === 0)
			return res.status(400).json({ error: "Only cancelled, rejected or past appointments can be removed. Cancel it first." });
		res.json({ deleted: true });
	});
});

//READ: the therapist's own profile (null if they have not filled it in yet)
app.get("/api/therapist/profile", requireRole("therapist"), function(req, res)
{
	let sql = "SELECT credentials, title, years_experience, bio, specialties, languages, formats, accepting_new FROM therapist_profiles WHERE therapist_id = ?";
	conn.query(sql, [req.session.userId], function(err, rows)
	{
		if(err)
		{
			console.log("There was an error loading a therapist profile", err);
			return res.status(500).json({ error: "Could not load your profile. Please try again." });
		}
		let p = rows[0] || null;
		if(p)
		{
			p.specialties = splitSet(p.specialties);
			p.formats = splitSet(p.formats);
			p.accepting_new = Boolean(p.accepting_new);
		}
		res.json({ profile: p, specialtyOptions: specialtyOptions });
	});
});

//CREATE or UPDATE: saves the therapist's profile (INSERT the first time, UPDATE after that)
app.put("/api/therapist/profile", requireRole("therapist"), function(req, res)
{
	let b = req.body;
	let credentials = String(b.credentials || "").trim();
	let title = String(b.title || "").trim();
	let bio = String(b.bio || "").trim();
	let languages = String(b.languages || "").trim();
	let specialties = Array.isArray(b.specialties) ? b.specialties : [];
	let formats = Array.isArray(b.formats) ? b.formats : [];

	if(!credentials || credentials.length > 20)
		return res.status(400).json({ error: "Credentials are required (at most 20 characters), like LPC or PhD." });
	if(!title || title.length > 100)
		return res.status(400).json({ error: "Job title is required (at most 100 characters)." });
	if(!inRange(b.years_experience, 0, 60, true))
		return res.status(400).json({ error: "Years of experience must be a whole number from 0 to 60." });
	if(bio.length > 1000)
		return res.status(400).json({ error: "Your bio can be at most 1000 characters." });
	if(specialties.length === 0 || !specialties.every(function(s) { return specialtyOptions.includes(s); }))
		return res.status(400).json({ error: "Pick at least one topic you help with." });
	if(!languages || languages.length > 200)
		return res.status(400).json({ error: "List the languages you speak (at most 200 characters)." });
	if(formats.length === 0 || !formats.every(function(f) { return formatOptions.includes(f); }))
		return res.status(400).json({ error: "Pick video, in person, or both." });

	let sql = `INSERT INTO therapist_profiles (therapist_id, credentials, title, years_experience, bio, specialties, languages, formats, accepting_new)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON DUPLICATE KEY UPDATE credentials = VALUES(credentials), title = VALUES(title), years_experience = VALUES(years_experience),
			bio = VALUES(bio), specialties = VALUES(specialties), languages = VALUES(languages), formats = VALUES(formats),
			accepting_new = VALUES(accepting_new)`;
	conn.query(sql, [req.session.userId, credentials, title, Number(b.years_experience), bio || null,
		specialties.join(","), languages, formats.join(","), Boolean(b.accepting_new)], function(err)
	{
		if(err)
		{
			console.log("There was an error saving a therapist profile", err);
			return res.status(500).json({ error: "Could not save your profile. Please try again." });
		}
		res.json({ saved: true });
	});
});

//READ: the therapist's weekly hours
app.get("/api/therapist/availability", requireRole("therapist"), function(req, res)
{
	let sql = `SELECT availability_id, day_of_week, TIME_FORMAT(start_time, '%H:%i') AS start_time
		FROM therapist_availability WHERE therapist_id = ? ORDER BY day_of_week, start_time`;
	conn.query(sql, [req.session.userId], function(err, rows)
	{
		if(err)
		{
			console.log("There was an error loading availability", err);
			return res.status(500).json({ error: "Could not load your hours. Please try again." });
		}
		res.json(rows);
	});
});

//CREATE: adds one weekly session time
app.post("/api/therapist/availability", requireRole("therapist"), function(req, res)
{
	let day = req.body.day_of_week;
	let time = String(req.body.start_time || "");
	if(!inRange(day, 0, 6, true))
		return res.status(400).json({ error: "Please pick a day." });
	//sessions start on the hour or half hour between 7 AM and 8 PM
	if(!isTimeString(time) || time < "07:00" || time > "20:00" || !/:(00|30)$/.test(time))
		return res.status(400).json({ error: "Please pick a start time between 7:00 AM and 8:00 PM." });

	let sql = "INSERT INTO therapist_availability (therapist_id, day_of_week, start_time) VALUES (?, ?, ?)";
	conn.query(sql, [req.session.userId, Number(day), time + ":00"], function(err, result)
	{
		if(err)
		{
			if(err.code === "ER_DUP_ENTRY")
				return res.status(409).json({ error: "You already offer that time." });
			console.log("There was an error adding availability", err);
			return res.status(500).json({ error: "Could not add that time. Please try again." });
		}
		res.status(201).json({ availability_id: result.insertId });
	});
});

//DELETE: removes one weekly session time (sessions already booked stay booked)
app.delete("/api/therapist/availability/:id", requireRole("therapist"), function(req, res)
{
	let sql = "DELETE FROM therapist_availability WHERE availability_id = ? AND therapist_id = ?";
	conn.query(sql, [req.params.id, req.session.userId], function(err, result)
	{
		if(err)
		{
			console.log("There was an error removing availability", err);
			return res.status(500).json({ error: "Could not remove that time. Please try again." });
		}
		if(result.affectedRows === 0)
			return res.status(404).json({ error: "That time was not found." });
		res.json({ deleted: true });
	});
});

//READ: every appointment booked with the logged in therapist
app.get("/api/therapist/appointments", requireRole("therapist"), function(req, res)
{
	let sql = `SELECT a.appointment_id, DATE_FORMAT(a.appt_date, '%Y-%m-%d') AS appt_date,
			TIME_FORMAT(a.start_time, '%H:%i') AS start_time, a.format, a.status, a.student_note,
			CONCAT(IFNULL(u.first_name, u.username), ' ', IFNULL(u.last_name, '')) AS student_name, u.email AS student_email,
			a.appt_date < CURDATE() AS is_past
		FROM appointments a JOIN users u ON u.user_id = a.student_id
		WHERE a.therapist_id = ? ORDER BY a.appt_date, a.start_time`;
	conn.query(sql, [req.session.userId], function(err, rows)
	{
		if(err)
		{
			console.log("There was an error loading therapist appointments", err);
			return res.status(500).json({ error: "Could not load appointments. Please try again." });
		}
		rows.forEach(function(r) { r.is_past = Boolean(r.is_past); r.student_name = r.student_name.trim(); });
		res.json(rows);
	});
});

//UPDATE: the therapist accepts, rejects or cancels a booking
//each new status can only come from certain old ones (you cannot accept a cancelled session)
const therapistMoves = {
	confirmed: ["requested"],
	rejected: ["requested"],
	cancelled: ["requested", "confirmed"]
};

app.put("/api/therapist/appointments/:id", requireRole("therapist"), function(req, res)
{
	let status = req.body.status;
	if(!therapistMoves[status])
		return res.status(400).json({ error: "Status must be confirmed, rejected or cancelled." });

	let sql = `UPDATE appointments SET status = ?
		WHERE appointment_id = ? AND therapist_id = ? AND status IN (?) AND appt_date >= CURDATE()`;
	conn.query(sql, [status, req.params.id, req.session.userId, therapistMoves[status]], function(err, result)
	{
		if(err)
		{
			console.log("There was an error changing an appointment", err);
			return res.status(500).json({ error: "Could not update that appointment. Please try again." });
		}
		if(result.affectedRows === 0)
			return res.status(409).json({ error: "That appointment cannot be changed any more. Refresh to see its latest status." });
		res.json({ updated: true });
	});
});

/* ----------------------------------------------------------
   Private journal (create, read, update, delete)
   journal.js calls these. Only the student who wrote an entry
   can ever read, change or delete it.
   ---------------------------------------------------------- */
const moods = ["great", "good", "okay", "low", "bad"];

//checks the journal form, returns { error } or { values }
function readJournalEntry(body)
{
	let title = String(body.title || "").trim();
	let text = String(body.body || "").trim();
	if(!title || title.length > 150)
		return { error: "Please give your entry a title (at most 150 characters)." };
	if(!text)
		return { error: "Please write something in your entry." };
	if(text.length > 20000)
		return { error: "Entries can be at most 20,000 characters." };
	if(!moods.includes(body.mood))
		return { error: "Please pick a mood." };
	return { values: [title, text, body.mood] };
}

//READ: the student's entries, newest first
app.get("/api/journal", requireRole("student"), function(req, res)
{
	let sql = "SELECT entry_id, title, body, mood, created_at, updated_at FROM journal_entries WHERE user_id = ? ORDER BY created_at DESC, entry_id DESC";
	conn.query(sql, [req.session.userId], function(err, rows)
	{
		if(err)
		{
			console.log("There was an error loading the journal", err);
			return res.status(500).json({ error: "Could not load your journal. Please try again." });
		}
		res.json(rows);
	});
});

//CREATE: a new entry
app.post("/api/journal", requireRole("student"), function(req, res)
{
	let checked = readJournalEntry(req.body);
	if(checked.error)
		return res.status(400).json({ error: checked.error });
	let sql = "INSERT INTO journal_entries (title, body, mood, user_id) VALUES (?, ?, ?, ?)";
	conn.query(sql, checked.values.concat(req.session.userId), function(err, result)
	{
		if(err)
		{
			console.log("There was an error saving a journal entry", err);
			return res.status(500).json({ error: "Could not save your entry. Please try again." });
		}
		res.status(201).json({ entry_id: result.insertId });
	});
});

//UPDATE: change one of the student's own entries
app.put("/api/journal/:id", requireRole("student"), function(req, res)
{
	let checked = readJournalEntry(req.body);
	if(checked.error)
		return res.status(400).json({ error: checked.error });
	let sql = "UPDATE journal_entries SET title = ?, body = ?, mood = ? WHERE entry_id = ? AND user_id = ?";
	conn.query(sql, checked.values.concat(req.params.id, req.session.userId), function(err, result)
	{
		if(err)
		{
			console.log("There was an error updating a journal entry", err);
			return res.status(500).json({ error: "Could not update your entry. Please try again." });
		}
		if(result.affectedRows === 0)
			return res.status(404).json({ error: "That entry was not found." });
		res.json({ updated: true });
	});
});

//DELETE: remove one of the student's own entries
app.delete("/api/journal/:id", requireRole("student"), function(req, res)
{
	conn.query("DELETE FROM journal_entries WHERE entry_id = ? AND user_id = ?", [req.params.id, req.session.userId], function(err, result)
	{
		if(err)
		{
			console.log("There was an error deleting a journal entry", err);
			return res.status(500).json({ error: "Could not delete your entry. Please try again." });
		}
		if(result.affectedRows === 0)
			return res.status(404).json({ error: "That entry was not found." });
		res.json({ deleted: true });
	});
});

app.listen(process.env.PORT || 3000); //uses port 3000 unless PORT is set
