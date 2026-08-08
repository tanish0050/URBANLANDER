require('dotenv').config();

const express = require('express');
const cors = require('cors');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();
const { Pool } = require('pg');
const nodemailer = require('nodemailer');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, 'enquiries.db');
const DATABASE_URL = process.env.DATABASE_URL || '';
const NOTIFICATION_EMAIL = process.env.NOTIFICATION_EMAIL || 'info@urbanlander.com';
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const API_KEY = process.env.API_KEY || process.env.OPENAI_API_KEY;
const OTP_STORE = new Map();
const ADMIN_SESSION_TOKENS = new Map();

function getCookieValue(header, name) {
  if (!header) return '';

  const cookie = header
    .split(';')
    .map((item) => item.trim())
    .find((item) => item.startsWith(`${name}=`));

  if (!cookie) return '';
  return decodeURIComponent(cookie.split('=')[1] || '');
}

function generateOtp() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function createAdminToken() {
  return `ua_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;
}
function escapeHtml(value) {
  return String(value || '').replace(/[&<>'"]/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&#39;',
    '"': '&quot;',
  }[character]));
}

function requireAdminAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const queryAuth = req.query.auth || '';
  const sessionToken = getCookieValue(req.headers.cookie || '', 'adminSession');

  if (sessionToken && ADMIN_SESSION_TOKENS.has(sessionToken)) {
    return next();
  }

  let email = '';
  let password = '';

  if (authHeader.startsWith('Basic ')) {
    const encoded = authHeader.replace('Basic ', '');
    const decoded = Buffer.from(encoded, 'base64').toString('utf-8');
    [email, password] = decoded.split(':');
  } else if (queryAuth) {
    try {
      const decoded = Buffer.from(decodeURIComponent(queryAuth), 'base64').toString('utf-8');
      [email, password] = decoded.split(':');
    } catch (error) {
      console.error('Query auth decode failed:', error);
    }
  }

  if (email === ADMIN_EMAIL && password === ADMIN_PASSWORD) {
    return next();
  }

  res.setHeader('WWW-Authenticate', 'Basic realm="UrbanLander Admin"');
  return res.status(401).send(`
    <html><body style="font-family: Arial; padding: 40px; background:#07131f; color:#fff;">
      <h2>Admin Access Required</h2>
      <p>Please login to view enquiries.</p>
      <a href="/admin-login" style="color:#f5b843;">Go to admin login</a>
    </body></html>
  `);
}

async function sendLoginOtp(email, otp) {
  const smtpUser = process.env.SMTP_USER || ADMIN_EMAIL;
  const smtpPass = process.env.SMTP_PASS || '';

  if (!smtpPass) {
    console.log(`OTP demo mode for ${email}: ${otp}`);
    console.log('SMTP is not configured. Add a valid Gmail App Password to SMTP_PASS in .env to send real emails.');
    return { demo: true, otp, reason: 'SMTP_PASS is not configured.' };
  }

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT || 587),
    secure: false,
    auth: {
      user: smtpUser,
      pass: smtpPass,
    },
  });

  await transporter.sendMail({
    from: `URBANLANDER Admin <${smtpUser}>`,
    to: email,
    subject: 'URBANLANDER Admin Login OTP',
    text: `Your URBANLANDER admin login OTP is: ${otp}. It is valid for 5 minutes.`,
    html: `<p>Your URBANLANDER admin login OTP is: <strong>${otp}</strong></p><p>It is valid for 5 minutes.</p>`,
  });

  return { demo: false, otp };
}

async function sendEnquiryNotification(enquiry) {
  const smtpUser = process.env.SMTP_USER || ADMIN_EMAIL;
  const smtpPass = process.env.SMTP_PASS || '';

  if (!smtpPass) {
    console.log('Enquiry email was not sent: SMTP_PASS is not configured.');
    return { sent: false, reason: 'SMTP_PASS is not configured.' };
  }

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT || 587),
    secure: false,
    auth: { user: smtpUser, pass: smtpPass },
  });

  const details = [
    `Name: ${enquiry.name}`,
    `Phone: ${enquiry.phone}`,
    `Email: ${enquiry.email || 'Not provided'}`,
    `Loan Type: ${enquiry.loanType || 'Not specified'}`,
    `Amount: ${enquiry.amount || 'Not specified'}`,
    `Message: ${enquiry.message || 'Not provided'}`,
  ].join('\n');

  const enquiryRows = [
    ['Full name', enquiry.name],
    ['Phone number', enquiry.phone],
    ['Email address', enquiry.email || 'Not provided'],
    ['Loan type', enquiry.loanType || 'Not specified'],
    ['Loan amount', enquiry.amount || 'Not specified'],
    ['Message', enquiry.message || 'Not provided'],
  ]
    .map(([label, value]) => `<tr><td style="padding:12px 16px;color:#6b7a90;font-size:14px;border-bottom:1px solid #e8edf3;">${escapeHtml(label)}</td><td style="padding:12px 16px;color:#14233a;font-size:14px;font-weight:600;border-bottom:1px solid #e8edf3;">${escapeHtml(value)}</td></tr>`)
    .join('');
  await transporter.sendMail({
    from: `URBANLANDER <${smtpUser}>`,
    to: [...new Set([ADMIN_EMAIL, NOTIFICATION_EMAIL].filter(Boolean))].join(', '),
    replyTo: enquiry.email || undefined,
    subject: `New enquiry from ${enquiry.name}`,
    text: `A new URBANLANDER enquiry has been received.\n\n${details}`,
    html: `
      <div style="margin:0;padding:32px 16px;background:#f3f6fa;font-family:Arial,sans-serif;color:#14233a;">
        <div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:18px;overflow:hidden;box-shadow:0 12px 32px rgba(20,35,58,0.12);">
          <div style="padding:28px 32px;background:linear-gradient(135deg,#0b1c2d,#173a58);">
            <div style="display:inline-block;padding:7px 11px;border-radius:999px;background:#f7c552;color:#132236;font-size:11px;font-weight:700;letter-spacing:1px;">NEW ENQUIRY</div>
            <h1 style="margin:16px 0 6px;color:#ffffff;font-size:27px;line-height:1.2;">A new lead is waiting</h1>
            <p style="margin:0;color:#c7d7e9;font-size:15px;line-height:1.5;">Someone is interested in a loan from URBANLANDER.</p>
          </div>
          <div style="padding:28px 32px 32px;">
            <p style="margin:0 0 18px;color:#526277;font-size:14px;">Review the enquiry details below and contact the customer at the earliest.</p>
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e8edf3;border-radius:12px;border-spacing:0;overflow:hidden;">${enquiryRows}</table>
          </div>
          <div style="padding:16px 32px;background:#f8fafc;color:#8794a8;font-size:12px;text-align:center;">URBANLANDER � Smart loan solutions</div>
        </div>
      </div>`,
  });

  return { sent: true };
}

app.use(cors());
app.use(express.json({ limit: '1mb', strict: false }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(__dirname));

app.use((req, res, next) => {
  if (!req.app.locals.db) {
    initializeDatabase()
      .then((db) => {
        req.app.locals.db = db;
        next();
      })
      .catch((error) => {
        console.error('Database initialization failed:', error);
        return res.status(500).json({ success: false, message: 'Database initialization failed.' });
      });
    return;
  }

  next();
});

app.use((error, req, res, next) => {
  if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
    return res.status(400).json({ success: false, message: 'Invalid JSON payload.' });
  }
  return next(error);
});

function getRequestTimestamp() {
  return new Date().toISOString();
}

function createSqliteAdapter(db) {
  return {
    async run(sql, params, callback) {
      const operation = new Promise((resolve, reject) => {
        db.run(sql, params || [], function runCallback(err) {
          if (err) {
            reject(err);
            return;
          }

          const context = { lastID: this.lastID, changes: this.changes };
          resolve(context);
        });
      });

      try {
        const result = await operation;
        if (typeof callback === 'function') {
          callback.call(result, null, result);
        }
        return result;
      } catch (error) {
        if (typeof callback === 'function') {
          callback.call({}, error, null);
        }
        throw error;
      }
    },
    async all(sql, params, callback) {
      const operation = new Promise((resolve, reject) => {
        db.all(sql, params || [], (err, rows) => {
          if (err) {
            reject(err);
            return;
          }

          resolve(rows || []);
        });
      });

      try {
        const rows = await operation;
        if (typeof callback === 'function') {
          callback(null, rows);
        }
        return rows;
      } catch (error) {
        if (typeof callback === 'function') {
          callback(error, null);
        }
        throw error;
      }
    },
    async insertEnquiry(enquiry) {
      const result = await this.run(
        `INSERT INTO enquiries (name, phone, email, loanType, amount, message, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [enquiry.name || '', enquiry.phone || '', enquiry.email || '', enquiry.loanType || '', enquiry.amount || '', enquiry.message || '', enquiry.createdAt || new Date().toISOString()]
      );
      return result;
    },
    async getAllEnquiries() {
      return this.all(
        `SELECT id, name, phone, email, loanType, amount, message, createdAt FROM enquiries ORDER BY id DESC`,
        []
      );
    },
    async close() {
      await new Promise((resolve, reject) => {
        db.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}

function createPostgresAdapter(pool) {
  return {
    async run(sql, params, callback) {
      try {
        const result = await pool.query(sql, params || []);
        const context = { lastID: result.rows?.[0]?.id ?? null };

        if (typeof callback === 'function') {
          callback.call(context, null, result);
        }

        return result;
      } catch (error) {
        if (typeof callback === 'function') {
          callback.call({}, error, null);
        }
        throw error;
      }
    },
    async all(sql, params, callback) {
      try {
        const result = await pool.query(sql, params || []);
        const rows = result.rows || [];

        if (typeof callback === 'function') {
          callback(null, rows);
        }

        return rows;
      } catch (error) {
        if (typeof callback === 'function') {
          callback(error, null);
        }
        throw error;
      }
    },
    async insertEnquiry(enquiry) {
      const result = await pool.query(
        `INSERT INTO enquiries (name, phone, email, loanType, amount, message, createdAt) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [
          enquiry.name || '',
          enquiry.phone || '',
          enquiry.email || '',
          enquiry.loanType || '',
          enquiry.amount || '',
          enquiry.message || '',
          enquiry.createdAt || new Date().toISOString(),
        ]
      );
      return result.rows[0];
    },
    async getAllEnquiries() {
      const result = await pool.query(
        `SELECT id, name, phone, email, loanType, amount, message, createdAt FROM enquiries ORDER BY id DESC`
      );
      return result.rows;
    },
    async close() {
      await pool.end();
    },
  };
}

function initializeDatabase() {
  if (DATABASE_URL) {
    const pool = new Pool({ connectionString: DATABASE_URL, ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false });

    return pool
      .query(`
        CREATE TABLE IF NOT EXISTS enquiries (
          id SERIAL PRIMARY KEY,
          name TEXT,
          phone TEXT,
          email TEXT,
          loanType TEXT,
          amount TEXT,
          message TEXT,
          createdAt TIMESTAMPTZ DEFAULT NOW()
        )
      `)
      .then(() => createPostgresAdapter(pool));
  }

  return new Promise((resolve, reject) => {
    const db = new sqlite3.Database(DB_PATH, (err) => {
      if (err) {
        reject(err);
        return;
      }

      db.run(
        `CREATE TABLE IF NOT EXISTS enquiries (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT,
          phone TEXT,
          email TEXT,
          loanType TEXT,
          amount TEXT,
          message TEXT,
          createdAt TEXT DEFAULT CURRENT_TIMESTAMP
        )`,
        (tableErr) => {
          if (tableErr) {
            reject(tableErr);
            return;
          }

          resolve(createSqliteAdapter(db));
        }
      );
    });
  });
}


app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/admin-login', (req, res) => {
  res.sendFile(path.join(__dirname, 'admin-login.html'));
});

app.post('/api/admin/login', async (req, res) => {
  const { email, password } = req.body || {};

  if (email === ADMIN_EMAIL && password === ADMIN_PASSWORD) {
    const token = createAdminToken();
    ADMIN_SESSION_TOKENS.set(token, email);

    res.setHeader('Set-Cookie', `adminSession=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax`);
    return res.json({ success: true, message: 'Login successful.' });
  }

  return res.status(401).json({ success: false, message: 'Invalid email or password.' });
});

app.post('/api/admin/request-otp', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();

  if (!ADMIN_EMAIL || !email || email !== ADMIN_EMAIL) {
    return res.status(400).json({ success: false, message: 'Only the registered admin email is allowed.' });
  }

  const otp = generateOtp();
  OTP_STORE.set(email, { otp, createdAt: Date.now() });

  try {
    const result = await sendLoginOtp(email, otp);

    if (result.demo) {
      return res.json({
        success: true,
        demo: true,
        message: 'Email delivery is not configured in this environment. Add a valid Gmail App Password to SMTP_PASS in .env. The OTP is visible in the server terminal for local testing.',
      });
    }

    return res.json({ success: true, message: 'OTP sent to your email.' });
  } catch (error) {
    console.error('OTP send error:', error);
    return res.status(500).json({ success: false, message: 'Failed to send OTP.' });
  }
});

app.post('/api/admin/verify-otp', (req, res) => {
  const { otp, password } = req.body || {};
  const email = String(req.body?.email || '').trim().toLowerCase();
  const record = OTP_STORE.get(email);

  if (!record || record.otp !== otp) {
    return res.status(400).json({ success: false, message: 'Invalid OTP.' });
  }

  const now = Date.now();
  if (now - record.createdAt > 5 * 60 * 1000) {
    OTP_STORE.delete(email);
    return res.status(400).json({ success: false, message: 'OTP expired.' });
  }

  if (password !== ADMIN_PASSWORD) {
    return res.status(400).json({ success: false, message: 'Invalid admin password.' });
  }

  const token = createAdminToken();
  ADMIN_SESSION_TOKENS.set(token, email.toLowerCase());
  OTP_STORE.delete(email);

  res.setHeader('Set-Cookie', `adminSession=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax`);
  return res.json({ success: true, message: 'OTP verified. Login successful.' });
});

app.get('/admin', requireAdminAuth, (req, res) => {
  res.sendFile(path.join(__dirname, 'admin.html'));
});

app.post('/api/admin/logout', (req, res) => {
  const token = getCookieValue(req.headers.cookie || '', 'adminSession');

  if (token) {
    ADMIN_SESSION_TOKENS.delete(token);
  }

  res.setHeader(
    'Set-Cookie',
    'adminSession=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT'
  );

  return res.json({ success: true, message: 'Logged out successfully.' });
});

app.post('/api/enquiry', async (req, res) => {
  const { name, phone, email, loanType, amount, message } = req.body;

  if (!name || !phone) {
    return res.status(400).json({ success: false, message: 'Name and phone are required.' });
  }

  const db = req.app.locals.db;
  const createdAt = getRequestTimestamp();

  try {
    let insertResult;

    if (typeof db.insertEnquiry === 'function') {
      insertResult = await db.insertEnquiry({ name, phone, email, loanType, amount, message, createdAt });
    } else {
      insertResult = await new Promise((resolve, reject) => {
        db.run(
          `INSERT INTO enquiries (name, phone, email, loanType, amount, message, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [name, phone, email || '', loanType || '', amount || '', message || '', createdAt],
          function handleInsert(err) {
            if (err) {
              reject(err);
              return;
            }

            resolve({ id: this.lastID, changes: this.changes });
          }
        );
      });
    }

    let emailNotificationSent = false;
    try {
      const result = await sendEnquiryNotification({ name, phone, email, loanType, amount, message });
      emailNotificationSent = result.sent;
    } catch (error) {
      console.error('Enquiry email error:', error);
    }

    res.status(201).json({
      success: true,
      message: 'Enquiry saved successfully.',
      id: insertResult?.id ?? insertResult?.lastID ?? insertResult?.rows?.[0]?.id ?? null,
      emailNotificationSent,
    });
  } catch (error) {
    console.error('Insert error:', error);
    return res.status(500).json({ success: false, message: 'Failed to save enquiry.' });
  }
});

