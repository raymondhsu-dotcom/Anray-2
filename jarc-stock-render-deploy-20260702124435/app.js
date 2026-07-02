const STORAGE_KEY = "furniture-stock-take-items";
const LOW_STOCK_LIMIT = 2;
const API_BASE = "/api";

const sampleItems = [
  {
    barcode: "600100000001",
    name: "Oslo two-seater sofa",
    category: "Sofas",
    location: "Showroom A",
    qty: 4,
  },
  {
    barcode: "600100000002",
    name: "Milan oak dining table",
    category: "Dining",
    location: "Warehouse 1",
    qty: 2,
  },
  {
    barcode: "600100000003",
    name: "Luna bedside pedestal",
    category: "Bedroom",
    location: "Aisle B3",
    qty: 8,
  },
];

let items = [];
let serverBacked = false;
let currentUser = null;
let stream = null;
let scanTimer = null;
let barcodeDetector = null;
let lastDetectedCode = "";
let lastDetectedAt = 0;

const els = {
  loginScreen: document.querySelector("#loginScreen"),
  loginForm: document.querySelector("#loginForm"),
  usernameInput: document.querySelector("#usernameInput"),
  passwordInput: document.querySelector("#passwordInput"),
  loginMessage: document.querySelector("#loginMessage"),
  userBadge: document.querySelector("#userBadge"),
  logoutBtn: document.querySelector("#logoutBtn"),
  totalItems: document.querySelector("#totalItems"),
  totalQty: document.querySelector("#totalQty"),
  lowStock: document.querySelector("#lowStock"),
  scannerStatus: document.querySelector("#scannerStatus"),
  scannerVideo: document.querySelector("#scannerVideo"),
  scannerMessage: document.querySelector("#scannerMessage"),
  startScanBtn: document.querySelector("#startScanBtn"),
  stopScanBtn: document.querySelector("#stopScanBtn"),
  manualScanForm: document.querySelector("#manualScanForm"),
  manualBarcode: document.querySelector("#manualBarcode"),
  lastScan: document.querySelector("#lastScan"),
  saveStatus: document.querySelector("#saveStatus"),
  exportBtn: document.querySelector("#exportBtn"),
  importInput: document.querySelector("#importInput"),
  searchInput: document.querySelector("#searchInput"),
  categoryFilter: document.querySelector("#categoryFilter"),
  itemForm: document.querySelector("#itemForm"),
  barcodeInput: document.querySelector("#barcodeInput"),
  nameInput: document.querySelector("#nameInput"),
  categoryInput: document.querySelector("#categoryInput"),
  locationInput: document.querySelector("#locationInput"),
  qtyInput: document.querySelector("#qtyInput"),
  inventoryBody: document.querySelector("#inventoryBody"),
  emptyState: document.querySelector("#emptyState"),
  rowTemplate: document.querySelector("#rowTemplate"),
};

init();

els.loginForm.addEventListener("submit", login);
els.logoutBtn.addEventListener("click", logout);
els.startScanBtn.addEventListener("click", startScanner);
els.stopScanBtn.addEventListener("click", stopScanner);
els.manualScanForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  await handleBarcode(els.manualBarcode.value.trim());
  els.manualBarcode.value = "";
});
els.itemForm.addEventListener("submit", saveItemFromForm);
els.searchInput.addEventListener("input", render);
els.categoryFilter.addEventListener("change", render);
els.exportBtn.addEventListener("click", exportCsv);
els.importInput.addEventListener("change", importCsv);

window.addEventListener("beforeunload", stopScanner);
window.setInterval(refreshFromServer, 10000);

async function init() {
  document.body.classList.add("locked");
  if (location.protocol !== "file:") {
    try {
      const me = await apiRequest("/me");
      setCurrentUser(me.user);
      hideLogin();
    } catch {
      showLogin("");
      return;
    }
  } else {
    hideLogin();
  }

  items = await loadItems();
  render();
}

async function login(event) {
  event.preventDefault();
  els.loginMessage.textContent = "";

  try {
    const data = await apiRequest("/login", {
      method: "POST",
      body: JSON.stringify({
        username: els.usernameInput.value,
        password: els.passwordInput.value,
      }),
    });
    setCurrentUser(data.user);
    els.loginForm.reset();
    hideLogin();
    items = await loadItems();
    render();
  } catch {
    els.loginMessage.textContent = "Incorrect username or password.";
  }
}

