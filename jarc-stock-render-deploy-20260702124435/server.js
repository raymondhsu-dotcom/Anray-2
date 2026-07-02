const http = require("node:http");
const https = require("node:https");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");

const PORT = Number(process.env.PORT || 4178);
const HTTPS_PORT = Number(process.env.HTTPS_PORT || PORT + 1);
const HOST = process.env.HOST || "0.0.0.0";
const ROOT = __dirname;
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, "data");
const ENABLE_LOCAL_HTTPS = process.env.ENABLE_LOCAL_HTTPS !== "false" && process.env.NODE_ENV !== "production";
const DATA_FILE = path.join(DATA_DIR, "items.json");
const USERS_FILE = path.join(DATA_DIR, "users.json");
const SESSIONS_FILE = path.join(DATA_DIR, "sessions.json");
const CERT_DIR = path.join(DATA_DIR, "certs");
const KEY_FILE = path.join(CERT_DIR, "localhost-key.pem");
const CERT_FILE = path.join(CERT_DIR, "localhost-cert.pem");
const SESSION_COOKIE = "jarc_stock_session";
const SESSION_MAX_AGE_MS = 1000 * 60 * 60 * 12;

const sampleItems = [
  { barcode: "600100000001", name: "Oslo two-seater sofa", category: "Sofas", location: "Showroom A", qty: 4 },
  { barcode: "600100000002", name: "Milan oak dining table", category: "Dining", location: "Warehouse 1", qty: 2 },
  { barcode: "600100000003", name: "Luna bedside pedestal", category: "Bedroom", location: "Aisle B3", qty: 8 },
];

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
};

ensureDataFiles();

const requestHandler = async (request, response) => {
  try {
    const protocol = request.socket.encrypted ? "https" : "http";
    const url = new URL(request.url, `${protocol}://${request.headers.host}`);

    if (url.pathname.startsWith("/api/")) {
      await handleApi(request, response, url);
      return;
    }

    serveStatic(response, url.pathname);
  } catch (error) {
    sendJson(response, 500, { error: "server_error" });
  }
};

const httpServer = http.createServer(requestHandler);

httpServer.listen(PORT, HOST, () => {
  console.log("Furniture Stock Take is running:");
  console.log(`  HTTP on this computer:  http://localhost:${PORT}`);
  getLocalAddresses().forEach((address) => console.log(`  HTTP on mobile phone:   http://${address}:${PORT}`));
});

if (ENABLE_LOCAL_HTTPS) {
  const httpsServer = https.createServer(getHttpsOptions(), requestHandler);
  httpsServer.listen(HTTPS_PORT, HOST, () => {
    console.log(`  HTTPS on this computer: https://localhost:${HTTPS_PORT}`);
    getLocalAddresses().forEach((address) => console.log(`  HTTPS on mobile phone:  https://${address}:${HTTPS_PORT}`));
    console.log("Use the HTTPS mobile URL for camera barcode scanning.");
    console.log("Default login: admin / admin123. Change it in data/users.json before production.");
  });
}

