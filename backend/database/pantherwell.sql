-- Creates the PantherWell database, a users table, and some dummy data.
-- Run from the project folder with: mysql -u root -p < backend/database/pantherwell.sql

CREATE DATABASE IF NOT EXISTS pantherwell;
USE pantherwell;

-- child tables first, a table cannot be dropped while another table points at it
DROP TABLE IF EXISTS moderation_log;
DROP TABLE IF EXISTS forum_reports;
DROP TABLE IF EXISTS support_requests;
DROP TABLE IF EXISTS session_notes;
DROP TABLE IF EXISTS wellness_shares;
DROP TABLE IF EXISTS post_likes;
DROP TABLE IF EXISTS forum_comments;
DROP TABLE IF EXISTS forum_posts;
DROP TABLE IF EXISTS event_rsvps;
DROP TABLE IF EXISTS events;
DROP TABLE IF EXISTS journal_entries;
DROP TABLE IF EXISTS therapist_ratings;
DROP TABLE IF EXISTS appointments;
DROP TABLE IF EXISTS therapist_availability;
DROP TABLE IF EXISTS therapist_profiles;
DROP TABLE IF EXISTS wellness_logs;
DROP TABLE IF EXISTS users;

-- passwords are never stored as plain text: password holds a pbkdf2 (sha512)
-- hash and salt holds the random salt that was used to make it
CREATE TABLE users (
	user_id    INT AUTO_INCREMENT PRIMARY KEY,
	username   VARCHAR(50)  NOT NULL UNIQUE,
	first_name VARCHAR(50),
	last_name  VARCHAR(50),
	email      VARCHAR(100) NOT NULL UNIQUE,
	password   CHAR(128)    NOT NULL,
	salt       CHAR(32)     NOT NULL,
	role       ENUM('student', 'therapist', 'admin') NOT NULL DEFAULT 'student',
	-- active can log in, pending is a therapist waiting for an admin,
	-- rejected is a therapist the admin turned down, disabled is blocked by an admin
	status     ENUM('active', 'pending', 'rejected', 'disabled') NOT NULL DEFAULT 'active',
	-- therapists give their professional licence when they sign up, so the admin can check it
	-- before approving them; students leave these empty
	license_type   VARCHAR(12),
	license_number VARCHAR(20),
	license_state  CHAR(2),
	created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
	-- one licence can only belong to one account (empty values never clash)
	UNIQUE KEY one_account_per_license (license_state, license_type, license_number)
);

-- dummy users, the password for all of them is pass123 (admin123 for admin)
INSERT INTO users (username, first_name, last_name, email, password, salt, role) VALUES
('jlee12', 'Jordan', 'Lee', 'jlee12@student.gsu.edu', 'ad0793a8b9b24046ff61706592cc9c57b33d102018466cd38ebc40f577b724156f2f6a5c601ffccf0c7e9f0c96e718d8ac2ebe25175e161f28412640849515da', '4b3495502961f742d39b30ffbf6c1cfa', 'student'),
('ppatel4', 'Priya', 'Patel', 'ppatel4@student.gsu.edu', 'dad887a179eae7b6b74321f1bea53afb691c0af830f01d98a4619a5fc54f6de610e66ee7fdae0958ebc0b79acce4b544d27d5523023c858e8de8472fc0237324', '4778ba0e1aac775b43e21ad1c4b24f61', 'student'),
('mjohnson9', 'Marcus', 'Johnson', 'mjohnson9@student.gsu.edu', 'a8422d8b8a65a3509f9c401a0f09b6f1b046d0c789d79c8854613f964b9e041bfe3f069ee3abc6be9c7d8830f5afda93776bfc565324599d2c30c9d402653651', '9bf4861c77e0035c1032852c6c267b0e', 'student'),
('sramirez2', 'Sofia', 'Ramirez', 'sramirez2@student.gsu.edu', '78519a869185624724308445b7a1ceeddfc95098ee8ab137b9db53cc92d4ea15dbeecd333c94d22f62608a929dee507d918ba8a4af2928cf9b4a3bef31173fc4', 'e3465f9de72bbadedc1822de39644203', 'student'),
('ecarter', 'Emily', 'Carter', 'ecarter@pantherwell.org', 'f1f60f39adde507da8e19f0a2fae86a8e46512c1efbf2fca5eb4be66e048c7781fa284dec4d8c95ade0ae29c06c2b94b4f1f0782e1d7623cd9e36fecbc8c0b21', '742328cdffd5b1f613a64562c86aeaa8', 'therapist'),
('dnguyen', 'David', 'Nguyen', 'dnguyen@pantherwell.org', 'ccb1e8c9d46503f6764190bcb38070b2430d8639fe093f51ba5b796e220e0661bb35434df37bbe587babf61afa9f40824672e844d8e34dc967d04ad22953dcce', '8a4a9eb6798eeefbb5b9342ea651d729', 'therapist'),
('admin', 'Admin', 'User', 'admin@pantherwell.org', '448563e61af31213258b6afa5fe29308d247ef211963752b85a7f1ecf923c3e57bf2a3979673a9a439561f092603c8287dc6f47119a607358a80e63d690c42ff', '27b4468fa12f5f0d4d069712d914ebf1', 'admin');

