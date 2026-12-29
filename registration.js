const crypto = require("crypto");
const { inTransaction } = require("./database");

const CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

async function createInvitesTable(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS invites (
      id UUID PRIMARY KEY,
      "codeHash" VARCHAR(64) NOT NULL UNIQUE,
      note VARCHAR(60) NOT NULL,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "expiresAt" TIMESTAMPTZ NOT NULL,
      "usedAt" TIMESTAMPTZ NULL
    );
  `);
}

// Dashes, spaces and lower case do not matter when somebody types the code.
function hashCode(code) {
  const normalized = (typeof code === "string" ? code : "")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .toUpperCase();
  return crypto.createHash("sha256").update(normalized).digest("hex");
}

async function createInvite(db, note) {
  const code = Array.from({ length: 4 }, () =>
    Array.from(
      { length: 5 },
      () => CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)],
    ).join(""),
  ).join("-");
  const result = await db.query(
    `INSERT INTO invites (id, "codeHash", note, "expiresAt")
     VALUES ($1, $2, $3, NOW() + INTERVAL '7 days') RETURNING "expiresAt"`,
    [crypto.randomUUID(), hashCode(code), note],
  );
  return { code, expiresAt: result.rows[0].expiresAt };
}

async function isInviteUsable(db, code) {
  const result = await db.query(
    `SELECT 1 FROM invites
     WHERE "codeHash" = $1 AND "usedAt" IS NULL AND "expiresAt" > NOW()`,
    [hashCode(code)],
  );
  return result.rowCount === 1;
}

// Uses the invite and creates the account together. Null when the invite is no longer usable.
function addUserWithInvite(db, username, passwordHash, code) {
  return inTransaction(db, async (client) => {
    const used = await client.query(
      `UPDATE invites SET "usedAt" = NOW()
       WHERE "codeHash" = $1 AND "usedAt" IS NULL AND "expiresAt" > NOW()`,
      [hashCode(code)],
    );
    return used.rowCount === 1
      ? addUser(client, username, passwordHash)
      : null;
  });
}

async function addUser(db, username, passwordHash) {
  const result = await db.query(
    'INSERT INTO users (username, "passwordHash") VALUES ($1, $2) RETURNING id',
    [username, passwordHash],
  );
  return result.rows[0].id;
}

module.exports = {
  createInvitesTable,
  createInvite,
  isInviteUsable,
  addUserWithInvite,
  addUser,
};
