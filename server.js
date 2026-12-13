require("dotenv").config();

const express = require("express");
const session = require("express-session");
const PgSession = require("connect-pg-simple")(session);
const { Pool } = require("pg");
const bcrypt = require("bcryptjs");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is missing");
}

if (!process.env.SESSION_SECRET) {
  throw new Error("SESSION_SECRET is missing");
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

pool.on("error", (err) => {
  console.error("Unexpected PostgreSQL error:", err);
});

app.set("trust proxy", 1);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "https://fonts.googleapis.com", "'unsafe-inline'"],
        fontSrc: ["'self'", "https://fonts.gstatic.com"],
        imgSrc: ["'self'", "data:"],
        scriptSrc: ["'self'"],
        connectSrc: ["'self'"],
      },
    },
  }),
);

app.use(express.json({ limit: "20kb" }));
app.use(express.urlencoded({ extended: false, limit: "20kb" }));

// حماية طلبات تغيير البيانات من CSRF عبر رفض الطلبات القادمة من مواقع أخرى.
app.use((req, res, next) => {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
    return next();
  }

  const fetchSite = req.get("sec-fetch-site");
  if (fetchSite === "cross-site") {
    return res.status(403).json({ error: "تم رفض الطلب لأسباب أمنية." });
  }

  const origin = req.get("origin");
  if (origin) {
    try {
      const parsedOrigin = new URL(origin);
      const requestHost = req.get("host");
      if (parsedOrigin.host.toLowerCase() !== String(requestHost).toLowerCase()) {
        return res.status(403).json({ error: "مصدر الطلب غير مسموح." });
      }
    } catch {
      return res.status(403).json({ error: "مصدر الطلب غير صالح." });
    }
  }

  next();
});

// إعداد الجلسات
app.use(
  session({
    name: "learnsimply.sid",
    store: new PgSession({
      pool,
      createTableIfMissing: true,
    }),
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: "auto",
      path: "/",
      maxAge: 1000 * 60 * 60 * 4,
    },
  }),
);

app.use(
  express.static(path.join(__dirname, "public"), {
    extensions: ["html"],
    index: "index.html",
  }),
);

// صفحة من نحن - مساران مدعومان لتسهيل فتح الصفحة من الروابط المباشرة.
app.get(["/about", "/about.html"], (req, res) => {
  res.sendFile(path.join(__dirname, "public", "about.html"));
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "محاولات كثيرة. حاول مرة أخرى بعد قليل." },
});

const contactLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "أرسلت رسائل كثيرة. حاول مرة أخرى لاحقاً." },
});

const clean = (v, max = 500) =>
  String(v || "")
    .trim()
    .slice(0, max);

function requireAuth(req, res, next) {
  if (!req.session.user) {
    return res.status(401).json({
      error: "يجب تسجيل الدخول أولاً.",
    });
  }

  next();
}

async function requireAdmin(req, res, next) {
  if (!req.session.user) {
    return res.status(403).json({ error: "هذه الصفحة مخصصة لمدير الموقع." });
  }

  try {
    // التحقق من الصلاحية الحالية في قاعدة البيانات يمنع استمرار صلاحية
    // المدير داخل جلسة قديمة بعد سحب الصلاحية منه.
    const result = await pool.query("SELECT role FROM users WHERE id = $1", [
      req.session.user.id,
    ]);

    if (!result.rows[0] || result.rows[0].role !== "admin") {
      req.session.user.role = "user";
      return res.status(403).json({ error: "هذه الصفحة مخصصة لمدير الموقع." });
    }

    req.session.user.role = "admin";
    next();
  } catch (error) {
    console.error("Admin authorization check failed:", error);
    res.status(500).json({ error: "تعذر التحقق من صلاحيات المدير." });
  }
}

