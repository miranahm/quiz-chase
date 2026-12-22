// All communication with Firebase is in this file
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { getAuth, signInAnonymously } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  getDatabase, ref, set, push, update, onValue, onDisconnect, runTransaction, serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js";

// These values identify the project and are not secret.
// Access is controlled by the rules in database.rules.json.
const app = initializeApp({
  apiKey: "AIzaSyAA-px5DTkcuzCDmuRQ1TboVHGqQjPxfWE",
  authDomain: "quiz-chase-5f03b.firebaseapp.com",
  databaseURL: "https://quiz-chase-5f03b-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "quiz-chase-5f03b",
  appId: "1:529092647018:web:1aaebcc150706046e61213"
});
const auth = getAuth(app);
const db = getDatabase(app);

let uid;
let stateRef;
let clockOffset = 0;
let listeners = [];

export async function signIn() {
  uid = (await signInAnonymously(auth)).user.uid;
  onValue(ref(db, ".info/serverTimeOffset"), snapshot => {
    clockOffset = snapshot.val() || 0;
  });
}

// Both devices use the server clock, since phones can be a few seconds off
export function serverNow() {
  return Date.now() + clockOffset;
}

function randomId() {
  const letters = "abcdefghjkmnpqrstuvwxyz23456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), n => letters[n % letters.length]).join("");
}

export async function createRoom(player) {
  const id = randomId();
  await update(ref(db, `rooms/${id}`), {
    createdAt: serverTimestamp(),
    "players/0": { ...player, uid, online: true }
  });
  return id;
}

export async function joinRoom(id, player) {
  await set(ref(db, `rooms/${id}/players/1`), { ...player, uid, online: true });
}

// Returns this device's seat, "free", "full" or "missing"
export async function findSeat(id) {
  if (!/^[a-z0-9]{16}$/.test(id)) return "missing";
  const snapshot = await new Promise((resolve, reject) =>
    onValue(ref(db, `rooms/${id}/players`), resolve, reject, { onlyOnce: true }));
  const list = snapshot.val();
  if (!list) return "missing";
  if (list[0]?.uid === uid) return 0;
  if (list[1]?.uid === uid) return 1;
  return list[1] ? "full" : "free";
}

export async function takenCategory(id) {
  const snapshot = await new Promise((resolve, reject) =>
    onValue(ref(db, `rooms/${id}/players/0/category`), resolve, reject, { onlyOnce: true }));
  return snapshot.val();
}

// Reports are read in the Firebase console, under Realtime Database > reports
export async function reportQuestion(report) {
  await push(ref(db, "reports"), { ...report, reportedAt: serverTimestamp() });
}

// Stops listening, so that an old game cannot affect a new one
export function leaveRoom() {
  listeners.forEach(stop => stop());
  listeners = [];
}

export function watchRoom(id, seat, { onPlayers, onState, onError }) {
  leaveRoom();
  stateRef = ref(db, `rooms/${id}/state`);

  listeners.push(onValue(stateRef, snapshot => {
    onState(snapshot.exists() ? JSON.parse(snapshot.val()) : null);
  }, onError));

  listeners.push(onValue(ref(db, `rooms/${id}/players`), snapshot => {
    onPlayers([0, 1].map(i => snapshot.child(String(i)).val()).filter(Boolean));
  }, onError));

  // Runs again after every reconnect
  const onlineRef = ref(db, `rooms/${id}/players/${seat}/online`);
  listeners.push(onValue(ref(db, ".info/connected"), async snapshot => {
    if (!snapshot.val()) return;
    await onDisconnect(onlineRef).set(false);
    await set(onlineRef, true);
  }));
}

export async function startGame(firstState) {
  await runTransaction(stateRef, current =>
    current === null ? JSON.stringify(firstState) : undefined);
}

// Saves only if nobody else has changed the game in the meantime
export async function saveState(expectedVersion, newState) {
  await runTransaction(stateRef, current => {
    if (current === null) return current;
    return JSON.parse(current).version === expectedVersion ? JSON.stringify(newState) : undefined;
  });
}
