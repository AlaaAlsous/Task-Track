const express = require("express");
const session = require("express-session");
const PgSession = require("connect-pg-simple")(session);
const { rateLimit } = require("express-rate-limit");
const helmet = require("helmet");
const bcryptjs = require("bcryptjs");
const { Pool } = require("pg");
const dotenv = require("dotenv");
const cookieParser = require("cookie-parser");
const crypto = require("crypto");
const { startAdminServer } = require("./admin");
const {
  createInvitesTable,
  isInviteUsable,
  addUserWithInvite,
  addUser,
} = require("./registration");
const { createSettingsTable, getSettings } = require("./settings");
const { StorageFullError, saveTask } = require("./storage");

dotenv.config();

const sessionSecret = process.env.SESSIONSECRET;
const databaseUrl = process.env.DATABASE_URL;

if (!sessionSecret) {
  throw new Error("SESSIONSECRET is missing");
}

if (!databaseUrl) {
  throw new Error("DATABASE_URL is missing");
}

const db = new Pool({ connectionString: databaseUrl });
db.on("error", (err) => console.error("Idle database client:", err.message));
let databaseReady = false;

const app = express();
const port = process.env.PORT || 3000;
const isProd = process.env.NODE_ENV === "production";

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: { upgradeInsecureRequests: isProd ? [] : null },
    },
  }),
);
app.use(express.static("public"));
app.use(express.json());
app.use((req, res, next) => {
  req.body ??= {};
  next();
});
app.use(cookieParser());
app.set("trust proxy", 3);

// Visitors always use https, but the proxy in front of the app reports http.
// express-session would then leave out its secure cookie.
if (isProd) {
  app.use((req, res, next) => {
    req.headers["x-forwarded-proto"] = "https";
    next();
  });
}

app.get("/health", (req, res) => {
  res.status(databaseReady ? 200 : 503).json({
    status: databaseReady ? "healthy" : "unhealthy",
    database: databaseReady ? "connected" : "disconnected",
  });
});

app.use((req, res, next) => {
  if (!databaseReady) {
    return res
      .status(503)
      .json({ error: "Service unavailable. Database connection pending." });
  }
  next();
});

app.use(
  session({
    store: new PgSession({
      pool: db,
      tableName: "sessions",
      pruneSessionInterval: 60 * 60 * 24,
    }),
    name: "sid",
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: isProd,
      sameSite: "lax",
      maxAge: 1000 * 60 * 60 * 24 * 7,
    },
  }),
);

app.use(async (req, res, next) => {
  try {
    if (req.session.userId) return next();

    const token = req.cookies?.rememberMe;
    if (!token) return next();

    const result = await db.query(
      'SELECT "userId" FROM remember_tokens WHERE token = $1 AND "expiresAt" > NOW()',
      [hashToken(token)],
    );

    if (result.rows.length === 0) return next();
    await startSession(req, result.rows[0].userId);
    next();
  } catch (err) {
    console.error("Session middleware error:", err.message);
    next();
  }
});

app.get("/", (req, res) => res.sendFile("index.html", { root: "public" }));

const authLimiter = rateLimit({
  windowMs: 1000 * 60 * 15,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts. Please try again later." },
});

app.get("/api/auth/registration", getRegistration);
app.post("/api/auth/register", authLimiter, registerUser);
app.post("/api/auth/login", authLimiter, loginUser);
app.post("/api/auth/logout", logoutUser);
app.get("/api/auth/me", getCurrentUser);

app.get("/api/tasks", requireAuth, getTasks);
app.post("/api/tasks", requireAuth, createTask);
app.patch("/api/tasks/:id", requireAuth, requireValidTaskId, updateTask);
app.delete("/api/tasks/:id", requireAuth, requireValidTaskId, deleteTask);

app.use((req, res) => res.status(404).sendFile("404.html", { root: "public" }));

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error("Unhandled error:", err.message);
  res.status(status).json({
    error: status === 500 ? "Internal server error." : "Invalid request.",
  });
});

app.listen(port, () => {
  console.log("Server listening on port " + port);
  connectToDatabase();
});
startAdminServer(db, () => databaseReady);

