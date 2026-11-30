const express = require("express"); //imports the express module
const crypto = require("crypto"); //built in module, used to hash passwords
const path = require("path"); //built in module, builds file paths that work on any computer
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
//a pool opens a fresh connection if MySQL closes an idle one, so the site never crashes after a quiet spell
const conn = mysql.createPool(
{host:"localhost",user:"root",password:process.env.ROOTPASS || "",database:"pantherwell",port:3306,

 decimalNumbers:true, connectionLimit:10, enableKeepAlive:true}); //decimalNumbers gives us 7.5 instead of the string "7.5" for DECIMAL columns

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
	"/support.html": ["student"],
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
//the pages, scripts and styles live in ../frontend; __dirname is this backend folder,
//so this works no matter which folder the server is started from
app.use(express.static(path.join(__dirname, "..", "frontend"), { index: false }));

//settings for pbkdf2, the seed data in backend/database/pantherwell.sql uses the same ones
const hashRounds = 100000;
const hashLength = 64; //64 bytes, which is 128 hex characters

conn.query("SELECT 1", function(err) //quick test that the database is reachable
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
//licence types a therapist can sign up with, and the US states (plus DC) that issue them
const licenseTypes = ["LPC", "LAPC", "LCSW", "LMSW", "LMFT", "Psychologist", "Psychiatrist"];
const licenseStates = ["AL","AK","AZ","AR","CA","CO","CT","DE","DC","FL","GA","HI","ID","IL","IN","IA","KS","KY","LA",
	"ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI","SC",
	"SD","TN","TX","UT","VT","VA","WA","WV","WI","WY"];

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

	//therapists must give a professional licence that the admin can look up before approving them
	let license = { type: null, number: null, state: null };
	if(accountType === "therapist")
	{
		license.type = String(req.body.license_type || "");
		license.number = String(req.body.license_number || "").trim().toUpperCase();
		license.state = String(req.body.license_state || "").toUpperCase();
		if(!licenseTypes.includes(license.type))
			return res.status(400).send(messagePage("Registration failed",
				"Please choose your licence type.", "register.html", "Back to register"));
		if(!/^[A-Z0-9-]{3,20}$/.test(license.number))
			return res.status(400).send(messagePage("Registration failed",
				"Please enter your licence number as it appears on your licence (3 to 20 letters, numbers or dashes).", "register.html", "Back to register"));
		if(!licenseStates.includes(license.state))
			return res.status(400).send(messagePage("Registration failed",
				"Please choose the state that issued your licence.", "register.html", "Back to register"));
	}

	//therapists wait for an admin to check them before they can log in
	let status = accountType === "therapist" ? "pending" : "active";

	//every user gets their own random salt so matching passwords get different hashes
	let salt = crypto.randomBytes(16).toString("hex");
	let hashedPass = hashPassword(plainPass, salt);

	//the ? placeholders keep user input out of the sql itself
	let sql = `INSERT INTO users (username, first_name, last_name, email, password, salt, role, status,
			license_type, license_number, license_state)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
	conn.query(sql, [username, firstName, lastName, email, hashedPass, salt, accountType, status,
		license.type, license.number, license.state], function(err, result)
	{
		if(err)
		{
			//the same licence cannot be used for two accounts
			if(err.code === "ER_DUP_ENTRY" && String(err.sqlMessage).includes("one_account_per_license"))
				return res.status(409).send(messagePage("Registration failed",
					"That licence is already linked to another PantherWell account. Please contact GSU Wellness if you think this is a mistake.",
					"register.html", "Back to register"));
			//otherwise ER_DUP_ENTRY means the username or e-mail is already in the table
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
//(frontend/script.js has the same lists for the static pages)
const navByRole = {
	student: [["/index.html", "Home"], ["/appointments.html", "Therapists"], ["/wellness.html", "Wellness"], ["/journal.html", "Journal"],
		["/events.html", "Events"], ["/forum.html", "Forum"], ["/support.html", "Support"]],
	therapist: [["/therapist.html", "Dashboard"], ["/events.html", "Events"], ["/forum.html", "Forum"]],
	admin: [["/admin.html", "Admin"], ["/events.html", "Events"], ["/forum.html", "Forum"]]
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
		license_type, license_number, license_state,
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

	//an active therapist must have a licence on file, so nobody can be approved without one
	let sql = `UPDATE users SET role = ?, status = ? WHERE user_id = ?
		AND NOT (? = 'therapist' AND ? = 'active' AND license_number IS NULL)`;
	conn.query(sql, [role, status, id, role, status], function(err, result)
	{
		if(err)
		{
			console.log("There was an error updating a user", err);
			return res.status(500).json({ error: "Could not update that user. Please try again." });
		}
		if(result.affectedRows > 0)
			return res.json({ updated: true });
		//nothing changed: either the user does not exist, or a therapist has no licence
		conn.query("SELECT 1 FROM users WHERE user_id = ?", [id], function(err, rows)
		{
			if(!err && rows.length > 0)
				return res.status(400).json({ error: "A therapist needs a licence on file before they can be active." });
			res.status(404).json({ error: "That user was not found." });
		});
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
			//every booked slot in the booking window, so each card can say when the therapist is next free
			let first = addDays(todayString(), 1);
			let last = addDays(todayString(), bookingDays);
			let takenSql = `SELECT therapist_id, DATE_FORMAT(appt_date, '%Y-%m-%d') AS appt_date, TIME_FORMAT(start_time, '%H:%i') AS start_time
				FROM appointments WHERE holds_slot = 1 AND appt_date BETWEEN ? AND ?`;
			conn.query(takenSql, [first, last], function(err, taken)
			{
			if(err)
			{
				console.log("There was an error listing booked slots", err);
				return res.status(500).json({ error: "Could not load therapists. Please try again." });
			}
			let takenKeys = taken.map(function(t) { return t.therapist_id + " " + t.appt_date + " " + t.start_time; });
			res.json(therapists.map(function(t)
			{
				//the earliest open slot from tomorrow onwards, or null if the next two weeks are full
				let nextAvailable = null;
				let mine = hours.filter(function(h) { return h.therapist_id === t.user_id; });
				for(let i = 1; i <= bookingDays && !nextAvailable; i++)
				{
					let date = addDays(todayString(), i);
					let open = mine.filter(function(h) { return h.day_of_week === dayOfWeek(date) &&
						!takenKeys.includes(t.user_id + " " + date + " " + h.start_time); })[0];
					if(open)
						nextAvailable = { date: date, time: open.start_time };
				}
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
					availability: availability,
					next_available: nextAvailable
				};
			}));
			});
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
			a.appt_date < CURDATE() AS is_past, mr.stars AS my_stars, mr.comment AS my_comment
		FROM appointments a
		JOIN users u ON u.user_id = a.therapist_id
		LEFT JOIN therapist_profiles p ON p.therapist_id = a.therapist_id
		LEFT JOIN therapist_ratings mr ON mr.therapist_id = a.therapist_id AND mr.student_id = a.student_id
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
			a.appt_date < CURDATE() AS is_past, a.student_id,
			EXISTS(SELECT 1 FROM wellness_shares ws WHERE ws.student_id = a.student_id AND ws.therapist_id = a.therapist_id) AS wellness_shared,
			EXISTS(SELECT 1 FROM session_notes n WHERE n.appointment_id = a.appointment_id) AS has_notes
		FROM appointments a JOIN users u ON u.user_id = a.student_id
		WHERE a.therapist_id = ? ORDER BY a.appt_date, a.start_time`;
	conn.query(sql, [req.session.userId], function(err, rows)
	{
		if(err)
		{
			console.log("There was an error loading therapist appointments", err);
			return res.status(500).json({ error: "Could not load appointments. Please try again." });
		}
		rows.forEach(function(r)
		{
			r.is_past = Boolean(r.is_past);
			r.student_name = r.student_name.trim();
			r.wellness_shared = Boolean(r.wellness_shared);
			r.has_notes = Boolean(r.has_notes);
		});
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

/* ----------------------------------------------------------
   GSU wellness events
   Anyone can see events (no login needed). Only admins can
   create, change or delete them. Logged in users can RSVP.
   ---------------------------------------------------------- */
const eventCategories = ["Mindfulness", "Fitness", "Workshop", "Support group", "Social", "Other"];

//true for "2026-12-01T14:30", the format a datetime-local input sends
function isDateTimeString(value)
{
	value = String(value || "");
	return /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(value) && isDateString(value.slice(0, 10));
}

//checks the event form, returns { error } or { values }
function readEvent(body)
{
	let title = String(body.title || "").trim();
	let description = String(body.description || "").trim();
	let location = String(body.location || "").trim();
	let pinUrl = String(body.pin_url || "").trim();
	let endsAt = String(body.ends_at || "");

	if(!title || title.length > 150)
		return { error: "Please give the event a title (at most 150 characters)." };
	if(description.length > 5000)
		return { error: "The description can be at most 5000 characters." };
	if(!eventCategories.includes(body.category))
		return { error: "Please pick a category." };
	if(!location || location.length > 150)
		return { error: "Please say where the event is (at most 150 characters)." };
	if(!isDateTimeString(body.starts_at))
		return { error: "Please pick when the event starts." };
	if(endsAt && !isDateTimeString(endsAt))
		return { error: "Please pick a valid end time, or leave it empty." };
	if(endsAt && endsAt <= body.starts_at)
		return { error: "The event has to end after it starts." };
	//only real web links, so a "javascript:" link can never end up on the page
	if(pinUrl && (!/^https?:\/\/\S+$/i.test(pinUrl) || pinUrl.length > 300))
		return { error: "The PIN link must start with https:// (at most 300 characters)." };

	return { values: [title, description || null, body.category, location, body.starts_at, endsAt || null, pinUrl || null] };
}

//READ: every event with how many people are going (and whether you are)
app.get("/api/events", function(req, res)
{
	let sql = `SELECT e.event_id, e.title, e.description, e.category, e.location, e.pin_url,
			DATE_FORMAT(e.starts_at, '%Y-%m-%dT%H:%i') AS starts_at,
			DATE_FORMAT(e.ends_at, '%Y-%m-%dT%H:%i') AS ends_at,
			IFNULL(e.ends_at, e.starts_at) < NOW() AS is_past,
			(SELECT COUNT(*) FROM event_rsvps r WHERE r.event_id = e.event_id) AS going_count,
			EXISTS(SELECT 1 FROM event_rsvps r WHERE r.event_id = e.event_id AND r.user_id = ?) AS going
		FROM events e ORDER BY e.starts_at`;
	conn.query(sql, [req.session.userId || 0], function(err, rows)
	{
		if(err)
		{
			console.log("There was an error loading events", err);
			return res.status(500).json({ error: "Could not load events. Please try again." });
		}
		rows.forEach(function(r) { r.is_past = Boolean(r.is_past); r.going = Boolean(r.going); });
		res.json({ events: rows, canManage: req.session.role === "admin", loggedIn: Boolean(req.session.userId) });
	});
});

//CREATE: admins add an event
app.post("/api/events", requireRole("admin"), function(req, res)
{
	let checked = readEvent(req.body);
	if(checked.error)
		return res.status(400).json({ error: checked.error });
	let sql = `INSERT INTO events (title, description, category, location, starts_at, ends_at, pin_url, created_by)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;
	conn.query(sql, checked.values.concat(req.session.userId), function(err, result)
	{
		if(err)
		{
			console.log("There was an error adding an event", err);
			return res.status(500).json({ error: "Could not add the event. Please try again." });
		}
		res.status(201).json({ event_id: result.insertId });
	});
});

//UPDATE: admins change an event
app.put("/api/events/:id", requireRole("admin"), function(req, res)
{
	let checked = readEvent(req.body);
	if(checked.error)
		return res.status(400).json({ error: checked.error });
	let sql = `UPDATE events SET title = ?, description = ?, category = ?, location = ?, starts_at = ?, ends_at = ?, pin_url = ?
		WHERE event_id = ?`;
	conn.query(sql, checked.values.concat(req.params.id), function(err, result)
	{
		if(err)
		{
			console.log("There was an error updating an event", err);
			return res.status(500).json({ error: "Could not update the event. Please try again." });
		}
		if(result.affectedRows === 0)
			return res.status(404).json({ error: "That event was not found." });
		res.json({ updated: true });
	});
});

//DELETE: admins remove an event (its RSVPs go with it)
app.delete("/api/events/:id", requireRole("admin"), function(req, res)
{
	conn.query("DELETE FROM events WHERE event_id = ?", [req.params.id], function(err, result)
	{
		if(err)
		{
			console.log("There was an error deleting an event", err);
			return res.status(500).json({ error: "Could not delete the event. Please try again." });
		}
		if(result.affectedRows === 0)
			return res.status(404).json({ error: "That event was not found." });
		res.json({ deleted: true });
	});
});

//RSVP: any logged in user says they are going (only to events that have not happened yet)
app.post("/api/events/:id/rsvp", requireLogin, function(req, res)
{
	let sql = `INSERT IGNORE INTO event_rsvps (event_id, user_id)
		SELECT event_id, ? FROM events WHERE event_id = ? AND IFNULL(ends_at, starts_at) >= NOW()`;
	conn.query(sql, [req.session.userId, req.params.id], function(err, result)
	{
		if(err)
		{
			console.log("There was an error saving an RSVP", err);
			return res.status(500).json({ error: "Could not save your RSVP. Please try again." });
		}
		//0 rows means the event is over or does not exist (or you were already going, which is fine)
		conn.query("SELECT IFNULL(ends_at, starts_at) < NOW() AS is_over FROM events WHERE event_id = ?", [req.params.id], function(err, rows)
		{
			if(!err && rows.length === 0)
				return res.status(404).json({ error: "That event was not found." });
			if(!err && rows[0].is_over)
				return res.status(400).json({ error: "That event has already happened." });
			res.json({ going: true });
		});
	});
});

//un-RSVP
app.delete("/api/events/:id/rsvp", requireLogin, function(req, res)
{
	conn.query("DELETE FROM event_rsvps WHERE event_id = ? AND user_id = ?", [req.params.id, req.session.userId], function(err)
	{
		if(err)
		{
			console.log("There was an error removing an RSVP", err);
			return res.status(500).json({ error: "Could not update your RSVP. Please try again." });
		}
		res.json({ going: false });
	});
});

/* ----------------------------------------------------------
   Community forum (with moderation)
   Anyone can read posts and comments. Logged in users can
   post, comment, like, repost and report, and change or delete
   their own. Admins can hide, lock and delete anything, and
   work through a queue of reported and crisis-flagged posts.
   ---------------------------------------------------------- */
const forumCategories = ["General", "Stress", "Sleep", "Relationships", "Academics", "Wins"];
const reportReasons = ["harassment", "hate", "self-harm", "spam", "misinformation", "other"];
//this many open reports hides a post or comment until an admin looks at it
const autoHideReports = 3;

//words that suggest someone may be in danger: the post still goes up, the author is shown
//crisis resources straight away, and the post goes to the top of the admin queue
const crisisPatterns = [
	/\b(kill|hurt|harm)(ing)?\s+my\s*self\b/i,
	/\bsuicid(e|al)\b/i,
	/\bend(ing)?\s+(it\s+all|my\s+life)\b/i,
	/\b(want|wanna|going)\s+to\s+die\b/i,
	/\bno\s+reason\s+to\s+(live|go\s+on)\b/i,
	/\bself[-\s]?harm/i,
	/\bcut(ting)?\s+myself\b/i,
	/\bbetter\s+off\s+(dead|without\s+me)\b/i,
	/\bdon'?t\s+want\s+to\s+(be\s+here|live)\b/i
];

//phrases that are never allowed (telling someone to hurt themselves); add more here as needed
const blockedPatterns = [
	/\bkys\b/i,
	/\bkill\s+your\s*self\b/i,
	/\bgo\s+(and\s+)?die\b/i,
	/\byou\s+should\s+(just\s+)?die\b/i
];

//checks text before it is saved: { blocked: message } or { crisis: true/false }
function checkForumText(text)
{
	if(blockedPatterns.some(function(p) { return p.test(text); }))
		return { blocked: "That message breaks the community guidelines. Please be kind, everyone here is going through something." };
	//lots of links in one message is almost always spam
	if((text.match(/https?:\/\//gi) || []).length > 3)
		return { blocked: "Too many links in one message. Please share at most 3." };
	return { crisis: crisisPatterns.some(function(p) { return p.test(text); }) };
}

//slows down flooding: at most 5 new posts, reposts or comments per person per minute
const recentActions = new Map();
function tooFast(userId)
{
	let now = Date.now();
	let times = (recentActions.get(userId) || []).filter(function(t) { return now - t < 60000; });
	if(times.length >= 5)
	{
		recentActions.set(userId, times);
		return true;
	}
	times.push(now);
	recentActions.set(userId, times);
	return false;
}

//small helper so the moderation code can use await instead of nested callbacks
function q(sql, params)
{
	return new Promise(function(resolve, reject)
	{
		conn.query(sql, params || [], function(err, rows) { if(err) reject(err); else resolve(rows); });
	});
}

//writes one line to the moderation log (adminId is null for automatic actions)
function logModeration(adminId, action, targetType, targetId, note)
{
	return q("INSERT INTO moderation_log (admin_id, action, target_type, target_id, note) VALUES (?, ?, ?, ?, ?)",
		[adminId, action, targetType, targetId, note ? String(note).slice(0, 255) : null]);
}

//the name shown on a post or comment
//anonymous posts show "Anonymous" to everyone except the author and admins
function authorName(row, viewerId, viewerRole)
{
	let realName = row.first_name ? row.first_name + " " + (row.last_name ? row.last_name.charAt(0) + "." : "") : row.username;
	if(!row.is_anonymous)
		return realName.trim();
	if(row.user_id === viewerId)
		return "Anonymous (you)";
	if(viewerRole === "admin")
		return "Anonymous (" + realName.trim() + ")";
	return "Anonymous";
}

//READ: every post the viewer may see, newest first, with counts and the original post for reposts
//hidden posts are left out, except for their own author (who sees a "under review" note) and admins
app.get("/api/forum/posts", function(req, res)
{
	let me = req.session.userId || 0;
	let isAdmin = req.session.role === "admin";
	let sql = `SELECT p.post_id, p.user_id, p.title, p.body, p.category, p.is_anonymous, p.repost_of, p.created_at, p.updated_at,
			p.is_hidden, p.hidden_reason, p.is_locked, p.crisis_flag,
			u.username, u.first_name, u.last_name, u.role,
			(SELECT COUNT(*) FROM post_likes l WHERE l.post_id = p.post_id) AS like_count,
			(SELECT COUNT(*) FROM forum_comments c WHERE c.post_id = p.post_id AND c.is_hidden = 0) AS comment_count,
			(SELECT COUNT(*) FROM forum_posts r WHERE r.repost_of = p.post_id AND r.is_hidden = 0) AS repost_count,
			(SELECT COUNT(*) FROM forum_reports fr WHERE fr.post_id = p.post_id AND fr.status = 'open') AS open_reports,
			EXISTS(SELECT 1 FROM post_likes l WHERE l.post_id = p.post_id AND l.user_id = ?) AS liked,
			EXISTS(SELECT 1 FROM forum_posts r WHERE r.repost_of = p.post_id AND r.user_id = ?) AS reposted,
			EXISTS(SELECT 1 FROM forum_reports fr WHERE fr.post_id = p.post_id AND fr.reporter_id = ?) AS reported,
			o.user_id AS o_user_id, o.title AS o_title, o.body AS o_body, o.category AS o_category,
			o.is_anonymous AS o_is_anonymous, o.created_at AS o_created_at, o.is_hidden AS o_is_hidden,
			ou.username AS o_username, ou.first_name AS o_first_name, ou.last_name AS o_last_name, ou.role AS o_role
		FROM forum_posts p
		JOIN users u ON u.user_id = p.user_id
		LEFT JOIN forum_posts o ON o.post_id = p.repost_of
		LEFT JOIN users ou ON ou.user_id = o.user_id
		ORDER BY p.created_at DESC, p.post_id DESC`;
	conn.query(sql, [me, me, me], function(err, rows)
	{
		if(err)
		{
			console.log("There was an error loading the forum", err);
			return res.status(500).json({ error: "Could not load the forum. Please try again." });
		}
		let role = req.session.role;
		let visible = rows.filter(function(r) { return !r.is_hidden || r.user_id === me || isAdmin; });
		res.json({
			loggedIn: Boolean(req.session.userId),
			isAdmin: isAdmin,
			posts: visible.map(function(r)
			{
				let mine = r.user_id === me;
				let post = {
					post_id: r.post_id, title: r.title, body: r.body, category: r.category,
					is_anonymous: Boolean(r.is_anonymous), created_at: r.created_at,
					edited: r.updated_at - r.created_at > 60000,
					author: authorName(r, me, role),
					author_role: r.is_anonymous ? null : r.role, //shows a "Therapist" badge
					like_count: r.like_count, comment_count: r.comment_count, repost_count: r.repost_count,
					liked: Boolean(r.liked), reposted: Boolean(r.reposted), reported: Boolean(r.reported),
					mine: mine,
					can_delete: mine || isAdmin,
					is_locked: Boolean(r.is_locked),
					//only the author and admins learn that a post is hidden, and why
					is_hidden: (mine || isAdmin) ? Boolean(r.is_hidden) : false,
					hidden_reason: (mine || isAdmin) ? r.hidden_reason : null,
					crisis: isAdmin ? Boolean(r.crisis_flag) : false,
					open_reports: isAdmin ? r.open_reports : 0,
					repost_of: null
				};
				if(r.repost_of)
				{
					//a repost of a hidden post only shows a placeholder to other students
					let originalHidden = r.o_is_hidden && !isAdmin && r.o_user_id !== me;
					post.repost_of = originalHidden ? { post_id: r.repost_of, hidden: true } : {
						post_id: r.repost_of, title: r.o_title, body: r.o_body, category: r.o_category, created_at: r.o_created_at,
						author: authorName({ user_id: r.o_user_id, username: r.o_username, first_name: r.o_first_name,
							last_name: r.o_last_name, is_anonymous: r.o_is_anonymous }, me, role),
						author_role: r.o_is_anonymous ? null : r.o_role
					};
				}
				return post;
			})
		});
	});
});

//checks a post or comment form; reposts and comments have no title
function readForumText(body, needsTitle, maxLength)
{
	let title = String(body.title || "").trim();
	let text = String(body.body || "").trim();
	if(needsTitle && (!title || title.length > 150))
		return { error: "Please give your post a title (at most 150 characters)." };
	if(needsTitle && !text)
		return { error: "Please write something in your post." };
	if(text.length > maxLength)
		return { error: "That is too long (at most " + maxLength + " characters)." };
	if(needsTitle && !forumCategories.includes(body.category))
		return { error: "Please pick a topic." };
	let check = checkForumText(title + " " + text);
	if(check.blocked)
		return { error: check.blocked };
	return { title: title, body: text, category: body.category, anonymous: Boolean(body.is_anonymous), crisis: check.crisis };
}

//CREATE: a new post
app.post("/api/forum/posts", requireLogin, function(req, res)
{
	let p = readForumText(req.body, true, 5000);
	if(p.error)
		return res.status(400).json({ error: p.error });
	if(req.session.role !== "admin" && tooFast(req.session.userId))
		return res.status(429).json({ error: "You are posting very quickly. Please wait a minute and try again." });
	let sql = "INSERT INTO forum_posts (user_id, title, body, category, is_anonymous, crisis_flag) VALUES (?, ?, ?, ?, ?, ?)";
	conn.query(sql, [req.session.userId, p.title, p.body, p.category, p.anonymous, p.crisis], function(err, result)
	{
		if(err)
		{
			console.log("There was an error adding a post", err);
			return res.status(500).json({ error: "Could not post. Please try again." });
		}
		//crisis: true tells the page to show the 988 resources to the author right away
		res.status(201).json({ post_id: result.insertId, crisis: p.crisis });
	});
});

//CREATE: repost someone's post to the feed, with an optional thought of your own
app.post("/api/forum/posts/:id/repost", requireLogin, function(req, res)
{
	let p = readForumText(req.body, false, 1000);
	if(p.error)
		return res.status(400).json({ error: p.error });
	//reposting a repost shares the original instead; hidden posts cannot be reposted
	conn.query("SELECT post_id, repost_of, is_hidden FROM forum_posts WHERE post_id = ?", [req.params.id], function(err, rows)
	{
		if(err || rows.length === 0 || rows[0].is_hidden)
		{
			if(err) console.log("There was an error finding a post to repost", err);
			return res.status(err ? 500 : 404).json({ error: err ? "Could not repost. Please try again." : "That post was not found." });
		}
		if(req.session.role !== "admin" && tooFast(req.session.userId))
			return res.status(429).json({ error: "You are posting very quickly. Please wait a minute and try again." });
		let originalId = rows[0].repost_of || rows[0].post_id;
		let sql = "INSERT INTO forum_posts (user_id, body, category, is_anonymous, repost_of, crisis_flag) VALUES (?, ?, 'General', ?, ?, ?)";
		conn.query(sql, [req.session.userId, p.body, p.anonymous, originalId, p.crisis], function(err, result)
		{
			if(err)
			{
				if(err.code === "ER_DUP_ENTRY")
					return res.status(409).json({ error: "You already reposted that." });
				console.log("There was an error reposting", err);
				return res.status(500).json({ error: "Could not repost. Please try again." });
			}
			res.status(201).json({ post_id: result.insertId, crisis: p.crisis });
		});
	});
});

//UPDATE: change your own post (a repost only has its own short text)
//a crisis flag, once set, stays until an admin has looked at it
app.put("/api/forum/posts/:id", requireLogin, function(req, res)
{
	conn.query("SELECT repost_of FROM forum_posts WHERE post_id = ? AND user_id = ?", [req.params.id, req.session.userId], function(err, rows)
	{
		if(err)
		{
			console.log("There was an error loading a post", err);
			return res.status(500).json({ error: "Could not update the post. Please try again." });
		}
		if(rows.length === 0)
			return res.status(404).json({ error: "That post was not found, or it is not yours." });
		let isRepost = Boolean(rows[0].repost_of);
		let p = readForumText(req.body, !isRepost, isRepost ? 1000 : 5000);
		if(p.error)
			return res.status(400).json({ error: p.error });
		let sql = isRepost
			? "UPDATE forum_posts SET body = ?, is_anonymous = ?, crisis_flag = crisis_flag OR ? WHERE post_id = ? AND user_id = ?"
			: "UPDATE forum_posts SET title = ?, body = ?, category = ?, is_anonymous = ?, crisis_flag = crisis_flag OR ? WHERE post_id = ? AND user_id = ?";
		let values = isRepost
			? [p.body, p.anonymous, p.crisis, req.params.id, req.session.userId]
			: [p.title, p.body, p.category, p.anonymous, p.crisis, req.params.id, req.session.userId];
		conn.query(sql, values, function(err)
		{
			if(err)
			{
				console.log("There was an error updating a post", err);
				return res.status(500).json({ error: "Could not update the post. Please try again." });
			}
			res.json({ updated: true, crisis: p.crisis });
		});
	});
});

//DELETE: your own post, or any post if you are an admin (comments, likes, reports and reposts go with it)
app.delete("/api/forum/posts/:id", requireLogin, function(req, res)
{
	let isAdmin = req.session.role === "admin";
	conn.query("SELECT user_id, title, body FROM forum_posts WHERE post_id = ?", [req.params.id], function(err, rows)
	{
		if(err)
		{
			console.log("There was an error finding a post", err);
			return res.status(500).json({ error: "Could not delete the post. Please try again." });
		}
		if(rows.length === 0 || (!isAdmin && rows[0].user_id !== req.session.userId))
			return res.status(404).json({ error: "That post was not found, or it is not yours." });
		conn.query("DELETE FROM forum_posts WHERE post_id = ?", [req.params.id], function(err)
		{
			if(err)
			{
				console.log("There was an error deleting a post", err);
				return res.status(500).json({ error: "Could not delete the post. Please try again." });
			}
			//an admin removing someone else's post goes in the moderation log
			if(isAdmin && rows[0].user_id !== req.session.userId)
				logModeration(req.session.userId, "delete", "post", Number(req.params.id), rows[0].title || rows[0].body)
					.catch(function(e) { console.log("Could not write the moderation log", e); });
			res.json({ deleted: true });
		});
	});
});

//like and unlike (not on hidden posts)
app.post("/api/forum/posts/:id/like", requireLogin, function(req, res)
{
	let sql = "INSERT IGNORE INTO post_likes (post_id, user_id) SELECT post_id, ? FROM forum_posts WHERE post_id = ? AND is_hidden = 0";
	conn.query(sql, [req.session.userId, req.params.id], function(err)
	{
		if(err)
		{
			console.log("There was an error liking a post", err);
			return res.status(500).json({ error: "Could not like the post. Please try again." });
		}
		res.json({ liked: true });
	});
});

app.delete("/api/forum/posts/:id/like", requireLogin, function(req, res)
{
	conn.query("DELETE FROM post_likes WHERE post_id = ? AND user_id = ?", [req.params.id, req.session.userId], function(err)
	{
		if(err)
		{
			console.log("There was an error unliking a post", err);
			return res.status(500).json({ error: "Could not update the like. Please try again." });
		}
		res.json({ liked: false });
	});
});

//READ: the comments on one post, oldest first (hidden ones only for their author and admins)
app.get("/api/forum/posts/:id/comments", function(req, res)
{
	let me = req.session.userId || 0;
	let isAdmin = req.session.role === "admin";
	let sql = `SELECT c.comment_id, c.user_id, c.body, c.is_anonymous, c.created_at, c.updated_at, c.is_hidden, c.hidden_reason, c.crisis_flag,
			u.username, u.first_name, u.last_name, u.role,
			EXISTS(SELECT 1 FROM forum_reports fr WHERE fr.comment_id = c.comment_id AND fr.reporter_id = ?) AS reported
		FROM forum_comments c JOIN users u ON u.user_id = c.user_id
		JOIN forum_posts p ON p.post_id = c.post_id
		WHERE c.post_id = ? AND (p.is_hidden = 0 OR p.user_id = ? OR ?)
		ORDER BY c.created_at, c.comment_id`;
	conn.query(sql, [me, req.params.id, me, isAdmin], function(err, rows)
	{
		if(err)
		{
			console.log("There was an error loading comments", err);
			return res.status(500).json({ error: "Could not load comments. Please try again." });
		}
		res.json(rows.filter(function(c) { return !c.is_hidden || c.user_id === me || isAdmin; }).map(function(c)
		{
			let mine = c.user_id === me;
			return {
				comment_id: c.comment_id, body: c.body, is_anonymous: Boolean(c.is_anonymous), created_at: c.created_at,
				edited: c.updated_at - c.created_at > 60000,
				author: authorName(c, me, req.session.role),
				author_role: c.is_anonymous ? null : c.role,
				mine: mine,
				can_delete: mine || isAdmin,
				reported: Boolean(c.reported),
				is_hidden: (mine || isAdmin) ? Boolean(c.is_hidden) : false,
				crisis: isAdmin ? Boolean(c.crisis_flag) : false
			};
		}));
	});
});

//CREATE: comment on a post (not on hidden or locked ones, except by an admin)
app.post("/api/forum/posts/:id/comments", requireLogin, function(req, res)
{
	let text = String(req.body.body || "").trim();
	if(!text || text.length > 2000)
		return res.status(400).json({ error: "Comments need some text (at most 2000 characters)." });
	let check = checkForumText(text);
	if(check.blocked)
		return res.status(400).json({ error: check.blocked });
	let isAdmin = req.session.role === "admin";
	conn.query("SELECT is_hidden, is_locked FROM forum_posts WHERE post_id = ?", [req.params.id], function(err, rows)
	{
		if(err)
		{
			console.log("There was an error finding a post", err);
			return res.status(500).json({ error: "Could not add your comment. Please try again." });
		}
		if(rows.length === 0 || (rows[0].is_hidden && !isAdmin))
			return res.status(404).json({ error: "That post was not found." });
		if(rows[0].is_locked && !isAdmin)
			return res.status(403).json({ error: "This conversation is locked, so no new comments can be added." });
		if(!isAdmin && tooFast(req.session.userId))
			return res.status(429).json({ error: "You are posting very quickly. Please wait a minute and try again." });
		let sql = "INSERT INTO forum_comments (post_id, user_id, body, is_anonymous, crisis_flag) VALUES (?, ?, ?, ?, ?)";
		conn.query(sql, [req.params.id, req.session.userId, text, Boolean(req.body.is_anonymous), check.crisis], function(err, result)
		{
			if(err)
			{
				console.log("There was an error adding a comment", err);
				return res.status(500).json({ error: "Could not add your comment. Please try again." });
			}
			res.status(201).json({ comment_id: result.insertId, crisis: check.crisis });
		});
	});
});

//UPDATE: change your own comment
app.put("/api/forum/comments/:id", requireLogin, function(req, res)
{
	let text = String(req.body.body || "").trim();
	if(!text || text.length > 2000)
		return res.status(400).json({ error: "Comments need some text (at most 2000 characters)." });
	let check = checkForumText(text);
	if(check.blocked)
		return res.status(400).json({ error: check.blocked });
	let sql = "UPDATE forum_comments SET body = ?, is_anonymous = ?, crisis_flag = crisis_flag OR ? WHERE comment_id = ? AND user_id = ?";
	conn.query(sql, [text, Boolean(req.body.is_anonymous), check.crisis, req.params.id, req.session.userId], function(err, result)
	{
		if(err)
		{
			console.log("There was an error updating a comment", err);
			return res.status(500).json({ error: "Could not update your comment. Please try again." });
		}
		if(result.affectedRows === 0)
			return res.status(404).json({ error: "That comment was not found, or it is not yours." });
		res.json({ updated: true, crisis: check.crisis });
	});
});

//DELETE: your own comment, or any comment if you are an admin
app.delete("/api/forum/comments/:id", requireLogin, function(req, res)
{
	let isAdmin = req.session.role === "admin";
	conn.query("SELECT user_id, body FROM forum_comments WHERE comment_id = ?", [req.params.id], function(err, rows)
	{
		if(err)
		{
			console.log("There was an error finding a comment", err);
			return res.status(500).json({ error: "Could not delete the comment. Please try again." });
		}
		if(rows.length === 0 || (!isAdmin && rows[0].user_id !== req.session.userId))
			return res.status(404).json({ error: "That comment was not found, or it is not yours." });
		conn.query("DELETE FROM forum_comments WHERE comment_id = ?", [req.params.id], function(err)
		{
			if(err)
			{
				console.log("There was an error deleting a comment", err);
				return res.status(500).json({ error: "Could not delete the comment. Please try again." });
			}
			if(isAdmin && rows[0].user_id !== req.session.userId)
				logModeration(req.session.userId, "delete", "comment", Number(req.params.id), rows[0].body)
					.catch(function(e) { console.log("Could not write the moderation log", e); });
			res.json({ deleted: true });
		});
	});
});

//REPORT a post or a comment; enough open reports hide it until an admin reviews it
async function reportContent(req, res, type)
{
	let reason = req.body.reason;
	let details = String(req.body.details || "").trim();
	if(!reportReasons.includes(reason))
		return res.status(400).json({ error: "Please pick a reason for the report." });
	if(details.length > 500)
		return res.status(400).json({ error: "Details can be at most 500 characters." });
	let table = type === "post" ? "forum_posts" : "forum_comments";
	let idColumn = type === "post" ? "post_id" : "comment_id";
	try
	{
		let rows = await q("SELECT user_id, is_hidden FROM " + table + " WHERE " + idColumn + " = ?", [req.params.id]);
		if(rows.length === 0)
			return res.status(404).json({ error: "That " + type + " was not found." });
		if(rows[0].user_id === req.session.userId)
			return res.status(400).json({ error: "You cannot report your own " + type + ". You can edit or delete it instead." });
		await q("INSERT INTO forum_reports (" + idColumn + ", reporter_id, reason, details) VALUES (?, ?, ?, ?)",
			[req.params.id, req.session.userId, reason, details || null]);
		let count = (await q("SELECT COUNT(*) AS n FROM forum_reports WHERE " + idColumn + " = ? AND status = 'open'", [req.params.id]))[0].n;
		let hidden = Boolean(rows[0].is_hidden);
		if(!hidden && count >= autoHideReports)
		{
			await q("UPDATE " + table + " SET is_hidden = 1, hidden_reason = 'reports' WHERE " + idColumn + " = ?", [req.params.id]);
			await logModeration(null, "auto-hide", type, Number(req.params.id), count + " reports");
			hidden = true;
		}
		res.status(201).json({ reported: true, hidden: hidden });
	}
	catch(err)
	{
		if(err.code === "ER_DUP_ENTRY")
			return res.status(409).json({ error: "You already reported this. An admin will review it." });
		console.log("There was an error saving a report", err);
		res.status(500).json({ error: "Could not send your report. Please try again." });
	}
}

app.post("/api/forum/posts/:id/report", requireLogin, function(req, res) { reportContent(req, res, "post"); });
app.post("/api/forum/comments/:id/report", requireLogin, function(req, res) { reportContent(req, res, "comment"); });

//ADMIN: numbers for the overview charts (the last 8 weeks, weeks start on Monday)
app.get("/api/admin/stats", requireRole("admin"), async function(req, res)
{
	try
	{
		//the Monday of each of the last 8 weeks, oldest first
		let today = new Date(todayString() + "T00:00:00Z");
		let monday = addDays(todayString(), -((today.getUTCDay() + 6) % 7));
		let weeks = [];
		for(let i = 7; i >= 0; i--)
			weeks.push({ start: addDays(monday, -7 * i), signups: 0, bookings: 0 });
		let first = weeks[0].start;
		let weekOf = function(dateString)
		{
			for(let i = weeks.length - 1; i >= 0; i--)
				if(dateString >= weeks[i].start) return weeks[i];
			return null;
		};
		let signups = await q("SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS d FROM users WHERE created_at >= ?", [first]);
		signups.forEach(function(r) { let w = weekOf(r.d); if(w) w.signups++; });
		let bookings = await q("SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS d FROM appointments WHERE created_at >= ?", [first]);
		bookings.forEach(function(r) { let w = weekOf(r.d); if(w) w.bookings++; });
		let urgency = await q("SELECT urgency, COUNT(*) AS n FROM support_requests WHERE status <> 'resolved' GROUP BY urgency");
		let totals = (await q(`SELECT
				(SELECT COUNT(*) FROM appointments WHERE status = 'confirmed' AND appt_date >= CURDATE()) AS upcoming_sessions,
				(SELECT COUNT(*) FROM appointments WHERE status = 'requested' AND appt_date >= CURDATE()) AS waiting_requests,
				(SELECT COUNT(*) FROM events WHERE IFNULL(ends_at, starts_at) >= NOW()) AS upcoming_events,
				(SELECT COUNT(*) FROM forum_posts WHERE created_at >= NOW() - INTERVAL 7 DAY) AS posts_this_week`))[0];
		res.json({
			weeks: weeks,
			support_by_urgency: ["urgent", "high", "medium", "low"].map(function(u)
			{
				let row = urgency.filter(function(r) { return r.urgency === u; })[0];
				return { urgency: u, count: row ? row.n : 0 };
			}),
			totals: totals
		});
	}
	catch(err)
	{
		console.log("There was an error loading admin stats", err);
		res.status(500).json({ error: "Could not load the overview numbers." });
	}
});

//ADMIN: the moderation queue = anything reported, crisis-flagged or hidden, most pressing first
app.get("/api/admin/moderation", requireRole("admin"), async function(req, res)
{
	try
	{
		let posts = await q(`SELECT 'post' AS type, p.post_id AS id, p.post_id, p.title, p.body, p.is_hidden, p.hidden_reason,
				p.is_locked, p.crisis_flag, p.is_anonymous, p.created_at, p.repost_of,
				u.user_id AS author_id, u.username, u.first_name, u.last_name, u.role AS author_role, u.status AS author_status,
				(SELECT COUNT(*) FROM forum_reports r WHERE r.post_id = p.post_id AND r.status = 'open') AS open_reports
			FROM forum_posts p JOIN users u ON u.user_id = p.user_id
			WHERE p.crisis_flag = 1 OR p.is_hidden = 1 OR EXISTS(SELECT 1 FROM forum_reports r WHERE r.post_id = p.post_id AND r.status = 'open')`);
		let comments = await q(`SELECT 'comment' AS type, c.comment_id AS id, c.post_id, p.title, c.body, c.is_hidden, c.hidden_reason,
				0 AS is_locked, c.crisis_flag, c.is_anonymous, c.created_at, NULL AS repost_of,
				u.user_id AS author_id, u.username, u.first_name, u.last_name, u.role AS author_role, u.status AS author_status,
				(SELECT COUNT(*) FROM forum_reports r WHERE r.comment_id = c.comment_id AND r.status = 'open') AS open_reports
			FROM forum_comments c JOIN users u ON u.user_id = c.user_id JOIN forum_posts p ON p.post_id = c.post_id
			WHERE c.crisis_flag = 1 OR c.is_hidden = 1 OR EXISTS(SELECT 1 FROM forum_reports r WHERE r.comment_id = c.comment_id AND r.status = 'open')`);
		let reports = await q(`SELECT r.post_id, r.comment_id, r.reason, r.details, r.created_at,
				CONCAT(IFNULL(u.first_name, u.username), ' ', IFNULL(u.last_name, '')) AS reporter
			FROM forum_reports r JOIN users u ON u.user_id = r.reporter_id WHERE r.status = 'open' ORDER BY r.created_at`);
		let items = posts.concat(comments).map(function(it)
		{
			it.author = ((it.first_name || it.username) + " " + (it.last_name || "")).trim();
			it.is_hidden = Boolean(it.is_hidden);
			it.is_locked = Boolean(it.is_locked);
			it.crisis = Boolean(it.crisis_flag);
			it.is_anonymous = Boolean(it.is_anonymous);
			it.reports = reports.filter(function(r) { return it.type === "post" ? r.post_id === it.id : r.comment_id === it.id; });
			delete it.first_name; delete it.last_name; delete it.crisis_flag;
			return it;
		});
		//crisis first, then the most reported, then the newest
		items.sort(function(a, b) { return (b.crisis - a.crisis) || (b.open_reports - a.open_reports) || (new Date(b.created_at) - new Date(a.created_at)); });
		res.json({
			items: items,
			counts: {
				crisis: items.filter(function(i) { return i.crisis; }).length,
				reported: items.filter(function(i) { return i.open_reports > 0; }).length,
				hidden: items.filter(function(i) { return i.is_hidden; }).length
			}
		});
	}
	catch(err)
	{
		console.log("There was an error loading the moderation queue", err);
		res.status(500).json({ error: "Could not load the moderation queue." });
	}
});

//ADMIN: act on one post or comment
//  hide / unhide       take it off the forum, or put it back
//  lock / unlock       stop or allow new comments (posts only)
//  dismiss             the reports were wrong: close them, clear the crisis flag, and un-hide if reports hid it
//  disable_author      block the author's account (not other admins)
app.put("/api/admin/moderation/:type/:id", requireRole("admin"), async function(req, res)
{
	let type = req.params.type;
	let action = req.body.action;
	let note = String(req.body.note || "").trim();
	if(type !== "post" && type !== "comment")
		return res.status(400).json({ error: "Type must be post or comment." });
	if(!["hide", "unhide", "lock", "unlock", "dismiss", "disable_author"].includes(action))
		return res.status(400).json({ error: "Unknown moderation action." });
	if((action === "lock" || action === "unlock") && type !== "post")
		return res.status(400).json({ error: "Only posts can be locked." });
	let table = type === "post" ? "forum_posts" : "forum_comments";
	let idColumn = type === "post" ? "post_id" : "comment_id";
	let admin = req.session.userId;
	try
	{
		let rows = await q("SELECT t.user_id, t.hidden_reason, u.role FROM " + table + " t JOIN users u ON u.user_id = t.user_id WHERE t." + idColumn + " = ?", [req.params.id]);
		if(rows.length === 0)
			return res.status(404).json({ error: "That " + type + " was not found." });
		let closeReports = function(status)
		{
			return q("UPDATE forum_reports SET status = ?, reviewed_by = ?, reviewed_at = NOW() WHERE " + idColumn + " = ? AND status = 'open'",
				[status, admin, req.params.id]);
		};
		if(action === "hide")
		{
			await q("UPDATE " + table + " SET is_hidden = 1, hidden_reason = 'admin' WHERE " + idColumn + " = ?", [req.params.id]);
			await closeReports("actioned");
		}
		if(action === "unhide")
			await q("UPDATE " + table + " SET is_hidden = 0, hidden_reason = NULL WHERE " + idColumn + " = ?", [req.params.id]);
		if(action === "lock" || action === "unlock")
			await q("UPDATE forum_posts SET is_locked = ? WHERE post_id = ?", [action === "lock", req.params.id]);
		if(action === "dismiss")
		{
			await closeReports("dismissed");
			await q("UPDATE " + table + " SET crisis_flag = 0" + (rows[0].hidden_reason === "reports" ? ", is_hidden = 0, hidden_reason = NULL" : "") +
				" WHERE " + idColumn + " = ?", [req.params.id]);
		}
		if(action === "disable_author")
		{
			if(rows[0].role === "admin")
				return res.status(400).json({ error: "Admin accounts cannot be disabled from here." });
			await q("UPDATE users SET status = 'disabled' WHERE user_id = ?", [rows[0].user_id]);
			await closeReports("actioned");
			await logModeration(admin, "disable_author", "user", rows[0].user_id, "from " + type + " " + req.params.id + (note ? ": " + note : ""));
		}
		else
			await logModeration(admin, action, type, Number(req.params.id), note);
		res.json({ done: true });
	}
	catch(err)
	{
		console.log("There was an error moderating", err);
		res.status(500).json({ error: "Could not apply that action. Please try again." });
	}
});

//ADMIN: the last 100 moderation actions
app.get("/api/admin/moderation/log", requireRole("admin"), function(req, res)
{
	let sql = `SELECT l.log_id, l.action, l.target_type, l.target_id, l.note, l.created_at,
			IFNULL(CONCAT(u.first_name, ' ', u.last_name), 'Automatic') AS admin_name
		FROM moderation_log l LEFT JOIN users u ON u.user_id = l.admin_id
		ORDER BY l.created_at DESC, l.log_id DESC LIMIT 100`;
	conn.query(sql, function(err, rows)
	{
		if(err)
		{
			console.log("There was an error loading the moderation log", err);
			return res.status(500).json({ error: "Could not load the log." });
		}
		res.json(rows);
	});
});

/* ----------------------------------------------------------
   Ratings: students rate therapists they have had a session with
   ---------------------------------------------------------- */

//CREATE or UPDATE your rating of a therapist (one rating per student per therapist)
app.put("/api/ratings/:therapistId", requireRole("student"), function(req, res)
{
	let comment = String(req.body.comment || "").trim();
	if(!inRange(req.body.stars, 1, 5, true))
		return res.status(400).json({ error: "Please pick 1 to 5 stars." });
	if(comment.length > 500)
		return res.status(400).json({ error: "Your comment can be at most 500 characters." });

	//only after a confirmed session that has already happened
	let checkSql = `SELECT 1 FROM appointments WHERE student_id = ? AND therapist_id = ? AND status = 'confirmed' AND appt_date < CURDATE() LIMIT 1`;
	conn.query(checkSql, [req.session.userId, req.params.therapistId], function(err, rows)
	{
		if(err)
		{
			console.log("There was an error checking sessions for a rating", err);
			return res.status(500).json({ error: "Could not save your rating. Please try again." });
		}
		if(rows.length === 0)
			return res.status(403).json({ error: "You can rate a therapist after you have had a session with them." });
		let sql = `INSERT INTO therapist_ratings (therapist_id, student_id, stars, comment) VALUES (?, ?, ?, ?)
			ON DUPLICATE KEY UPDATE stars = VALUES(stars), comment = VALUES(comment)`;
		conn.query(sql, [req.params.therapistId, req.session.userId, Number(req.body.stars), comment || null], function(err)
		{
			if(err)
			{
				console.log("There was an error saving a rating", err);
				return res.status(500).json({ error: "Could not save your rating. Please try again." });
			}
			res.json({ saved: true });
		});
	});
});

//DELETE your rating of a therapist
app.delete("/api/ratings/:therapistId", requireRole("student"), function(req, res)
{
	conn.query("DELETE FROM therapist_ratings WHERE therapist_id = ? AND student_id = ?", [req.params.therapistId, req.session.userId], function(err, result)
	{
		if(err)
		{
			console.log("There was an error deleting a rating", err);
			return res.status(500).json({ error: "Could not delete your rating. Please try again." });
		}
		if(result.affectedRows === 0)
			return res.status(404).json({ error: "You have not rated that therapist." });
		res.json({ deleted: true });
	});
});

/* ----------------------------------------------------------
   Sharing wellness data with a therapist
   Students choose, per therapist, whether that therapist can
   see their wellness logs. Nothing is shared by default.
   ---------------------------------------------------------- */

//READ: therapists the student has booked with, and whether each one can see their logs
app.get("/api/wellness/shares", requireRole("student"), function(req, res)
{
	let me = req.session.userId;
	let sql = `SELECT u.user_id AS therapist_id, CONCAT(u.first_name, ' ', u.last_name) AS name,
			EXISTS(SELECT 1 FROM wellness_shares ws WHERE ws.student_id = ? AND ws.therapist_id = u.user_id) AS shared
		FROM users u
		WHERE u.role = 'therapist' AND (
			u.user_id IN (SELECT therapist_id FROM appointments WHERE student_id = ? AND status IN ('requested', 'confirmed'))
			OR u.user_id IN (SELECT therapist_id FROM wellness_shares WHERE student_id = ?))
		ORDER BY name`;
	conn.query(sql, [me, me, me], function(err, rows)
	{
		if(err)
		{
			console.log("There was an error loading wellness shares", err);
			return res.status(500).json({ error: "Could not load your sharing settings." });
		}
		rows.forEach(function(r) { r.shared = Boolean(r.shared); });
		res.json(rows);
	});
});

//CREATE: start sharing with a therapist you have booked
app.put("/api/wellness/shares/:therapistId", requireRole("student"), function(req, res)
{
	let checkSql = "SELECT 1 FROM appointments WHERE student_id = ? AND therapist_id = ? AND status IN ('requested', 'confirmed') LIMIT 1";
	conn.query(checkSql, [req.session.userId, req.params.therapistId], function(err, rows)
	{
		if(err)
		{
			console.log("There was an error checking a share", err);
			return res.status(500).json({ error: "Could not update sharing. Please try again." });
		}
		if(rows.length === 0)
			return res.status(403).json({ error: "You can only share with a therapist you have booked." });
		conn.query("INSERT IGNORE INTO wellness_shares (student_id, therapist_id) VALUES (?, ?)", [req.session.userId, req.params.therapistId], function(err)
		{
			if(err)
			{
				console.log("There was an error sharing wellness data", err);
				return res.status(500).json({ error: "Could not update sharing. Please try again." });
			}
			res.json({ shared: true });
		});
	});
});

//DELETE: stop sharing
app.delete("/api/wellness/shares/:therapistId", requireRole("student"), function(req, res)
{
	conn.query("DELETE FROM wellness_shares WHERE student_id = ? AND therapist_id = ?", [req.session.userId, req.params.therapistId], function(err)
	{
		if(err)
		{
			console.log("There was an error stopping a share", err);
			return res.status(500).json({ error: "Could not update sharing. Please try again." });
		}
		res.json({ shared: false });
	});
});

//a therapist reads the logs of a student who shared them (403 for anyone else)
app.get("/api/therapist/students/:studentId/wellness", requireRole("therapist"), function(req, res)
{
	let checkSql = `SELECT CONCAT(u.first_name, ' ', u.last_name) AS name FROM wellness_shares ws
		JOIN users u ON u.user_id = ws.student_id WHERE ws.student_id = ? AND ws.therapist_id = ?`;
	conn.query(checkSql, [req.params.studentId, req.session.userId], function(err, rows)
	{
		if(err)
		{
			console.log("There was an error checking shared wellness data", err);
			return res.status(500).json({ error: "Could not load wellness data." });
		}
		if(rows.length === 0)
			return res.status(403).json({ error: "This student has not shared their wellness data with you." });
		let sql = `SELECT DATE_FORMAT(log_date, '%Y-%m-%d') AS log_date, sleep_hours, exercise_minutes, meditation_minutes, stress_level, notes
			FROM wellness_logs WHERE user_id = ? ORDER BY log_date DESC LIMIT 30`;
		conn.query(sql, [req.params.studentId], function(err, logs)
		{
			if(err)
			{
				console.log("There was an error loading shared logs", err);
				return res.status(500).json({ error: "Could not load wellness data." });
			}
			res.json({ name: rows[0].name, logs: logs });
		});
	});
});

/* ----------------------------------------------------------
   Session notes and the AI summary
   Notes belong to the therapist of a confirmed appointment.
   The summary is made by the OpenAI API: the key is read from
   the OPENAI_API_KEY environment variable (put it in .env),
   it is never sent to the browser.
   ---------------------------------------------------------- */
const openaiKey = process.env.OPENAI_API_KEY || "";
const openaiModel = process.env.OPENAI_MODEL || "gpt-4o-mini";
const openaiBaseUrl = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");

//asks OpenAI for a short summary of a therapist's notes, gives back the text
async function summarizeNotes(notes)
{
	let response = await fetch(openaiBaseUrl + "/chat/completions", {
		method: "POST",
		headers: { "Authorization": "Bearer " + openaiKey, "Content-Type": "application/json" },
		body: JSON.stringify({
			model: openaiModel,
			temperature: 0.2,
			max_tokens: 350,
			messages: [
				{ role: "system", content: "You help a licensed counselor keep records. Summarize the counselor's private session notes " +
					"in 3 to 5 short bullet points: main concerns, what was discussed, any risk or safety indicators the notes mention " +
					"(say 'none noted' if there are none), and agreed next steps. Use only what is in the notes. Do not add diagnoses or advice." },
				{ role: "user", content: notes }
			]
		}),
		signal: AbortSignal.timeout(30000) //give up after 30 seconds
	});
	let data = await response.json().catch(function() { return {}; });
	if(!response.ok)
	{
		//log OpenAI's reason on the server, but never the key
		console.log("OpenAI request failed", response.status, data.error ? data.error.message : "");
		throw new Error(response.status === 401 ? "The OpenAI API key was not accepted." : "The AI service did not answer. Please try again.");
	}
	let text = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
	if(!text)
		throw new Error("The AI service sent back an empty summary.");
	return text.trim();
}

//only the therapist of a confirmed appointment can see or change its notes
function findNotes(req, done)
{
	let sql = `SELECT a.appointment_id, a.status, n.notes, n.ai_summary, n.notes_updated_at, n.summary_at
		FROM appointments a LEFT JOIN session_notes n ON n.appointment_id = a.appointment_id
		WHERE a.appointment_id = ? AND a.therapist_id = ?`;
	conn.query(sql, [req.params.appointmentId, req.session.userId], function(err, rows)
	{
		if(err)
		{
			console.log("There was an error loading session notes", err);
			return done({ status: 500, error: "Could not load the notes. Please try again." });
		}
		if(rows.length === 0)
			return done({ status: 404, error: "That appointment was not found." });
		if(rows[0].status !== "confirmed")
			return done({ status: 400, error: "Notes are only for confirmed sessions." });
		done(null, rows[0]);
	});
}

//READ
app.get("/api/therapist/notes/:appointmentId", requireRole("therapist"), function(req, res)
{
	findNotes(req, function(problem, row)
	{
		if(problem)
			return res.status(problem.status).json({ error: problem.error });
		res.json({
			notes: row.notes || "",
			ai_summary: row.ai_summary,
			summary_at: row.summary_at,
			//the summary was made before the notes last changed
			stale: Boolean(row.ai_summary && row.summary_at < row.notes_updated_at),
			ai_enabled: Boolean(openaiKey)
		});
	});
});

//CREATE or UPDATE
app.put("/api/therapist/notes/:appointmentId", requireRole("therapist"), function(req, res)
{
	let notes = String(req.body.notes || "").trim();
	if(!notes || notes.length > 10000)
		return res.status(400).json({ error: "Notes need some text (at most 10,000 characters)." });
	findNotes(req, function(problem)
	{
		if(problem)
			return res.status(problem.status).json({ error: problem.error });
		let sql = `INSERT INTO session_notes (appointment_id, therapist_id, notes, notes_updated_at) VALUES (?, ?, ?, NOW())
			ON DUPLICATE KEY UPDATE notes_updated_at = IF(notes = VALUES(notes), notes_updated_at, NOW()), notes = VALUES(notes)`;
		//(the time check comes first: once notes is replaced it would always look unchanged)
		conn.query(sql, [req.params.appointmentId, req.session.userId, notes], function(err)
		{
			if(err)
			{
				console.log("There was an error saving session notes", err);
				return res.status(500).json({ error: "Could not save the notes. Please try again." });
			}
			res.json({ saved: true });
		});
	});
});

//DELETE (the summary goes with the notes)
app.delete("/api/therapist/notes/:appointmentId", requireRole("therapist"), function(req, res)
{
	conn.query("DELETE FROM session_notes WHERE appointment_id = ? AND therapist_id = ?", [req.params.appointmentId, req.session.userId], function(err, result)
	{
		if(err)
		{
			console.log("There was an error deleting session notes", err);
			return res.status(500).json({ error: "Could not delete the notes. Please try again." });
		}
		if(result.affectedRows === 0)
			return res.status(404).json({ error: "There are no notes to delete." });
		res.json({ deleted: true });
	});
});

//makes (or remakes) the AI summary from the saved notes
app.post("/api/therapist/notes/:appointmentId/summary", requireRole("therapist"), function(req, res)
{
	if(!openaiKey)
		return res.status(503).json({ error: "AI summaries are not set up yet. Add OPENAI_API_KEY to the .env file and restart the server." });
	findNotes(req, function(problem, row)
	{
		if(problem)
			return res.status(problem.status).json({ error: problem.error });
		if(!row.notes)
			return res.status(400).json({ error: "Save some notes first, then make a summary." });
		summarizeNotes(row.notes)
			.then(function(summary)
			{
				let sql = "UPDATE session_notes SET ai_summary = ?, summary_at = NOW() WHERE appointment_id = ? AND therapist_id = ?";
				conn.query(sql, [summary, req.params.appointmentId, req.session.userId], function(err)
				{
					if(err)
					{
						console.log("There was an error saving a summary", err);
						return res.status(500).json({ error: "Could not save the summary. Please try again." });
					}
					res.json({ ai_summary: summary });
				});
			})
			.catch(function(err)
			{
				res.status(502).json({ error: err.name === "TimeoutError" ? "The AI service took too long. Please try again." : err.message });
			});
	});
});

/* ----------------------------------------------------------
   Support requests
   Students ask for help, an admin assigns a therapist, and
   the therapist resolves it with a short note.
   ---------------------------------------------------------- */
const urgencies = ["low", "medium", "high", "urgent"];
//urgent first, then high ... so the most pressing requests are always on top
const supportOrder = "FIELD(s.status, 'open', 'assigned', 'resolved'), FIELD(s.urgency, 'urgent', 'high', 'medium', 'low'), s.created_at";

function readSupportRequest(body)
{
	let subject = String(body.subject || "").trim();
	let message = String(body.message || "").trim();
	let contact = String(body.preferred_contact || "").trim();
	if(!subject || subject.length > 150)
		return { error: "Please add a short subject (at most 150 characters)." };
	if(!message || message.length > 5000)
		return { error: "Please tell us what is going on (at most 5000 characters)." };
	if(!urgencies.includes(body.urgency))
		return { error: "Please pick how urgent this is." };
	if(contact.length > 150)
		return { error: "Preferred contact can be at most 150 characters." };
	return { values: [subject, message, body.urgency, contact || null] };
}

//READ: the student's own requests
app.get("/api/support", requireRole("student"), function(req, res)
{
	let sql = `SELECT s.request_id, s.urgency, s.subject, s.message, s.preferred_contact, s.status, s.resolution_note,
			s.created_at, s.resolved_at, CONCAT(t.first_name, ' ', t.last_name) AS therapist_name
		FROM support_requests s LEFT JOIN users t ON t.user_id = s.therapist_id
		WHERE s.student_id = ? ORDER BY ` + supportOrder;
	conn.query(sql, [req.session.userId], function(err, rows)
	{
		if(err)
		{
			console.log("There was an error loading support requests", err);
			return res.status(500).json({ error: "Could not load your requests. Please try again." });
		}
		res.json(rows);
	});
});

//CREATE
app.post("/api/support", requireRole("student"), function(req, res)
{
	let checked = readSupportRequest(req.body);
	if(checked.error)
		return res.status(400).json({ error: checked.error });
	let sql = "INSERT INTO support_requests (subject, message, urgency, preferred_contact, student_id) VALUES (?, ?, ?, ?, ?)";
	conn.query(sql, checked.values.concat(req.session.userId), function(err, result)
	{
		if(err)
		{
			console.log("There was an error adding a support request", err);
			return res.status(500).json({ error: "Could not send your request. Please try again." });
		}
		res.status(201).json({ request_id: result.insertId });
	});
});

//UPDATE: only while nobody has picked it up yet
app.put("/api/support/:id", requireRole("student"), function(req, res)
{
	let checked = readSupportRequest(req.body);
	if(checked.error)
		return res.status(400).json({ error: checked.error });
	let sql = `UPDATE support_requests SET subject = ?, message = ?, urgency = ?, preferred_contact = ?
		WHERE request_id = ? AND student_id = ? AND status = 'open'`;
	conn.query(sql, checked.values.concat(req.params.id, req.session.userId), function(err, result)
	{
		if(err)
		{
			console.log("There was an error updating a support request", err);
			return res.status(500).json({ error: "Could not update your request. Please try again." });
		}
		if(result.affectedRows === 0)
			return res.status(409).json({ error: "That request was not found, or a therapist is already working on it." });
		res.json({ updated: true });
	});
});

//DELETE: while open (changed your mind) or once resolved (tidying up), not while a therapist is on it
app.delete("/api/support/:id", requireRole("student"), function(req, res)
{
	let sql = "DELETE FROM support_requests WHERE request_id = ? AND student_id = ? AND status IN ('open', 'resolved')";
	conn.query(sql, [req.params.id, req.session.userId], function(err, result)
	{
		if(err)
		{
			console.log("There was an error deleting a support request", err);
			return res.status(500).json({ error: "Could not delete your request. Please try again." });
		}
		if(result.affectedRows === 0)
			return res.status(409).json({ error: "That request was not found, or a therapist is working on it right now." });
		res.json({ deleted: true });
	});
});

//admins see every request
app.get("/api/admin/support", requireRole("admin"), function(req, res)
{
	let sql = `SELECT s.request_id, s.urgency, s.subject, s.message, s.preferred_contact, s.status, s.resolution_note,
			s.created_at, s.resolved_at, s.therapist_id,
			CONCAT(IFNULL(st.first_name, st.username), ' ', IFNULL(st.last_name, '')) AS student_name, st.email AS student_email,
			CONCAT(t.first_name, ' ', t.last_name) AS therapist_name
		FROM support_requests s JOIN users st ON st.user_id = s.student_id LEFT JOIN users t ON t.user_id = s.therapist_id
		ORDER BY ` + supportOrder;
	conn.query(sql, function(err, rows)
	{
		if(err)
		{
			console.log("There was an error loading all support requests", err);
			return res.status(500).json({ error: "Could not load support requests." });
		}
		res.json(rows);
	});
});

//admins assign (or reassign) a request to an approved therapist
app.put("/api/admin/support/:id/assign", requireRole("admin"), function(req, res)
{
	let sql = `UPDATE support_requests s
		JOIN users t ON t.user_id = ? AND t.role = 'therapist' AND t.status = 'active'
		SET s.therapist_id = t.user_id, s.status = 'assigned'
		WHERE s.request_id = ? AND s.status <> 'resolved'`;
	conn.query(sql, [req.body.therapist_id, req.params.id], function(err, result)
	{
		if(err)
		{
			console.log("There was an error assigning a support request", err);
			return res.status(500).json({ error: "Could not assign the request. Please try again." });
		}
		if(result.affectedRows === 0)
			return res.status(400).json({ error: "Pick an approved therapist, and make sure the request is not already resolved." });
		res.json({ assigned: true });
	});
});

//therapists see the requests assigned to them
app.get("/api/therapist/support", requireRole("therapist"), function(req, res)
{
	let sql = `SELECT s.request_id, s.urgency, s.subject, s.message, s.preferred_contact, s.status, s.resolution_note,
			s.created_at, s.resolved_at,
			CONCAT(IFNULL(st.first_name, st.username), ' ', IFNULL(st.last_name, '')) AS student_name, st.email AS student_email
		FROM support_requests s JOIN users st ON st.user_id = s.student_id
		WHERE s.therapist_id = ? ORDER BY ` + supportOrder;
	conn.query(sql, [req.session.userId], function(err, rows)
	{
		if(err)
		{
			console.log("There was an error loading assigned support requests", err);
			return res.status(500).json({ error: "Could not load support requests." });
		}
		res.json(rows);
	});
});

//the therapist marks a request as resolved and says what they did
app.put("/api/therapist/support/:id/resolve", requireRole("therapist"), function(req, res)
{
	let note = String(req.body.resolution_note || "").trim();
	if(!note || note.length > 2000)
		return res.status(400).json({ error: "Please say briefly how it was resolved (at most 2000 characters)." });
	let sql = `UPDATE support_requests SET status = 'resolved', resolution_note = ?, resolved_at = NOW()
		WHERE request_id = ? AND therapist_id = ? AND status = 'assigned'`;
	conn.query(sql, [note, req.params.id, req.session.userId], function(err, result)
	{
		if(err)
		{
			console.log("There was an error resolving a support request", err);
			return res.status(500).json({ error: "Could not update the request. Please try again." });
		}
		if(result.affectedRows === 0)
			return res.status(404).json({ error: "That request was not found, or it is not assigned to you." });
		res.json({ resolved: true });
	});
});

app.listen(process.env.PORT || 3000); //uses port 3000 unless PORT is set