// إنشاء الجداول
async function initializeDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGSERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS messages (
      id BIGSERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `);

  console.log("PostgreSQL tables are ready.");
}

// إنشاء حساب المدير
async function seedAdmin() {
  const email = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();

  const password = process.env.ADMIN_PASSWORD || "";

  if (!email || password.length < 12) {
    console.warn(
      "Admin account not created. Check ADMIN_EMAIL and ADMIN_PASSWORD.",
    );
    return;
  }

  const existing = await pool.query("SELECT id FROM users WHERE email = $1", [
    email,
  ]);

  if (existing.rows.length === 0) {
    const hash = await bcrypt.hash(password, 12);

    await pool.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, 'admin')`,
      [process.env.ADMIN_NAME || "Admin", email, hash],
    );

    console.log("Initial admin account created.");
  }
}

// بيانات المستخدم الحالي
app.get("/api/me", (req, res) => {
  const u = req.session.user;

  res.json({
    user: u
      ? {
          id: u.id,
          name: u.name,
          email: u.email,
          role: u.role,
        }
      : null,
  });
});

// التسجيل
app.post("/api/register", authLimiter, async (req, res) => {
  try {
    const name = clean(req.body.name, 80);
    const email = clean(req.body.email, 120).toLowerCase();
    const password = String(req.body.password || "");

    if (
      name.length < 2 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      password.length < 10 ||
      Buffer.byteLength(password, "utf8") > 72
    ) {
      return res.status(400).json({
        error:
          "اكتب اسماً صحيحاً وبريداً إلكترونياً صحيحاً وكلمة مرور من 10 أحرف على الأقل.",
      });
    }

    const hash = await bcrypt.hash(password, 12);

    const result = await pool.query(
      `INSERT INTO users (name, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [name, email, hash],
    );

    req.session.user = {
      id: result.rows[0].id,
      name,
      email,
      role: "user",
    };

    // حفظ الجلسة قبل إرسال نجاح التسجيل
    req.session.save((err) => {
      if (err) {
        console.error("Session save error after registration:", err);

        return res.status(500).json({
          error:
            "تم إنشاء الحساب، لكن تعذر حفظ جلسة الدخول. حاول تسجيل الدخول مرة أخرى.",
        });
      }

      res.json({
        message: "تم إنشاء الحساب بنجاح.",
        user: req.session.user,
      });
    });
  } catch (e) {
    if (e.code === "23505") {
      return res.status(409).json({
        error: "هذا البريد الإلكتروني مسجل بالفعل.",
      });
    }

    console.error(e);

    res.status(500).json({
      error: "حدث خطأ غير متوقع. حاول مرة أخرى.",
    });
  }
});

// تسجيل الدخول
app.post("/api/login", authLimiter, async (req, res) => {
  try {
    const email = clean(req.body.email, 120).toLowerCase();
    const password = String(req.body.password || "");

    if (!email || password.length === 0 || Buffer.byteLength(password, "utf8") > 72) {
      return res.status(400).json({ error: "راجع البريد الإلكتروني وكلمة المرور." });
    }

    const result = await pool.query("SELECT * FROM users WHERE email = $1", [
      email,
    ]);

    const user = result.rows[0];

    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({
        error: "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
      });
    }

    req.session.regenerate((err) => {
      if (err) {
        console.error("Session regenerate error:", err);

        return res.status(500).json({
          error: "تعذر بدء جلسة الدخول.",
        });
      }

      req.session.user = {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      };

      // حفظ الجلسة الجديدة قبل إرسال نجاح تسجيل الدخول
      req.session.save((saveErr) => {
        if (saveErr) {
          console.error("Session save error after login:", saveErr);

          return res.status(500).json({
            error:
              "تم التحقق من الحساب، لكن تعذر حفظ جلسة الدخول. حاول مرة أخرى.",
          });
        }

        res.json({
          message: "تم تسجيل الدخول بنجاح.",
          user: req.session.user,
        });
      });
    });
  } catch (e) {
    console.error(e);

    res.status(500).json({
      error: "حدث خطأ أثناء تسجيل الدخول.",
    });
  }
});

// تسجيل الخروج
app.post("/api/logout", requireAuth, (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      return res.status(500).json({
        error: "تعذر تسجيل الخروج.",
      });
    }

    res.clearCookie("learnsimply.sid", {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: "auto",
    });

    res.json({
      message: "تم تسجيل الخروج.",
    });
  });
});

// رسائل التواصل
app.post("/api/contact", contactLimiter, async (req, res) => {
  const name = clean(req.body.name, 80);
  const email = clean(req.body.email, 120).toLowerCase();
  const message = clean(req.body.message, 1500);

  if (
    name.length < 2 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    message.length < 5
  ) {
    return res.status(400).json({
      error: "راجع بيانات الرسالة وحاول مرة أخرى.",
    });
  }

  try {
    await pool.query(
      `INSERT INTO messages (name, email, message)
       VALUES ($1, $2, $3)`,
      [name, email, message],
    );

    res.json({
      message: "وصلت رسالتك، شكراً لك.",
    });
  } catch (e) {
    console.error(e);

    res.status(500).json({
      error: "تعذر إرسال الرسالة حالياً.",
    });
  }
});

// إحصائيات المدير
app.get("/api/admin/stats", requireAdmin, async (req, res) => {
  try {
    const users = await pool.query("SELECT COUNT(*) AS count FROM users");

    const messages = await pool.query("SELECT COUNT(*) AS count FROM messages");

    const admins = await pool.query(
      "SELECT COUNT(*) AS count FROM users WHERE role='admin'",
    );

    res.json({
      users: Number(users.rows[0].count),
      messages: Number(messages.rows[0].count),
      admins: Number(admins.rows[0].count),
    });
  } catch (e) {
    console.error(e);

    res.status(500).json({
      error: "تعذر تحميل الإحصائيات.",
    });
  }
});

// قائمة المستخدمين
app.get("/api/admin/users", requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, name, email, role, created_at
       FROM users ORDER BY id DESC LIMIT 100`,
    );

    res.json({
      users: result.rows,
    });
  } catch (e) {
    console.error(e);

    res.status(500).json({
      error: "تعذر تحميل المستخدمين.",
    });
  }
});