async function logout() {
  stopScanner();
  try {
    await apiRequest("/logout", { method: "POST" });
  } catch {
    // The local screen should still return to login if logout cannot reach the server.
  }
  currentUser = null;
  items = [];
  render();
  showLogin("Signed out.");
}

async function loadItems() {
  if (location.protocol !== "file:") {
    try {
      const response = await fetch(`${API_BASE}/items`);
      if (response.ok) {
        const data = await response.json();
        if (data.user) {
          setCurrentUser(data.user);
        }
        serverBacked = true;
        setSaveStatus("Server saved", false);
        return Array.isArray(data.items) ? data.items : [];
      }
    } catch {
      serverBacked = false;
    }
  }

  setSaveStatus("This device only", true);
  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) {
    return sampleItems;
  }

  try {
    const parsed = JSON.parse(saved);
    return Array.isArray(parsed) ? parsed : sampleItems;
  } catch {
    return sampleItems;
  }
}

function persistLocal() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
}

async function apiRequest(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    credentials: "same-origin",
    ...options,
  });

  if (!response.ok) {
    if (response.status === 401 && path !== "/login") {
      showLogin("Please sign in again.");
    }
    throw new Error(`Request failed: ${response.status}`);
  }

  return response.status === 204 ? null : response.json();
}

async function saveToServer(path, options) {
  if (!serverBacked) {
    persistLocal();
    return null;
  }

  try {
    const data = await apiRequest(path, options);
    setSaveStatus("Server saved", false);
    return data;
  } catch {
    if (serverBacked) {
      showLogin("Please sign in again.");
      return null;
    }
    serverBacked = false;
    setSaveStatus("This device only", true);
    persistLocal();
    return null;
  }
}

async function refreshFromServer() {
  if (!serverBacked || document.hidden) {
    return;
  }

  try {
    const data = await apiRequest("/items");
    items = Array.isArray(data.items) ? data.items : items;
    render();
  } catch {
    showLogin("Please sign in again.");
  }
}

function setCurrentUser(user) {
  currentUser = user;
  els.userBadge.textContent = user?.displayName || user?.username || "Signed in";
}

function showLogin(message) {
  document.body.classList.add("locked");
  els.loginScreen.classList.remove("hidden");
  els.loginMessage.textContent = message || "";
  els.passwordInput.value = "";
  window.setTimeout(() => els.usernameInput.focus(), 0);
}

function hideLogin() {
  document.body.classList.remove("locked");
  els.loginScreen.classList.add("hidden");
}

function setSaveStatus(label, isWarning) {
  els.saveStatus.textContent = label;
  els.saveStatus.classList.toggle("error", isWarning);
}

function render() {
  const filteredItems = getFilteredItems();
  const categories = [...new Set(items.map((item) => item.category).filter(Boolean))].sort();

  els.totalItems.textContent = items.length;
  els.totalQty.textContent = items.reduce((sum, item) => sum + Number(item.qty || 0), 0);
  els.lowStock.textContent = items.filter((item) => Number(item.qty || 0) <= LOW_STOCK_LIMIT).length;

  const currentCategory = els.categoryFilter.value;
  els.categoryFilter.innerHTML = '<option value="">All categories</option>';
  categories.forEach((category) => {
    const option = document.createElement("option");
    option.value = category;
    option.textContent = category;
    els.categoryFilter.append(option);
  });
  els.categoryFilter.value = categories.includes(currentCategory) ? currentCategory : "";

  els.inventoryBody.innerHTML = "";
  filteredItems.forEach((item) => els.inventoryBody.append(createRow(item)));
  els.emptyState.classList.toggle("visible", filteredItems.length === 0);
}

function getFilteredItems() {
  const query = els.searchInput.value.trim().toLowerCase();
  const category = els.categoryFilter.value;

  return items.filter((item) => {
    const matchesCategory = !category || item.category === category;
    const haystack = [item.barcode, item.name, item.category, item.location].join(" ").toLowerCase();
    return matchesCategory && (!query || haystack.includes(query));
  });
}