-- a therapist who signed up but has not been approved yet, so the admin page has something to approve
INSERT INTO users (username, first_name, last_name, email, password, salt, role, status, license_type, license_number, license_state) VALUES
('kwilliams', 'Keisha', 'Williams', 'kwilliams@gsu.edu', 'd0848f842966ab0b3c8145f138491f348f6f49c0aec833f403b1685b1431e12fd68b4739b405d5084c277f8ac6c864e157f2b306b33b0b5813538a28b451ef6e', 'e75c17cdec599c9859b6fb139c71bdd9', 'therapist', 'pending', 'LPC', 'LPC-018734', 'GA');

-- one row per student per day: sleep, exercise, meditation and stress
-- deleting a user also deletes their logs (ON DELETE CASCADE)
CREATE TABLE wellness_logs (
	log_id             INT AUTO_INCREMENT PRIMARY KEY,
	user_id            INT          NOT NULL,
	log_date           DATE         NOT NULL,
	sleep_hours        DECIMAL(3,1) NOT NULL,
	exercise_minutes   SMALLINT     NOT NULL DEFAULT 0,
	meditation_minutes SMALLINT     NOT NULL DEFAULT 0,
	stress_level       TINYINT      NOT NULL,
	notes              VARCHAR(500),
	created_at         TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
	updated_at         TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
	UNIQUE KEY one_log_per_day (user_id, log_date),
	CHECK (sleep_hours BETWEEN 0 AND 24),
	CHECK (stress_level BETWEEN 1 AND 10)
);

-- a week of sample logs for jlee12 (user_id 1) so the tracker is not empty
INSERT INTO wellness_logs (user_id, log_date, sleep_hours, exercise_minutes, meditation_minutes, stress_level, notes) VALUES
(1, CURDATE() - INTERVAL 6 DAY, 6.5, 20, 5,  7, 'Midterm week, stayed up late studying.'),
(1, CURDATE() - INTERVAL 5 DAY, 7.0, 30, 10, 6, 'Went to the Rec Center after class.'),
(1, CURDATE() - INTERVAL 4 DAY, 5.5, 0,  0,  8, 'Two exams back to back.'),
(1, CURDATE() - INTERVAL 3 DAY, 8.0, 45, 10, 4, 'Exams done, slept well.'),
(1, CURDATE() - INTERVAL 2 DAY, 7.5, 30, 15, 3, 'Walked around Centennial Park.'),
(1, CURDATE() - INTERVAL 1 DAY, 8.0, 25, 10, 3, NULL);

-- ==========================================================
-- Therapists and appointments
-- ==========================================================

-- more approved therapists so students have people to choose from (password pass123)
INSERT INTO users (username, first_name, last_name, email, password, salt, role, status) VALUES
('aokafor', 'Amara', 'Okafor', 'aokafor@pantherwell.org', 'd0848f842966ab0b3c8145f138491f348f6f49c0aec833f403b1685b1431e12fd68b4739b405d5084c277f8ac6c864e157f2b306b33b0b5813538a28b451ef6e', 'e75c17cdec599c9859b6fb139c71bdd9', 'therapist', 'active'),
('shaddad', 'Samir', 'Haddad', 'shaddad@pantherwell.org', 'd0848f842966ab0b3c8145f138491f348f6f49c0aec833f403b1685b1431e12fd68b4739b405d5084c277f8ac6c864e157f2b306b33b0b5813538a28b451ef6e', 'e75c17cdec599c9859b6fb139c71bdd9', 'therapist', 'active'),
('praman', 'Priya', 'Raman', 'praman@pantherwell.org', 'd0848f842966ab0b3c8145f138491f348f6f49c0aec833f403b1685b1431e12fd68b4739b405d5084c277f8ac6c864e157f2b306b33b0b5813538a28b451ef6e', 'e75c17cdec599c9859b6fb139c71bdd9', 'therapist', 'active'),
('lfernandez', 'Lucia', 'Fernandez', 'lfernandez@pantherwell.org', 'd0848f842966ab0b3c8145f138491f348f6f49c0aec833f403b1685b1431e12fd68b4739b405d5084c277f8ac6c864e157f2b306b33b0b5813538a28b451ef6e', 'e75c17cdec599c9859b6fb139c71bdd9', 'therapist', 'active');