// تغيير صلاحيات المستخدم
app.patch("/api/admin/users/:id/role", requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const role = req.body.role === "admin" ? "admin" : "user";

    if (!Number.isInteger(id) || id === Number(req.session.user.id)) {
      return res.status(400).json({
        error: "لا يمكن تغيير صلاحية حسابك من هنا.",
      });
    }

    const target = await pool.query("SELECT id FROM users WHERE id = $1", [id]);

    if (target.rows.length === 0) {
      return res.status(404).json({
        error: "المستخدم غير موجود.",
      });
    }

    await pool.query("UPDATE users SET role = $1 WHERE id = $2", [role, id]);

    res.json({
      message: "تم تحديث الصلاحية.",
    });
  } catch (e) {
    console.error(e);

    res.status(500).json({
      error: "تعذر تحديث الصلاحية.",
    });
  }
});

// رسائل المدير
app.get("/api/admin/messages", requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, name, email, message, created_at
       FROM messages ORDER BY id DESC LIMIT 100`,
    );

    res.json({
      messages: result.rows,
    });
  } catch (e) {
    console.error(e);

    res.status(500).json({
      error: "تعذر تحميل الرسائل.",
    });
  }
});

// عدم إرجاع صفحة HTML عند طلب مسار API غير موجود.
app.use("/api", (req, res) => {
  res.status(404).json({ error: "مسار API غير موجود." });
});

// الصفحة الرئيسية
app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

// تشغيل السيرفر
async function startServer() {
  try {
    await initializeDatabase();
    await seedAdmin();

    app.listen(PORT, "0.0.0.0", () => {
      console.log(`Edge project running on port ${PORT}`);
    });
  } catch (err) {
    console.error("Startup error:", err);
    process.exit(1);
  }
}

startServer();
