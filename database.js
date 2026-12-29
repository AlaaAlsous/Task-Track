const SAVE_LOCK = 1;

async function inTransaction(db, action) {
  const client = await db.connect();
  let connectionError;
  try {
    await client.query("BEGIN");
    const result = await action(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch((rollbackErr) => {
      connectionError = rollbackErr;
    });
    throw err;
  } finally {
    client.release(connectionError);
  }
}

// Lets one save finish at a time, so that saves at the same time cannot pass a storage limit together.
// Removing an account waits in the same line, or new saves could keep it waiting.
function inSaveTransaction(db, action) {
  return inTransaction(db, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock($1)", [SAVE_LOCK]);
    return action(client);
  });
}

module.exports = { inTransaction, inSaveTransaction };