async function handleApi(request, response, url) {
  const parts = url.pathname.split("/").filter(Boolean);

  if (request.method === "POST" && url.pathname === "/api/login") {
    await login(request, response);
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/logout") {
    logout(request, response);
    return;
  }

  const user = getSessionUser(request);

  if (request.method === "GET" && url.pathname === "/api/me") {
    if (!user) {
      sendJson(response, 401, { error: "not_logged_in" });
      return;
    }
    sendJson(response, 200, { user: publicUser(user) });
    return;
  }

  if (!user) {
    sendJson(response, 401, { error: "not_logged_in" });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/items") {
    sendJson(response, 200, { items: readItems(), user: publicUser(user) });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/items/import") {
    const body = await readBody(request);
    const incoming = Array.isArray(body.items) ? body.items.map(normalizeItem).filter(isValidItem) : [];
    const items = mergeItems(readItems(), incoming);
    writeItems(items);
    sendJson(response, 200, { items });
    return;
  }

  if (parts[0] === "api" && parts[1] === "items" && parts[2]) {
    const barcode = decodeURIComponent(parts[2]);

    if (request.method === "PUT" && parts.length === 3) {
      const item = normalizeItem(await readBody(request));
      item.barcode = barcode;
      if (!isValidItem(item)) {
        sendJson(response, 400, { error: "invalid_item" });
        return;
      }

      const items = upsertItem(readItems(), item);
      writeItems(items);
      sendJson(response, 200, { item, items });
      return;
    }

    if (request.method === "POST" && parts[3] === "count") {
      const items = readItems();
      const item = items.find((entry) => entry.barcode === barcode);
      if (!item) {
        sendJson(response, 404, { error: "not_found" });
        return;
      }

      item.qty = Number(item.qty || 0) + 1;
      writeItems(items);
      sendJson(response, 200, { item, items });
      return;
    }

    if (request.method === "DELETE" && parts.length === 3) {
      const items = readItems().filter((item) => item.barcode !== barcode);
      writeItems(items);
      sendJson(response, 200, { items });
      return;
    }
  }

  sendJson(response, 404, { error: "not_found" });
}

async function login(request, response) {
  const body = await readBody(request);
  const username = String(body.username || "").trim().toLowerCase();
  const password = String(body.password || "");
  const user = readUsers().find((entry) => entry.username.toLowerCase() === username && entry.active !== false);

  if (!user || !verifyPassword(password, user.password)) {
    sendJson(response, 401, { error: "invalid_login" });
    return;
  }

  const token = crypto.randomBytes(32).toString("hex");
  const sessions = readSessions();
  sessions[token] = {
    username: user.username,
    expiresAt: new Date(Date.now() + SESSION_MAX_AGE_MS).toISOString(),
  };
  writeSessions(sessions);

  response.writeHead(200, {
    "Content-Type": "application/json; charset=utf-8",
    "Set-Cookie": cookieHeader(token, request.socket.encrypted),
  });
  response.end(JSON.stringify({ user: publicUser(user) }));
}

