const { inSaveTransaction } = require("./database");

const MODES = ["open", "code", "closed"];
const BYTES_PER_MEGABYTE = 1024 * 1024;

// Used until App Admin saves other values.
const DEFAULTS = {
  registration: "open",
  storagePerUserBytes: 50 * BYTES_PER_MEGABYTE,
  storageTotalBytes: 5120 * BYTES_PER_MEGABYTE,
};

async function createSettingsTable(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS app_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      registration VARCHAR(10) NOT NULL
    );
    ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS "storagePerUserBytes" BIGINT NULL;
    ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS "storageTotalBytes" BIGINT NULL;
  `);
}

async function getSettings(db) {
  const result = await db.query(`
    SELECT registration, "storagePerUserBytes", "storageTotalBytes"
    FROM app_settings
  `);
  const saved = result.rows[0];
  // PostgreSQL returns BIGINT as text.
  return {
    registration: saved?.registration ?? DEFAULTS.registration,
    storagePerUserBytes: Number(
      saved?.storagePerUserBytes ?? DEFAULTS.storagePerUserBytes,
    ),
    storageTotalBytes: Number(
      saved?.storageTotalBytes ?? DEFAULTS.storageTotalBytes,
    ),
  };
}

// Saves all changes or none. Null when the limit per user would be above the limit of the app.
function changeSettings(db, changes) {
  return inSaveTransaction(db, async (client) => {
    const settings = { ...(await getSettings(client)), ...changes };
    if (settings.storagePerUserBytes > settings.storageTotalBytes) return null;

    await client.query(
      `INSERT INTO app_settings
         (id, registration, "storagePerUserBytes", "storageTotalBytes")
       VALUES (1, $1, $2, $3)
       ON CONFLICT (id) DO UPDATE SET
         registration = EXCLUDED.registration,
         "storagePerUserBytes" = EXCLUDED."storagePerUserBytes",
         "storageTotalBytes" = EXCLUDED."storageTotalBytes"`,
      [
        settings.registration,
        settings.storagePerUserBytes,
        settings.storageTotalBytes,
      ],
    );
    return settings;
  });
}

module.exports = {
  MODES,
  BYTES_PER_MEGABYTE,
  createSettingsTable,
  getSettings,
  changeSettings,
};
