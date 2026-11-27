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
	student: [["/index.html", "Home"], ["/appointments.html", "Find a therapist"], ["/wellness.html", "Wellness tracker"]],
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

//DELETE: remove an account (their wellness logs go too, because of ON DELETE CASCADE)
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

app.listen(process.env.PORT || 3000); //uses port 3000 unless PORT is set
