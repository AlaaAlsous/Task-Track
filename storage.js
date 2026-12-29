const { inSaveTransaction } = require("./database");
const { BYTES_PER_MEGABYTE, getSettings } = require("./settings");

class StorageFullError extends Error {}

// Runs a query that saves a task, and undoes it when the task takes more room than the limits allow.
function saveTask(db, userId, query, params) {
  return inSaveTransaction(db, async (client) => {
    const before = await getUserBytes(client, userId);
    const result = await client.query(query, params);
    const after = await getUserBytes(client, userId);
    if (after > before) await checkLimits(client, after);
    return result.rows[0];
  });
}

async function checkLimits(db, userBytes) {
  const { storagePerUserBytes, storageTotalBytes } = await getSettings(db);
  if (userBytes > storagePerUserBytes) {
    const megabytes = Number((storagePerUserBytes / BYTES_PER_MEGABYTE).toFixed(3));
    throw new StorageFullError(
      `Your storage is full (${megabytes} MB). Delete tasks to free space.`,
    );
  }

  const { storageBytes } = await getStorageUsage(db);
  if (storageBytes > storageTotalBytes) {
    throw new StorageFullError(
      "The app's storage is full, so nothing new can be saved right now. Your saved tasks still work.",
    );
  }
}

async function getUserBytes(db, userId) {
  const result = await db.query(
    `SELECT COALESCE(SUM(pg_column_size(t.*)), 0)::float8 AS bytes
     FROM tasks t WHERE "userId" = $1`,
    [userId],
  );
  return result.rows[0].bytes;
}

async function getStorageUsage(db) {
  const result = await db.query(`
    SELECT COALESCE(SUM(bytes), 0)::float8 AS "storageBytes",
      COALESCE(MAX(bytes), 0)::float8 AS "largestUserBytes"
    FROM (
      SELECT SUM(pg_column_size(t.*)) AS bytes FROM tasks t GROUP BY "userId"
    ) AS users
  `);
  return result.rows[0];
}

module.exports = { StorageFullError, saveTask, getStorageUsage };