-- sample licences for the approved therapists (made-up numbers, all in Georgia)
UPDATE users u JOIN (
	SELECT 'ecarter' AS username, 'LCSW' AS t, 'CSW-004521' AS n
	UNION ALL SELECT 'dnguyen', 'Psychologist', 'PSY-003318'
	UNION ALL SELECT 'aokafor', 'Psychologist', 'PSY-004102'
	UNION ALL SELECT 'shaddad', 'LPC', 'LPC-011207'
	UNION ALL SELECT 'praman', 'LMFT', 'MFT-002954'
	UNION ALL SELECT 'lfernandez', 'LPC', 'LPC-015630'
) l ON l.username = u.username
SET u.license_type = l.t, u.license_number = l.n, u.license_state = 'GA';

-- the public profile students see, one row per therapist
-- SET columns can hold any mix of the listed values, like 'Anxiety,Sleep'
CREATE TABLE therapist_profiles (
	therapist_id     INT PRIMARY KEY,
	credentials      VARCHAR(20)  NOT NULL,
	title            VARCHAR(100) NOT NULL,
	years_experience TINYINT      NOT NULL DEFAULT 0,
	bio              VARCHAR(1000),
	specialties      SET('Academic stress', 'Anxiety', 'Cultural adjustment', 'Depression',
	                     'Grief and loss', 'Relationships', 'Sleep', 'Trauma') NOT NULL,
	languages        VARCHAR(200) NOT NULL DEFAULT 'English',
	formats          SET('video', 'in-person') NOT NULL,
	accepting_new    BOOLEAN NOT NULL DEFAULT TRUE,
	updated_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	FOREIGN KEY (therapist_id) REFERENCES users(user_id) ON DELETE CASCADE
);

