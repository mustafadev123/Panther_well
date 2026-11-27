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

//pages you have to be logged in to see
const protectedPages = ["/index.html", "/appointments.html", "/wellness.html"];
//pages that only make sense when you are logged out
const guestPages = ["/register.html", "/login.html"];

//the landing page: new visitors start at register, logged in users go home
app.get("/", function(req, res)
{
	res.redirect(req.session.username ? "/index.html" : "/register.html");
});

//runs before the static files so a locked page is never sent to a logged out visitor
app.use(function(req, res, next)
{
	let loggedIn = Boolean(req.session.username);
	if(protectedPages.includes(req.path))
	{
		if(!loggedIn)
			return res.redirect("/login.html");
		//stops the back button showing a cached copy after logging out
		res.set("Cache-Control", "no-store");
	}
	if(guestPages.includes(req.path) && loggedIn)
		return res.redirect("/index.html"); //already logged in, nothing to do here
	next();
});

//index: false so "/" uses the redirect above instead of serving index.html directly
app.use(express.static("public", { index: false }));//register public as the directory for static files

const mysql = require("mysql2"); //uses new mysql package
//set ROOTPASS if your root user has a password, otherwise it stays blank
const conn = mysql.createConnection(
{host:"localhost",user:"root",password:process.env.ROOTPASS || "",database:"pantherwell",port:3306,
 decimalNumbers:true}); //decimalNumbers gives us 7.5 instead of the string "7.5" for DECIMAL columns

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
  <link rel="stylesheet" href="styles.css">
</head>
<body>
  <header class="site-header">
    <a class="brand" href="index.html">PantherWell</a>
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
  <script src="script.js"></script>
</body>
</html>`;
}

//register.html posts here
app.post("/register", function(req, res)
{
	//trim so " bob" and "bob" count as the same name
	let username = (req.body.username || "").trim();
	let email = (req.body.email || "").trim();
	let plainPass = req.body.password || ""; //never trimmed, spaces can be part of a password

	//the form has required on every field, but someone could skip the form
	if(!username || !email || !plainPass)
		return res.status(400).send(messagePage("Registration failed",
			"Please fill in your username, e-mail and password.", "register.html", "Back to register"));

	//every user gets their own random salt so matching passwords get different hashes
	let salt = crypto.randomBytes(16).toString("hex");
	let hashedPass = hashPassword(plainPass, salt);

	//the ? placeholders keep user input out of the sql itself
	let sql = "INSERT INTO users (username, email, password, salt) VALUES (?, ?, ?, ?)";
	conn.query(sql, [username, email, hashedPass, salt], function(err, result)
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
		//it worked, send them to the login page next
		res.send(messagePage("Registered",
			"You have successfully registered, " + escapeHtml(username) + ".", "login.html", "Log in here", true));
	});
});

//remembers the user in their session, called by /login once the password checks out
function logIn(req, userId, username, done)
{
	//get a fresh session id first so an old one cannot be reused
	req.session.regenerate(function(err)
	{
		if(err)
		{
			console.log("Could not start a session", err);
			return done(err);
		}
		req.session.userId = userId; //the id links this user to their rows in other tables
		req.session.username = username;
		done(null);
	});
}

//login.html posts here
app.post("/login", function(req, res)
{
	let username = (req.body.username || "").trim();
	let plainPass = req.body.password || "";
	//same message for a bad name or a bad password, so nobody can guess which usernames exist
	let failed = messagePage("Login failed",
		"The login credentials were incorrect.", "login.html", "Back to login");

	//look the user up by name first, then check the password against their own salt
	let sql = "SELECT user_id, username, password, salt FROM users WHERE username = ?";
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
		let stored = Buffer.from(rows[0].password, "hex");
		let attempt = Buffer.from(hashPassword(plainPass, rows[0].salt), "hex");
		//timingSafeEqual takes the same time no matter where the hashes differ
		if(stored.length !== attempt.length || !crypto.timingSafeEqual(stored, attempt))
			return res.status(401).send(failed);

		//password matched, remember them and send them home
		logIn(req, rows[0].user_id, rows[0].username, function(err)
		{
			if(err)
				return res.status(500).send(messagePage("Login failed",
					"Something went wrong on our end. Please try again.", "login.html", "Back to login"));
			res.send(messagePage("Welcome back",
				"You have logged in successfully, " + escapeHtml(username) + ".", "index.html", "Go to home page", true));
		});
	});
});

//script.js calls this on every page to decide what the nav should show
app.get("/me", function(req, res)
{
	res.json({ username: req.session.username || null });
});

//profile is a second page that proves the username survived in the session
app.get("/profile", function(req, res)
{
	//a visitor without a login session must authenticate before seeing a profile
	if(!req.session.username)
		return res.redirect("/login.html");

	res.set("Cache-Control", "no-store"); //do not show the profile from cache after logout
	let username = escapeHtml(req.session.username);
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
    <a class="brand" href="/index.html">PantherWell</a>
    <nav class="nav" aria-label="Main">
      <a href="/index.html">Home</a>
      <a href="/appointments.html">Find a therapist</a>
      <a href="/wellness.html">Wellness tracker</a>
      <a href="/profile" aria-current="page">Profile</a>
      <a href="/logout">Log out</a>
    </nav>
    <button id="theme_toggler" class="toggle-btn" type="button" aria-pressed="false">
      Switch to dark theme
    </button>
  </header>
  <main class="auth">
    <section class="panel">
      <h1>Your profile</h1>
      <p>You are logged in as <strong>${username}</strong>.</p>
      <p class="muted">This username was loaded from your server-side session.</p>
      <a class="primary-btn" href="/logout">Log out</a>
    </section>
  </main>
  <script src="/script.js"></script>
</body>
</html>`);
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
   Every route goes through requireLogin first, so a visitor
   without a login session cannot add, change or delete logs.
   ---------------------------------------------------------- */

//stops the request with 401 if nobody is logged in
function requireLogin(req, res, next)
{
	if(!req.session.userId)
		return res.status(401).json({ error: "You must be logged in to do that." });
	res.set("Cache-Control", "no-store"); //this data is private, never cache it
	next();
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
app.get("/api/wellness", requireLogin, function(req, res)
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
app.post("/api/wellness", requireLogin, function(req, res)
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
app.put("/api/wellness/:id", requireLogin, function(req, res)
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
app.delete("/api/wellness/:id", requireLogin, function(req, res)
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

app.listen(process.env.PORT || 3000); //uses port 3000 unless PORT is set