async function connectToDatabase() {
  for (let attempt = 1; !databaseReady; attempt++) {
    try {
      console.log(`Connecting to Neon PostgreSQL (attempt ${attempt})...`);
      await db.query("SELECT 1");
      console.log("Connected to PostgreSQL!");
      await initializeDatabase();
      databaseReady = true;
      console.log("Database ready!");
    } catch (err) {
      console.error(`Connection attempt ${attempt} failed:`, err.message);
      await sleep(Math.min(attempt * 2000, 30000));
    }
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function initializeDatabase() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
      username VARCHAR(50) NOT NULL UNIQUE,
      "passwordHash" VARCHAR(255) NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
      "userId" INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      "taskText" VARCHAR(100) NOT NULL,
      priority VARCHAR(10) NOT NULL,
      deadline TIMESTAMPTZ NULL,
      category VARCHAR(20) NOT NULL,
      done BOOLEAN NOT NULL DEFAULT FALSE
    );

    CREATE TABLE IF NOT EXISTS remember_tokens (
      id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
      "userId" INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token VARCHAR(255) NOT NULL,
      "expiresAt" TIMESTAMP NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      sid VARCHAR NOT NULL PRIMARY KEY,
      sess JSON NOT NULL,
      expire TIMESTAMP(6) NOT NULL
    );

    UPDATE remember_tokens
      SET token = 'sha256:' || encode(sha256(convert_to(token, 'UTF8')), 'hex')
      WHERE token NOT LIKE 'sha256:%';

    DO $$
    BEGIN
      IF (
        SELECT data_type FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'tasks' AND column_name = 'deadline'
      ) = 'timestamp without time zone' THEN
        ALTER TABLE tasks ALTER COLUMN deadline TYPE TIMESTAMPTZ
          USING deadline AT TIME ZONE 'Europe/Stockholm';
      END IF;
    END $$;

    -- Accounts from before this column have no known date.
    ALTER TABLE users ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMPTZ NULL;
    ALTER TABLE users ALTER COLUMN "createdAt" SET DEFAULT NOW();

    CREATE INDEX IF NOT EXISTS "IX_tasks_userId" ON tasks("userId");
    CREATE INDEX IF NOT EXISTS "IX_sessions_expire" ON sessions(expire);
    CREATE INDEX IF NOT EXISTS "IX_remember_tokens_token" ON remember_tokens(token);
    CREATE INDEX IF NOT EXISTS "IX_remember_tokens_expiresAt" ON remember_tokens("expiresAt");
  `);
  await createSettingsTable(db);
  await createInvitesTable(db);
  console.log("Database schema initialized");
}

function hashToken(token) {
  return (
    "sha256:" + crypto.createHash("sha256").update(String(token)).digest("hex")
  );
}

function startSession(req, userId) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) return reject(err);
      req.session.userId = userId;
      resolve();
    });
  });
}

// A login that was running while App Admin removed the account can leave a session behind.
async function requireAuth(req, res, next) {
  try {
    const { userId } = req.session;
    const result = userId
      ? await db.query("SELECT 1 FROM users WHERE id = $1", [userId])
      : null;
    if (!result?.rowCount) return sendNotLoggedIn(res);
    next();
  } catch (err) {
    console.error("requireAuth:", err.message);
    res.status(500).json({ error: "Internal server error." });
  }
}

function sendNotLoggedIn(res) {
  res.status(401).json({ error: "The user is not logged in." });
}

function sendStorageFull(res, err) {
  res.status(413).json({ error: err.message });
}

async function getRegistration(req, res) {
  try {
    const { registration: mode } = await getSettings(db);
    res.json({ codeRequired: mode === "code", closed: mode === "closed" });
  } catch (err) {
    console.error("getRegistration:", err.message);
    res.status(500).json({ error: "Internal server error." });
  }
}

async function registerUser(req, res) {
  try {
    const { username, password, code } = req.body;
    const { registration: mode } = await getSettings(db);
    if (mode === "closed") {
      return res
        .status(400)
        .json({ error: "New accounts are closed right now." });
    }

    const wrongCode = { error: "The invite code is not correct." };
    const needsInvite = mode === "code";
    if (needsInvite && !(await isInviteUsable(db, code))) {
      return res.status(400).json(wrongCode);
    }

    if (typeof username !== "string" || !username.trim() || !password) {
      return res
        .status(400)
        .json({ error: "Username and password are required." });
    }
    if (username.length > 50) {
      return res
        .status(400)
        .json({ error: "Username can be at most 50 characters." });
    }
    if (typeof password !== "string" || password.length < 8) {
      return res
        .status(400)
        .json({ error: "Password must be at least 8 characters." });
    }

    const existing = await db.query(
      "SELECT id FROM users WHERE LOWER(username) = LOWER($1)",
      [username],
    );

    if (existing.rows.length > 0) {
      return res.status(409).json({ error: "User already exists." });
    }

    const passwordHash = await bcryptjs.hash(String(password), 10);
    const userId = needsInvite
      ? await addUserWithInvite(db, username, passwordHash, code)
      : await addUser(db, username, passwordHash);
    if (userId === null) return res.status(400).json(wrongCode);

    await startSession(req, userId);
    res.status(201).json({ id: userId, username });
  } catch (err) {
    const uniqueViolation = "23505";
    if (err.code === uniqueViolation) {
      return res.status(409).json({ error: "User already exists." });
    }
    console.error("registerUser:", err.message);
    res.status(500).json({ error: "Internal server error." });
  }
}

async function loginUser(req, res) {
  try {
    const { username, password, remember } = req.body;
    if (typeof username !== "string" || !username.trim() || !password) {
      return res
        .status(400)
        .json({ error: "Username and password are required." });
    }

    const result = await db.query(
      'SELECT id, "passwordHash" FROM users WHERE LOWER(username) = LOWER($1)',
      [username],
    );

    if (result.rows.length === 0) {
      return res
        .status(401)
        .json({ error: "Username or password is incorrect." });
    }

    const user = result.rows[0];
    const valid = await bcryptjs.compare(String(password), user.passwordHash);
    if (!valid) {
      return res
        .status(401)
        .json({ error: "Username or password is incorrect." });
    }

    await startSession(req, user.id);

    if (remember) {
      const token = crypto.randomBytes(32).toString("hex");
      const expires = new Date(Date.now() + 1000 * 60 * 60 * 24 * 180);

      await db.query(
        'INSERT INTO remember_tokens ("userId", token, "expiresAt") VALUES ($1, $2, $3)',
        [user.id, hashToken(token), expires],
      );

      res.cookie("rememberMe", token, {
        httpOnly: true,
        secure: isProd,
        sameSite: "lax",
        maxAge: 1000 * 60 * 60 * 24 * 180,
      });
    }

    res.json({ id: user.id, username });
  } catch (err) {
    console.error("loginUser:", err.message);
    res.status(500).json({ error: "Internal server error." });
  }
}

async function logoutUser(req, res) {
  try {
    const token = req.cookies?.rememberMe;
    if (token) {
      await db.query("DELETE FROM remember_tokens WHERE token = $1", [
        hashToken(token),
      ]);
      db.query('DELETE FROM remember_tokens WHERE "expiresAt" < NOW()').catch(
        (err) => console.error("Expired remember-token cleanup:", err.message),
      );
    }
    res.clearCookie("rememberMe");
    req.session.destroy((err) => {
      if (err) return res.status(500).json({ error: "Could not logout." });
      res.clearCookie("sid");
      res.status(204).end();
    });
  } catch (err) {
    console.error("logoutUser:", err.message);
    res.status(500).json({ error: "Could not logout." });
  }
}

async function getCurrentUser(req, res) {
  try {
    if (!req.session.userId) return sendNotLoggedIn(res);
    const result = await db.query("SELECT id, username FROM users WHERE id = $1", [
      req.session.userId,
    ]);

    if (result.rows.length === 0) return sendNotLoggedIn(res);
    res.json(result.rows[0]);
  } catch (err) {
    console.error("getCurrentUser:", err.message);
    res.status(500).json({ error: "Internal server error." });
  }
}
async function getTasks(req, res) {
  try {
    const result = await db.query(
      `
        SELECT id, "userId", "taskText", priority, deadline, category, done,
          ROW_NUMBER() OVER (ORDER BY id) AS "userTaskNumber"
        FROM tasks WHERE "userId" = $1 ORDER BY id
      `,
      [req.session.userId],
    );
    res.json(result.rows);
  } catch (err) {
    console.error("getTasks:", err.message);
    res.status(500).json({ error: "Internal server error." });
  }
}

function isValidDeadline(deadline) {
  return (
    typeof deadline === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(
      deadline,
    ) &&
    !isNaN(Date.parse(deadline)) &&
    new Date(deadline.slice(0, 10)).getUTCDate() ===
      Number(deadline.slice(8, 10))
  );
}

function requireValidTaskId(req, res, next) {
  const id = Number(req.params.id);
  const maxPostgresInteger = 2147483647;
  if (!Number.isInteger(id) || id < 1 || id > maxPostgresInteger) {
    return res.status(400).json({ error: "Invalid task id." });
  }
  next();
}

async function createTask(req, res) {
  try {
    const { taskText, deadline, priority, category } = req.body;
    if (!taskText || !String(taskText).trim()) {
      return res.status(400).json({ error: "Task text is required." });
    }
    if (String(taskText).trim().length > 100) {
      return res
        .status(400)
        .json({ error: "Task text can be at most 100 characters." });
    }
    if (deadline && !isValidDeadline(deadline)) {
      return res.status(400).json({ error: "Invalid deadline." });
    }

    const allowedPriorities = new Set(["Low", "Medium", "High"]);
    const allowedCategories = new Set([
      "Private",
      "Work",
      "School",
      "No Category",
    ]);

    const task = await saveTask(
      db,
      req.session.userId,
      `INSERT INTO tasks ("userId", "taskText", priority, deadline, category, done)
       VALUES ($1, $2, $3, $4, $5, FALSE) RETURNING *`,
      [
        req.session.userId,
        String(taskText).trim(),
        allowedPriorities.has(priority) ? priority : "Low",
        deadline ? new Date(deadline) : null,
        allowedCategories.has(category) ? category : "No Category",
      ],
    );

    res.status(201).json(task);
  } catch (err) {
    const foreignKeyViolation = "23503";
    if (err.code === foreignKeyViolation) return sendNotLoggedIn(res);
    if (err instanceof StorageFullError) return sendStorageFull(res, err);
    console.error("createTask:", err.message);
    res.status(500).json({ error: "Internal server error." });
  }
}

async function updateTask(req, res) {
  try {
    const taskId = Number(req.params.id);
    const { done, taskText, priority, deadline, category } = req.body;

    const result = await db.query(
      'SELECT * FROM tasks WHERE id = $1 AND "userId" = $2',
      [taskId, req.session.userId],
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Task not found." });
    }

    const task = result.rows[0];
    const updates = [];
    const params = [taskId, req.session.userId];
    const addUpdate = (column, value) => {
      params.push(value);
      updates.push(`${column} = $${params.length}`);
    };

    if (typeof done === "boolean") {
      addUpdate("done", done);
    }
    if (typeof taskText === "string") {
      const trimmed = taskText.trim();
      if (!trimmed)
        return res.status(400).json({ error: "Task text is required." });
      if (trimmed.length > 100)
        return res
          .status(400)
          .json({ error: "Task text can be at most 100 characters." });
      addUpdate('"taskText"', trimmed);
    }
    if (typeof priority === "string") {
      if (!["Low", "Medium", "High"].includes(priority))
        return res.status(400).json({ error: "Invalid priority." });
      addUpdate("priority", priority);
    }
    if (category !== undefined) {
      const val = category === null ? "No Category" : category;
      if (!["Private", "Work", "School", "No Category"].includes(val))
        return res.status(400).json({ error: "Invalid category." });
      addUpdate("category", val);
    }
    if (deadline !== undefined) {
      if (deadline && !isValidDeadline(deadline))
        return res.status(400).json({ error: "Invalid deadline." });
      addUpdate("deadline", deadline ? new Date(deadline) : null);
    }

    if (updates.length === 0) return res.json(task);

    const updated = await saveTask(
      db,
      req.session.userId,
      `UPDATE tasks SET ${updates.join(", ")}
       WHERE id = $1 AND "userId" = $2 RETURNING *`,
      params,
    );
    if (!updated) return res.status(404).json({ error: "Task not found." });
    res.json(updated);
  } catch (err) {
    if (err instanceof StorageFullError) return sendStorageFull(res, err);
    console.error("updateTask:", err.message);
    res.status(500).json({ error: "Internal server error." });
  }
}

async function deleteTask(req, res) {
  try {
    const taskId = Number(req.params.id);
    const result = await db.query(
      'DELETE FROM tasks WHERE id = $1 AND "userId" = $2',
      [taskId, req.session.userId],
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Task not found" });
    }
    res.status(204).end();
  } catch (err) {
    console.error("deleteTask:", err.message);
    res.status(500).json({ error: "Internal server error." });
  }
}