-- weekly hours: one row per 50 minute session a therapist offers each week
-- day_of_week: 0 = Sunday, 1 = Monday ... 6 = Saturday (same as JavaScript's getDay)
CREATE TABLE therapist_availability (
	availability_id INT AUTO_INCREMENT PRIMARY KEY,
	therapist_id    INT     NOT NULL,
	day_of_week     TINYINT NOT NULL,
	start_time      TIME    NOT NULL,
	FOREIGN KEY (therapist_id) REFERENCES users(user_id) ON DELETE CASCADE,
	UNIQUE KEY one_slot (therapist_id, day_of_week, start_time),
	CHECK (day_of_week BETWEEN 0 AND 6)
);

-- a student booking a session with a therapist
-- requested -> confirmed or rejected by the therapist, cancelled by either side
CREATE TABLE appointments (
	appointment_id INT AUTO_INCREMENT PRIMARY KEY,
	student_id     INT  NOT NULL,
	therapist_id   INT  NOT NULL,
	appt_date      DATE NOT NULL,
	start_time     TIME NOT NULL,
	format         ENUM('video', 'in-person') NOT NULL,
	status         ENUM('requested', 'confirmed', 'rejected', 'cancelled') NOT NULL DEFAULT 'requested',
	student_note   VARCHAR(500),
	created_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
	updated_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	-- 1 while the booking holds the slot, NULL once it is rejected or cancelled
	holds_slot     TINYINT AS (IF(status IN ('requested', 'confirmed'), 1, NULL)) STORED,
	FOREIGN KEY (student_id)   REFERENCES users(user_id) ON DELETE CASCADE,
	FOREIGN KEY (therapist_id) REFERENCES users(user_id) ON DELETE CASCADE,
	-- NULLs never clash in a unique key, so a cancelled booking frees the slot
	-- but two live bookings for the same therapist, day and time are impossible
	UNIQUE KEY no_double_booking (therapist_id, appt_date, start_time, holds_slot)
);

-- star ratings students leave for therapists (one per student per therapist)
CREATE TABLE therapist_ratings (
	rating_id    INT AUTO_INCREMENT PRIMARY KEY,
	therapist_id INT     NOT NULL,
	student_id   INT     NOT NULL,
	stars        TINYINT NOT NULL,
	comment      VARCHAR(500),
	created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
	FOREIGN KEY (therapist_id) REFERENCES users(user_id) ON DELETE CASCADE,
	FOREIGN KEY (student_id)   REFERENCES users(user_id) ON DELETE CASCADE,
	UNIQUE KEY one_rating (therapist_id, student_id),
	CHECK (stars BETWEEN 1 AND 5)
);

-- sample data is matched by username, so it works whatever ids the users got
INSERT INTO therapist_profiles (therapist_id, credentials, title, years_experience, bio, specialties, languages, formats, accepting_new)
SELECT u.user_id, p.credentials, p.title, p.years, p.bio, p.specialties, p.languages, p.formats, p.accepting
FROM users u JOIN (
	SELECT 'ecarter' AS username, 'LCSW' AS credentials, 'Licensed clinical social worker' AS title, 7 AS years,
	       'I help students manage anxiety and work through relationship stress, one practical step at a time.' AS bio,
	       'Anxiety,Relationships' AS specialties, 'English, Spanish' AS languages, 'video,in-person' AS formats, TRUE AS accepting
	UNION ALL SELECT 'dnguyen', 'PhD', 'Clinical psychologist', 12,
	       'My focus is depression, trauma recovery and getting your sleep back on track.',
	       'Depression,Sleep,Trauma', 'English, Vietnamese', 'in-person', TRUE
	UNION ALL SELECT 'aokafor', 'PsyD', 'Licensed psychologist', 9,
	       'Exam season, deadlines, imposter feelings: I work with students on academic stress and anxiety.',
	       'Academic stress,Anxiety', 'English, French', 'video,in-person', TRUE
	UNION ALL SELECT 'shaddad', 'LPC', 'Licensed professional counselor', 6,
	       'Moving to a new country or city is hard. I support students with depression and cultural adjustment.',
	       'Cultural adjustment,Depression', 'English, Arabic', 'video', TRUE
	UNION ALL SELECT 'praman', 'LMFT', 'Marriage and family therapist', 8,
	       'I work with relationships, family conflict, and grief after loss.',
	       'Grief and loss,Relationships', 'English, Hindi, Tamil', 'video,in-person', FALSE
	UNION ALL SELECT 'lfernandez', 'LPC', 'Licensed professional counselor', 4,
	       'Short, focused sessions on sleep habits, stress and anxiety for busy students.',
	       'Academic stress,Anxiety,Sleep', 'English, Spanish', 'video', TRUE
) p ON p.username = u.username;

INSERT INTO therapist_availability (therapist_id, day_of_week, start_time)
SELECT u.user_id, a.day_of_week, a.start_time
FROM users u JOIN (
	SELECT 'ecarter' AS username, 1 AS day_of_week, '10:00' AS start_time
	UNION ALL SELECT 'ecarter', 1, '14:00'   UNION ALL SELECT 'ecarter', 3, '11:00'   UNION ALL SELECT 'ecarter', 4, '15:00'
	UNION ALL SELECT 'dnguyen', 2, '09:00'   UNION ALL SELECT 'dnguyen', 5, '10:00'   UNION ALL SELECT 'dnguyen', 5, '15:00'
	UNION ALL SELECT 'aokafor', 1, '13:00'   UNION ALL SELECT 'aokafor', 3, '10:00'   UNION ALL SELECT 'aokafor', 4, '13:00'
	UNION ALL SELECT 'shaddad', 2, '14:00'   UNION ALL SELECT 'shaddad', 2, '16:00'   UNION ALL SELECT 'shaddad', 4, '10:00'
	UNION ALL SELECT 'praman', 3, '14:00'    UNION ALL SELECT 'praman', 5, '13:00'
	UNION ALL SELECT 'lfernandez', 1, '15:00' UNION ALL SELECT 'lfernandez', 2, '11:00' UNION ALL SELECT 'lfernandez', 5, '09:00'
) a ON a.username = u.username;

INSERT INTO therapist_ratings (therapist_id, student_id, stars, comment)
SELECT t.user_id, s.user_id, r.stars, r.comment
FROM (
	SELECT 'ecarter' AS therapist, 'ppatel4' AS student, 5 AS stars, 'Really easy to talk to.' AS comment
	UNION ALL SELECT 'ecarter', 'mjohnson9', 4, NULL
	UNION ALL SELECT 'dnguyen', 'sramirez2', 5, 'Helped me fix my sleep schedule.'
	UNION ALL SELECT 'aokafor', 'jlee12', 5, 'Great before finals.'
	UNION ALL SELECT 'aokafor', 'ppatel4', 5, NULL
	UNION ALL SELECT 'shaddad', 'mjohnson9', 4, NULL
	UNION ALL SELECT 'praman', 'sramirez2', 5, NULL
	UNION ALL SELECT 'lfernandez', 'jlee12', 4, 'Short and useful sessions.'
) r
JOIN users t ON t.username = r.therapist
JOIN users s ON s.username = r.student;

-- two bookings with Emily Carter on the next Monday, so her dashboard is not empty
-- (9 - DAYOFWEEK(today)) days from today always lands on a Monday 1 to 8 days away
INSERT INTO appointments (student_id, therapist_id, appt_date, start_time, format, status, student_note)
SELECT s.user_id, t.user_id, CURDATE() + INTERVAL (9 - DAYOFWEEK(CURDATE())) DAY, b.start_time, b.format, b.status, b.note
FROM (
	SELECT 'jlee12' AS student, '10:00' AS start_time, 'video' AS format, 'requested' AS status,
	       'First time trying counseling, mostly exam anxiety.' AS note
	UNION ALL SELECT 'ppatel4', '14:00', 'in-person', 'confirmed', NULL
) b
JOIN users s ON s.username = b.student
JOIN users t ON t.username = 'ecarter';

-- ==========================================================
-- Private journal
-- ==========================================================

-- a student's private journal, only the owner can ever read an entry
CREATE TABLE journal_entries (
	entry_id   INT AUTO_INCREMENT PRIMARY KEY,
	user_id    INT          NOT NULL,
	title      VARCHAR(150) NOT NULL,
	body       TEXT         NOT NULL,
	mood       ENUM('great', 'good', 'okay', 'low', 'bad') NOT NULL DEFAULT 'okay',
	created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
	updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

-- updated_at matches created_at so the sample entries do not show as edited
INSERT INTO journal_entries (user_id, title, body, mood, created_at, updated_at)
SELECT u.user_id, j.title, j.body, j.mood, NOW() - INTERVAL j.days_ago DAY, NOW() - INTERVAL j.days_ago DAY
FROM users u JOIN (
	SELECT 'jlee12' AS username, 'Before the chem midterm' AS title,
	       'Could not focus at all today. Kept rereading the same page. Going to try the library tomorrow instead of my room.' AS body,
	       'low' AS mood, 5 AS days_ago
	UNION ALL SELECT 'jlee12', 'Midterm is done',
	       'It went better than I expected. Got food with friends after and actually relaxed for once.', 'great', 2
) j ON j.username = u.username;

-- ==========================================================
-- GSU wellness events
-- ==========================================================

-- events are created by an admin; anyone can view them, logged in users can RSVP
CREATE TABLE events (
	event_id    INT AUTO_INCREMENT PRIMARY KEY,
	title       VARCHAR(150) NOT NULL,
	description TEXT,
	category    ENUM('Mindfulness', 'Fitness', 'Workshop', 'Support group', 'Social', 'Other') NOT NULL DEFAULT 'Other',
	location    VARCHAR(150) NOT NULL,
	starts_at   DATETIME     NOT NULL,
	ends_at     DATETIME,
	-- link to the event on PIN (Panther Involvement Network)
	pin_url     VARCHAR(300),
	created_by  INT,
	created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
	updated_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	-- if the admin account is deleted the event stays, it just has no creator
	FOREIGN KEY (created_by) REFERENCES users(user_id) ON DELETE SET NULL
);

-- who is going to which event (one row per person per event)
CREATE TABLE event_rsvps (
	event_id   INT NOT NULL,
	user_id    INT NOT NULL,
	created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
	PRIMARY KEY (event_id, user_id),
	FOREIGN KEY (event_id) REFERENCES events(event_id) ON DELETE CASCADE,
	FOREIGN KEY (user_id)  REFERENCES users(user_id)  ON DELETE CASCADE
);

INSERT INTO events (title, description, category, location, starts_at, ends_at, pin_url, created_by)
SELECT e.title, e.description, e.category, e.location,
       TIMESTAMP(CURDATE() + INTERVAL e.day_offset DAY, e.start_time),
       TIMESTAMP(CURDATE() + INTERVAL e.day_offset DAY, e.end_time),
       'https://gsu.campuslabs.com/engage/events', (SELECT user_id FROM users WHERE username = 'admin')
FROM (
	SELECT 'Mindful Monday: guided meditation' AS title,
	       'A calm 30 minute guided meditation for beginners. Mats provided, just show up.' AS description,
	       'Mindfulness' AS category, 'Student Center East, Room 216' AS location, 3 AS day_offset, '12:00:00' AS start_time, '12:30:00' AS end_time
	UNION ALL SELECT 'Finals stress workshop',
	       'Practical ways to plan your study time, sleep better during exams, and handle test anxiety.',
	       'Workshop', 'Library North, Classroom 2', 5, '15:00:00', '16:30:00'
	UNION ALL SELECT 'Sunrise yoga at the Rec',
	       'Gentle yoga for all levels to start the day. Bring water.',
	       'Fitness', 'Student Recreation Center, Studio B', 7, '07:30:00', '08:30:00'
	UNION ALL SELECT 'First-gen students support circle',
	       'A small, confidential group for first-generation students to share how the semester is going.',
	       'Support group', 'Student Center West, Room 465', 9, '17:00:00', '18:00:00'
	UNION ALL SELECT 'Therapy dogs on the plaza',
	       'Take a break between classes and meet some very good dogs.',
	       'Social', 'Library Plaza', 12, '11:00:00', '13:00:00'
	UNION ALL SELECT 'Sleep reset: building better habits',
	       'Last week''s session on sleep schedules, screens and caffeine.',
	       'Workshop', 'Student Center East, Room 216', -6, '14:00:00', '15:00:00'
) e;

INSERT INTO event_rsvps (event_id, user_id)
SELECT ev.event_id, u.user_id FROM events ev JOIN users u
	ON (ev.title = 'Mindful Monday: guided meditation' AND u.username IN ('jlee12', 'ppatel4', 'sramirez2'))
	OR (ev.title = 'Finals stress workshop' AND u.username IN ('ppatel4', 'mjohnson9'))
	OR (ev.title = 'Therapy dogs on the plaza' AND u.username = 'jlee12');

-- ==========================================================
-- Community forum
-- ==========================================================

-- a post is either a normal post (title + body) or a repost of another post (repost_of)
CREATE TABLE forum_posts (
	post_id      INT AUTO_INCREMENT PRIMARY KEY,
	user_id      INT NOT NULL,
	title        VARCHAR(150) NOT NULL DEFAULT '',
	body         TEXT NOT NULL,
	category     ENUM('General', 'Stress', 'Sleep', 'Relationships', 'Academics', 'Wins') NOT NULL DEFAULT 'General',
	-- anonymous posts hide the author's name from other students
	is_anonymous BOOLEAN NOT NULL DEFAULT FALSE,
	repost_of    INT,
	created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
	updated_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	FOREIGN KEY (user_id)   REFERENCES users(user_id) ON DELETE CASCADE,
	-- deleting a post also deletes the reposts of it
	FOREIGN KEY (repost_of) REFERENCES forum_posts(post_id) ON DELETE CASCADE,
	-- a person can repost the same post only once (NULLs do not clash, so normal posts are fine)
	UNIQUE KEY one_repost (user_id, repost_of)
);

CREATE TABLE forum_comments (
	comment_id   INT AUTO_INCREMENT PRIMARY KEY,
	post_id      INT NOT NULL,
	user_id      INT NOT NULL,
	body         VARCHAR(2000) NOT NULL,
	is_anonymous BOOLEAN NOT NULL DEFAULT FALSE,
	created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
	updated_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	FOREIGN KEY (post_id) REFERENCES forum_posts(post_id) ON DELETE CASCADE,
	FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

-- one like per person per post
CREATE TABLE post_likes (
	post_id    INT NOT NULL,
	user_id    INT NOT NULL,
	created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
	PRIMARY KEY (post_id, user_id),
	FOREIGN KEY (post_id) REFERENCES forum_posts(post_id) ON DELETE CASCADE,
	FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

INSERT INTO forum_posts (user_id, title, body, category, is_anonymous, created_at, updated_at)
SELECT u.user_id, p.title, p.body, p.category, p.anon, NOW() - INTERVAL p.hours_ago HOUR, NOW() - INTERVAL p.hours_ago HOUR
FROM users u JOIN (
	SELECT 'jlee12' AS username, 'How do you all deal with finals stress?' AS title,
	       'I have three exams in two days and I keep freezing up when I sit down to study. What actually works for you?' AS body,
	       'Stress' AS category, FALSE AS anon, 50 AS hours_ago
	UNION ALL SELECT 'ppatel4', 'Cannot sleep the night before exams',
	       'I lie awake until 3am every time. Does anyone else get this? Any tips that are not just "put your phone away"?',
	       'Sleep', TRUE, 30
	UNION ALL SELECT 'ecarter', 'A 5 minute grounding exercise',
	       'When stress spikes, try 5-4-3-2-1: name 5 things you can see, 4 you can feel, 3 you can hear, 2 you can smell and 1 you can taste. It pulls your attention back to the room you are in.',
	       'General', FALSE, 26
	UNION ALL SELECT 'sramirez2', 'Small win this week',
	       'Went to the Rec Center three times this week and actually slept better. Celebrating it.',
	       'Wins', FALSE, 8
) p ON p.username = u.username;

INSERT INTO forum_posts (user_id, title, body, category, repost_of, created_at, updated_at)
SELECT u.user_id, '', 'This actually helped me last night.', 'General', p.post_id, NOW() - INTERVAL 5 HOUR, NOW() - INTERVAL 5 HOUR
FROM users u, (SELECT post_id FROM forum_posts WHERE title = 'A 5 minute grounding exercise') p
WHERE u.username = 'mjohnson9';

INSERT INTO forum_comments (post_id, user_id, body, is_anonymous, created_at, updated_at)
SELECT p.post_id, u.user_id, c.body, c.anon, NOW() - INTERVAL c.hours_ago HOUR, NOW() - INTERVAL c.hours_ago HOUR
FROM (
	SELECT 'How do you all deal with finals stress?' AS post, 'sramirez2' AS username,
	       'Pomodoro timer! 25 minutes on, 5 off. Makes starting way less scary.' AS body, FALSE AS anon, 48 AS hours_ago
	UNION ALL SELECT 'How do you all deal with finals stress?', 'aokafor',
	       'Starting is the hardest part. Pick the smallest possible first task, like opening the notes, and let that be enough.', FALSE, 40
	UNION ALL SELECT 'Cannot sleep the night before exams', 'mjohnson9',
	       'Same here. Writing a to-do list for the next day before bed helps me stop going over it in my head.', TRUE, 20
) c
JOIN forum_posts p ON p.title = c.post
JOIN users u ON u.username = c.username;

INSERT INTO post_likes (post_id, user_id)
SELECT p.post_id, u.user_id FROM forum_posts p JOIN users u
	ON (p.title = 'A 5 minute grounding exercise' AND u.username IN ('jlee12', 'ppatel4', 'mjohnson9', 'sramirez2'))
	OR (p.title = 'How do you all deal with finals stress?' AND u.username IN ('ppatel4', 'sramirez2'))
	OR (p.title = 'Small win this week' AND u.username IN ('jlee12', 'ecarter'));

-- ==========================================================
-- Support, session notes, shared wellness data
-- ==========================================================

-- a student asks GSU Wellness for help; an admin assigns a therapist, who resolves it
CREATE TABLE support_requests (
	request_id        INT AUTO_INCREMENT PRIMARY KEY,
	student_id        INT NOT NULL,
	therapist_id      INT,
	urgency           ENUM('low', 'medium', 'high', 'urgent') NOT NULL DEFAULT 'medium',
	subject           VARCHAR(150) NOT NULL,
	message           TEXT NOT NULL,
	preferred_contact VARCHAR(150),
	status            ENUM('open', 'assigned', 'resolved') NOT NULL DEFAULT 'open',
	resolution_note   VARCHAR(2000),
	created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
	updated_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	resolved_at       DATETIME,
	FOREIGN KEY (student_id)   REFERENCES users(user_id) ON DELETE CASCADE,
	-- if the therapist account is removed, the request goes back to having no therapist
	FOREIGN KEY (therapist_id) REFERENCES users(user_id) ON DELETE SET NULL
);

-- a therapist's private notes for one appointment, plus the AI summary of them
CREATE TABLE session_notes (
	appointment_id   INT PRIMARY KEY,
	therapist_id     INT  NOT NULL,
	notes            TEXT NOT NULL,
	notes_updated_at DATETIME NOT NULL,
	ai_summary       TEXT,
	summary_at       DATETIME,
	FOREIGN KEY (appointment_id) REFERENCES appointments(appointment_id) ON DELETE CASCADE,
	FOREIGN KEY (therapist_id)   REFERENCES users(user_id) ON DELETE CASCADE
);

-- a student lets one therapist see their wellness logs (deleting the row stops sharing)
CREATE TABLE wellness_shares (
	student_id   INT NOT NULL,
	therapist_id INT NOT NULL,
	created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
	PRIMARY KEY (student_id, therapist_id),
	FOREIGN KEY (student_id)   REFERENCES users(user_id) ON DELETE CASCADE,
	FOREIGN KEY (therapist_id) REFERENCES users(user_id) ON DELETE CASCADE
);

-- two past sessions for jlee12, so there is something to rate and take notes on
INSERT INTO appointments (student_id, therapist_id, appt_date, start_time, format, status, student_note)
SELECT s.user_id, t.user_id, CURDATE() - INTERVAL b.days_ago DAY, b.start_time, b.format, 'confirmed', NULL
FROM (
	SELECT 'ecarter' AS therapist, 10 AS days_ago, '11:00' AS start_time, 'in-person' AS format
	UNION ALL SELECT 'aokafor', 14, '13:00', 'video'
) b
JOIN users s ON s.username = 'jlee12'
JOIN users t ON t.username = b.therapist;

INSERT INTO session_notes (appointment_id, therapist_id, notes, notes_updated_at)
SELECT a.appointment_id, a.therapist_id,
       'First session. Jordan reports exam anxiety, trouble starting study sessions, and sleeping about 6 hours on exam weeks. No safety concerns raised. Talked through breaking study time into short blocks and a wind-down routine before bed. Plan: try 25 minute study blocks this week, log sleep in PantherWell, follow up next session.',
       NOW() - INTERVAL 10 DAY
FROM appointments a
JOIN users s ON s.user_id = a.student_id AND s.username = 'jlee12'
JOIN users t ON t.user_id = a.therapist_id AND t.username = 'ecarter'
WHERE a.appt_date < CURDATE();

INSERT INTO wellness_shares (student_id, therapist_id)
SELECT s.user_id, t.user_id FROM users s, users t WHERE s.username = 'jlee12' AND t.username = 'ecarter';

INSERT INTO support_requests (student_id, therapist_id, urgency, subject, message, preferred_contact, status, resolution_note, resolved_at, created_at)
SELECT s.user_id, t.user_id, r.urgency, r.subject, r.message, r.contact, r.status, r.resolution,
       IF(r.status = 'resolved', NOW() - INTERVAL 1 DAY, NULL), NOW() - INTERVAL r.days_ago DAY
FROM (
	SELECT 'mjohnson9' AS student, NULL AS therapist, 'medium' AS urgency, 'Feeling overwhelmed with classes' AS subject,
	       'I am behind in two classes and it is starting to affect my sleep. I would like to talk to someone this week.' AS message,
	       'Email is best' AS contact, 'open' AS status, NULL AS resolution, 1 AS days_ago
	UNION ALL SELECT 'ppatel4', 'ecarter', 'high', 'Panic attacks before exams',
	       'I had two panic attacks this week before exams. I do not know what to do when it starts.',
	       'Text me at any time', 'assigned', NULL, 2
	UNION ALL SELECT 'jlee12', 'aokafor', 'low', 'Questions about counseling',
	       'Is counseling free for students? I have never been before.',
	       NULL, 'resolved', 'Replied by email: sessions are free for enrolled students. Booked an intro session.', 6
) r
JOIN users s ON s.username = r.student
LEFT JOIN users t ON t.username = r.therapist;

-- ==========================================================
-- Forum moderation
-- ==========================================================

-- hidden posts are only shown to their author and admins; locked posts take no new comments;
-- crisis_flag marks posts whose words suggest someone may be in danger, so admins look first
ALTER TABLE forum_posts
	ADD COLUMN is_hidden BOOLEAN NOT NULL DEFAULT FALSE,
	ADD COLUMN hidden_reason ENUM('reports', 'admin'),
	ADD COLUMN is_locked BOOLEAN NOT NULL DEFAULT FALSE,
	ADD COLUMN crisis_flag BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE forum_comments
	ADD COLUMN is_hidden BOOLEAN NOT NULL DEFAULT FALSE,
	ADD COLUMN hidden_reason ENUM('reports', 'admin'),
	ADD COLUMN crisis_flag BOOLEAN NOT NULL DEFAULT FALSE;

-- a person reporting a post or a comment (exactly one of the two is set)
CREATE TABLE forum_reports (
	report_id   INT AUTO_INCREMENT PRIMARY KEY,
	post_id     INT,
	comment_id  INT,
	reporter_id INT NOT NULL,
	reason      ENUM('harassment', 'hate', 'self-harm', 'spam', 'misinformation', 'other') NOT NULL,
	details     VARCHAR(500),
	status      ENUM('open', 'dismissed', 'actioned') NOT NULL DEFAULT 'open',
	created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
	reviewed_by INT,
	reviewed_at DATETIME,
	FOREIGN KEY (post_id)     REFERENCES forum_posts(post_id) ON DELETE CASCADE,
	FOREIGN KEY (comment_id)  REFERENCES forum_comments(comment_id) ON DELETE CASCADE,
	FOREIGN KEY (reporter_id) REFERENCES users(user_id) ON DELETE CASCADE,
	FOREIGN KEY (reviewed_by) REFERENCES users(user_id) ON DELETE SET NULL,
	-- one person can report the same post (or comment) only once; NULLs never clash, so each key only checks its own kind
	UNIQUE KEY one_post_report (reporter_id, post_id),
	UNIQUE KEY one_comment_report (reporter_id, comment_id),
	CHECK ((post_id IS NULL) <> (comment_id IS NULL))
);

-- every moderation action, so admins can see who did what (admin_id is NULL for automatic actions)
CREATE TABLE moderation_log (
	log_id      INT AUTO_INCREMENT PRIMARY KEY,
	admin_id    INT,
	action      VARCHAR(40)  NOT NULL,
	target_type ENUM('post', 'comment', 'user') NOT NULL,
	target_id   INT NOT NULL,
	note        VARCHAR(255),
	created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
	FOREIGN KEY (admin_id) REFERENCES users(user_id) ON DELETE SET NULL
);

-- sample: two students reported the anonymous sleep post as spam, so it shows up in the admin queue
INSERT INTO forum_reports (post_id, reporter_id, reason, details)
SELECT p.post_id, u.user_id, r.reason, r.details
FROM forum_posts p
JOIN (
	SELECT 'sramirez2' AS username, 'spam' AS reason, 'Same question was posted last week.' AS details
	UNION ALL SELECT 'mjohnson9', 'other', NULL
) r
JOIN users u ON u.username = r.username
WHERE p.title = 'Cannot sleep the night before exams';

SELECT user_id, username, email, role, status FROM users;
