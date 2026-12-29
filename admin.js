const crypto = require("crypto");
const express = require("express");
const { inSaveTransaction } = require("./database");
const { createInvite } = require("./registration");
const { MODES, getSettings, changeSettings } = require("./settings");
const { getStorageUsage } = require("./storage");

const MIN_KEY_LENGTH = 32;
const MAX_NOTE_LENGTH = 60;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const ACCOUNT_ID = /^[1-9]\d*$/;

const isLimit = (value) => Number.isSafeInteger(value) && value > 0;
const SETTING_CHECKS = {
  registration: (value) => MODES.includes(value),
  storagePerUserBytes: isLimit,
  storageTotalBytes: isLimit,
};

// A server of its own inside the app, on a port that the internet cannot reach. App Admin uses it.
function startAdminServer(db, isDatabaseReady) {
  const key = process.env.ADMIN_API_KEY?.trim();
  if (!key) return;
  if (key.length < MIN_KEY_LENGTH) {
    throw new Error(
      `ADMIN_API_KEY must be at least ${MIN_KEY_LENGTH} characters`,
    );
  }

  const port = process.env.ADMIN_API_PORT || 8090;
  createAdminApp(db, key, isDatabaseReady).listen(port, (err) => {
    if (err) throw err;
    console.log("Admin server listening on port " + port);
  });
}

function createAdminApp(db, key, isDatabaseReady) {
  const admin = express();
  const expectedHash = sha256(`Bearer ${key}`);
  admin.disable("x-powered-by");

  admin.use((req, res, next) => {
    const isRightKey = crypto.timingSafeEqual(
      sha256(req.headers.authorization ?? ""),
      expectedHash,
    );
    if (!isRightKey) return res.status(401).json({ error: "wrong_key" });
    if (!isDatabaseReady()) return res.status(503).json({ error: "not_ready" });
    next();
  });
  admin.use(express.json({ limit: "16kb", type: () => true }));

  const api = express.Router();
  admin.use("/admin/v1", api);

  api.get("/status", async (req, res) => {
    const usage = await db.query(`
      SELECT COUNT(*)::int AS accounts,
        COUNT(*) FILTER (
          WHERE "createdAt" >= NOW() - INTERVAL '7 days'
        )::int AS "newAccounts"
      FROM users
    `);
    res.json({
      settings: await getSettings(db),
      usage: { ...usage.rows[0], ...(await getStorageUsage(db)) },
    });
  });

  api.patch("/settings", async (req, res) => {
    if (!isObject(req.body)) return sendError(res, "invalid_request");

    const changes = Object.entries(req.body);
    if (changes.some(([name]) => !Object.hasOwn(SETTING_CHECKS, name))) {
      return sendError(res, "unsupported");
    }
    if (changes.some(([name, value]) => !SETTING_CHECKS[name](value))) {
      return sendError(res, "invalid_request");
    }

    const settings = await changeSettings(db, req.body);
    if (!settings) return sendError(res, "invalid_request");
    res.json(settings);
  });

  api.get("/invites", async (req, res) => {
    const result = await db.query(`
      SELECT id, note, "createdAt", "expiresAt", "usedAt"
      FROM invites ORDER BY "createdAt" DESC LIMIT 100
    `);
    res.json(result.rows);
  });

  api.post("/invites", async (req, res) => {
    const note = isObject(req.body) ? (req.body.note ?? "") : null;
    if (typeof note !== "string") return sendError(res, "invalid_request");

    // PostgreSQL cannot store the null character.
    const trimmed = note.trim();
    if (trimmed.length > MAX_NOTE_LENGTH || trimmed.includes("\0")) {
      return sendError(res, "invalid_request");
    }
    res.json(await createInvite(db, trimmed));
  });

  api.delete("/invites/:id", async (req, res) => {
    if (!UUID.test(req.params.id)) return sendError(res, "not_found", 404);
    await db.query("DELETE FROM invites WHERE id = $1", [req.params.id]);
    res.status(204).end();
  });

  api.get("/accounts", async (req, res) => {
    const result = await db.query(`
      SELECT u.id::text, u.username AS name, u."createdAt",
        COALESCE(SUM(pg_column_size(t.*)), 0)::float8 AS "storageBytes"
      FROM users u LEFT JOIN tasks t ON t."userId" = u.id
      GROUP BY u.id ORDER BY u."createdAt" DESC NULLS LAST, u.id DESC
    `);
    res.json(result.rows);
  });

  api.delete("/accounts/:id", async (req, res) => {
    if (!ACCOUNT_ID.test(req.params.id)) return sendError(res, "not_found", 404);

    await inSaveTransaction(db, async (client) => {
      // Foreign keys remove tasks and remember tokens.
      await client.query("DELETE FROM users WHERE id = $1::numeric", [
        req.params.id,
      ]);
      await client.query("DELETE FROM sessions WHERE sess->>'userId' = $1", [
        req.params.id,
      ]);
    });
    res.status(204).end();
  });

  admin.use((req, res) => sendError(res, "not_found", 404));

  admin.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.status >= 400 && err.status < 500) {
      return sendError(res, "invalid_request");
    }
    console.error("Admin server:", err.message);
    sendError(res, "server_error", 500);
  });

  return admin;
}

function sendError(res, error, status = 400) {
  res.status(status).json({ error });
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function sha256(text) {
  return crypto.createHash("sha256").update(text).digest();
}

module.exports = { startAdminServer };
