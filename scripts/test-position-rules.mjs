import assert from "node:assert/strict";
import { initializeApp, deleteApp } from "firebase/app";
import { connectDatabaseEmulator, getDatabase, get, set, ref } from "firebase/database";

const [host, port] = process.env.FIREBASE_DATABASE_EMULATOR_HOST.split(":");
const apps = [];
function client(uid) {
  const app = initializeApp({ projectId: "demo-positions", databaseURL: "https://demo-positions-default-rtdb.firebaseio.com" }, uid);
  apps.push(app);
  const db = getDatabase(app);
  connectDatabaseEmulator(db, host, Number(port), {
    mockUserToken: { sub: uid, email: "edneypugleise@gmail.com", email_verified: true },
  });
  return ref(db, "stockPositions/testuser");
}

try {
  const owner = client("testuser");
  const other = client("other");
  const data = { version: 1, weights: { w_BRK_B: 150, "w_ABC-D": 10 } };
  await set(owner, data);
  assert.deepEqual((await get(owner)).val(), data);
  await assert.rejects(get(other), /permission.denied/i);
  await assert.rejects(set(owner, { version: 1, weights: { w_X: 501 } }), /permission.denied/i);
  await set(owner, { version: 1 });
  assert.deepEqual((await get(owner)).val(), { version: 1 });
} finally {
  await Promise.all(apps.map(app => deleteApp(app)));
}