function createRow(item) {
  const row = els.rowTemplate.content.firstElementChild.cloneNode(true);
  row.classList.toggle("low", Number(item.qty || 0) <= LOW_STOCK_LIMIT);
  row.querySelector(".item-name").textContent = item.name;
  row.querySelector(".item-note").textContent = Number(item.qty || 0) <= LOW_STOCK_LIMIT ? "Low stock" : "In stock";
  row.querySelector(".barcode").textContent = item.barcode;
  row.querySelector(".category").textContent = item.category || "Uncategorised";
  row.querySelector(".location").textContent = item.location || "No location";

  const qtyInput = row.querySelector(".qty-input");
  qtyInput.value = item.qty;
  qtyInput.addEventListener("change", () => updateQty(item.barcode, Number(qtyInput.value || 0)));
  row.querySelector(".qty-minus").addEventListener("click", () => updateQty(item.barcode, Math.max(0, Number(item.qty || 0) - 1)));
  row.querySelector(".qty-plus").addEventListener("click", () => updateQty(item.barcode, Number(item.qty || 0) + 1));
  row.querySelector(".delete-btn").addEventListener("click", () => deleteItem(item.barcode));

  return row;
}

async function saveItemFromForm(event) {
  event.preventDefault();
  const item = normalizeItem({
    barcode: els.barcodeInput.value.trim(),
    name: els.nameInput.value.trim(),
    category: els.categoryInput.value.trim(),
    location: els.locationInput.value.trim(),
    qty: Math.max(0, Number(els.qtyInput.value || 0)),
  });

  els.searchInput.value = item.barcode;
  await upsertItem(item);
  els.lastScan.textContent = `${item.name} saved. Quantity is ${item.qty}.`;
  els.itemForm.reset();
  els.barcodeInput.focus();
}

async function upsertItem(item) {
  if (!item.barcode || !item.name) {
    return;
  }

  const existingIndex = items.findIndex((entry) => entry.barcode === item.barcode);
  if (existingIndex >= 0) {
    items[existingIndex] = { ...items[existingIndex], ...item };
  } else {
    items.unshift(item);
  }
  render();

  const data = await saveToServer(`/items/${encodeURIComponent(item.barcode)}`, {
    method: "PUT",
    body: JSON.stringify(item),
  });
  if (data?.items) {
    items = data.items;
    render();
  }
}

async function updateQty(barcode, qty) {
  const item = items.find((entry) => entry.barcode === barcode);
  if (!item) {
    return;
  }

  await upsertItem({ ...item, qty: Math.max(0, qty) });
}

async function deleteItem(barcode) {
  items = items.filter((item) => item.barcode !== barcode);
  render();

  const data = await saveToServer(`/items/${encodeURIComponent(barcode)}`, { method: "DELETE" });
  if (data?.items) {
    items = data.items;
    render();
  }
}

async function startScanner() {
  if (!window.isSecureContext && location.hostname !== "localhost" && location.hostname !== "127.0.0.1") {
    setScannerState("HTTPS needed", "Open the app through HTTPS to use the phone camera.", true);
    return;
  }

  if (!("BarcodeDetector" in window)) {
    setScannerState("Manual only", "This browser does not support camera barcode detection. Use manual barcode entry.", true);
    els.manualBarcode.focus();
    return;
  }

  try {
    barcodeDetector = new BarcodeDetector({
      formats: ["ean_13", "ean_8", "code_128", "code_39", "upc_a", "upc_e", "qr_code"],
    });
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } },
      audio: false,
    });
    els.scannerVideo.srcObject = stream;
    await els.scannerVideo.play();
    els.startScanBtn.disabled = true;
    els.stopScanBtn.disabled = false;
    setScannerState("Scanning", "Point the barcode inside the frame.", false);
    scanTimer = window.setInterval(scanFrame, 350);
  } catch {
    setScannerState("Camera error", "Camera could not start. Check browser permissions or enter the barcode manually.", true);
  }
}

function stopScanner() {
  if (scanTimer) {
    window.clearInterval(scanTimer);
    scanTimer = null;
  }

  if (stream) {
    stream.getTracks().forEach((track) => track.stop());
    stream = null;
  }

  els.scannerVideo.srcObject = null;
  els.startScanBtn.disabled = false;
  els.stopScanBtn.disabled = true;
  setScannerState("Ready", "Camera is off", false);
}

