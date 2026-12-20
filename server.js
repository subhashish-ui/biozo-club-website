require('dotenv').config();

const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const{Pool}=require('pg');
const session = require('express-session');
const PgSession = require('connect-pg-simple')(session);
const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false
  }
});
const app = express();
initializePostgres().catch(err => {
  console.error('PostgreSQL initialization failed:', err);
});
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(session({
  store: new PgSession({
    pool: pool,
    tableName: 'user_sessions',
    createTableIfMissing: true
  }),
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 8 * 60 * 60 * 1000
  }
}));

app.use(passport.initialize());
app.use(passport.session());

passport.use(new GoogleStrategy({
  clientID: process.env.GOOGLE_CLIENT_ID,
  clientSecret: process.env.GOOGLE_CLIENT_SECRET,
  callbackURL: `${process.env.APP_URL}/auth/google/callback`
},
(accessToken, refreshToken, profile, done) => {
  const email = profile.emails?.[0]?.value?.toLowerCase();

  if (!email) {
    return done(null, false);
  }

  pool.query(
  'SELECT email, role FROM admin_users WHERE email = $1',
  [email]
)
.then(result => {
  const admin = result.rows[0];

  if (!admin) return done(null, false);

  return done(null, {
    email: admin.email,
    name: profile.displayName,
    role: admin.role
  });
})
.catch(err => done(err));
}));

passport.serializeUser((user, done) => {
  done(null, user);
});

passport.deserializeUser((user, done) => {
  done(null, user);
});

// Start Google login
app.get('/auth/google',
  passport.authenticate('google', {
    scope: ['profile', 'email']
  })
);

// Google login callback
app.get('/auth/google/callback',
  passport.authenticate('google', {
    failureRedirect: '/login.html'
  }),
  (req, res) => {
    res.redirect('/admin.html');
  }
);

// Logout
app.get('/auth/logout', (req, res, next) => {
  req.logout(err => {
    if (err) return next(err);

    req.session.destroy(() => {
      res.redirect('/');
    });
  });
});

function requireAdmin(req, res, next) {
  if (req.isAuthenticated && req.isAuthenticated()) {
    return next();
  }

  return res.redirect('/login.html');
}

function requireSuperAdmin(req, res, next) {
  if (req.isAuthenticated() && req.user.role === 'super_admin') {
    return next();
  }
  return res.status(403).json({ error: 'Super Admin access required' });
}

// Protect admin dashboard
app.get('/admin.html', requireAdmin, (req, res) => {
  res.sendFile(path.join(__dirname, 'admin.html'));
});

// Block access to private project files
app.use((req, res, next) => {
  const blockedFiles = [
    '/biozo.db',
    '/server.js',
    '/package.json',
    '/package-lock.json',
    '/.env'
  ];

  if (blockedFiles.includes(req.path)) {
    return res.status(404).send('Not found');
  }

  next();
});

app.use(express.static(__dirname));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'biozo9.html'));
});


