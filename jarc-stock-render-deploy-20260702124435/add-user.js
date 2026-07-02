const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const DATA_DIR = path.join(__dirname, "data");
const USERS_FILE = path.join(DATA_DIR, "users.json");

const [usernameArg, passwordArg, displayNameArg, roleArg] = process.argv.slice(2);
const username = String(usernameArg || "").trim();
const password = String(passwordArg || "");
const displayName = String(displayNameArg || username).trim();
const role = String(roleArg || "staff").trim();

if (!username || !password) {
  console.log("Usage: node add-user.js <username> <password> [display name] [role]");
  process.exit(1);
}

fs.mkdirSync(DATA_DIR, { recursive: true });
const data = readUsersFile();
const existingIndex = data.users.findIndex((user) => user.username.toLowerCase() === username.toLowerCase());
const user = {
  username,
  displayName,
  role,
  active: true,
  password: hashPassword(password),
};

if (existingIndex >= 0) {
  data.users[existingIndex] = { ...data.users[existingIndex], ...user };
} else {
  data.users.push(user);
}

fs.writeFileSync(USERS_FILE, `${JSON.stringify(data, null, 2)}\n`);
console.log(`Saved user: ${username}`);

function readUsersFile() {
  try {
    const data = JSON.parse(fs.readFileSync(USERS_FILE, "utf8"));
    return Array.isArray(data.users) ? data : { users: [] };
  } catch {
    return { users: [] };
  }
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${hash}`;
}