app.get('/api/enquiries', requireAdminAuth, async (req, res) => {
  const db = req.app.locals.db;

  try {
    let rows;

    if (typeof db.getAllEnquiries === 'function') {
      rows = await db.getAllEnquiries();
    } else {
      rows = await new Promise((resolve, reject) => {
        db.all(
          `SELECT id, name, phone, email, loanType, amount, message, createdAt FROM enquiries ORDER BY id DESC`,
          [],
          (err, result) => {
            if (err) {
              reject(err);
              return;
            }
            resolve(result || []);
          }
        );
      });
    }

    res.json({ success: true, enquiries: rows });
  } catch (error) {
    console.error('Read error:', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch enquiries.' });
  }
});

app.use((error, req, res, next) => {
  console.error('Unhandled request error:', error);

  if (req.path.startsWith('/api/')) {
    return res.status(500).json({ success: false, message: 'Server error. Check the Render logs for details.' });
  }

  return next(error);
});

if (require.main === module) {
  initializeDatabase()
    .then((db) => {
      app.locals.db = db;

      app.listen(PORT, () => {
        console.log(`URBANLANDER server running on http://localhost:${PORT}`);
        console.log(`Admin panel: http://localhost:${PORT}/admin`);
      });
    })
    .catch((err) => {
      console.error('Database initialization failed:', err);
      process.exit(1);
    });
}

module.exports = { app, initializeDatabase };
