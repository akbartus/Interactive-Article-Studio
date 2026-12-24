#!/usr/bin/env node
// tools/reset-password.mjs — set a new password for a studio account, on this computer.
//
//   node tools/reset-password.mjs                    database.db next to server.js (npm start)
//   node tools/reset-password.mjs --data <folder>    another data folder (e.g. the desktop app's)
//
// It lists the accounts, asks which one, then asks for the new password twice (typing is hidden).
// The password is stored the same way the studio does it (scrypt, see server-auth.js), the
// account is unlocked (must_change and disabled are cleared) and its old login sessions end.
// Stop the studio server first, or restart it afterwards.
// Plain JavaScript, no dependencies (Node 22.13+ for node:sqlite).
import path from "node:path";
import fs from "node:fs";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { hashPassword } from "../server-auth.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIN_PASSWORD = 8;

function argValue(name) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : null;
}
const dataDir = argValue("--data") ? path.resolve(argValue("--data")) : ROOT;
const dbPath = path.join(dataDir, "database.db");
if (!fs.existsSync(dbPath)) {
  console.error(`No database found at ${dbPath}.\nUse --data <folder> to point at the folder that holds database.db.`);
  process.exit(1);
}

const db = new DatabaseSync(dbPath);
const users = db.prepare("SELECT id, email, name, role, is_local FROM users ORDER BY id").all().filter((u) => !u.is_local);
if (!users.length) {
  console.log("There are no accounts yet. Start the studio with `npm start` and the first visit creates the admin.");
  process.exit(0);
}

const TTY = !!process.stdin.isTTY;
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: TTY });
// lines are queued so typed and piped input both work
const queue = [], waiting = [];
let muted = false;
rl.on("line", (l) => { if (waiting.length) waiting.shift()(l); else queue.push(l); });
rl.on("close", () => { while (waiting.length) waiting.shift()(""); });
const origWrite = rl._writeToOutput;
rl._writeToOutput = function (s) {
  if (!muted) return origWrite.call(rl, s);
  if (s.includes("\n") || s.includes("\r")) origWrite.call(rl, "\n"); // hide the password, keep the line break
};
function nextLine() { return queue.length ? Promise.resolve(queue.shift()) : new Promise((ok) => waiting.push(ok)); }
async function ask(q) { process.stdout.write(q); return nextLine(); }
async function askHidden(q) {
  process.stdout.write(q);
  muted = TTY;
  const a = await nextLine();
  muted = false;
  if (!TTY) process.stdout.write("\n");
  return a;
}

console.log(`Accounts in ${dbPath}:`);
users.forEach((u, i) => console.log(`  ${i + 1}. ${u.email}  (${u.name || "no name"}, ${u.role})`));
let pick = users.length === 1 ? "1" : await ask(`Which account? (1-${users.length}, or the email): `);
const user = users[Number(pick) - 1] || users.find((u) => u.email.toLowerCase() === String(pick).trim().toLowerCase());
if (!user) { console.error("No such account."); rl.close(); process.exit(1); }
if (users.length === 1) console.log(`Account: ${user.email}`);

const pw1 = await askHidden(`New password (at least ${MIN_PASSWORD} characters): `);
if (pw1.length < MIN_PASSWORD) { console.error(`Too short: the password needs at least ${MIN_PASSWORD} characters.`); rl.close(); process.exit(1); }
const pw2 = await askHidden("Type it again: ");
rl.close();
if (pw1 !== pw2) { console.error("The two passwords are different. Nothing was changed."); process.exit(1); }

db.prepare("UPDATE users SET password_hash = ?, must_change = 0, disabled = 0 WHERE id = ?").run(hashPassword(pw1), user.id);
const ended = db.prepare("DELETE FROM auth_sessions WHERE user_id = ?").run(user.id).changes;
console.log(`Done. ${user.email} has a new password${ended ? ` (${ended} old login session${ended === 1 ? "" : "s"} ended)` : ""}.`);
console.log("Restart the studio server if it is running, then log in with the new password.");