function logout(request, response) {
  const token = getCookie(request, SESSION_COOKIE);
  if (token) {
    const sessions = readSessions();
    delete sessions[token];
    writeSessions(sessions);
  }

  response.writeHead(200, {
    "Content-Type": "application/json; charset=utf-8",
    "Set-Cookie": `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
  });
  response.end(JSON.stringify({ ok: true }));
}

function getSessionUser(request) {
  const token = getCookie(request, SESSION_COOKIE);
  if (!token) {
    return null;
  }

  const sessions = readSessions();
  const session = sessions[token];
  if (!session || Date.parse(session.expiresAt) <= Date.now()) {
    delete sessions[token];
    writeSessions(sessions);
    return null;
  }

  return readUsers().find((user) => user.username === session.username && user.active !== false) || null;
}

function serveStatic(response, pathname) {
  const requestedPath = pathname === "/" ? "/index.html" : pathname;
  const filePath = path.normalize(path.join(ROOT, requestedPath));

  if (!filePath.startsWith(ROOT) || filePath.startsWith(DATA_DIR)) {
    sendText(response, 403, "Forbidden");
    return;
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      sendText(response, 404, "Not found");
      return;
    }

    const type = mimeTypes[path.extname(filePath)] || "application/octet-stream";
    response.writeHead(200, { "Content-Type": type });
    response.end(content);
  });
}

function ensureDataFiles() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DATA_FILE)) {
    writeItems(sampleItems);
  }
  if (!fs.existsSync(USERS_FILE)) {
    writeUsers([
      {
        username: "admin",
        displayName: "Admin",
        role: "admin",
        active: true,
        password: hashPassword("admin123"),
      },
    ]);
  }
  if (!fs.existsSync(SESSIONS_FILE)) {
    writeSessions({});
  }
}

function getHttpsOptions() {
  ensureCertificate();
  return {
    key: fs.readFileSync(KEY_FILE),
    cert: fs.readFileSync(CERT_FILE),
  };
}

function ensureCertificate() {
  fs.mkdirSync(CERT_DIR, { recursive: true });
  if (fs.existsSync(KEY_FILE) && fs.existsSync(CERT_FILE)) {
    return;
  }

  const addresses = ["127.0.0.1", ...getLocalAddresses()];
  const altNames = ["DNS.1 = localhost", ...addresses.map((address, index) => `IP.${index + 1} = ${address}`)].join("\n");
  const configPath = path.join(CERT_DIR, "openssl.cnf");
  const config = `[req]
default_bits = 2048
prompt = no
default_md = sha256
distinguished_name = dn
x509_extensions = v3_req

[dn]
CN = Furniture Stock Take

[v3_req]
subjectAltName = @alt_names

[alt_names]
${altNames}
`;

  fs.writeFileSync(configPath, config);

  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-nodes",
      "-days",
      "825",
      "-newkey",
      "rsa:2048",
      "-keyout",
      KEY_FILE,
      "-out",
      CERT_FILE,
      "-config",
      configPath,
    ],
    { stdio: "ignore" },
  );
}

function readItems() {
  try {
    const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    return Array.isArray(data.items) ? data.items.map(normalizeItem).filter(isValidItem) : [];
  } catch {
    return [];
  }
}

function writeItems(items) {
  fs.writeFileSync(DATA_FILE, `${JSON.stringify({ items }, null, 2)}\n`);
}

function readUsers() {
  try {
    const data = JSON.parse(fs.readFileSync(USERS_FILE, "utf8"));
    return Array.isArray(data.users) ? data.users : [];
  } catch {
    return [];
  }
}

function writeUsers(users) {
  fs.writeFileSync(USERS_FILE, `${JSON.stringify({ users }, null, 2)}\n`);
}

function readSessions() {
  try {
    return JSON.parse(fs.readFileSync(SESSIONS_FILE, "utf8"));
  } catch {
    return {};
  }
}

function writeSessions(sessions) {
  fs.writeFileSync(SESSIONS_FILE, `${JSON.stringify(sessions, null, 2)}\n`);
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

function verifyPassword(password, storedPassword) {
  const [scheme, salt, hash] = String(storedPassword || "").split(":");
  if (scheme !== "scrypt" || !salt || !hash) {
    return false;
  }

  const entered = crypto.scryptSync(password, salt, 64);
  const saved = Buffer.from(hash, "hex");
  return saved.length === entered.length && crypto.timingSafeEqual(saved, entered);
}

function publicUser(user) {
  return {
    username: user.username,
    displayName: user.displayName || user.username,
    role: user.role || "staff",
  };
}

function cookieHeader(token, isSecure) {
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.floor(SESSION_MAX_AGE_MS / 1000)}`,
  ];
  if (isSecure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

function getCookie(request, name) {
  const cookieHeaderValue = request.headers.cookie || "";
  return cookieHeaderValue
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

function upsertItem(items, item) {
  const existingIndex = items.findIndex((entry) => entry.barcode === item.barcode);
  if (existingIndex >= 0) {
    items[existingIndex] = { ...items[existingIndex], ...item };
    return items;
  }

  return [item, ...items];
}

function mergeItems(existingItems, incomingItems) {
  let items = existingItems;
  incomingItems.forEach((item) => {
    items = upsertItem(items, item);
  });
  return items;
}

function normalizeItem(item) {
  return {
    barcode: String(item.barcode || "").trim(),
    name: String(item.name || "").trim(),
    category: String(item.category || "").trim(),
    location: String(item.location || "").trim(),
    qty: Math.max(0, Number(item.qty || 0)),
  };
}

function isValidItem(item) {
  return Boolean(item.barcode && item.name);
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    let raw = "";
    request.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        request.destroy();
        reject(new Error("Body too large"));
      }
    });
    request.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    request.on("error", reject);
  });
}

function sendJson(response, status, payload) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(payload));
}

function sendText(response, status, text) {
  response.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  response.end(text);
}

function getLocalAddresses() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((entry) => entry && entry.family === "IPv4" && !entry.internal)
    .map((entry) => entry.address);
}
