require("dotenv").config();
const express = require("express");
const session = require("express-session");
const SQLiteStore = require("connect-sqlite3")(session);
const sqlite3 = require("sqlite3").verbose();
const bcrypt = require("bcryptjs");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, "data");
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new sqlite3.Database(path.join(DATA_DIR, "edge-project.sqlite"));
db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`);
});

const run = (sql, params = []) => new Promise((resolve, reject) =>
  db.run(sql, params, function (err) { err ? reject(err) : resolve(this); })
);
const get = (sql, params = []) => new Promise((resolve, reject) =>
  db.get(sql, params, (err, row) => err ? reject(err) : resolve(row))
);
const all = (sql, params = []) => new Promise((resolve, reject) =>
  db.all(sql, params, (err, rows) => err ? reject(err) : resolve(rows))
);

async function seedAdmin() {
  const email = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || "";
  if (!email || !password || password.length < 12) {
    console.warn("Admin seed skipped. Set ADMIN_EMAIL and ADMIN_PASSWORD (12+ chars) in .env.");
    return;
  }
  const existing = await get("SELECT id FROM users WHERE email = ?", [email]);
  if (!existing) {
    const hash = await bcrypt.hash(password, 12);
    await run("INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,'admin')",
      [process.env.ADMIN_NAME || "Admin", email, hash]);
    console.log("Initial admin account created.");
  }
}

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "https://fonts.googleapis.com", "'unsafe-inline'"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      imgSrc: ["'self'", "data:"],
      scriptSrc: ["'self'"],
      connectSrc: ["'self'"]
    }
  }
}));
app.use(express.json({ limit: "20kb" }));
app.use(express.urlencoded({ extended: false, limit: "20kb" }));
app.use(session({
  store: new SQLiteStore({ db: "sessions.sqlite", dir: DATA_DIR }),
  secret: process.env.SESSION_SECRET || "development-only-change-this-secret",
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 1000 * 60 * 60 * 4
  }
}));
app.use(express.static(path.join(__dirname, "public")));

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });
const clean = (v, max = 500) => String(v || "").trim().slice(0, max);
function requireAuth(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: "يجب تسجيل الدخول أولاً." });
  next();
}
function requireAdmin(req, res, next) {
  if (!req.session.user || req.session.user.role !== "admin")
    return res.status(403).json({ error: "هذه الصفحة مخصصة لمدير الموقع." });
  next();
}

app.get("/api/me", (req, res) => {
  const u = req.session.user;
  res.json({ user: u ? { id: u.id, name: u.name, email: u.email, role: u.role } : null });
});

app.post("/api/register", authLimiter, async (req, res) => {
  try {
    const name = clean(req.body.name, 80);
    const email = clean(req.body.email, 120).toLowerCase();
    const password = String(req.body.password || "");
    if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 10) {
      return res.status(400).json({ error: "اكتب اسماً صحيحاً وبريداً إلكترونياً صحيحاً وكلمة مرور من 10 أحرف على الأقل." });
    }
    const hash = await bcrypt.hash(password, 12);
    const result = await run("INSERT INTO users (name,email,password_hash) VALUES (?,?,?)", [name, email, hash]);
    req.session.user = { id: result.lastID, name, email, role: "user" };
    res.json({ message: "تم إنشاء الحساب بنجاح.", user: req.session.user });
  } catch (e) {
    if (String(e).includes("UNIQUE")) return res.status(409).json({ error: "هذا البريد الإلكتروني مسجل بالفعل." });
    res.status(500).json({ error: "حدث خطأ غير متوقع. حاول مرة أخرى." });
  }
});

app.post("/api/login", authLimiter, async (req, res) => {
  try {
    const email = clean(req.body.email, 120).toLowerCase();
    const password = String(req.body.password || "");
    const user = await get("SELECT * FROM users WHERE email = ?", [email]);
    if (!user || !(await bcrypt.compare(password, user.password_hash)))
      return res.status(401).json({ error: "البريد الإلكتروني أو كلمة المرور غير صحيحة." });
    req.session.regenerate(err => {
      if (err) return res.status(500).json({ error: "تعذر بدء جلسة الدخول." });
      req.session.user = { id: user.id, name: user.name, email: user.email, role: user.role };
      res.json({ message: "تم تسجيل الدخول بنجاح.", user: req.session.user });
    });
  } catch {
    res.status(500).json({ error: "حدث خطأ أثناء تسجيل الدخول." });
  }
});

app.post("/api/logout", requireAuth, (req, res) => {
  req.session.destroy(() => res.json({ message: "تم تسجيل الخروج." }));
});

app.post("/api/contact", async (req, res) => {
  const name = clean(req.body.name, 80);
  const email = clean(req.body.email, 120).toLowerCase();
  const message = clean(req.body.message, 1500);
  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || message.length < 5)
    return res.status(400).json({ error: "راجع بيانات الرسالة وحاول مرة أخرى." });
  try {
    await run("INSERT INTO messages (name,email,message) VALUES (?,?,?)", [name, email, message]);
    res.json({ message: "وصلت رسالتك، شكراً لك." });
  } catch {
    res.status(500).json({ error: "تعذر إرسال الرسالة حالياً." });
  }
});

app.get("/api/admin/stats", requireAdmin, async (req, res) => {
  const users = await get("SELECT COUNT(*) AS count FROM users");
  const messages = await get("SELECT COUNT(*) AS count FROM messages");
  const admins = await get("SELECT COUNT(*) AS count FROM users WHERE role='admin'");
  res.json({ users: users.count, messages: messages.count, admins: admins.count });
});
app.get("/api/admin/users", requireAdmin, async (req, res) => {
  const users = await all("SELECT id,name,email,role,created_at FROM users ORDER BY id DESC LIMIT 100");
  res.json({ users });
});
app.patch("/api/admin/users/:id/role", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const role = req.body.role === "admin" ? "admin" : "user";
  if (!Number.isInteger(id) || id === req.session.user.id)
    return res.status(400).json({ error: "لا يمكن تغيير صلاحية حسابك من هنا." });
  const target = await get("SELECT id FROM users WHERE id=?", [id]);
  if (!target) return res.status(404).json({ error: "المستخدم غير موجود." });
  await run("UPDATE users SET role=? WHERE id=?", [role, id]);
  res.json({ message: "تم تحديث الصلاحية." });
});
app.get("/api/admin/messages", requireAdmin, async (req, res) => {
  const messages = await all("SELECT id,name,email,message,created_at FROM messages ORDER BY id DESC LIMIT 100");
  res.json({ messages });
});

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

seedAdmin().then(() => {
  app.listen(PORT, () => console.log(`Edge project running at http://localhost:${PORT}`));
}).catch(err => {
  console.error("Startup error:", err);
  process.exit(1);
});