async function initializePostgres() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS admin_users (
      email TEXT PRIMARY KEY,
      role TEXT NOT NULL,
      "addedAt" TEXT
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS applications (
      id TEXT PRIMARY KEY,
      "fullName" TEXT,
      "studentId" TEXT,
      email TEXT,
      wing TEXT,
      message TEXT,
      "submittedAt" TEXT,
      payload TEXT
    )
  `);

  await pool.query(
    `INSERT INTO admin_users (email, role, "addedAt")
     VALUES ($1, $2, $3)
     ON CONFLICT (email) DO NOTHING`,
    ['biozoclub@gmail.com', 'super_admin', new Date().toISOString()]
  );

  await pool.query(
    `INSERT INTO admin_users (email, role, "addedAt")
     VALUES ($1, $2, $3)
     ON CONFLICT (email) DO NOTHING`,
    ['guy82198@gmail.com', 'admin', new Date().toISOString()]
  );

  console.log('PostgreSQL tables ready');
}

 let updatesData = [
            { id: 1, type: 'event', title: "Synapse-The Killer Code", date: "Nov 5, 2026", content: "One murder, Five suspects, One truth", icon: "🕵️" },
            { id: 2, type: 'event', title: "Synapse", date: "Aug 22-23, 2026", content: "Webinar snd fun events", icon: "🖥️" },
            { id: 3, type: 'event', title: "Bio*Fibrehunt", date: "2025", content: "Hunt for the hidden treasure", icon: "🏴‍☠️" },
            { id: 4, type: 'event', title: "Biobuzz", date: "2024", content: "Buzz first and answer to win", icon: "🥇" },
            { id: 5, type: 'event', title: "Pictonary", date: "Jan 30, 2025", content: "Sketch it, guess it, win it", icon: "📝" },
            { id: 6, type: 'news', title: "BioHack '24 Results", date: "Feb 15, 2024", content: "Team 'Helix' won 1st place with their DNA-based storage encryption algorithm.", icon: "🏆" },
            { id: 7, type: 'event', title: "CRISPR Workshop", date: "Feb 28, 2023", content: "Hands-on session on gene editing tools. Open to all branches. Venue: Lab 304.", icon: "🔬" },
            { id: 8, type: 'news', title: "Induction Phase 1", date: "Mar 01, 2023", content: "Applications open today! Check the induction portal to apply.", icon: "📢" },
            { id: 9, type: 'event', title: "Guest Lecture: AI in Pharma", date: "Mar 10, 2022", content: "Dr. S. Rao from Novozymes will speak on ML models for drug discovery.", icon: "💊" },
        ];

app.get('/api/updates', (req, res) => {
  const type = req.query.type;
  if (!type || type === 'all') return res.json(updatesData);
  return res.json(updatesData.filter(item => item.type === type));
});

app.get('/api/stats', requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT COUNT(*) AS "totalApplications" FROM applications'
    );

    return res.json({
      totalApplications: Number(result.rows[0].totalApplications) || 0
    });
  } catch (err) {
    console.error('Stats error:', err);
    return res.status(500).json({
      error: 'Database error retrieving stats.'
    });
  }
});

app.get('/api/me', requireAdmin, (req, res) => {
  res.json({
    email: req.user.email,
    role: req.user.role
  });
});
app.get('/api/admins', requireSuperAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT email, role, "addedAt" FROM admin_users ORDER BY "addedAt" DESC'
    );

    res.json(result.rows);
  } catch (err) {
    console.error('Admin list error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});
app.post('/api/admins', requireSuperAdmin, async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();

  if (!/^[^\s@]+@gmail\.com$/.test(email)) {
    return res.status(400).json({ error: 'Enter a valid Gmail address' });
  }

  if (email === 'biozoclub@gmail.com') {
    return res.status(400).json({ error: 'This account is already Super Admin' });
  }

  try {
    await pool.query(
      `INSERT INTO admin_users (email, role, "addedAt")
       VALUES ($1, 'admin', $2)
       ON CONFLICT(email) DO UPDATE SET role = 'admin'`,
      [email, new Date().toISOString()]
    );

    res.json({ message: 'Admin added successfully' });
  } catch (err) {
    console.error('Add admin error:', err);
    res.status(500).json({ error: 'Could not add admin' });
  }
});
app.delete('/api/admins/:email', requireSuperAdmin, async (req, res) => {
  const email = decodeURIComponent(req.params.email).trim().toLowerCase();

  if (email === 'biozoclub@gmail.com') {
    return res.status(400).json({ error: 'Cannot remove the Super Admin' });
  }

  try {
    const result = await pool.query(
      'DELETE FROM admin_users WHERE email = $1 AND role = $2',
      [email, 'admin']
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Admin not found' });
    }

    res.json({ message: 'Admin removed successfully' });
  } catch (err) {
    console.error('Remove admin error:', err);
    res.status(500).json({ error: 'Could not remove admin' });
  }
});
app.get('/api/applications', requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT id, "fullName", "studentId", email, wing, "submittedAt"
      FROM applications
      ORDER BY "submittedAt" DESC
      LIMIT 100
    `);

    return res.json(result.rows);
  } catch (err) {
    console.error('Applications error:', err);
    return res.status(500).json({
      error: 'Database error reading applications.'
    });
  }
});

app.post('/api/applications', async (req, res) => {
  const { fullName, studentId, email, wing, message, _id, _submittedAt } = req.body;
  if (!fullName || !email) {
    return res.status(400).json({ error: 'fullName and email are required.' });
  }

  const id = _id || `app_${Date.now()}`;
const submittedAt = _submittedAt || new Date().toISOString();
const payload = JSON.stringify(req.body);

try {
  await pool.query(
    `INSERT INTO applications
     (id, "fullName", "studentId", email, wing, message, "submittedAt", payload)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (id) DO UPDATE SET
       "fullName" = EXCLUDED."fullName",
       "studentId" = EXCLUDED."studentId",
       email = EXCLUDED.email,
       wing = EXCLUDED.wing,
       message = EXCLUDED.message,
       "submittedAt" = EXCLUDED."submittedAt",
       payload = EXCLUDED.payload`,
    [id, fullName, studentId || '', email, wing || '', message || '', submittedAt, payload]
  );

  return res.status(201).json({
    id, fullName, studentId, email, wing, message, submittedAt
  });
} catch (err) {
  console.error('Error saving application:', err);
  return res.status(500).json({ error: 'Unable to save application.' });
}
});

app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

if (process.env.VERCEL !== '1') {
  app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
  });
}

module.exports = app;