async function scanFrame() {
  if (!barcodeDetector || !els.scannerVideo.videoWidth) {
    return;
  }

  try {
    const detections = await barcodeDetector.detect(els.scannerVideo);
    if (detections.length) {
      const code = detections[0].rawValue.trim();
      const now = Date.now();
      if (code && (code !== lastDetectedCode || now - lastDetectedAt > 1800)) {
        lastDetectedCode = code;
        lastDetectedAt = now;
        await handleBarcode(code);
      }
    }
  } catch {
    setScannerState("Scan paused", "The scanner hit a browser issue. Try manual entry or restart scan.", true);
  }
}

async function handleBarcode(barcode) {
  if (!barcode) {
    return;
  }

  const item = items.find((entry) => entry.barcode === barcode);
  if (item) {
    if (serverBacked) {
      const data = await saveToServer(`/items/${encodeURIComponent(barcode)}/count`, { method: "POST" });
      if (data?.items) {
        items = data.items;
      }
      const countedItem = data?.item || items.find((entry) => entry.barcode === barcode);
      els.lastScan.textContent = `${countedItem.name} counted. Quantity is now ${countedItem.qty}.`;
    } else {
      await updateQty(barcode, Number(item.qty || 0) + 1);
      els.lastScan.textContent = `${item.name} counted. Quantity is now ${Number(item.qty || 0) + 1}.`;
    }
    els.searchInput.value = barcode;
    render();
  } else {
    els.barcodeInput.value = barcode;
    els.searchInput.value = barcode;
    els.nameInput.focus();
    els.lastScan.textContent = `New barcode ${barcode}. Add the furniture details to save it.`;
  }
}

function setScannerState(label, message, isError) {
  els.scannerStatus.textContent = label;
  els.scannerStatus.classList.toggle("error", isError);
  els.scannerMessage.textContent = message;
}

function exportCsv() {
  const header = ["Barcode", "Name", "Category", "Location", "Quantity"];
  const rows = items.map((item) => [item.barcode, item.name, item.category, item.location, item.qty]);
  const csv = [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `furniture-stock-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}

function csvCell(value) {
  const text = String(value ?? "");
  return `"${text.replaceAll('"', '""')}"`;
}

function importCsv(event) {
  const file = event.target.files[0];
  if (!file) {
    return;
  }

  const reader = new FileReader();
  reader.onload = async () => {
    const imported = parseCsv(String(reader.result || ""));
    if (imported.length) {
      items = mergeItems(items, imported);
      render();
      const data = await saveToServer("/items/import", {
        method: "POST",
        body: JSON.stringify({ items: imported }),
      });
      if (data?.items) {
        items = data.items;
        render();
      }
      els.lastScan.textContent = `${imported.length} item${imported.length === 1 ? "" : "s"} imported.`;
    }
    event.target.value = "";
  };
  reader.readAsText(file);
}

function parseCsv(csv) {
  const rows = csv
    .split(/\r?\n/)
    .map((line) => splitCsvLine(line))
    .filter((row) => row.some(Boolean));
  const [, ...body] = rows;

  return body
    .map((row) =>
      normalizeItem({
        barcode: row[0]?.trim() || "",
        name: row[1]?.trim() || "",
        category: row[2]?.trim() || "",
        location: row[3]?.trim() || "",
        qty: Math.max(0, Number(row[4] || 0)),
      }),
    )
    .filter((item) => item.barcode && item.name);
}

function splitCsvLine(line) {
  const cells = [];
  let cell = "";
  let inQuotes = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const next = line[index + 1];

    if (char === '"' && inQuotes && next === '"') {
      cell += '"';
      index += 1;
    } else if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === "," && !inQuotes) {
      cells.push(cell);
      cell = "";
    } else {
      cell += char;
    }
  }

  cells.push(cell);
  return cells;
}

function mergeItems(existingItems, incomingItems) {
  const merged = new Map(existingItems.map((item) => [item.barcode, item]));
  incomingItems.forEach((item) => merged.set(item.barcode, item));
  return [...merged.values()];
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
