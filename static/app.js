/* PlaceWise v7 Blueprint Edition — Interactive SPA Engine */
const STATE = {
  token: sessionStorage.getItem("pw_token") || null,
  user: null,
  meta: null,
  tab: null,
  subtab: {},
  data: null,
  charts: {},
  chartConfigs: {},
  zoomChart: null,
  quizTimer: null,
  quizSeconds: 300,
  selectedJobId: null,
  selectedStudentJobId: null,
  activeChatAppId: null,
  copilotHistory: [],
  netLog: [],
  cmdIdx: 0,
  tableCompact: false,
  heroDockerAdded: false,
};

// Real-time Multi-Tab Sync (keeps Student, Company, Admin & Landing in sync inside 1 browser window!)
const PW_SYNC = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("placewise_v7_live_sync") : null;
if (PW_SYNC) {
  PW_SYNC.onmessage = async () => {
    try {
      if (!STATE.user) {
        STATE.meta = await api("/api/meta", { _silentLog: true });
        updateLandingCounters();
        return;
      }
      await refreshRoleData();
      await refreshNotificationsCount();
      if (!document.getElementById("chat-drawer").classList.contains("hidden") && STATE.activeChatAppId) {
        await loadChatMessages();
      }
      const tag = (document.activeElement?.tagName || "").toUpperCase();
      if (!["INPUT", "TEXTAREA", "SELECT"].includes(tag) && !STATE.quizTimer) {
        renderActiveTab();
      }
    } catch (_) {}
  };
}

const QUIZ_BANK = [
  { q: "A train covers 180 km in 3 hours. What is its speed in m/s?", opts: ["16.67 m/s", "20 m/s", "60 m/s", "15 m/s"], ans: 0 },
  { q: "Worst-case time complexity of Binary Search on a sorted array of size n?", opts: ["O(n)", "O(log n)", "O(n log n)", "O(1)"], ans: 1 },
  { q: "Which SQL clause filters grouped aggregate results?", opts: ["WHERE", "ORDER BY", "HAVING", "DISTINCT"], ans: 2 },
  { q: "Which ML metric balances Precision & Recall on imbalanced placement data?", opts: ["Macro-F1 Score", "MSE", "Training Loss", "R-Squared"], ans: 0 },
  { q: "Item bought for ₹800 and sold for ₹960. What is the profit %?", opts: ["15%", "20%", "25%", "16%"], ans: 1 },
  { q: "Which data structure operates on LIFO (Last In, First Out)?", opts: ["Queue", "Linked List", "Stack", "Hash Map"], ans: 2 },
  { q: "What does HTTP status code 401 indicate in a REST API?", opts: ["Not Found", "Unauthorized", "Server Error", "Created"], ans: 1 },
  { q: "K-Means clustering is an example of which machine learning paradigm?", opts: ["Supervised", "Unsupervised", "Reinforcement", "Semi-supervised"], ans: 1 },
];

const MOCK_QUESTIONS = {
  "Python Backend Developer": [
    "Explain how you design a clean REST API in FastAPI and validate incoming requests.",
    "How do you optimize slow SQL queries on a table with millions of rows?",
    "Describe a challenging backend bug you solved using the STAR method.",
  ],
  "Junior ML Engineer": [
    "Why is Macro-F1 more informative than accuracy on imbalanced placement datasets?",
    "How do you prevent data leakage when scaling features during cross-validation?",
    "Walk through an ML project you built and how you explained predictions to non-technical users.",
  ],
  "Data Analyst Trainee": [
    "How do you handle missing values and outliers before building a KPI dashboard?",
    "Explain the difference between INNER JOIN, LEFT JOIN, and window functions in SQL.",
    "Share an example where your data analysis changed a real decision.",
  ],
  "Cloud & DevOps Engineer": [
    "What is the difference between a Docker image, container, and virtual machine?",
    "How do you secure credentials and API keys in a cloud deployment?",
    "Describe a time you automated a repetitive workflow using Python or Linux scripts.",
  ],
};

// ---------- Core Utilities ----------
function esc(str) {
  return String(str ?? "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

function toast(msg, type = "info", undoFn = null) {
  const root = document.getElementById("toast-root");
  const styles = {
    ok: "border-emerald-500/50 bg-[#071C19]/95 text-emerald-200",
    err: "border-rose-500/50 bg-[#230912]/95 text-rose-200",
    info: "border-sky-500/40 bg-[#081124]/95 text-slate-100",
  };
  const el = document.createElement("div");
  el.className = `px-4 py-3 rounded-xl border text-xs font-semibold shadow-2xl backdrop-blur-md flex items-center gap-3 transition ${styles[type] || styles.info}`;
  const span = document.createElement("span");
  span.textContent = msg;
  el.appendChild(span);
  if (typeof undoFn === "function") {
    const btn = document.createElement("button");
    btn.textContent = "Undo";
    btn.className = "px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white font-bold text-[11px] cursor-pointer";
    btn.onclick = () => { el.remove(); undoFn(); };
    el.appendChild(btn);
  }
  root.appendChild(el);
  setTimeout(() => { el.style.opacity = "0"; setTimeout(() => el.remove(), 220); }, undoFn ? 5200 : 3400);
}

async function api(path, opts = {}) {
  const t0 = performance.now();
  const headers = opts.headers ? { ...opts.headers } : {};
  if (STATE.token) headers["Authorization"] = `Bearer ${STATE.token}`;
  if (!(opts.body instanceof FormData) && opts.body && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  const method = (opts.method || "GET").toUpperCase();
  const res = await fetch(path, { ...opts, headers });
  const ms = Math.round(performance.now() - t0);
  if (!opts._silentLog) {
    STATE.netLog.unshift({ method, path, status: res.status, ms, time: new Date().toLocaleTimeString() });
    if (STATE.netLog.length > 35) STATE.netLog.pop();
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || "Request failed");

  const skipBroadcast = ["/api/auth/login", "/api/student/simulate", "/api/company/preview-talent-pool", "/api/student/copilot", "/api/notifications/read-all", "/api/verify", "/api/company/parse-jd", "/api/admin/bootcamp-sim"];
  if (PW_SYNC && method !== "GET" && !skipBroadcast.some(p => path.startsWith(p))) {
    PW_SYNC.postMessage({ path, ts: Date.now() });
  }
  return data;
}

function destroyCharts() {
  Object.values(STATE.charts).forEach(c => { try { c.destroy(); } catch (_) {} });
  STATE.charts = {};
  STATE.chartConfigs = {};
}

function makeChart(key, canvasId, config, zoomMeta = null) {
  const el = document.getElementById(canvasId);
  if (!el) return;
  if (zoomMeta) STATE.chartConfigs[key] = { config, ...zoomMeta };
  STATE.charts[key] = new Chart(el, config);
}

function openChartZoom(key) {
  const entry = STATE.chartConfigs[key];
  if (!entry) return;
  document.getElementById("zoom-title").textContent = entry.title;
  document.getElementById("zoom-caption").textContent = entry.caption;
  document.getElementById("zoom-modal").classList.remove("hidden");
  if (STATE.zoomChart) { try { STATE.zoomChart.destroy(); } catch (_) {} }
  const cloned = { ...entry.config, options: { ...(entry.config.options || {}), responsive: true, maintainAspectRatio: false } };
  STATE.zoomChart = new Chart(document.getElementById("zoom-canvas"), cloned);
  lucide.createIcons();
}

function closeChartZoom() {
  if (STATE.zoomChart) { try { STATE.zoomChart.destroy(); } catch (_) {} STATE.zoomChart = null; }
  document.getElementById("zoom-modal").classList.add("hidden");
}

function chartColors() {
  const light = document.body.classList.contains("light-mode");
  return {
    text: light ? "#0A1628" : "#E2E8F0",
    muted: light ? "#475569" : "#8496B0",
    grid: light ? "rgba(15,23,42,0.08)" : "rgba(56,189,248,0.10)",
    base: light ? "#CBD5E1" : "rgba(148,163,184,0.28)",
    azure: light ? "#1D4ED8" : "#2563EB",
    cyan: light ? "#0284C7" : "#38BDF8",
    mint: light ? "#059669" : "#2EE59D",
    amber: light ? "#D97706" : "#F59E0B",
    coral: light ? "#E11D48" : "#F43F5E",
  };
}

// Smooth circular View-Transition Dark / Light Toggle
function toggleTheme(evt) {
  const apply = () => {
    document.body.classList.toggle("light-mode");
    const isLight = document.body.classList.contains("light-mode");
    localStorage.setItem("pw_theme", isLight ? "light" : "dark");
    const lbl = document.getElementById("theme-label-landing");
    if (lbl) lbl.textContent = isLight ? "Dark" : "Light";
    if (STATE.user && STATE.tab) renderActiveTab();
  };
  if (document.startViewTransition && evt && evt.clientX) {
    const x = evt.clientX, y = evt.clientY;
    const endR = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const tr = document.startViewTransition(apply);
    tr.ready.then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${endR}px at ${x}px ${y}px)`] },
        { duration: 420, easing: "ease-out", pseudoElement: "::view-transition-new(root)" }
      );
    }).catch(() => {});
  } else {
    apply();
  }
}

function toggleSidebar() {
  document.getElementById("app-sidebar").classList.toggle("collapsed");
  lucide.createIcons();
}

function toggleProjectorMode() {
  document.body.classList.toggle("projector-mode");
  toast(document.body.classList.contains("projector-mode") ? "Projector Full-Width Mode ON" : "Projector Mode OFF");
}

// Cursor-tracking spotlight glow on all .spotlight cards
document.addEventListener("mousemove", e => {
  document.querySelectorAll(".spotlight").forEach(card => {
    const r = card.getBoundingClientRect();
    card.style.setProperty("--mx", `${e.clientX - r.left}px`);
    card.style.setProperty("--my", `${e.clientY - r.top}px`);
  });
});

function launchConfetti() {
  const cvs = document.getElementById("confetti-canvas");
  if (!cvs) return;
  cvs.classList.remove("hidden");
  cvs.width = window.innerWidth; cvs.height = window.innerHeight;
  const ctx = cvs.getContext("2d");
  const colors = ["#2563EB", "#38BDF8", "#2EE59D", "#F59E0B"];
  const pieces = Array.from({ length: 80 }, () => ({
    x: Math.random() * cvs.width, y: -20 - Math.random() * 120,
    w: 7 + Math.random() * 5, h: 4 + Math.random() * 3,
    vx: (Math.random() - 0.5) * 3.2, vy: 3.2 + Math.random() * 4.2,
    c: colors[Math.floor(Math.random() * colors.length)], a: Math.random() * 360,
  }));
  let frame = 0;
  function step() {
    ctx.clearRect(0, 0, cvs.width, cvs.height);
    pieces.forEach(p => {
      p.x += p.vx; p.y += p.vy; p.a += 6;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a * Math.PI / 180);
      ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
    });
    if (++frame < 105) requestAnimationFrame(step); else cvs.classList.add("hidden");
  }
  step();
}

function sparklineSVG(pts, color = "#2EE59D") {
  const mx = Math.max(...pts), mn = Math.min(...pts), rng = Math.max(1, mx - mn);
  const coords = pts.map((v, i) => `${(i / (pts.length - 1) * 74).toFixed(1)},${(22 - ((v - mn) / rng) * 18).toFixed(1)}`).join(" ");
  return `<svg width="76" height="24" viewBox="0 0 76 24" class="shrink-0 opacity-85"><polyline fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" points="${coords}"/></svg>`;
}

function gaugeSVG(pct, title = "Placement Readiness") {
  const val = Math.max(0, Math.min(100, Number(pct) || 0));
  let color = "var(--coral)", tier = "ACTION REQUIRED";
  if (val >= 75) { color = "var(--mint)"; tier = "PLACEMENT READY"; }
  else if (val >= 55) { color = "var(--cyan)"; tier = "HIGH VELOCITY"; }
  else if (val >= 40) { color = "var(--amber)"; tier = "BORDERLINE"; }
  const arc = 267.04;
  const dash = (arc * val / 100).toFixed(1);
  return `
    <div class="text-center">
      <div class="text-[10px] uppercase tracking-[0.16em] font-bold mb-1" style="color:var(--muted)">${esc(title)}</div>
      <svg viewBox="0 0 220 132" class="w-full max-w-[235px] mx-auto">
        <path d="M 25 112 A 85 85 0 0 1 195 112" fill="none" stroke="rgba(148,163,184,0.18)" stroke-width="14" stroke-linecap="round"/>
        <path d="M 25 112 A 85 85 0 0 1 195 112" fill="none" stroke="${color}" stroke-width="14"
              stroke-linecap="round" stroke-dasharray="${dash} ${arc}"/>
        <text x="110" y="94" text-anchor="middle" fill="currentColor" font-size="30" font-weight="800" class="mono">${val.toFixed(1)}%</text>
        <text x="110" y="117" text-anchor="middle" fill="${color}" font-size="10.5" font-weight="800" letter-spacing="1.2">${tier}</text>
      </svg>
    </div>`;
}

function qrSVG(code) {
  let seed = 0;
  for (let i = 0; i < code.length; i++) seed = (seed * 31 + code.charCodeAt(i)) % 99991;
  let cells = "";
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const corner = (r < 3 && c < 3) || (r < 3 && c > 5) || (r > 5 && c < 3);
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      if (corner || (seed % 10 > 4)) cells += `<rect x="${c * 8 + 4}" y="${r * 8 + 4}" width="6.5" height="6.5" rx="1.2" fill="#0A1628"/>`;
    }
  }
  return `<svg viewBox="0 0 80 80" width="84" height="84" style="background:#FFF;border-radius:10px;padding:3px;border:1px solid #CBD5E1;">${cells}</svg>`;
}

// Custom Inline Diverging XAI Bars (Razor-sharp HTML/SVG anchored on 0.0 centre line)
function renderDivergingXAI(xaiList) {
  const maxAbs = Math.max(0.4, ...xaiList.map(x => Math.abs(x.impact)));
  return `<div class="space-y-2.5">${xaiList.map(x => {
    const pos = x.impact >= 0;
    const pct = Math.min(50, (Math.abs(x.impact) / maxAbs) * 48);
    const barStyle = pos
      ? `left:50%;width:${pct}%;background:var(--mint);border-radius:0 4px 4px 0;`
      : `left:${50 - pct}%;width:${pct}%;background:var(--coral);border-radius:4px 0 0 4px;`;
    return `
      <div class="space-y-1">
        <div class="flex justify-between text-[11px] font-semibold">
          <span>${esc(x.label)} <span class="mono" style="color:var(--muted)">(${x.value})</span></span>
          <span class="mono font-bold" style="color:${pos ? "var(--mint)" : "var(--coral)"}">${pos ? "+" : ""}${x.impact.toFixed(2)}</span>
        </div>
        <div class="relative h-2.5 rounded bg-slate-800/40 overflow-hidden">
          <div class="absolute top-0 bottom-0 left-1/2 w-[1px] bg-slate-500/60"></div>
          <div class="absolute top-0 bottom-0 transition-all duration-300" style="${barStyle}"></div>
        </div>
      </div>`;
  }).join("")}</div>`;
}

// ---------- Landing Interactive Bento Preview ----------
function updateLandingCounters() {
  if (!STATE.meta) return;
  const s = STATE.meta.live_stats;
  document.getElementById("stat-students").textContent = s.students;
  document.getElementById("stat-companies").textContent = s.companies;
  document.getElementById("stat-jobs").textContent = `${s.open_roles} / ${s.total_openings}`;
  document.getElementById("stat-models").textContent = `${STATE.meta.models_count} Models`;
  const ms = document.getElementById("hero-models-strip");
  if (ms && STATE.meta.model_summary) {
    ms.innerHTML = STATE.meta.model_summary.slice(0, 4).map((m, idx) => `
      <div class="space-y-1">
        <div class="flex justify-between text-[11px] font-semibold">
          <span>${esc(m.model)} ${idx === 0 ? `<span class="chip chip-ok text-[9px] py-0">CHAMPION</span>` : ""}</span>
          <span class="mono" style="color:${idx === 0 ? "var(--mint)" : "var(--cyan)"}">AUC ${m.auc} · F1 ${m.f1}</span>
        </div>
        <div class="w-full h-1.5 rounded-full bg-slate-800/50 overflow-hidden">
          <div class="h-full rounded-full" style="width:${Math.round(m.auc * 100)}%;background:${idx === 0 ? "var(--mint)" : "var(--azure)"}"></div>
        </div>
      </div>`).join("");
  }
}

function updateHeroPreview() {
  const cgEl = document.getElementById("hp-cgpa");
  if (!cgEl) return;
  const cg = parseFloat(cgEl.value);
  const it = parseInt(document.getElementById("hp-int").value);
  const ap = parseInt(document.getElementById("hp-apt").value);
  document.getElementById("hp-cgpa-v").textContent = cg.toFixed(1);
  document.getElementById("hp-int-v").textContent = it;
  document.getElementById("hp-apt-v").textContent = ap;
  const logit = -11.6 + 0.88 * cg + 0.62 * it + 0.036 * ap + 2.4;
  const prob = (1 / (1 + Math.exp(-logit))) * 100;
  document.getElementById("hero-gauge-box").innerHTML = gaugeSVG(prob, "Ensemble Readiness");
  const matches = cg >= 8.2 && it >= 2 ? 82 : cg >= 7.5 && it >= 1 ? 64 : cg >= 7.0 ? 42 : cg >= 6.5 ? 24 : 9;
  document.getElementById("hp-matches").textContent = `${matches} of 100 Open Roles`;
  const cEl = document.getElementById("hp-consensus");
  if (prob >= 70 || prob <= 35) { cEl.textContent = "6/6 Models Agree"; cEl.className = "chip chip-ok mono"; }
  else { cEl.textContent = "4/6 Models Agree · Borderline"; cEl.className = "chip chip-warn mono"; }
}

function toggleHeroDocker() {
  STATE.heroDockerAdded = !STATE.heroDockerAdded;
  const btn = document.getElementById("hp-docker-btn");
  const badge = document.getElementById("hp-unlock-badge");
  const sc = document.getElementById("hp-unlock-score");
  if (STATE.heroDockerAdded) {
    btn.textContent = "✓ Docker Added";
    btn.className = "chip chip-ok cursor-pointer";
    badge.textContent = "SAFE · ELIGIBLE";
    badge.className = "chip chip-ok";
    sc.textContent = "Score 88.4 (+20.0)";
    sc.style.color = "var(--mint)";
  } else {
    btn.textContent = "+ Add Docker";
    btn.className = "chip chip-miss cursor-pointer";
    badge.textContent = "DREAM · LOCKED";
    badge.className = "chip chip-warn";
    sc.textContent = "Score 68.4";
    sc.style.color = "var(--cyan)";
  }
}

// ---------- Keyboard-Navigable Ctrl+K Command Palette ----------
function openCmdPalette() {
  document.getElementById("cmd-modal").classList.remove("hidden");
  STATE.cmdIdx = 0;
  const inp = document.getElementById("cmd-input");
  inp.value = ""; inp.focus();
  renderCmdList();
}
function closeCmdPalette() { document.getElementById("cmd-modal").classList.add("hidden"); }

function getCmdItems() {
  const q = (document.getElementById("cmd-input").value || "").toLowerCase();
  const cmds = [];
  if (STATE.user) {
    (NAV_CONFIG[STATE.user.role] || []).forEach(n => {
      cmds.push({ label: `Workspace: ${n.label}`, act: () => { setTab(n.id); closeCmdPalette(); } });
    });
  }
  cmds.push(
    { label: "Toggle Dark / Light Theme", act: () => { toggleTheme(); closeCmdPalette(); } },
    { label: "Toggle Projector Full-Width Mode", act: () => { toggleProjectorMode(); closeCmdPalette(); } },
    { label: "Open System Internals & SQLite Telemetry", act: () => { closeCmdPalette(); openTelemetryDrawer(); } },
    { label: "Verify Signed Campus Offer ID (HMAC)", act: () => { closeCmdPalette(); openVerifyModal(); } },
    { label: "Open Swagger REST API (/docs)", act: () => { closeCmdPalette(); window.open("/docs", "_blank"); } },
  );
  return cmds.filter(c => c.label.toLowerCase().includes(q));
}

function renderCmdList() {
  const filtered = getCmdItems();
  STATE.cmdIdx = Math.max(0, Math.min(STATE.cmdIdx, Math.max(0, filtered.length - 1)));
  window._cmdActs = filtered.map(c => c.act);
  document.getElementById("cmd-list").innerHTML = filtered.map((c, idx) =>
    `<button onclick="window._cmdActs[${idx}]()" class="w-full text-left px-3 py-2.5 rounded-lg text-xs font-semibold transition ${idx === STATE.cmdIdx ? "bg-blue-600 text-white" : "hover:bg-slate-800/50"}">${esc(c.label)}</button>`
  ).join("") || `<div class="p-3 text-xs" style="color:var(--muted)">No matching commands.</div>`;
}

function handleCmdKey(e) {
  const items = getCmdItems();
  if (!items.length) return;
  if (e.key === "ArrowDown") { e.preventDefault(); STATE.cmdIdx = (STATE.cmdIdx + 1) % items.length; renderCmdList(); }
  else if (e.key === "ArrowUp") { e.preventDefault(); STATE.cmdIdx = (STATE.cmdIdx - 1 + items.length) % items.length; renderCmdList(); }
  else if (e.key === "Enter") { e.preventDefault(); items[STATE.cmdIdx].act(); }
}

window.addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openCmdPalette(); }
  else if (e.key === "Escape") { closeCmdPalette(); closeChartZoom(); }
});

// ---------- System Internals & Live SQLite Telemetry Drawer ----------
async function openTelemetryDrawer() {
  document.getElementById("telemetry-drawer").classList.remove("hidden");
  const body = document.getElementById("telemetry-body");
  body.innerHTML = `<div style="color:var(--muted)">Querying FastAPI + SQLite telemetry...</div>`;
  try {
    const t = await api("/api/system/telemetry", { _silentLog: true });
    body.innerHTML = `
      <div class="p-3.5 rounded-xl bg-[var(--surface-elev)] border border-[var(--border)] space-y-2">
        <div class="text-[10px] uppercase tracking-wider font-bold" style="color:var(--mint)">Live Pipeline Architecture</div>
        <div class="flex flex-wrap items-center gap-1.5 mono text-[11px]">
          <span class="chip chip-info">SPA Client</span> → <span class="chip chip-info">FastAPI REST</span> → <span class="chip chip-ok">${esc(t.champion_model)}</span> → <span class="chip chip-ok">SQLite (12 Tables)</span>
        </div>
        <div class="text-[11px]" style="color:var(--muted)">Trained on <strong class="mono">${t.training_rows}</strong> rows · <strong>${t.models_loaded}</strong> fitted scikit-learn models resident in RAM.</div>
      </div>

      <div class="space-y-2">
        <div class="font-bold text-xs uppercase tracking-wider" style="color:var(--muted)">SQLite 12-Table Live Row Counts</div>
        <div class="grid grid-cols-2 gap-2 mono text-[11px]">
          ${Object.entries(t.tables).map(([tbl, cnt]) => `
            <div class="p-2.5 rounded-lg bg-[var(--surface-elev)] border border-[var(--border)] flex justify-between">
              <span style="color:var(--muted)">${esc(tbl)}</span>
              <strong style="color:var(--cyan)">${cnt}</strong>
            </div>`).join("")}
        </div>
      </div>

      <div class="space-y-2">
        <div class="font-bold text-xs uppercase tracking-wider" style="color:var(--muted)">Live FastAPI Request Stream (${STATE.netLog.length})</div>
        <div class="space-y-1.5 max-h-64 overflow-y-auto mono text-[11px]">
          ${STATE.netLog.map(n => `
            <div class="p-2 rounded-lg bg-[var(--surface-elev)] border border-[var(--border)] flex items-center justify-between gap-2">
              <div class="truncate"><span class="font-bold" style="color:${n.method === "GET" ? "var(--cyan)" : "var(--mint)"}">${n.method}</span> ${esc(n.path)}</div>
              <div class="shrink-0 flex items-center gap-1.5">
                <span style="color:${n.status < 400 ? "var(--mint)" : "var(--coral)"}">${n.status}</span>
                <span style="color:var(--muted)">${n.ms}ms</span>
              </div>
            </div>`).join("") || `<div style="color:var(--muted)">Interact with the app to stream API calls.</div>`}
        </div>
      </div>`;
    lucide.createIcons();
  } catch (e) { body.innerHTML = `<div class="text-rose-400">${esc(e.message)}</div>`; }
}

// ---------- HMAC-SHA256 Offer Verification + Tamper Simulation ----------
function openVerifyModal(prefill = "") {
  document.getElementById("verify-modal").classList.remove("hidden");
  document.getElementById("verify-code-in").value = prefill;
  document.getElementById("verify-out").innerHTML = "";
  lucide.createIcons();
  if (prefill) runVerifyOffer();
}

async function runVerifyOffer() {
  const code = document.getElementById("verify-code-in").value.trim();
  if (!code) return;
  try {
    const res = await api(`/api/verify/${encodeURIComponent(code)}`);
    if (!res.valid) {
      document.getElementById("verify-out").innerHTML = `<div class="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-300 font-semibold">${esc(res.message)}</div>`;
      return;
    }
    const o = res.offer;
    window._verifiedOffer = o;
    document.getElementById("verify-out").innerHTML = `
      <div class="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/35 text-xs space-y-2">
        <div class="flex items-center justify-between">
          <span class="font-extrabold text-sm" style="color:var(--mint)">Authentic Offer Verified</span>
          <span class="chip chip-ok mono">HMAC-SHA256 VALID</span>
        </div>
        <div><strong>Student:</strong> ${esc(o.student_name)} (${esc(o.student_email)})</div>
        <div><strong>Company:</strong> ${esc(o.company_name)} — ${esc(o.role)} (${esc(o.location)})</div>
        <div class="p-2 rounded-lg bg-[var(--surface-elev)] mono text-[10px] break-all" style="color:var(--cyan)">
          SHA-256 Digest: ${esc((o.signature || "").slice(0, 44))}...
        </div>
        <div class="pt-2 border-t border-emerald-500/20 flex items-center justify-between gap-2">
          <span style="color:var(--muted)">Viva Security Proof:</span>
          <button onclick="simulateOfferTamper()" class="btn-ghost text-[11px] py-1.5 px-3" style="color:var(--coral)">
            <i data-lucide="shield-alert" class="w-3.5 h-3.5"></i> Simulate 1-Char Tampering
          </button>
        </div>
        <div id="tamper-result"></div>
      </div>`;
    lucide.createIcons();
  } catch (e) { toast(e.message, "err"); }
}

async function simulateOfferTamper() {
  const o = window._verifiedOffer; if (!o) return;
  const tampered = o.student_name + "X";
  const res = await api("/api/verify/tamper-check", {
    method: "POST",
    body: JSON.stringify({ code: o.verify_code, tampered_name: tampered }),
  });
  document.getElementById("tamper-result").innerHTML = `
    <div class="mt-2 p-3 rounded-lg bg-rose-500/15 border border-rose-500/40 text-[11px] space-y-1">
      <div class="font-extrabold text-rose-400">SIGNATURE MISMATCH — TAMPERING DETECTED</div>
      <div>Altered Student Name: <span class="mono">${esc(res.original_name)}</span> → <span class="mono text-rose-300">${esc(res.tested_name)}</span></div>
      <div class="mono text-[10px]">Stored Hash:     ${esc(res.stored_hmac)}</div>
      <div class="mono text-[10px] text-rose-300">Recomputed Hash: ${esc(res.recomputed_hmac)}</div>
    </div>`;
}

function openOfferModal(verifyCode) {
  api(`/api/verify/${encodeURIComponent(verifyCode)}`).then(res => {
    if (!res.valid) return toast("Offer not found.", "err");
    const o = res.offer;
    document.getElementById("offer-card-body").innerHTML = `
      <button onclick="document.getElementById('offer-modal').classList.add('hidden')" class="absolute top-4 right-4 text-slate-400 hover:text-[var(--text)] no-print"><i data-lucide="x" class="w-5 h-5"></i></button>
      <div class="flex items-center justify-between border-b border-[var(--border)] pb-4">
        <div>
          <div class="text-[10px] font-bold uppercase tracking-[0.18em]" style="color:var(--mint)">PlaceWise · Signed Campus Offer</div>
          <h3 class="text-2xl font-extrabold mt-0.5">${esc(o.company_name)}</h3>
        </div>
        ${qrSVG(o.verify_code)}
      </div>
      <div class="text-sm space-y-2.5 leading-relaxed">
        <p>Dear <strong>${esc(o.student_name)}</strong>,</p>
        <p>Based on your verified academic profile, technical skills, and campus interview evaluation, <strong>${esc(o.company_name)}</strong> extends an official campus offer for <strong style="color:var(--cyan)">${esc(o.role)}</strong> (${esc(o.location)}).</p>
        <div class="p-3.5 rounded-xl bg-[var(--surface-elev)] border border-[var(--border)] text-[11px] mono space-y-1">
          <div class="flex justify-between"><span>Verification ID: <strong style="color:var(--mint)">${esc(o.verify_code)}</strong></span><span>Issued: ${esc(o.issued_at)}</span></div>
          <div class="truncate" style="color:var(--muted)">HMAC-SHA256: ${esc((o.signature || "").slice(0, 48))}...</div>
        </div>
      </div>
      <div class="flex gap-2 pt-2 no-print">
        <button onclick="window.print()" class="btn-primary text-xs flex-1"><i data-lucide="printer" class="w-3.5 h-3.5"></i> Print / Save A4 PDF</button>
        <button onclick="document.getElementById('offer-modal').classList.add('hidden'); openVerifyModal('${esc(o.verify_code)}')" class="btn-ghost text-xs"><i data-lucide="shield-check" class="w-3.5 h-3.5"></i> Verify & Tamper Test</button>
      </div>`;
    document.getElementById("offer-modal").classList.remove("hidden");
    lucide.createIcons();
  });
}

// ---------- Direct Application Chat Drawer ----------
async function openChatDrawer(appId, title) {
  STATE.activeChatAppId = appId;
  document.getElementById("chat-sub").textContent = title;
  document.getElementById("chat-drawer").classList.remove("hidden");
  lucide.createIcons();
  await loadChatMessages();
}
function closeChatDrawer() { document.getElementById("chat-drawer").classList.add("hidden"); }

async function loadChatMessages() {
  const res = await api(`/api/messages/${STATE.activeChatAppId}`);
  const box = document.getElementById("chat-messages");
  if (!res.messages.length) {
    box.innerHTML = `<div class="text-xs text-center py-8" style="color:var(--muted)">No messages yet. Start the thread below.</div>`;
    return;
  }
  box.innerHTML = res.messages.map(m => {
    const mine = m.sender_user_id === STATE.user.id;
    return `
      <div class="flex ${mine ? "justify-end" : "justify-start"}">
        <div class="max-w-[82%] p-3 rounded-xl text-xs ${mine ? "bg-blue-600 text-white" : "bg-[var(--surface-elev)] border border-[var(--border)]"}">
          <div class="text-[10px] opacity-75 font-bold mb-0.5">${esc(m.sender_name)} · ${esc(m.created_at)}</div>
          <div>${esc(m.body)}</div>
        </div>
      </div>`;
  }).join("");
  box.scrollTop = box.scrollHeight;
}

async function sendDirectMessage(e) {
  e.preventDefault();
  const inp = document.getElementById("chat-msg-in");
  if (!inp.value.trim()) return;
  await api(`/api/messages/${STATE.activeChatAppId}`, { method: "POST", body: JSON.stringify({ body: inp.value }) });
  inp.value = "";
  await loadChatMessages();
}

// ---------- Floating Global AI Copilot Dock ----------
function toggleCopilotDock() {
  document.getElementById("copilot-dock").classList.toggle("hidden");
  renderCopilotDock();
  lucide.createIcons();
}

function renderCopilotDock() {
  const box = document.getElementById("copilot-dock-msgs");
  if (!box) return;
  if (!STATE.copilotHistory.length) {
    box.innerHTML = `<div class="p-3 rounded-xl bg-[var(--surface-elev)] border border-[var(--border)]" style="color:var(--muted)">Ask me why your ML score is what it is, which campus roles to target, or how to unlock Dream companies fastest.</div>`;
    return;
  }
  box.innerHTML = STATE.copilotHistory.map(m => `
    <div class="flex ${m.role === "user" ? "justify-end" : "justify-start"}">
      <div class="max-w-[85%] p-2.5 rounded-xl whitespace-pre-line ${m.role === "user" ? "bg-blue-600 text-white" : "bg-[var(--surface-elev)] border border-[var(--border)]"}">${esc(m.text)}</div>
    </div>`).join("");
  box.scrollTop = box.scrollHeight;
}

async function askCopilotDock(q) {
  if (!q || !q.trim()) return;
  const inp = document.getElementById("dock-chat-in");
  if (inp) inp.value = "";
  STATE.copilotHistory.push({ role: "user", text: q.trim() });
  renderCopilotDock();
  const res = await api("/api/student/copilot", { method: "POST", body: JSON.stringify({ question: q.trim() }) });
  STATE.copilotHistory.push({ role: "bot", text: res.reply });
  renderCopilotDock();
}

// ---------- Boot & Auth ----------
async function boot() {
  if (localStorage.getItem("pw_theme") === "light") {
    document.body.classList.add("light-mode");
    const lbl = document.getElementById("theme-label-landing");
    if (lbl) lbl.textContent = "Dark";
  }
  updateHeroPreview();
  try {
    STATE.meta = await api("/api/meta");
    updateLandingCounters();
  } catch (e) { console.error(e); }

  if (STATE.token) {
    try {
      const me = await api("/api/auth/me");
      enterApp(me.user, me.unread);
    } catch (_) { logout(true); }
  }
  lucide.createIcons();
}

function openAuthModal(tab = "login") {
  document.getElementById("auth-modal").classList.remove("hidden");
  switchAuthTab(tab);
  lucide.createIcons();
}
function closeAuthModal() { document.getElementById("auth-modal").classList.add("hidden"); }

function switchAuthTab(tab) {
  ["login", "signup", "otp"].forEach(t => {
    document.getElementById(`${t}-form`).classList.toggle("hidden", t !== tab);
    document.getElementById(`tab-btn-${t}`).className = `flex-1 py-2 rounded-lg ${t === tab ? "bg-blue-600 text-white" : "text-slate-400"}`;
  });
}

async function sendResetOtp() {
  const email = document.getElementById("otp-email").value.trim();
  if (!email) return toast("Enter your email first.", "err");
  try {
    const res = await api("/api/auth/forgot-password", { method: "POST", body: JSON.stringify({ email }) });
    toast(res.message, "ok");
    const hint = document.getElementById("otp-hint");
    if (res.demo_otp) {
      hint.innerHTML = `SMTP is OFF — Viva Demo OTP: <strong class="mono text-sm">${res.demo_otp}</strong>`;
      hint.classList.remove("hidden");
    } else hint.classList.add("hidden");
  } catch (e) { toast(e.message, "err"); }
}

async function submitOtpReset() {
  try {
    const res = await api("/api/auth/reset-password", {
      method: "POST",
      body: JSON.stringify({
        email: document.getElementById("otp-email").value.trim(),
        code: document.getElementById("otp-code").value.trim(),
        new_password: document.getElementById("otp-newpass").value,
      }),
    });
    toast(res.message, "ok");
    switchAuthTab("login");
  } catch (e) { toast(e.message, "err"); }
}

async function quickLogin(email, password) {
  try {
    const res = await api("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
    STATE.token = res.user.token;
    sessionStorage.setItem("pw_token", STATE.token);
    toast(`Signed in as ${res.user.full_name}`, "ok");
    enterApp(res.user, 0);
  } catch (e) { toast(e.message, "err"); }
}

async function handleLogin(e) {
  e.preventDefault();
  await quickLogin(document.getElementById("login-email").value.trim(), document.getElementById("login-pass").value);
  closeAuthModal();
}

async function handleSignup(e) {
  e.preventDefault();
  try {
    const body = {
      role: document.getElementById("reg-role").value,
      full_name: document.getElementById("reg-name").value.trim(),
      email: document.getElementById("reg-email").value.trim(),
      password: document.getElementById("reg-pass").value,
    };
    const res = await api("/api/auth/register", { method: "POST", body: JSON.stringify(body) });
    toast(res.message, "ok");
    switchAuthTab("login");
    document.getElementById("login-email").value = body.email;
  } catch (err) { toast(err.message, "err"); }
}

function logout(silent = false) {
  if (STATE.quizTimer) clearInterval(STATE.quizTimer);
  destroyCharts();
  STATE.token = null; STATE.user = null; STATE.data = null;
  sessionStorage.removeItem("pw_token");
  document.body.classList.remove("projector-mode", "aura-ready", "aura-mid", "aura-risk");
  document.getElementById("app-view").classList.add("hidden");
  document.getElementById("copilot-fab").classList.add("hidden");
  document.getElementById("copilot-dock").classList.add("hidden");
  document.getElementById("landing-view").classList.remove("hidden");
  document.getElementById("floating-switcher").classList.remove("hidden");
  updateHeroPreview();
  if (!silent) toast("Signed out.");
  lucide.createIcons();
}

// ---------- App Navigation ----------
const NAV_CONFIG = {
  student: [
    { id: "s_overview", label: "Overview & XAI", icon: "layout-dashboard" },
    { id: "s_matches", label: "Roles & Sandbox", icon: "briefcase" },
    { id: "s_lab", label: "ATS & Interview Lab", icon: "sparkles" },
    { id: "s_apps", label: "Apps, Chat & Offers", icon: "calendar-clock" },
    { id: "s_profile", label: "Academic Profile", icon: "user-cog" },
  ],
  company: [
    { id: "c_overview", label: "Recruiter Studio", icon: "bar-chart-3" },
    { id: "c_kanban", label: "Kanban & Inspector", icon: "kanban" },
    { id: "c_talent", label: "Ranked Shortlist", icon: "users" },
    { id: "c_post", label: "Post Role & Pool", icon: "plus-circle" },
  ],
  admin: [
    { id: "a_overview", label: "Campus Intelligence", icon: "pie-chart" },
    { id: "a_mllab", label: "Model Telemetry Lab", icon: "brain-circuit" },
    { id: "a_clusters", label: "Clusters, ROI & CSV", icon: "scatter-chart" },
    { id: "a_calendar", label: "Calendar & Onboarding", icon: "calendar-days" },
    { id: "a_gov", label: "Gmail, Policies & Audit", icon: "shield-check" },
  ],
};

async function enterApp(user, unread = 0) {
  STATE.user = user;
  document.getElementById("landing-view").classList.add("hidden");
  document.getElementById("floating-switcher").classList.add("hidden");
  document.getElementById("app-view").classList.remove("hidden");
  document.getElementById("copilot-fab").classList.toggle("hidden", user.role !== "student");
  document.getElementById("sidebar-role-badge").textContent = user.role === "admin" ? "PLACEMENT CELL" : user.role.toUpperCase();
  document.getElementById("bc-role").textContent = user.role === "admin" ? "Placement Cell" : user.role;
  document.getElementById("user-name").textContent = user.full_name;
  document.getElementById("user-email").textContent = user.email;
  document.getElementById("user-avatar").textContent = user.full_name.slice(0, 2).toUpperCase();
  updateNotifBadge(unread);
  STATE.tab = NAV_CONFIG[user.role][0].id;
  buildNav(NAV_CONFIG[user.role]);
  await refreshRoleData();
  renderActiveTab();
  refreshNotificationsCount();
}

function buildNav(items) {
  document.getElementById("sidebar-nav").innerHTML = items.map(i => `
    <button onclick="setTab('${i.id}')" class="nav-item ${STATE.tab === i.id ? "active" : ""}" title="${i.label}">
      <i data-lucide="${i.icon}" class="w-4 h-4 shrink-0"></i> <span class="sb-label truncate">${i.label}</span>
    </button>`).join("");
  document.getElementById("mobile-nav").innerHTML = items.map(i => `
    <button onclick="setTab('${i.id}')" class="px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap ${STATE.tab === i.id ? "bg-blue-600 text-white" : "panel text-slate-300"}">
      ${i.label}
    </button>`).join("");
  lucide.createIcons();
}

async function setTab(id) {
  if (STATE.quizTimer) { clearInterval(STATE.quizTimer); STATE.quizTimer = null; }
  STATE.tab = id;
  buildNav(NAV_CONFIG[STATE.user.role]);
  renderActiveTab();
}

function setSubtab(key, val) { STATE.subtab[key] = val; renderActiveTab(); }

async function refreshRoleData() {
  const r = STATE.user.role;
  const ep = r === "student" ? "/api/student/dashboard" : r === "company" ? "/api/company/dashboard" : "/api/admin/dashboard";
  STATE.data = await api(ep);
  if (r === "company" && STATE.data.jobs.length && !STATE.selectedJobId) STATE.selectedJobId = STATE.data.jobs[0].id;
  if (r === "student" && STATE.data.has_profile && STATE.data.jobs.length && !STATE.selectedStudentJobId) {
    STATE.selectedStudentJobId = STATE.data.jobs[0].id;
  }
}

async function refreshNotificationsCount() {
  try { const res = await api("/api/notifications", { _silentLog: true }); updateNotifBadge(res.unread); } catch (_) {}
}
function updateNotifBadge(n) {
  const b = document.getElementById("notif-badge");
  if (n > 0) { b.textContent = n; b.classList.remove("hidden"); } else b.classList.add("hidden");
}
async function toggleNotifications() {
  const m = document.getElementById("notif-modal");
  m.classList.toggle("hidden");
  if (!m.classList.contains("hidden")) {
    const res = await api("/api/notifications");
    updateNotifBadge(res.unread);
    document.getElementById("notif-list").innerHTML = res.items.length ? res.items.map(n => `
      <div class="p-3 rounded-xl bg-[var(--surface-elev)] border ${n.is_read ? "border-[var(--border)] opacity-70" : "border-sky-400/50"}">
        <div class="text-xs font-semibold">${esc(n.message)}</div>
        <div class="text-[10px] mono mt-1" style="color:var(--muted)">${esc(n.created_at)}</div>
      </div>`).join("") : `<div class="text-xs text-center py-8" style="color:var(--muted)">No notifications yet.</div>`;
  }
}
async function markAllRead() {
  await api("/api/notifications/read-all", { method: "POST" });
  updateNotifBadge(0); toggleNotifications(); toast("Notifications cleared.", "ok");
}

function renderActiveTab() {
  destroyCharts();
  const navItem = (NAV_CONFIG[STATE.user.role] || []).find(i => i.id === STATE.tab);
  document.getElementById("page-title").textContent = navItem ? navItem.label : "Dashboard";
  const ws = document.getElementById("workspace");
  ws.classList.remove("fade-in"); void ws.offsetWidth; ws.classList.add("fade-in");

  // Apply dynamic readiness aura on student workspace
  document.body.classList.remove("aura-ready", "aura-mid", "aura-risk");
  if (STATE.user.role === "student" && STATE.data?.has_profile) {
    const c = STATE.data.candidate;
    if (c.backlogs > 0 || c.placement_prob < 0.5) document.body.classList.add("aura-risk");
    else if (c.placement_prob >= 0.75) document.body.classList.add("aura-ready");
    else document.body.classList.add("aura-mid");
  }

  if (STATE.user.role === "student" && !STATE.data.has_profile && STATE.tab !== "s_profile") {
    STATE.tab = "s_profile"; buildNav(NAV_CONFIG.student);
  }
  switch (STATE.tab) {
    case "s_overview": renderStudentOverview(ws); break;
    case "s_matches": renderStudentMatchesWorkspace(ws); break;
    case "s_lab": renderStudentCareerLab(ws); break;
    case "s_apps": renderStudentApps(ws); break;
    case "s_profile": renderStudentProfile(ws); break;
    case "c_overview": renderCompanyOverview(ws); break;
    case "c_kanban": renderCompanyKanban(ws); break;
    case "c_talent": renderCompanyTalent(ws); break;
    case "c_post": renderCompanyPost(ws); break;
    case "a_overview": renderAdminOverview(ws); break;
    case "a_mllab": renderAdminMLLab(ws); break;
    case "a_clusters": renderAdminClustersWorkspace(ws); break;
    case "a_calendar": renderAdminCalendarWorkspace(ws); break;
    case "a_gov": renderAdminGovernance(ws); break;
  }
  lucide.createIcons();
}

// =========================================================================
// STUDENT WORKSPACE
// =========================================================================
function downloadReadinessPNG() {
  const d = STATE.data, c = d.candidate;
  const cvs = document.createElement("canvas");
  cvs.width = 920; cvs.height = 460;
  const ctx = cvs.getContext("2d");
  const g = ctx.createLinearGradient(0, 0, 920, 460);
  g.addColorStop(0, "#030816"); g.addColorStop(0.55, "#081530"); g.addColorStop(1, "#06252B");
  ctx.fillStyle = g; ctx.fillRect(0, 0, 920, 460);
  ctx.strokeStyle = "rgba(56,189,248,0.45)"; ctx.lineWidth = 2; ctx.strokeRect(20, 20, 880, 420);

  ctx.fillStyle = "#38BDF8"; ctx.font = "bold 15px sans-serif";
  ctx.fillText("PLACEWISE · VERIFIED PLACEMENT INTELLIGENCE TRANSCRIPT", 48, 64);
  ctx.fillStyle = "#FFFFFF"; ctx.font = "bold 36px sans-serif";
  ctx.fillText(c.name, 48, 118);
  ctx.fillStyle = "#94A3B8"; ctx.font = "17px sans-serif";
  ctx.fillText(`${c.branch}  ·  Roll ${c.roll_no}  ·  Batch Rank #${d.batch_rank} of ${d.batch_size}  ·  ${d.consensus.agreement_label}`, 48, 152);

  ctx.fillStyle = "rgba(12,24,48,0.88)"; ctx.fillRect(48, 190, 260, 148);
  ctx.fillStyle = "#2EE59D"; ctx.font = "bold 54px monospace";
  ctx.fillText(`${(c.placement_prob * 100).toFixed(1)}%`, 76, 272);
  ctx.fillStyle = "#94A3B8"; ctx.font = "bold 13px sans-serif";
  ctx.fillText("ENSEMBLE READINESS SCORE", 76, 310);

  [["CGPA", `${c.cgpa}`], ["Internships", `${c.internships}`], ["Projects", `${c.projects_count}`], ["Aptitude", `${c.aptitude_score}/100`]].forEach(([k, v], i) => {
    const x = 336 + (i % 2) * 270, y = 190 + Math.floor(i / 2) * 80;
    ctx.fillStyle = "rgba(12,24,48,0.82)"; ctx.fillRect(x, y, 250, 66);
    ctx.fillStyle = "#8496B0"; ctx.font = "12px sans-serif"; ctx.fillText(k.toUpperCase(), x + 16, y + 24);
    ctx.fillStyle = "#F8FAFC"; ctx.font = "bold 22px monospace"; ctx.fillText(v, x + 16, y + 52);
  });

  ctx.fillStyle = "#7DD3FC"; ctx.font = "14px monospace";
  ctx.fillText(`SKILLS: ${c.skills.split(",").slice(0, 7).join(" · ")}`, 48, 396);
  const a = document.createElement("a");
  a.href = cvs.toDataURL("image/png");
  a.download = `PlaceWise_Transcript_${c.name.replace(/\s+/g, "_")}.png`;
  a.click();
  toast("Readiness Transcript PNG downloaded.", "ok");
}

function renderStudentOverview(ws) {
  const d = STATE.data, c = d.candidate, cons = d.consensus;
  const probPct = (c.placement_prob * 100).toFixed(1);
  const eligJobs = d.jobs.filter(j => j.eligible);
  const nextInt = d.interviews[0] || null;
  const topTip = d.tips[0] || null;

  ws.innerHTML = `
    <div class="space-y-6">
      <!-- DECISION-FIRST HERO BANNER -->
      <div class="hero-surface rounded-2xl p-6 grid lg:grid-cols-12 gap-5 items-center">
        <div class="lg:col-span-7 space-y-2">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="chip chip-info mono">Rank #${d.batch_rank}/${d.batch_size} (Top ${d.top_percent}%)</span>
            <span class="chip ${cons.agreement_count >= 5 ? "chip-ok" : "chip-warn"} mono">${esc(cons.agreement_label)} · ${esc(cons.confidence)}</span>
            ${c.verified ? `<span class="chip chip-ok">Placement Cell Verified</span>` : ""}
            <span class="chip ${c.backlogs === 0 ? "chip-ok" : "chip-miss"}">${c.backlogs === 0 ? "0 Backlogs Clear" : `${c.backlogs} Active Backlog(s)`}</span>
          </div>
          <h2 class="text-2xl sm:text-3xl font-extrabold tracking-tight">Welcome back, ${esc(c.name.split(" ")[0])}</h2>
          <p class="text-xs sm:text-sm" style="color:var(--muted)">
            ${esc(c.branch)} · Roll <span class="mono">${esc(c.roll_no)}</span> · CGPA <strong class="mono" style="color:var(--text)">${c.cgpa}</strong> · Inference <span class="mono" style="color:var(--mint)">${cons.inference_ms}ms</span>
          </p>
          <div class="flex flex-wrap gap-2 pt-1 no-print">
            <button onclick="downloadReadinessPNG()" class="btn-primary text-xs py-2 px-3.5"><i data-lucide="image-down" class="w-3.5 h-3.5"></i> Transcript PNG</button>
            <button onclick="STATE.subtab.s_matches='sim'; setTab('s_matches')" class="btn-ghost text-xs py-2 px-3.5"><i data-lucide="sliders-horizontal" class="w-3.5 h-3.5"></i> Trajectory Sandbox</button>
            <button onclick="window.print()" class="btn-ghost text-xs py-2 px-3.5"><i data-lucide="printer" class="w-3.5 h-3.5"></i> Print A4</button>
          </div>
        </div>

        <!-- Next Highest-ROI Action Callout -->
        <div class="lg:col-span-5 p-4 rounded-xl bg-[var(--surface)] border border-[var(--border-strong)] space-y-2">
          <div class="text-[10px] uppercase tracking-[0.16em] font-bold" style="color:var(--mint)">Highest-ROI Next Move</div>
          ${topTip ? `
            <div class="text-sm font-extrabold">${esc(topTip.action)}</div>
            <div class="text-xs" style="color:var(--muted)">Projected readiness rises to <strong class="mono" style="color:var(--mint)">${topTip.new_prob}%</strong> (<span class="mono">${topTip.delta >= 0 ? "+" : ""}${topTip.delta}%</span>).</div>
          ` : `<div class="text-sm font-extrabold">Profile is already near peak readiness</div><div class="text-xs" style="color:var(--muted)">Focus on Safe/Target applications and live mock interviews.</div>`}
          <button onclick="STATE.subtab.s_matches='sim'; setTab('s_matches')" class="text-xs font-bold flex items-center gap-1 pt-1" style="color:var(--cyan)">
            Simulate with Skill Toggles <i data-lucide="arrow-right" class="w-3.5 h-3.5"></i>
          </button>
        </div>
      </div>

      ${nextInt ? `
        <div class="panel rounded-xl p-4 border-l-4 border-sky-400 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div class="text-[10px] font-bold uppercase tracking-wider" style="color:var(--cyan)">Upcoming Campus Interview</div>
            <div class="text-sm font-extrabold">${esc(nextInt.company_name)} — ${esc(nextInt.role)}</div>
            <div class="text-xs mono" style="color:var(--muted)">${esc(nextInt.scheduled_date)} · ${esc(nextInt.scheduled_time)} · ${esc(nextInt.mode)}</div>
          </div>
          ${nextInt.meeting_link ? `<a href="${esc(nextInt.meeting_link)}" target="_blank" class="btn-primary text-xs py-2 px-4">Join Meeting</a>` : ""}
        </div>` : ""}

      <!-- KPI STRIP WITH MICRO-SPARKLINES -->
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="panel spotlight rounded-xl p-4 flex items-center justify-between">
          <div><div class="text-[10px] uppercase tracking-wider font-bold" style="color:var(--muted)">ML Readiness</div><div class="text-2xl font-extrabold mono mt-0.5">${probPct}%</div><div class="text-[11px] mono" style="color:var(--mint)">Range ${cons.min_prob}–${cons.max_prob}%</div></div>
          ${sparklineSVG((d.sem_history || []).map(x => x.prob), "#2EE59D")}
        </div>
        <div class="panel spotlight rounded-xl p-4 flex items-center justify-between">
          <div><div class="text-[10px] uppercase tracking-wider font-bold" style="color:var(--muted)">Eligible Roles</div><div class="text-2xl font-extrabold mono mt-0.5">${eligJobs.length}<span class="text-sm font-normal" style="color:var(--muted)">/${d.jobs.length}</span></div><div class="text-[11px]" style="color:var(--muted)">Open campus seats</div></div>
          ${sparklineSVG([12, 18, 22, eligJobs.length], "#38BDF8")}
        </div>
        <div class="panel spotlight rounded-xl p-4 flex items-center justify-between">
          <div><div class="text-[10px] uppercase tracking-wider font-bold" style="color:var(--muted)">Model Consensus</div><div class="text-2xl font-extrabold mono mt-0.5">${cons.agreement_count}/${cons.total_models}</div><div class="text-[11px]" style="color:var(--cyan)">${esc(cons.confidence)}</div></div>
          ${sparklineSVG(cons.votes.map(v => v.prob), "#2563EB")}
        </div>
        <div class="panel spotlight rounded-xl p-4 flex items-center justify-between">
          <div><div class="text-[10px] uppercase tracking-wider font-bold" style="color:var(--muted)">Applications</div><div class="text-2xl font-extrabold mono mt-0.5">${d.applications.length}</div><div class="text-[11px]" style="color:var(--muted)">${d.interviews.length} interview(s)</div></div>
          ${sparklineSVG([0, 1, 2, Math.max(2, d.applications.length)], "#F59E0B")}
        </div>
      </div>

      <!-- READINESS GAUGE + 6-MODEL CONSENSUS VOTES + BATCH PERCENTILES -->
      <div class="grid lg:grid-cols-12 gap-5">
        <div class="lg:col-span-4 panel rounded-2xl p-5 flex flex-col justify-between space-y-4">
          ${gaugeSVG(probPct, "Ensemble Placement Score")}
          <div class="pt-3 border-t border-[var(--border)] space-y-2">
            <div class="text-[10px] uppercase tracking-wider font-bold" style="color:var(--muted)">6-Model Live Consensus Breakdown</div>
            ${cons.votes.map(v => `
              <div class="flex items-center justify-between text-[11px]">
                <span class="truncate pr-2">${esc(v.model)}</span>
                <span class="mono font-bold" style="color:${v.prob >= 50 ? "var(--mint)" : "var(--coral)"}">${v.prob}%</span>
              </div>`).join("")}
          </div>
        </div>

        <div class="lg:col-span-4 panel rounded-2xl p-5 space-y-3">
          <div class="flex items-center justify-between">
            <h3 class="font-extrabold text-sm">Explainable AI (Local Impact)</h3>
            <span class="text-[10px] mono" style="color:var(--muted)">Log-Odds Delta</span>
          </div>
          <p class="text-[11px]" style="color:var(--muted)">Mint pushes probability up; coral pulls it down around 0.0.</p>
          ${renderDivergingXAI(d.xai)}
        </div>

        <div class="lg:col-span-4 panel rounded-2xl p-5 space-y-3.5">
          <div>
            <h3 class="font-extrabold text-sm">Batch Metric Percentiles</h3>
            <p class="text-[11px]" style="color:var(--muted)">Your exact standing across all ${d.batch_size} students.</p>
          </div>
          <div class="space-y-3">
            ${(d.percentiles || []).map(p => `
              <div class="space-y-1">
                <div class="flex justify-between text-xs font-semibold">
                  <span>${esc(p.label)} <span class="mono" style="color:var(--muted)">(${esc(p.value)})</span></span>
                  <span class="mono font-bold" style="color:${p.percentile >= 70 ? "var(--mint)" : "var(--cyan)"}">${p.percentile}th pct</span>
                </div>
                <div class="w-full h-1.5 rounded-full bg-slate-800/45 overflow-hidden">
                  <div class="h-full rounded-full" style="width:${p.percentile}%;background:${p.percentile >= 70 ? "var(--mint)" : "var(--azure)"}"></div>
                </div>
              </div>`).join("")}
          </div>
        </div>
      </div>

      <!-- CHARTS ROW: 6-AXIS RADAR + CGPA PROBABILITY CURVE (with Zoom) -->
      <div class="grid lg:grid-cols-12 gap-5">
        <div class="lg:col-span-6 panel rounded-2xl p-5">
          <div class="flex items-center justify-between mb-2">
            <h3 class="font-extrabold text-sm">6-Axis Benchmark Radar</h3>
            <button onclick="openChartZoom('radar')" class="btn-ghost p-1.5 text-[11px]" title="Fullscreen Zoom"><i data-lucide="maximize-2" class="w-3.5 h-3.5"></i></button>
          </div>
          <div class="h-64"><canvas id="chart-radar"></canvas></div>
        </div>
        <div class="lg:col-span-6 panel rounded-2xl p-5">
          <div class="flex items-center justify-between mb-2">
            <h3 class="font-extrabold text-sm">CGPA Sensitivity Curve (5.0 → 10.0)</h3>
            <button onclick="openChartZoom('curve')" class="btn-ghost p-1.5 text-[11px]" title="Fullscreen Zoom"><i data-lucide="maximize-2" class="w-3.5 h-3.5"></i></button>
          </div>
          <div class="h-64"><canvas id="chart-curve"></canvas></div>
        </div>
      </div>

      <!-- KNN PLACED PEERS -->
      <div class="panel rounded-2xl p-5 space-y-3">
        <div class="flex items-center justify-between">
          <div>
            <h3 class="font-extrabold text-sm">KNN Matcher — Similar Placed Profiles</h3>
            <p class="text-xs" style="color:var(--muted)">3 closest historical placed students on standardized features.</p>
          </div>
        </div>
        <div class="grid md:grid-cols-3 gap-3 text-xs">
          ${(d.knn_peers || []).map(p => `
            <div class="p-4 rounded-xl bg-[var(--surface-elev)] border border-[var(--border)] space-y-2">
              <div class="flex justify-between items-center"><span class="font-extrabold">${esc(p.peer_id)}</span><span class="chip chip-ok mono">${p.similarity}% Match</span></div>
              <div class="grid grid-cols-2 gap-1 mono text-[11px]" style="color:var(--muted)">
                <div>CGPA: <strong style="color:var(--text)">${p.cgpa}</strong></div><div>Internships: <strong style="color:var(--text)">${p.internships}</strong></div>
                <div>Projects: <strong style="color:var(--text)">${p.projects_count}</strong></div><div>Aptitude: <strong style="color:var(--text)">${p.aptitude_score}</strong></div>
              </div>
            </div>`).join("")}
        </div>
      </div>
    </div>`;

  const cc = chartColors();
  const axes = [["CGPA", "cgpa", 10], ["Internships", "internships", 3], ["Projects", "projects_count", 4], ["Certs", "certifications", 4], ["Comm", "communication_score", 10], ["Aptitude", "aptitude_score", 100]];
  const norm = obj => axes.map(([, k, mx]) => Math.min(100, Math.round((Number(obj[k] || 0) / mx) * 100)));
  makeChart("radar", "chart-radar", {
    type: "radar",
    data: {
      labels: axes.map(a => a[0]),
      datasets: [
        { label: "Your Profile", data: norm(c), borderColor: cc.cyan, backgroundColor: "rgba(56,189,248,0.18)", borderWidth: 2.5 },
        { label: "Placed Benchmark", data: norm(d.dataset_stats.placed_means), borderColor: cc.mint, backgroundColor: "rgba(46,229,157,0.06)", borderDash: [5, 4], borderWidth: 2 },
      ],
    },
    options: { responsive: true, maintainAspectRatio: false, scales: { r: { min: 0, max: 100, grid: { color: cc.grid }, angleLines: { color: cc.grid }, pointLabels: { color: cc.text, font: { weight: "bold", size: 11 } }, ticks: { display: false } } }, plugins: { legend: { labels: { color: cc.text, font: { size: 11 } } } } },
  }, { title: "6-Axis Performance Radar", caption: "Compares the student's normalized academic indicators directly against the average profile of placed students." });

  makeChart("curve", "chart-curve", {
    type: "line",
    data: {
      labels: d.cgpa_curve.map(p => p.cgpa.toFixed(1)),
      datasets: [{
        label: "Ensemble Probability %", data: d.cgpa_curve.map(p => p.prob),
        borderColor: cc.azure, backgroundColor: "rgba(37,99,235,0.12)", fill: true, tension: 0.35,
        pointRadius: d.cgpa_curve.map(p => Math.abs(p.cgpa - c.cgpa) <= 0.25 ? 7 : 3),
        pointBackgroundColor: d.cgpa_curve.map(p => Math.abs(p.cgpa - c.cgpa) <= 0.25 ? cc.mint : cc.azure),
      }],
    },
    options: { responsive: true, maintainAspectRatio: false, scales: { x: { title: { display: true, text: "CGPA (Mint Marker = Current)", color: cc.muted }, ticks: { color: cc.muted } }, y: { min: 0, max: 100, grid: { color: cc.grid }, ticks: { color: cc.muted } } }, plugins: { legend: { display: false } } },
  }, { title: "CGPA Probability Sensitivity Curve", caption: "Sweeps CGPA from 5.0 to 10.0 while holding all other student features constant, highlighting the student's exact operating point." });
}

// SPLIT-PANE MASTER-DETAIL ROLE EXPLORER (ALL 75 ROLES) + SKILL-TOGGLE SANDBOX
function renderStudentMatchesWorkspace(ws) {
  const sub = STATE.subtab.s_matches || "jobs";
  const d = STATE.data, c = d.candidate;
  ws.innerHTML = `
    <div class="space-y-5">
      <div class="subtab-bar">
        <button onclick="setSubtab('s_matches','jobs')" class="subtab-btn ${sub === "jobs" ? "active" : ""}"><i data-lucide="briefcase" class="w-3.5 h-3.5"></i> Role Matches & Unlock Paths (${d.jobs.length})</button>
        <button onclick="setSubtab('s_matches','sim')" class="subtab-btn ${sub === "sim" ? "active" : ""}"><i data-lucide="sliders-horizontal" class="w-3.5 h-3.5"></i> Trajectory Sandbox</button>
        <button onclick="setSubtab('s_matches','archive')" class="subtab-btn ${sub === "archive" ? "active" : ""}"><i data-lucide="archive" class="w-3.5 h-3.5"></i> Past Drives Archive</button>
      </div>
      <div id="s-matches-body"></div>
    </div>`;

  const body = document.getElementById("s-matches-body");
  if (sub === "sim") {
    const activeSkills = new Set((c.skills || "").split(",").map(s => s.trim()).filter(Boolean));
    body.innerHTML = `
      <div class="grid lg:grid-cols-12 gap-5">
        <div class="lg:col-span-7 panel rounded-2xl p-6 space-y-5">
          <div>
            <h3 class="font-extrabold text-base">Interactive Trajectory Sandbox (Sliders + Skill Toggles)</h3>
            <p class="text-xs" style="color:var(--muted)">Adjust numeric metrics OR toggle hypothetical skills below to watch newly unlocked roles appear live.</p>
          </div>
          <div class="grid sm:grid-cols-2 gap-3.5 text-xs">
            ${[["sim-cgpa","CGPA",5,10,0.1,c.cgpa],["sim-bl","Backlogs",0,5,1,c.backlogs],["sim-int","Internships",0,5,1,c.internships],["sim-cert","Certifications",0,6,1,c.certifications],["sim-proj","Projects",0,6,1,c.projects_count],["sim-comm","Communication",1,10,0.1,c.communication_score],["sim-ext","Extracurricular",1,10,0.1,c.extracurricular_score],["sim-apt","Aptitude",0,100,1,c.aptitude_score]].map(([id,lbl,mn,mx,stp,val]) => `
              <div class="p-3 rounded-xl bg-[var(--surface-elev)] border border-[var(--border)]">
                <div class="flex justify-between font-bold mb-1.5"><span>${lbl}</span><span id="${id}-val" class="mono" style="color:var(--cyan)">${val}</span></div>
                <input id="${id}" type="range" min="${mn}" max="${mx}" step="${stp}" value="${val}" oninput="runSimulation()" class="pw-range" />
              </div>`).join("")}
          </div>
          <div class="pt-3 border-t border-[var(--border)] space-y-2">
            <div class="text-xs font-bold">Hypothetical Skill Toggles ("What if I learn...")</div>
            <div class="flex flex-wrap gap-1.5">
              ${STATE.meta.skills_catalog.map(sk => `
                <label class="cursor-pointer">
                  <input type="checkbox" class="sim-skill hidden peer" value="${esc(sk)}" ${activeSkills.has(sk) ? "checked" : ""} onchange="runSimulation()" />
                  <span class="px-2.5 py-1 rounded-full text-[11px] font-semibold border border-[var(--border)] peer-checked:bg-emerald-600 peer-checked:text-white peer-checked:border-emerald-400 inline-block transition">${esc(sk)}</span>
                </label>`).join("")}
            </div>
          </div>
        </div>
        <div class="lg:col-span-5 space-y-4">
          <div id="sim-gauge-box" class="panel rounded-2xl p-6">${gaugeSVG(c.placement_prob * 100, "Simulated Readiness")}</div>
          <div class="grid grid-cols-2 gap-4">
            <div class="panel rounded-xl p-4"><div class="text-[10px] uppercase font-bold" style="color:var(--muted)">Probability Delta</div><div id="sim-delta" class="text-2xl font-extrabold mt-1 mono" style="color:var(--mint)">+0.0%</div></div>
            <div class="panel rounded-xl p-4"><div class="text-[10px] uppercase font-bold" style="color:var(--muted)">Eligible Roles</div><div id="sim-elig" class="text-2xl font-extrabold mt-1 mono" style="color:var(--cyan)">—</div></div>
          </div>
          <div id="sim-unlocked-box" class="panel rounded-xl p-4 text-xs space-y-2">
            <div class="font-bold" style="color:var(--mint)">Newly Unlocked Roles</div>
            <div style="color:var(--muted)">Move a slider or toggle a skill to unlock new companies.</div>
          </div>
        </div>
      </div>`;
    runSimulation();
  } else if (sub === "archive") {
    body.innerHTML = `
      <div class="panel rounded-2xl p-5 overflow-x-auto">
        <h3 class="font-extrabold text-sm mb-3">Historical Campus Drives & Cutoffs Reference</h3>
        <table class="w-full text-xs text-left">
          <thead class="border-b border-[var(--border)]" style="color:var(--muted)"><tr><th class="py-2">Year</th><th>Company</th><th>Role</th><th>Min CGPA</th><th>Selection Rounds</th><th>Hired</th><th>Key Skills</th></tr></thead>
          <tbody class="divide-y divide-[var(--border)]">
            ${(d.past_drives || []).map(p => `<tr><td class="py-2.5 mono">${p.year}</td><td class="font-bold">${esc(p.company_name)}</td><td>${esc(p.role)}</td><td class="mono" style="color:var(--cyan)">${p.min_cgpa}</td><td style="color:var(--muted)">${esc(p.rounds)}</td><td class="mono font-bold" style="color:var(--mint)">${p.selected_count}</td><td>${p.key_skills.split(",").map(s => `<span class="chip chip-info">${esc(s)}</span>`).join("")}</td></tr>`).join("")}
          </tbody>
        </table>
      </div>`;
  } else {
    // SPLIT-PANE MASTER-DETAIL VIEW FOR ALL 75 ROLES!
    const sel = d.jobs.find(j => j.id === STATE.selectedStudentJobId) || d.jobs[0];
    STATE.selectedStudentJobId = sel ? sel.id : null;
    body.innerHTML = `
      <div class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap gap-1.5 text-xs">
            <button onclick="filterJobsTier('ALL')" class="btn-ghost text-xs py-1.5 px-3">All (${d.jobs.length})</button>
            <button onclick="filterJobsTier('Safe')" class="btn-ghost text-xs py-1.5 px-3" style="color:var(--mint)">Safe</button>
            <button onclick="filterJobsTier('Target')" class="btn-ghost text-xs py-1.5 px-3" style="color:var(--cyan)">Target</button>
            <button onclick="filterJobsTier('Dream')" class="btn-ghost text-xs py-1.5 px-3" style="color:var(--amber)">Dream</button>
          </div>
          <input id="job-search" oninput="filterJobs()" placeholder="Filter all ${d.jobs.length} roles by company, title, skill..." class="input-field max-w-xs text-xs" />
        </div>

        <div class="grid lg:grid-cols-12 gap-5 items-start">
          <!-- Left Master List (ALL 75 roles) -->
          <div id="jobs-master-list" class="lg:col-span-5 space-y-2 max-h-[600px] overflow-y-auto pr-1">
            ${d.jobs.map(j => `
              <button onclick="selectStudentJob(${j.id})" class="w-full text-left panel rounded-xl p-3.5 transition job-card ${j.id === STATE.selectedStudentJobId ? "border-sky-400 bg-sky-500/10" : "hover:border-[var(--border-strong)]"}" data-tier="${j.tier}" data-search="${esc((j.role + " " + j.company_name + " " + j.required_skills).toLowerCase())}">
                <div class="flex items-start justify-between gap-2">
                  <div class="truncate">
                    <div class="font-bold text-xs truncate">${esc(j.role)}</div>
                    <div class="text-[11px] truncate" style="color:var(--muted)">${esc(j.company_name)} · ${esc(j.location)} · ${j.openings} seats</div>
                  </div>
                  <div class="text-right shrink-0">
                    <div class="mono font-extrabold text-xs" style="color:${j.eligible ? "var(--mint)" : "var(--cyan)"}">${j.final_score}</div>
                    <span class="chip text-[9px] py-0 ${j.tier === "Safe" ? "chip-ok" : j.tier === "Target" ? "chip-info" : j.tier === "Dream" ? "chip-warn" : "chip-miss"}">${j.tier}</span>
                  </div>
                </div>
              </button>`).join("")}
          </div>

          <!-- Right Sticky Detail Pane -->
          <div id="job-detail-pane" class="lg:col-span-7 panel rounded-2xl p-6 space-y-4 lg:sticky lg:top-4">
            ${sel ? renderJobDetailHTML(sel) : `<div class="text-xs" style="color:var(--muted)">Select a role to inspect match details.</div>`}
          </div>
        </div>

        ${d.roadmap.length ? `
          <div class="panel rounded-2xl p-5">
            <h3 class="font-extrabold text-sm mb-3">4-Week Upskilling Roadmap (Top Missing Skills)</h3>
            <div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              ${d.roadmap.map(r => `<div class="p-4 rounded-xl bg-[var(--surface-elev)] border border-[var(--border)]"><div class="text-[10px] font-bold uppercase mono" style="color:var(--cyan)">Week 0${r.week}</div><div class="font-extrabold text-sm mt-0.5">${esc(r.skill)}</div><p class="text-xs mt-1" style="color:var(--muted)">${esc(r.plan)}</p></div>`).join("")}
            </div>
          </div>` : ""}
      </div>`;
  }
}

function renderJobDetailHTML(j) {
  return `
    <div class="flex items-start justify-between gap-3 pb-4 border-b border-[var(--border)]">
      <div>
        <div class="flex items-center gap-2">
          <span class="chip ${j.tier === "Safe" ? "chip-ok" : j.tier === "Target" ? "chip-info" : j.tier === "Dream" ? "chip-warn" : "chip-miss"}">${j.tier.toUpperCase()}</span>
          <span class="text-[11px] mono" style="color:var(--muted)">Drive ${esc(j.drive_date)} · ${j.openings} seats</span>
        </div>
        <h3 class="text-xl font-extrabold mt-1">${esc(j.role)}</h3>
        <div class="text-xs" style="color:var(--muted)">${esc(j.company_name)} · ${esc(j.location)}</div>
      </div>
      <div class="text-right">
        <div class="text-[10px] uppercase font-bold" style="color:var(--muted)">Match Score</div>
        <div class="text-3xl font-extrabold mono" style="color:${j.eligible ? "var(--mint)" : "var(--cyan)"}">${j.final_score}</div>
      </div>
    </div>

    <div class="p-3 rounded-xl bg-[var(--surface-elev)] border border-[var(--border)] text-xs mono" style="color:var(--cyan)">
      Transparent Formula: ${esc(j.formula_text)} (${j.met}/6 academic criteria met)
    </div>

    <div class="grid grid-cols-3 gap-2.5 text-xs mono">
      <div class="p-2.5 rounded-lg bg-[var(--surface-elev)] border border-[var(--border)]"><div class="text-[10px] font-sans" style="color:var(--muted)">Min CGPA</div><strong>${j.min_cgpa}</strong></div>
      <div class="p-2.5 rounded-lg bg-[var(--surface-elev)] border border-[var(--border)]"><div class="text-[10px] font-sans" style="color:var(--muted)">Min Aptitude</div><strong>${j.min_aptitude}/100</strong></div>
      <div class="p-2.5 rounded-lg bg-[var(--surface-elev)] border border-[var(--border)]"><div class="text-[10px] font-sans" style="color:var(--muted)">Min Projects</div><strong>${j.min_projects}</strong></div>
    </div>

    <div class="space-y-1.5">
      <div class="text-xs font-bold">Skill Coverage (${j.skill_percent}%)</div>
      <div>
        ${j.matched_skills.map(s => `<span class="chip chip-ok">Matched: ${esc(s)}</span>`).join("")}
        ${j.missing_skills.map(s => `<span class="chip chip-miss">Missing: ${esc(s)}</span>`).join("")}
      </div>
    </div>

    ${!j.eligible && j.counterfactual.length ? `
      <div class="p-3.5 rounded-xl bg-amber-500/10 border border-amber-400/30 text-xs space-y-1">
        <div class="font-extrabold" style="color:var(--amber)">Counterfactual Minimum Path to Unlock</div>
        <div>${esc(j.counterfactual.join("  +  "))}</div>
      </div>` : ""}

    <p class="text-xs leading-relaxed" style="color:var(--muted)">${esc(j.description)}</p>

    <div class="pt-3 border-t border-[var(--border)] flex items-center justify-between">
      <span class="text-xs" style="color:var(--muted)">${j.eligible ? "You meet all campus eligibility gates." : "Complete unlock steps above to enable applying."}</span>
      ${j.applied ? `<span class="chip chip-ok">Applied</span>` : j.eligible ? `<button onclick="applyJob(${j.id})" class="btn-primary text-xs px-5 py-2.5">1-Click Apply</button>` : `<span class="chip chip-neutral">Locked</span>`}
    </div>`;
}

function selectStudentJob(jid) {
  STATE.selectedStudentJobId = jid;
  const sel = STATE.data.jobs.find(j => j.id === jid);
  if (sel) document.getElementById("job-detail-pane").innerHTML = renderJobDetailHTML(sel);
  document.querySelectorAll("#jobs-master-list .job-card").forEach(btn => {
    const active = btn.getAttribute("onclick") === `selectStudentJob(${jid})`;
    btn.classList.toggle("border-sky-400", active);
    btn.classList.toggle("bg-sky-500/10", active);
  });
}

function filterJobs() {
  const q = (document.getElementById("job-search").value || "").toLowerCase();
  document.querySelectorAll(".job-card").forEach(el => { el.style.display = el.dataset.search.includes(q) ? "" : "none"; });
}
function filterJobsTier(tier) {
  document.querySelectorAll(".job-card").forEach(el => { el.style.display = (tier === "ALL" || el.dataset.tier === tier) ? "" : "none"; });
}

async function runSimulation() {
  ["sim-cgpa","sim-bl","sim-int","sim-cert","sim-proj","sim-comm","sim-ext","sim-apt"].forEach(id => {
    const el = document.getElementById(`${id}-val`); if (el) el.textContent = document.getElementById(id).value;
  });
  const skills = Array.from(document.querySelectorAll(".sim-skill:checked")).map(el => el.value);
  try {
    const res = await api("/api/student/simulate", {
      method: "POST",
      body: JSON.stringify({
        cgpa: parseFloat(document.getElementById("sim-cgpa").value),
        backlogs: parseInt(document.getElementById("sim-bl").value),
        internships: parseInt(document.getElementById("sim-int").value),
        certifications: parseInt(document.getElementById("sim-cert").value),
        projects_count: parseInt(document.getElementById("sim-proj").value),
        communication_score: parseFloat(document.getElementById("sim-comm").value),
        extracurricular_score: parseFloat(document.getElementById("sim-ext").value),
        aptitude_score: parseFloat(document.getElementById("sim-apt").value),
        skills,
      }),
    });
    document.getElementById("sim-gauge-box").innerHTML = gaugeSVG(res.new_prob, `Simulated (${res.consensus.agreement_label})`);
    const dEl = document.getElementById("sim-delta");
    dEl.textContent = `${res.delta >= 0 ? "+" : ""}${res.delta}%`;
    dEl.style.color = res.delta >= 0 ? "var(--mint)" : "var(--coral)";
    const diff = res.new_eligible - res.old_eligible;
    document.getElementById("sim-elig").textContent = `${res.new_eligible} (${diff >= 0 ? "+" : ""}${diff})`;
    const uBox = document.getElementById("sim-unlocked-box");
    uBox.innerHTML = res.newly_unlocked.length
      ? `<div class="font-bold" style="color:var(--mint)">Newly Unlocked Roles (${res.newly_unlocked.length}+)</div>` +
        res.newly_unlocked.map(u => `<div class="flex justify-between py-1 border-b border-[var(--border)]"><span>${esc(u.company_name)} — ${esc(u.role)}</span><strong class="mono" style="color:var(--cyan)">${u.final_score}</strong></div>`).join("")
      : `<div class="font-bold" style="color:var(--cyan)">Simulated Eligibility</div><div style="color:var(--muted)">You currently unlock ${res.new_eligible} open roles with this configuration.</div>`;
  } catch (e) { console.error(e); }
}

async function applyJob(jobId) {
  try {
    const res = await api(`/api/student/apply/${jobId}`, { method: "POST" });
    toast(res.message, "ok");
    await refreshRoleData(); renderActiveTab();
  } catch (e) { toast(e.message, "err"); }
}

function renderStudentCareerLab(ws) {
  const sub = STATE.subtab.s_lab || "resume";
  const d = STATE.data;
  ws.innerHTML = `
    <div class="space-y-5">
      <div class="subtab-bar">
        <button onclick="setSubtab('s_lab','resume')" class="subtab-btn ${sub === "resume" ? "active" : ""}"><i data-lucide="file-text" class="w-3.5 h-3.5"></i> PDF Resume ATS Tailor</button>
        <button onclick="setSubtab('s_lab','mock')" class="subtab-btn ${sub === "mock" ? "active" : ""}"><i data-lucide="mic" class="w-3.5 h-3.5"></i> AI Mock Interview</button>
        <button onclick="setSubtab('s_lab','quiz')" class="subtab-btn ${sub === "quiz" ? "active" : ""}"><i data-lucide="timer" class="w-3.5 h-3.5"></i> Timed Aptitude Test</button>
      </div>
      <div id="s-lab-body"></div>
    </div>`;

  const body = document.getElementById("s-lab-body");
  if (sub === "resume") {
    body.innerHTML = `
      <div class="panel rounded-2xl p-6 max-w-3xl space-y-4">
        <div>
          <h3 class="font-extrabold text-base">PDF / TXT Resume Parser & Role-Specific ATS Tailor</h3>
          <p class="text-xs" style="color:var(--muted)">Select a target campus role, then upload your PDF resume or paste text to inspect keyword coverage.</p>
        </div>
        <div>
          <label class="text-xs font-semibold" style="color:var(--muted)">Target Campus Role</label>
          <select id="ats-job-id" class="input-field mt-1 text-xs">
            <option value="">General Campus ATS Check</option>
            ${d.jobs.slice(0, 35).map(j => `<option value="${j.id}">${esc(j.company_name)} — ${esc(j.role)} (${esc(j.required_skills)})</option>`).join("")}
          </select>
        </div>
        <div class="p-5 rounded-xl border-2 border-dashed border-[var(--border-strong)] bg-[var(--surface-elev)] text-center space-y-2">
          <i data-lucide="upload-cloud" class="w-7 h-7 mx-auto" style="color:var(--cyan)"></i>
          <div class="text-xs font-semibold">Drop or select your PDF / TXT resume</div>
          <input id="res-file" type="file" accept=".pdf,.txt" onchange="uploadResumeFile()" class="input-field text-xs max-w-xs mx-auto" />
        </div>
        <textarea id="res-text" rows="4" class="input-field text-xs" placeholder="Or paste resume text here..."></textarea>
        <button onclick="parseResumeText()" class="btn-primary text-xs w-full py-2.5">Analyze & Score ATS Match</button>
        <div id="res-output"></div>
      </div>`;
  } else if (sub === "mock") {
    const roles = Object.keys(MOCK_QUESTIONS);
    const chosen = STATE.subtab.mock_role || roles[0];
    const qs = MOCK_QUESTIONS[chosen];
    body.innerHTML = `
      <div class="panel rounded-2xl p-6 max-w-3xl space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div><h3 class="font-extrabold text-base">AI Mock Interview Room</h3><p class="text-xs" style="color:var(--muted)">Type or use Web Speech voice dictation for structured STAR-method feedback.</p></div>
          <select onchange="STATE.subtab.mock_role=this.value; renderActiveTab()" class="input-field text-xs w-60">
            ${roles.map(r => `<option ${r === chosen ? "selected" : ""}>${esc(r)}</option>`).join("")}
          </select>
        </div>
        <div class="space-y-3">
          ${qs.map((q, i) => `
            <div class="p-4 rounded-xl bg-[var(--surface-elev)] border border-[var(--border)] space-y-2 text-xs">
              <div class="flex justify-between items-center gap-2">
                <span class="font-bold" style="color:var(--cyan)">Q${i + 1}. ${esc(q)}</span>
                <button onclick="startVoiceInput('mock-a-${i}')" class="btn-ghost text-[11px] py-1 px-2.5 shrink-0"><i data-lucide="mic" class="w-3 h-3"></i> Speak</button>
              </div>
              <textarea id="mock-a-${i}" rows="2" class="input-field text-xs" placeholder="Type or speak your structured STAR answer..."></textarea>
            </div>`).join("")}
        </div>
        <button onclick="submitMockInterview('${esc(chosen)}')" class="btn-primary text-xs w-full py-2.5">Evaluate Interview Answers</button>
        <div id="mock-out"></div>
      </div>`;
  } else {
    body.innerHTML = `
      <div class="panel rounded-2xl p-6 max-w-3xl space-y-4">
        <div class="flex items-center justify-between">
          <div><h3 class="font-extrabold text-base">Timed Aptitude & CS Assessment</h3><p class="text-xs" style="color:var(--muted)">8 questions · 5-minute countdown · Auto-syncs to ML profile</p></div>
          <div id="quiz-clock" class="px-3 py-1.5 rounded-lg bg-[var(--surface-elev)] border border-[var(--border-strong)] mono font-extrabold text-sm" style="color:var(--cyan)">05:00</div>
        </div>
        <div class="space-y-3 max-h-[380px] overflow-y-auto pr-1">
          ${QUIZ_BANK.map((q, idx) => `
            <div class="p-3.5 rounded-xl bg-[var(--surface-elev)] border border-[var(--border)] text-xs">
              <div class="font-bold mb-2">Q${idx + 1}. ${esc(q.q)}</div>
              <div class="grid grid-cols-2 gap-1.5">
                ${q.opts.map((o, oi) => `<label class="flex items-center gap-2 p-1.5 rounded-lg hover:bg-sky-500/10 cursor-pointer"><input type="radio" name="q_${idx}" value="${oi}" /> <span>${esc(o)}</span></label>`).join("")}
              </div>
            </div>`).join("")}
        </div>
        <button onclick="gradeQuiz()" class="btn-primary text-xs w-full py-2.5">Submit & Grade Assessment</button>
        <div id="quiz-result"></div>
      </div>`;
    STATE.quizSeconds = 300;
    STATE.quizTimer = setInterval(() => {
      STATE.quizSeconds--;
      const m = String(Math.floor(Math.max(0, STATE.quizSeconds) / 60)).padStart(2, "0");
      const s = String(Math.max(0, STATE.quizSeconds) % 60).padStart(2, "0");
      const clk = document.getElementById("quiz-clock");
      if (clk) clk.textContent = `${m}:${s}`;
      if (STATE.quizSeconds <= 0) { clearInterval(STATE.quizTimer); gradeQuiz(); }
    }, 1000);
  }
}

function startVoiceInput(targetId) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return toast("Voice dictation requires Chrome or Edge.", "err");
  const rec = new SR(); rec.lang = "en-IN";
  toast("Listening... speak your answer now.", "info");
  rec.onresult = e => {
    const el = document.getElementById(targetId);
    if (el) el.value = (el.value ? el.value + " " : "") + e.results[0][0].transcript;
    toast("Voice captured.", "ok");
  };
  rec.onerror = () => toast("Microphone unavailable — please type.", "err");
  rec.start();
}

async function submitMockInterview(role) {
  const answers = [0, 1, 2].map(i => (document.getElementById(`mock-a-${i}`)?.value || ""));
  const res = await api("/api/student/mock-interview", { method: "POST", body: JSON.stringify({ role, answers }) });
  if (res.overall_score >= 75) launchConfetti();
  document.getElementById("mock-out").innerHTML = `
    <div class="p-4 rounded-xl bg-[var(--surface-elev)] border border-[var(--border-strong)] space-y-2.5 text-xs">
      <div class="flex justify-between items-center"><span class="font-extrabold text-sm">Evaluation (${esc(res.role)})</span><span class="chip chip-ok mono text-sm">${res.overall_score}/100</span></div>
      ${res.items.map(it => `<div class="p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--border)]"><strong class="mono">Q${it.q_num}: ${it.score}/100</strong> (${it.words} words) — ${esc(it.tip)}</div>`).join("")}
    </div>`;
}

async function uploadResumeFile() {
  const f = document.getElementById("res-file").files[0]; if (!f) return;
  const fd = new FormData(); fd.append("file", f);
  const jid = document.getElementById("ats-job-id").value;
  if (jid) fd.append("job_id", jid);
  try { showResumeResult(await api("/api/student/parse-resume", { method: "POST", body: fd })); } catch (e) { toast(e.message, "err"); }
}
async function parseResumeText() {
  const text = document.getElementById("res-text").value; if (!text.trim()) return toast("Paste text first.", "err");
  const jid = document.getElementById("ats-job-id").value;
  try { showResumeResult(await api("/api/student/parse-resume-text", { method: "POST", body: JSON.stringify({ text, job_id: jid ? Number(jid) : null }) })); } catch (e) { toast(e.message, "err"); }
}
function showResumeResult(res) {
  window._lastParsedSkills = res.skills;
  const jm = res.job_match;
  document.getElementById("res-output").innerHTML = `
    <div class="p-4 rounded-xl bg-[var(--surface-elev)] border border-emerald-500/35 space-y-3 text-xs">
      <div class="flex justify-between items-center">
        <div><div style="color:var(--muted)">General ATS Score</div><div class="text-2xl font-extrabold mono" style="color:var(--mint)">${res.ats_score}/100</div></div>
        ${jm ? `<div class="text-right"><div style="color:var(--muted)">Tailored for ${esc(jm.company)}</div><div class="text-2xl font-extrabold mono" style="color:var(--cyan)">${jm.ats_job_score}/100</div></div>` : ""}
      </div>
      <div><strong>Detected Skills:</strong> ${res.skills.map(s => `<span class="chip chip-ok">${esc(s)}</span>`).join("") || "None"}</div>
      ${jm && jm.missing_keywords.length ? `<div><strong style="color:var(--coral)">Missing Keywords for ${esc(jm.role)}:</strong> ${jm.missing_keywords.map(k => `<span class="chip chip-miss">${esc(k)}</span>`).join("")}</div>` : ""}
      ${res.skills.length ? `<button onclick="syncParsedSkills()" class="btn-primary text-xs w-full">Sync ${res.skills.length} Skill(s) to Profile</button>` : ""}
    </div>`;
}
async function syncParsedSkills() {
  const c = STATE.data.candidate;
  const merged = Array.from(new Set([...(c.skills || "").split(",").map(s => s.trim()).filter(Boolean), ...(window._lastParsedSkills || [])]));
  await api("/api/student/profile", { method: "POST", body: JSON.stringify({ ...c, skills: merged }) });
  toast("Skills synced to profile.", "ok"); await refreshRoleData();
}
function gradeQuiz() {
  if (STATE.quizTimer) { clearInterval(STATE.quizTimer); STATE.quizTimer = null; }
  let correct = 0;
  QUIZ_BANK.forEach((q, idx) => { const p = document.querySelector(`input[name="q_${idx}"]:checked`); if (p && Number(p.value) === q.ans) correct++; });
  const pct = Math.round((correct / QUIZ_BANK.length) * 100);
  if (pct >= 75) launchConfetti();
  window._lastQuizScore = pct;
  document.getElementById("quiz-result").innerHTML = `<div class="p-4 rounded-xl bg-[var(--surface-elev)] border border-[var(--border-strong)] space-y-2"><div class="font-extrabold text-sm mono">Score: ${correct}/${QUIZ_BANK.length} (${pct}/100)</div><button onclick="syncQuizScore()" class="btn-primary text-xs w-full">Sync ${pct}/100 to Profile & Recalculate ML</button></div>`;
}
async function syncQuizScore() {
  const c = STATE.data.candidate;
  const res = await api("/api/student/profile", { method: "POST", body: JSON.stringify({ ...c, aptitude_score: window._lastQuizScore, skills: (c.skills || "").split(",").filter(Boolean) }) });
  toast(`Aptitude updated. New readiness: ${res.placement_prob}%`, "ok"); await refreshRoleData();
}

function renderStudentApps(ws) {
  const d = STATE.data;
  const stages = ["Applied", "Shortlisted", "Interview", "Offer"];
  ws.innerHTML = `
    <div class="grid lg:grid-cols-12 gap-6">
      <div class="lg:col-span-7 space-y-3">
        <h3 class="font-extrabold text-base">Applications, Direct Chat & Signed Offers (${d.applications.length})</h3>
        ${d.applications.length ? d.applications.map(a => {
          const idx = stages.indexOf(a.status);
          return `
            <div class="panel rounded-xl p-4 space-y-2.5">
              <div class="flex justify-between items-start gap-2">
                <div><div class="font-bold text-sm">${esc(a.role)} — ${esc(a.company_name)}</div><div class="text-xs" style="color:var(--muted)">${esc(a.location)} · Applied ${esc(a.applied_at)}</div></div>
                <div class="flex gap-1.5">
                  <button onclick="openChatDrawer(${a.app_id}, '${esc(a.company_name)} — ${esc(a.role)}')" class="btn-ghost text-[11px] py-1 px-2.5"><i data-lucide="message-square" class="w-3 h-3"></i> Chat</button>
                  ${a.verify_code ? `<button onclick="openOfferModal('${esc(a.verify_code)}')" class="btn-primary text-[11px] py-1 px-2.5"><i data-lucide="award" class="w-3 h-3"></i> Signed Offer</button>` : ""}
                </div>
              </div>
              <div class="flex flex-wrap items-center gap-1.5">
                ${a.status === "Rejected" ? `<span class="chip chip-miss">Rejected</span>` : stages.map((st, i) => `
                  <span class="chip ${i < idx ? "chip-ok" : i === idx ? "bg-blue-600 text-white" : "chip-neutral"}">${st}</span>
                  ${i < stages.length - 1 ? `<span class="text-xs" style="color:var(--muted)">→</span>` : ""}`).join("")}
              </div>
            </div>`;
        }).join("") : `<div class="panel rounded-xl p-6 text-xs" style="color:var(--muted)">No applications submitted yet. Open Roles & Sandbox to apply.</div>`}
      </div>
      <div class="lg:col-span-5 space-y-3">
        <h3 class="font-extrabold text-base">Scheduled Interviews (${d.interviews.length})</h3>
        ${d.interviews.length ? d.interviews.map(i => `
          <div class="panel rounded-xl p-4 border-l-4 border-sky-400 space-y-1.5">
            <div class="font-bold text-sm">${esc(i.company_name)} — ${esc(i.role)}</div>
            <div class="text-xs mono font-semibold" style="color:var(--cyan)">${esc(i.scheduled_date)} · ${esc(i.scheduled_time)} · ${esc(i.mode)}</div>
            ${i.notes ? `<div class="text-xs" style="color:var(--muted)">${esc(i.notes)}</div>` : ""}
            ${i.meeting_link ? `<a href="${esc(i.meeting_link)}" target="_blank" class="inline-block text-xs font-bold hover:underline" style="color:var(--mint)">Join Meeting Link →</a>` : ""}
          </div>`).join("") : `<div class="panel rounded-xl p-6 text-xs" style="color:var(--muted)">No interviews scheduled yet.</div>`}
      </div>
    </div>`;
}

function renderStudentProfile(ws) {
  const c = STATE.data.candidate || { branch: "BCA (AI & ML)", cgpa: 7.8, backlogs: 0, internships: 1, certifications: 2, projects_count: 2, communication_score: 7.2, extracurricular_score: 6.5, aptitude_score: 72, skills: "Python,SQL" };
  const activeSkills = new Set((c.skills || "").split(",").map(s => s.trim()).filter(Boolean));
  ws.innerHTML = `
    <form onsubmit="saveStudentProfile(event)" class="panel rounded-2xl p-6 max-w-3xl mx-auto space-y-4">
      <h3 class="font-extrabold text-base">Academic & Technical Skill Profile</h3>
      <div class="grid sm:grid-cols-3 gap-4 text-xs">
        <div><label style="color:var(--muted)">Program</label><input id="p-branch" class="input-field mt-1" value="${esc(c.branch)}" /></div>
        <div><label style="color:var(--muted)">CGPA (5-10)</label><input id="p-cgpa" type="number" step="0.01" min="5" max="10" class="input-field mt-1 mono" value="${c.cgpa}" /></div>
        <div><label style="color:var(--muted)">Active Backlogs</label><input id="p-bl" type="number" min="0" max="10" class="input-field mt-1 mono" value="${c.backlogs}" /></div>
        <div><label style="color:var(--muted)">Internships</label><input id="p-int" type="number" min="0" max="10" class="input-field mt-1 mono" value="${c.internships}" /></div>
        <div><label style="color:var(--muted)">Certifications</label><input id="p-cert" type="number" min="0" max="15" class="input-field mt-1 mono" value="${c.certifications}" /></div>
        <div><label style="color:var(--muted)">Projects Built</label><input id="p-proj" type="number" min="0" max="15" class="input-field mt-1 mono" value="${c.projects_count}" /></div>
        <div><label style="color:var(--muted)">Communication (1-10)</label><input id="p-comm" type="number" step="0.1" min="1" max="10" class="input-field mt-1 mono" value="${c.communication_score}" /></div>
        <div><label style="color:var(--muted)">Extracurricular (1-10)</label><input id="p-ext" type="number" step="0.1" min="1" max="10" class="input-field mt-1 mono" value="${c.extracurricular_score}" /></div>
        <div><label style="color:var(--muted)">Aptitude (0-100)</label><input id="p-apt" type="number" step="1" min="0" max="100" class="input-field mt-1 mono" value="${c.aptitude_score}" /></div>
      </div>
      <div>
        <label class="text-xs block mb-2" style="color:var(--muted)">Technical Skills</label>
        <div class="flex flex-wrap gap-1.5">
          ${STATE.meta.skills_catalog.map(sk => `<label class="cursor-pointer"><input type="checkbox" class="p-skill hidden peer" value="${esc(sk)}" ${activeSkills.has(sk) ? "checked" : ""} /><span class="px-3 py-1 rounded-full text-xs font-semibold border border-[var(--border)] peer-checked:bg-blue-600 peer-checked:text-white inline-block transition">${esc(sk)}</span></label>`).join("")}
        </div>
      </div>
      <button type="submit" class="btn-primary w-full py-2.5">Save Profile & Recalculate Ensemble</button>
    </form>`;
}

async function saveStudentProfile(e) {
  e.preventDefault();
  const skills = Array.from(document.querySelectorAll(".p-skill:checked")).map(el => el.value);
  const res = await api("/api/student/profile", {
    method: "POST",
    body: JSON.stringify({
      branch: document.getElementById("p-branch").value, cgpa: parseFloat(document.getElementById("p-cgpa").value),
      backlogs: parseInt(document.getElementById("p-bl").value), internships: parseInt(document.getElementById("p-int").value),
      certifications: parseInt(document.getElementById("p-cert").value), projects_count: parseInt(document.getElementById("p-proj").value),
      communication_score: parseFloat(document.getElementById("p-comm").value), extracurricular_score: parseFloat(document.getElementById("p-ext").value),
      aptitude_score: parseFloat(document.getElementById("p-apt").value), skills,
    }),
  });
  toast(`Profile saved. Ensemble readiness: ${res.placement_prob}%`, "ok");
  await refreshRoleData(); setTab("s_overview");
}


// =========================================================================
// RECRUITER STUDIO
// =========================================================================
function renderCompanyOverview(ws) {
  const d = STATE.data;
  if (!d.approved) {
    ws.innerHTML = `<div class="panel rounded-2xl p-6 border-l-4 border-amber-400 text-sm">Your company account is pending Placement Cell approval before posting roles.</div>`;
    return;
  }
  const inPipe = d.applications.filter(a => ["Shortlisted", "Interview"].includes(a.status)).length;
  const offers = d.applications.filter(a => a.status === "Offer").length;
  const convRate = d.applications.length ? Math.round(((inPipe + offers) / d.applications.length) * 100) : 0;
  const avgProb = d.applications.length ? Math.round((d.applications.reduce((s, a) => s + Number(a.placement_prob || 0), 0) / d.applications.length) * 100) : 0;

  const topTalentMap = new Map();
  d.jobs.forEach(j => {
    (j.eligible_candidates || []).forEach(c => {
      if (!topTalentMap.has(c.email) || c.final_score > topTalentMap.get(c.email).final_score) {
        topTalentMap.set(c.email, { ...c, target_role: j.role });
      }
    });
  });
  const topTalent = Array.from(topTalentMap.values()).sort((a, b) => b.final_score - a.final_score).slice(0, 3);

  ws.innerHTML = `
    <div class="space-y-6">
      <div class="hero-surface rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div class="space-y-1">
          <span class="chip chip-ok">Verified Campus Recruiter</span>
          <h2 class="text-2xl sm:text-3xl font-extrabold tracking-tight">${esc(STATE.user.full_name)}</h2>
          <p class="text-xs sm:text-sm" style="color:var(--muted)">${d.jobs.length} active role(s) · Shortlist conversion <strong class="mono" style="color:var(--mint)">${convRate}%</strong> · Avg applicant readiness <strong class="mono" style="color:var(--cyan)">${avgProb}%</strong></p>
        </div>
        <div class="flex flex-wrap gap-2">
          <button onclick="setTab('c_kanban')" class="btn-primary text-xs py-2.5 px-4"><i data-lucide="kanban" class="w-3.5 h-3.5"></i> Open Kanban Desk</button>
          <button onclick="setTab('c_post')" class="btn-ghost text-xs py-2.5 px-4"><i data-lucide="plus-circle" class="w-3.5 h-3.5"></i> Post Role (JD Auto-Fill)</button>
        </div>
      </div>

      <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="panel spotlight rounded-xl p-4 flex items-center justify-between"><div><div class="text-[10px] uppercase font-bold" style="color:var(--muted)">Active Roles</div><div class="text-2xl font-extrabold mono mt-0.5">${d.jobs.length}</div></div>${sparklineSVG([1,2,2,d.jobs.length], "#2563EB")}</div>
        <div class="panel spotlight rounded-xl p-4 flex items-center justify-between"><div><div class="text-[10px] uppercase font-bold" style="color:var(--muted)">Applicants</div><div class="text-2xl font-extrabold mono mt-0.5">${d.applications.length}</div></div>${sparklineSVG([3,7,11,d.applications.length], "#38BDF8")}</div>
        <div class="panel spotlight rounded-xl p-4 flex items-center justify-between"><div><div class="text-[10px] uppercase font-bold" style="color:var(--muted)">In Pipeline</div><div class="text-2xl font-extrabold mono mt-0.5">${inPipe}</div></div>${sparklineSVG([1,2,inPipe,inPipe], "#F59E0B")}</div>
        <div class="panel spotlight rounded-xl p-4 flex items-center justify-between"><div><div class="text-[10px] uppercase font-bold" style="color:var(--muted)">Signed Offers</div><div class="text-2xl font-extrabold mono mt-0.5">${offers}</div></div>${sparklineSVG([0,1,offers,offers], "#2EE59D")}</div>
      </div>

      ${topTalent.length ? `
        <div class="panel rounded-2xl p-5 space-y-3">
          <div class="flex items-center justify-between">
            <div><h3 class="font-extrabold text-sm">AI-Recommended Top Campus Talent (from ${d.total_campus_students} Students)</h3><p class="text-xs" style="color:var(--muted)">Highest match-score students across your open roles</p></div>
            <button onclick="setTab('c_talent')" class="text-xs font-bold hover:underline" style="color:var(--cyan)">Full Ranked Shortlist →</button>
          </div>
          <div class="grid md:grid-cols-3 gap-3">
            ${topTalent.map((t, idx) => `
              <div class="p-4 rounded-xl bg-[var(--surface-elev)] border ${idx === 0 ? "border-emerald-400/50" : "border-[var(--border)]"} space-y-2 text-xs">
                <div class="flex justify-between items-center">
                  <div class="font-extrabold text-sm">${esc(t.name)} ${t.verified ? `<span style="color:var(--mint)" title="Verified">✓</span>` : ""}</div>
                  <span class="chip chip-ok mono">Score ${t.final_score}</span>
                </div>
                <div style="color:var(--muted)">Best fit: <strong style="color:var(--text)">${esc(t.target_role)}</strong> · CGPA <strong class="mono">${t.cgpa}</strong> · ML <strong class="mono" style="color:var(--cyan)">${t.prob_percent}%</strong></div>
                <div>${(t.matched_skills || []).slice(0, 3).map(s => `<span class="chip chip-ok">${esc(s)}</span>`).join("")}${t.matched_skills.length > 3 ? `<span class="chip chip-neutral">+${t.matched_skills.length - 3}</span>` : ""}</div>
              </div>`).join("")}
          </div>
        </div>` : ""}

      <div class="grid lg:grid-cols-2 gap-5">
        <div class="panel rounded-2xl p-5"><h3 class="font-extrabold text-sm mb-3">Applicants by Role</h3><div class="h-60"><canvas id="c-bar"></canvas></div></div>
        <div class="panel rounded-2xl p-5"><h3 class="font-extrabold text-sm mb-3">Hiring Pipeline Funnel</h3><div class="h-60"><canvas id="c-donut"></canvas></div></div>
      </div>

      <div class="panel rounded-2xl p-5">
        <h3 class="font-extrabold text-sm mb-3">Scheduled Interviews (${d.interviews.length})</h3>
        ${d.interviews.length ? `<div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">${d.interviews.map(i => `
          <div class="p-3.5 rounded-xl bg-[var(--surface-elev)] border border-[var(--border)] text-xs">
            <div class="font-bold">${esc(i.candidate_name)} · <span style="color:var(--cyan)">${esc(i.role)}</span></div>
            <div class="mono text-[11px] mt-1" style="color:var(--muted)">${esc(i.scheduled_date)} · ${esc(i.scheduled_time)} · ${esc(i.mode)}</div>
          </div>`).join("")}</div>` : `<div class="text-xs" style="color:var(--muted)">No interviews scheduled yet. Click any card on the Kanban board to schedule.</div>`}
      </div>
    </div>`;

  const cc = chartColors();
  const byRole = {}; d.applications.forEach(a => { byRole[a.role] = (byRole[a.role] || 0) + 1; });
  makeChart("cbar", "c-bar", {
    type: "bar",
    data: { labels: Object.keys(byRole), datasets: [{ data: Object.values(byRole), backgroundColor: cc.azure, borderRadius: 6 }] },
    options: { responsive: true, maintainAspectRatio: false, scales: { x: { ticks: { color: cc.text } }, y: { grid: { color: cc.grid }, ticks: { color: cc.muted, stepSize: 1 } } }, plugins: { legend: { display: false } } },
  });
  const stages = ["Applied", "Shortlisted", "Interview", "Offer", "Rejected"];
  makeChart("cdonut", "c-donut", {
    type: "doughnut",
    data: { labels: stages, datasets: [{ data: stages.map(s => d.applications.filter(a => a.status === s).length), backgroundColor: [cc.azure, cc.cyan, cc.amber, cc.mint, cc.coral], borderWidth: 0 }] },
    options: { responsive: true, maintainAspectRatio: false, cutout: "64%", plugins: { legend: { position: "bottom", labels: { color: cc.text, font: { size: 11 } } } } },
  });
}

function renderCompanyKanban(ws) {
  const d = STATE.data;
  if (!d.approved) return renderCompanyOverview(ws);
  if (!d.jobs.length) { ws.innerHTML = `<div class="panel rounded-2xl p-6 text-sm" style="color:var(--muted)">Post a role first.</div>`; return; }
  const job = d.jobs.find(j => j.id === STATE.selectedJobId) || d.jobs[0];
  STATE.selectedJobId = job.id;
  const cols = ["Applied", "Shortlisted", "Interview", "Offer", "Rejected"];

  ws.innerHTML = `
    <div class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-2.5">
          <select onchange="STATE.selectedJobId=Number(this.value); renderActiveTab()" class="input-field text-xs font-bold w-64">
            ${d.jobs.map(j => `<option value="${j.id}" ${j.id === job.id ? "selected" : ""}>${esc(j.role)} (${esc(j.status)})</option>`).join("")}
          </select>
          <button onclick="toggleJobStatus(${job.id}, '${job.status === "Open" ? "Closed" : "Open"}')" class="btn-ghost text-xs">${job.status === "Open" ? "Close Role" : "Reopen Role"}</button>
        </div>
        <div class="text-xs" style="color:var(--muted)">Drag cards to move stages (5s Undo active). Click <strong>Inspect</strong> for AI questions, scheduler & chat.</div>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-3">
        ${cols.map(col => {
          const cards = job.applications.filter(a => a.status === col);
          return `
            <div class="kanban-col" ondragover="event.preventDefault(); this.classList.add('drag-over')" ondragleave="this.classList.remove('drag-over')" ondrop="dropKanban(event, '${col}', this)">
              <div class="flex items-center justify-between mb-3 px-1">
                <span class="text-[11px] font-extrabold uppercase tracking-wider">${col}</span>
                <span class="chip chip-info mono">${cards.length}</span>
              </div>
              <div class="space-y-2.5">
                ${cards.map(a => `
                  <div draggable="true" ondragstart="event.dataTransfer.setData('text/plain', '${a.app_id}')" class="kanban-card panel spotlight rounded-xl p-3 space-y-2">
                    <div class="font-bold text-xs flex items-center justify-between gap-1">
                      <span class="truncate">${esc(a.name)}</span>
                      ${a.verified ? `<span style="color:var(--mint)" title="Placement Cell Verified">✓</span>` : ""}
                    </div>
                    <div class="text-[11px] mono" style="color:var(--muted)">CGPA ${a.cgpa} · ML <strong style="color:var(--cyan)">${Math.round(a.placement_prob * 100)}%</strong></div>
                    <div class="flex flex-wrap gap-1 pt-1">
                      <button onclick="openCandidateInspector(${a.app_id})" class="btn-ghost text-[10px] py-1 px-2"><i data-lucide="panel-right-open" class="w-3 h-3"></i> Inspect</button>
                      <button onclick="openChatDrawer(${a.app_id}, '${esc(a.name)} — ${esc(job.role)}')" class="btn-ghost text-[10px] py-1 px-2"><i data-lucide="message-square" class="w-3 h-3"></i> Chat</button>
                      ${a.verify_code ? `<button onclick="openOfferModal('${esc(a.verify_code)}')" class="btn-primary text-[10px] py-1 px-2">Offer</button>` : ""}
                    </div>
                  </div>`).join("")}
              </div>
            </div>`;
        }).join("")}
      </div>
    </div>`;
}

// Slide-Over Candidate Inspector Drawer (Profile + AI Questions + Interview Scheduler in one clean panel!)
async function openCandidateInspector(appId) {
  const job = STATE.data.jobs.find(j => j.id === STATE.selectedJobId);
  const a = job ? job.applications.find(x => x.app_id === appId) : null;
  if (!a) return;
  document.getElementById("insp-title").textContent = `${a.name} — ${job.role}`;
  document.getElementById("inspector-drawer").classList.remove("hidden");
  const body = document.getElementById("insp-body");
  body.innerHTML = `
    <div class="p-4 rounded-xl bg-[var(--surface-elev)] border border-[var(--border)] space-y-2.5">
      <div class="flex justify-between items-center">
        <div><div class="font-extrabold text-sm">${esc(a.name)} ${a.verified ? `<span class="chip chip-ok text-[10px]">Verified</span>` : ""}</div><div class="text-[11px]" style="color:var(--muted)">${esc(a.branch)} · ${esc(a.email)}</div></div>
        <div class="text-right"><div class="text-[10px]" style="color:var(--muted)">ML Readiness</div><div class="text-xl font-extrabold mono" style="color:var(--mint)">${Math.round(a.placement_prob * 100)}%</div></div>
      </div>
      <div class="grid grid-cols-3 gap-2 mono text-[11px]">
        <div class="p-2 rounded bg-[var(--surface)] border border-[var(--border)]">CGPA <strong>${a.cgpa}</strong></div>
        <div class="p-2 rounded bg-[var(--surface)] border border-[var(--border)]">Projects <strong>${a.projects_count}</strong></div>
        <div class="p-2 rounded bg-[var(--surface)] border border-[var(--border)]">Aptitude <strong>${a.aptitude_score}</strong></div>
      </div>
      <div>${(a.skills || "").split(",").filter(Boolean).map(s => `<span class="chip chip-info">${esc(s)}</span>`).join("")}</div>
      <div class="flex gap-2 pt-1">
        <button onclick="openChatDrawer(${a.app_id}, '${esc(a.name)} — ${esc(job.role)}')" class="btn-ghost text-xs flex-1"><i data-lucide="message-square" class="w-3.5 h-3.5"></i> Open Chat</button>
        ${a.verify_code ? `<button onclick="openOfferModal('${esc(a.verify_code)}')" class="btn-primary text-xs flex-1"><i data-lucide="award" class="w-3.5 h-3.5"></i> View Signed Offer</button>` : `<button onclick="moveAppStage(${a.app_id}, 'Offer'); document.getElementById('inspector-drawer').classList.add('hidden')" class="btn-primary text-xs flex-1">Issue Signed Offer</button>`}
      </div>
    </div>

    <form onsubmit="submitInspectorInterview(event, ${a.app_id})" class="p-4 rounded-xl bg-[var(--surface-elev)] border border-[var(--border)] space-y-2.5">
      <div class="font-extrabold text-xs uppercase tracking-wider" style="color:var(--cyan)">Schedule Campus Interview</div>
      <div class="grid grid-cols-2 gap-2">
        <input id="insp-date" type="date" required class="input-field text-xs" value="2026-12-10" />
        <input id="insp-time" type="text" required class="input-field text-xs" value="11:30 AM" />
      </div>
      <select id="insp-mode" class="input-field text-xs"><option>Online (Google Meet)</option><option>Online (MS Teams)</option><option>On-Campus (Placement Block)</option></select>
      <input id="insp-link" type="text" class="input-field text-xs" value="https://meet.google.com/pw-tech-round" />
      <input id="insp-notes" type="text" class="input-field text-xs" placeholder="Round focus (DSA, SQL, Project Walkthrough)" />
      <button type="submit" class="btn-primary text-xs w-full py-2">Confirm Interview & Email Student</button>
    </form>

    <div id="insp-ai-qs" class="p-4 rounded-xl bg-[var(--surface-elev)] border border-[var(--border)] space-y-2">
      <div style="color:var(--muted)">Generating AI technical questions...</div>
    </div>`;
  lucide.createIcons();
  try {
    const res = await api(`/api/company/interview-questions/${appId}`);
    document.getElementById("insp-ai-qs").innerHTML = `
      <div class="font-extrabold text-xs uppercase tracking-wider" style="color:var(--mint)">AI-Generated Technical Questions</div>
      ${res.questions.map(q => `<div class="p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--border)]"><span class="chip chip-info">${esc(q.topic)}</span> ${esc(q.question)}</div>`).join("")}`;
  } catch (_) {}
}

async function submitInspectorInterview(e, appId) {
  e.preventDefault();
  try {
    await api("/api/company/interviews", {
      method: "POST",
      body: JSON.stringify({
        application_id: appId,
        scheduled_date: document.getElementById("insp-date").value,
        scheduled_time: document.getElementById("insp-time").value,
        mode: document.getElementById("insp-mode").value,
        meeting_link: document.getElementById("insp-link").value,
        notes: document.getElementById("insp-notes").value,
      }),
    });
    document.getElementById("inspector-drawer").classList.add("hidden");
    toast("Interview scheduled, emailed & synced live.", "ok");
    await refreshRoleData(); renderActiveTab();
  } catch (err) { toast(err.message, "err"); }
}

async function dropKanban(e, status, colEl) {
  e.preventDefault(); colEl.classList.remove("drag-over");
  const appId = Number(e.dataTransfer.getData("text/plain"));
  if (appId) await moveAppStage(appId, status);
}

async function moveAppStage(appId, status, isUndo = false) {
  try {
    const res = await api(`/api/company/applications/${appId}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
    if (status === "Offer") {
      launchConfetti();
      toast(`Signed Offer (${res.verify_code}) issued & synced live.`, "ok");
    } else if (!isUndo && res.prev_status && res.prev_status !== status) {
      toast(`Moved to ${status}.`, "ok", () => moveAppStage(appId, res.prev_status, true));
    } else {
      toast(`Status restored to ${status}.`, "info");
    }
    await refreshRoleData(); renderActiveTab();
  } catch (e) { toast(e.message, "err"); }
}

async function toggleJobStatus(jobId, status) {
  await api(`/api/company/jobs/${jobId}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
  toast(`Role marked as ${status}.`, "ok"); await refreshRoleData(); renderActiveTab();
}

function renderCompanyTalent(ws) {
  const d = STATE.data;
  if (!d.approved) return renderCompanyOverview(ws);
  if (!d.jobs.length) { ws.innerHTML = `<div class="panel rounded-2xl p-6 text-sm" style="color:var(--muted)">Post a role first.</div>`; return; }
  const job = d.jobs.find(j => j.id === STATE.selectedJobId) || d.jobs[0];
  STATE.selectedJobId = job.id;
  const elig = job.eligible_candidates;

  ws.innerHTML = `
    <div class="space-y-5">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <select onchange="STATE.selectedJobId=Number(this.value); renderActiveTab()" class="input-field text-xs font-bold w-64">
          ${d.jobs.map(j => `<option value="${j.id}" ${j.id === job.id ? "selected" : ""}>${esc(j.role)} (${j.eligible_candidates.length} matches)</option>`).join("")}
        </select>
        <div class="flex gap-2">
          <button onclick="STATE.tableCompact=!STATE.tableCompact; renderActiveTab()" class="btn-ghost text-xs">${STATE.tableCompact ? "Comfortable Rows" : "Compact Density"}</button>
          ${elig.length ? `<button onclick="downloadShortlistCSV()" class="btn-primary text-xs"><i data-lucide="download" class="w-3.5 h-3.5"></i> Export CSV</button>` : ""}
        </div>
      </div>

      ${elig.length >= 2 ? `
        <div class="panel rounded-2xl p-5">
          <h3 class="font-extrabold text-sm mb-3">Top-3 Side-by-Side Candidate Comparison</h3>
          <div class="grid md:grid-cols-3 gap-4">
            ${elig.slice(0, 3).map((r, idx) => `
              <div class="p-4 rounded-xl bg-[var(--surface-elev)] border ${idx === 0 ? "border-emerald-400/50" : "border-[var(--border)]"} space-y-2 text-xs">
                <div class="flex justify-between items-center"><span class="font-extrabold text-sm">${esc(r.name)} ${r.verified ? "✓" : ""}</span><span class="chip chip-ok mono">#${idx + 1}</span></div>
                <div class="grid grid-cols-2 gap-1.5 mono text-[11px]" style="color:var(--muted)">
                  <div>Score: <strong style="color:var(--mint)">${r.final_score}</strong></div>
                  <div>ML Prob: <strong style="color:var(--cyan)">${r.prob_percent}%</strong></div>
                  <div>CGPA: <strong style="color:var(--text)">${r.cgpa}</strong></div><div>Projects: <strong style="color:var(--text)">${r.projects_count}</strong></div>
                  <div>Aptitude: <strong style="color:var(--text)">${r.aptitude_score}</strong></div><div>Comm: <strong style="color:var(--text)">${r.communication_score}/10</strong></div>
                </div>
              </div>`).join("")}
          </div>
        </div>` : ""}

      <div class="panel rounded-2xl p-5 overflow-x-auto">
        <h3 class="font-extrabold text-sm mb-3">Ranked Eligible Students (${elig.length} of ${d.total_campus_students})</h3>
        <table class="w-full text-xs text-left ${STATE.tableCompact ? "density-compact" : ""}">
          <thead class="border-b border-[var(--border)]" style="color:var(--muted)"><tr><th class="py-2">Student</th><th>Program</th><th>CGPA</th><th>Skills Matched</th><th>ML Readiness</th><th>Match Score</th></tr></thead>
          <tbody class="divide-y divide-[var(--border)]">
            ${elig.map(r => `
              <tr>
                <td class="py-2.5 font-bold">${esc(r.name)} ${r.verified ? `<span class="chip chip-ok text-[10px]">Verified</span>` : ""}<div class="text-[10px] font-normal" style="color:var(--muted)">${esc(r.email)}</div></td>
                <td style="color:var(--muted)">${esc(r.branch)}</td><td class="mono">${r.cgpa}</td>
                <td>${r.matched_skills.slice(0, 3).map(s => `<span class="chip chip-ok">${esc(s)}</span>`).join("")}${r.matched_skills.length > 3 ? `<span class="chip chip-neutral">+${r.matched_skills.length - 3}</span>` : ""}</td>
                <td class="mono font-bold" style="color:var(--cyan)">${r.prob_percent}%</td>
                <td class="mono font-extrabold text-sm" style="color:var(--mint)">${r.final_score}</td>
              </tr>`).join("")}
          </tbody>
        </table>
      </div>
    </div>`;
}
function downloadShortlistCSV() {
  const job = STATE.data.jobs.find(j => j.id === STATE.selectedJobId); if (!job) return;
  const rows = [["Name", "Email", "Branch", "CGPA", "ML_Prob_%", "Match_Score"]];
  job.eligible_candidates.forEach(r => rows.push([r.name, r.email, r.branch, r.cgpa, r.prob_percent, r.final_score]));
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([rows.map(r => r.join(",")).join("\n")], { type: "text/csv" }));
  a.download = `${job.role.replace(/\s+/g, "_")}_Shortlist.csv`; a.click();
}

function renderCompanyPost(ws) {
  if (!STATE.data.approved) return renderCompanyOverview(ws);
  ws.innerHTML = `
    <div class="grid lg:grid-cols-12 gap-6">
      <div class="lg:col-span-8 space-y-5">
        <!-- Paste-JD Auto-Filler -->
        <div class="panel rounded-2xl p-5 space-y-3">
          <div class="flex items-center justify-between">
            <div><div class="text-[10px] uppercase tracking-wider font-bold" style="color:var(--cyan)">Smart Intake</div><h3 class="font-extrabold text-sm">Paste Job Description to Auto-Fill</h3></div>
          </div>
          <textarea id="jd-paste-box" rows="2" class="input-field text-xs" placeholder="Example: Hiring 6 Junior ML Engineers in Bengaluru with min 7.5 CGPA skilled in Python, Machine Learning, SQL, and Docker..."></textarea>
          <button type="button" onclick="autoFillFromJD()" class="btn-ghost text-xs"><i data-lucide="wand-2" class="w-3.5 h-3.5" style="color:var(--mint)"></i> Extract Role, CGPA & Skills</button>
        </div>

        <form onsubmit="submitNewJob(event)" class="panel rounded-2xl p-6 space-y-4">
          <h3 class="font-extrabold text-base">Publish New Campus Role</h3>
          <div class="grid sm:grid-cols-2 gap-4 text-xs">
            <div><label style="color:var(--muted)">Job Role</label><input id="j-role" required class="input-field mt-1" placeholder="e.g. Junior AI Engineer" /></div>
            <div><label style="color:var(--muted)">Location</label><input id="j-loc" class="input-field mt-1" value="Bengaluru" /></div>
            <div><label style="color:var(--muted)">Openings</label><input id="j-open" type="number" min="1" class="input-field mt-1 mono" value="6" /></div>
            <div><label style="color:var(--muted)">Campus Drive Date</label><input id="j-date" type="date" class="input-field mt-1" value="2026-12-20" /></div>
            <div><label style="color:var(--muted)">Min CGPA: <strong id="j-cgpa-v" class="mono" style="color:var(--cyan)">7.0</strong></label><input id="j-cgpa" type="range" min="5.5" max="9.5" step="0.1" value="7.0" oninput="previewTalentPool()" class="pw-range mt-2" /></div>
            <div><label style="color:var(--muted)">Min Aptitude: <strong id="j-apt-v" class="mono" style="color:var(--cyan)">60</strong></label><input id="j-apt" type="range" min="40" max="90" step="2" value="60" oninput="previewTalentPool()" class="pw-range mt-2" /></div>
            <div><label style="color:var(--muted)">Min Internships</label><input id="j-int" type="number" min="0" value="1" oninput="previewTalentPool()" class="input-field mt-1 mono" /></div>
            <div><label style="color:var(--muted)">Min Projects</label><input id="j-proj" type="number" min="0" value="2" oninput="previewTalentPool()" class="input-field mt-1 mono" /></div>
            <div><label style="color:var(--muted)">Min Certifications</label><input id="j-cert" type="number" min="0" value="1" oninput="previewTalentPool()" class="input-field mt-1 mono" /></div>
            <div><label style="color:var(--muted)">Min Communication (1-10)</label><input id="j-comm" type="number" step="0.1" value="6.0" oninput="previewTalentPool()" class="input-field mt-1 mono" /></div>
          </div>
          <div>
            <label class="text-xs block mb-2" style="color:var(--muted)">Required Skills (live updates Talent Pool)</label>
            <div class="flex flex-wrap gap-1.5">
              ${STATE.meta.skills_catalog.map(sk => `<label class="cursor-pointer"><input type="checkbox" class="j-skill hidden peer" value="${esc(sk)}" onchange="previewTalentPool()" /><span class="px-2.5 py-1 rounded-full text-xs font-semibold border border-[var(--border)] peer-checked:bg-blue-600 peer-checked:text-white inline-block">${esc(sk)}</span></label>`).join("")}
            </div>
          </div>
          <div><label class="text-xs" style="color:var(--muted)">Description</label><textarea id="j-desc" rows="2" class="input-field mt-1 text-xs"></textarea></div>
          <button type="submit" class="btn-primary w-full py-2.5">Publish Role & Notify Eligible Students</button>
        </form>
      </div>

      <div class="lg:col-span-4 space-y-4">
        <div class="panel rounded-2xl p-6 space-y-4 border-t-2 border-sky-400 lg:sticky lg:top-4">
          <div>
            <span class="chip chip-info">Reverse What-If AI</span>
            <h3 class="font-extrabold text-base mt-1">Live Campus Talent Pool</h3>
            <p class="text-xs" style="color:var(--muted)">Qualifying students out of ${STATE.data.total_campus_students} update in real time as you adjust cutoffs.</p>
          </div>
          <div class="text-center p-5 rounded-xl bg-[var(--surface-elev)] border border-[var(--border)]">
            <div id="pool-count" class="text-4xl font-extrabold mono" style="color:var(--mint)">—</div>
            <div id="pool-sub" class="text-xs mt-1" style="color:var(--muted)">Qualifying students</div>
          </div>
          <div id="pool-names" class="text-xs space-y-1"></div>
        </div>
      </div>
    </div>`;
  previewTalentPool();
}

async function autoFillFromJD() {
  const txt = document.getElementById("jd-paste-box").value.trim();
  if (!txt) return toast("Paste a job description paragraph first.", "err");
  const res = await api("/api/company/parse-jd", { method: "POST", body: JSON.stringify({ jd_text: txt }) });
  document.getElementById("j-role").value = res.role;
  document.getElementById("j-loc").value = res.location;
  document.getElementById("j-open").value = res.openings;
  document.getElementById("j-cgpa").value = res.min_cgpa;
  document.getElementById("j-desc").value = txt;
  const set = new Set(res.required_skills);
  document.querySelectorAll(".j-skill").forEach(cb => { cb.checked = set.has(cb.value); });
  previewTalentPool();
  toast(`Auto-filled "${res.role}" with ${res.required_skills.length} extracted skills.`, "ok");
}

async function previewTalentPool() {
  const cg = parseFloat(document.getElementById("j-cgpa").value);
  const ap = parseFloat(document.getElementById("j-apt").value);
  document.getElementById("j-cgpa-v").textContent = cg.toFixed(1);
  document.getElementById("j-apt-v").textContent = ap;
  const skills = Array.from(document.querySelectorAll(".j-skill:checked")).map(el => el.value);
  try {
    const res = await api("/api/company/preview-talent-pool", {
      method: "POST",
      body: JSON.stringify({
        min_cgpa: cg, min_aptitude: ap,
        min_internships: parseInt(document.getElementById("j-int").value || 0),
        min_certifications: parseInt(document.getElementById("j-cert").value || 0),
        min_projects: parseInt(document.getElementById("j-proj").value || 0),
        min_communication: parseFloat(document.getElementById("j-comm").value || 5),
        required_skills: skills,
      }),
    });
    document.getElementById("pool-count").textContent = res.eligible_count;
    document.getElementById("pool-sub").textContent = `${res.pct}% of ${res.total_students} students qualify`;
    document.getElementById("pool-names").innerHTML = res.top_names.length
      ? `<div class="font-bold mb-1" style="color:var(--muted)">Top Qualifying Students:</div>` + res.top_names.map(n => `<div class="py-0.5">${esc(n)}</div>`).join("")
      : `<div style="color:var(--amber)">Criteria too strict — try lowering Min CGPA or skills.</div>`;
  } catch (_) {}
}

async function submitNewJob(e) {
  e.preventDefault();
  const skills = Array.from(document.querySelectorAll(".j-skill:checked")).map(el => el.value);
  const res = await api("/api/company/jobs", {
    method: "POST",
    body: JSON.stringify({
      role: document.getElementById("j-role").value, location: document.getElementById("j-loc").value,
      openings: parseInt(document.getElementById("j-open").value), drive_date: document.getElementById("j-date").value,
      min_cgpa: parseFloat(document.getElementById("j-cgpa").value), min_internships: parseInt(document.getElementById("j-int").value),
      min_certifications: parseInt(document.getElementById("j-cert").value), min_projects: parseInt(document.getElementById("j-proj").value),
      min_communication: parseFloat(document.getElementById("j-comm").value), min_aptitude: parseFloat(document.getElementById("j-apt").value),
      required_skills: skills, description: document.getElementById("j-desc").value,
    }),
  });
  toast(`Role posted. ${res.notified} eligible student(s) notified.`, "ok");
  await refreshRoleData(); STATE.selectedJobId = res.job_id; setTab("c_talent");
}

// =========================================================================
// PLACEMENT CELL (ADMIN) COMMAND CENTER
// =========================================================================
function renderAdminOverview(ws) {
  const d = STATE.data, k = d.kpis, readiness = d.campus_readiness || 0;
  const maxSankey = Math.max(1, ...(d.sankey || []).map(s => s.count));
  const latestAudit = (d.audit_logs || [])[0];

  ws.innerHTML = `
    <div class="space-y-6">
      <!-- Live Campus Activity Pulse Ticker -->
      ${latestAudit ? `
        <div class="panel rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
          <div class="flex items-center gap-2 truncate">
            <span class="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0"></span>
            <span class="font-bold uppercase tracking-wider text-[10px]" style="color:var(--mint)">Live Pulse</span>
            <span class="truncate"><strong>${esc(latestAudit.actor)}</strong> — ${esc(latestAudit.action)} <span style="color:var(--muted)">(${esc(latestAudit.details)})</span></span>
          </div>
          <span class="mono text-[10px] shrink-0" style="color:var(--muted)">${esc(latestAudit.created_at)}</span>
        </div>` : ""}

      <div class="hero-surface rounded-2xl p-6 flex flex-wrap items-center justify-between gap-5">
        <div class="space-y-2 max-w-xl">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="chip chip-ok mono">Campus Readiness: ${readiness}%</span>
            <span class="chip chip-miss mono">${d.at_risk_count} At-Risk</span>
            <span class="chip chip-info">${esc(d.drift.overall)}</span>
            ${d.pending_companies.length ? `<span class="chip chip-warn">${d.pending_companies.length} Pending Approval</span>` : ""}
          </div>
          <h2 class="text-2xl sm:text-3xl font-extrabold tracking-tight">Campus Placement Intelligence</h2>
          <div class="w-full max-w-md h-2 rounded-full bg-slate-900/60 overflow-hidden"><div class="h-full bg-gradient-to-r from-blue-500 via-sky-400 to-emerald-400" style="width:${readiness}%"></div></div>
          <p class="text-xs" style="color:var(--muted)">Champion ML: <strong style="color:var(--cyan)">${esc(d.ml_lab.best_model)}</strong> · ${k.students} students · ${k.companies} recruiters · ${k.jobs} roles (${k.openings} seats)</p>
        </div>
        <div class="flex flex-wrap gap-2 no-print">
          <button onclick="window.print()" class="btn-primary text-xs py-2.5 px-4"><i data-lucide="printer" class="w-3.5 h-3.5"></i> Print HOD Report (A4)</button>
          <button onclick="setTab('a_mllab')" class="btn-ghost text-xs py-2.5 px-4"><i data-lucide="brain-circuit" class="w-3.5 h-3.5"></i> Model Telemetry</button>
          <button onclick="openTelemetryDrawer()" class="btn-ghost text-xs py-2.5 px-4"><i data-lucide="activity" class="w-3.5 h-3.5"></i> SQLite Internals</button>
        </div>
      </div>

      <!-- KPI GRID -->
      <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        ${[["Students", k.students, "var(--cyan)"], ["Companies", k.companies, "var(--azure)"], ["Open Roles", k.jobs, "var(--cyan)"], ["Total Seats", k.openings, "var(--azure)"], ["Applications", k.applications, "var(--amber)"], ["Signed Offers", k.offers, "var(--mint)"]].map(([lbl, val, col]) => `
          <div class="panel spotlight rounded-xl p-4 border-t-2" style="border-top-color:${col}">
            <div class="text-[10px] uppercase tracking-wider font-bold" style="color:var(--muted)">${lbl}</div>
            <div class="text-2xl font-extrabold mono mt-1">${val}</div>
          </div>`).join("")}
      </div>

      <!-- CAMPUS FLOW SANKEY-STYLE FUNNEL VISUALIZATION -->
      <div class="panel rounded-2xl p-5 space-y-3">
        <div class="flex items-center justify-between">
          <div><h3 class="font-extrabold text-sm">Campus Placement Flow (Cohort → Signed Offers)</h3><p class="text-xs" style="color:var(--muted)">Live cohort progression across eligibility, active applications, interviews, and offers</p></div>
          <span class="chip chip-ok mono">Live SQLite</span>
        </div>
        <div class="grid sm:grid-cols-5 gap-3 items-end pt-2">
          ${(d.sankey || []).map((st, idx) => {
            const pct = Math.max(12, Math.round((st.count / maxSankey) * 100));
            const colors = ["#2563EB", "#0284C7", "#38BDF8", "#10B981", "#2EE59D"];
            return `
              <div class="space-y-1.5">
                <div class="flex justify-between text-[11px] font-bold"><span>${esc(st.stage)}</span><span class="mono" style="color:${colors[idx]}">${st.count}</span></div>
                <div class="h-12 rounded-xl bg-[var(--surface-elev)] border border-[var(--border)] p-1.5 flex items-end">
                  <div class="w-full rounded-lg transition-all duration-500" style="height:${pct}%;background:${colors[idx]};opacity:0.9;"></div>
                </div>
                <div class="text-[10px] mono text-right" style="color:var(--muted)">${Math.round((st.count / maxSankey) * 100)}% of batch</div>
              </div>`;
          }).join("")}
        </div>
      </div>

      <div class="grid lg:grid-cols-2 gap-5">
        <div class="panel rounded-2xl p-5">
          <div class="flex justify-between items-center mb-3"><h3 class="font-extrabold text-sm">Skill Demand vs Student Supply</h3><button onclick="openChartZoom('sh')" class="btn-ghost p-1.5"><i data-lucide="maximize-2" class="w-3.5 h-3.5"></i></button></div>
          <div class="h-64"><canvas id="a-skill-heat"></canvas></div>
        </div>
        <div class="panel rounded-2xl p-5">
          <div class="flex justify-between items-center mb-3"><h3 class="font-extrabold text-sm">Branch-Wise Placement Readiness (%)</h3><button onclick="openChartZoom('ab')" class="btn-ghost p-1.5"><i data-lucide="maximize-2" class="w-3.5 h-3.5"></i></button></div>
          <div class="h-64"><canvas id="a-branch"></canvas></div>
        </div>
      </div>

      <!-- LEADERBOARD WITH TABLE DENSITY TOGGLE -->
      <div class="panel rounded-2xl p-5 overflow-x-auto">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div><h3 class="font-extrabold text-sm">Top Placement-Ready Students & Endorsements</h3><p class="text-xs" style="color:var(--muted)">Stamp verified badges visible across the Recruiter Studio</p></div>
          <button onclick="STATE.tableCompact=!STATE.tableCompact; renderActiveTab()" class="btn-ghost text-xs">${STATE.tableCompact ? "Comfortable View" : "Compact Density"}</button>
        </div>
        <table class="w-full text-xs text-left ${STATE.tableCompact ? "density-compact" : ""}">
          <thead class="border-b border-[var(--border)]" style="color:var(--muted)"><tr><th class="py-2">#</th><th>Student</th><th>Program</th><th>CGPA</th><th>ML Readiness</th><th>Endorsement</th></tr></thead>
          <tbody class="divide-y divide-[var(--border)]">
            ${(d.top_students || []).map((s, i) => `
              <tr>
                <td class="py-2 mono font-bold" style="color:var(--cyan)">#${i + 1}</td>
                <td class="font-bold">${esc(s.name)} <span class="text-[10px] mono font-normal" style="color:var(--muted)">${esc(s.roll_no)}</span></td>
                <td style="color:var(--muted)">${esc(s.branch)}</td><td class="mono">${s.cgpa}</td>
                <td><span class="chip chip-ok mono">${s.prob}%</span></td>
                <td><button onclick="toggleVerifyStudent(${s.id}, ${!s.verified})" class="btn-ghost text-[10px] py-1 px-2.5 ${s.verified ? "border-emerald-400/50" : ""}" style="${s.verified ? "color:var(--mint)" : ""}">${s.verified ? "✓ Verified" : "+ Verify"}</button></td>
              </tr>`).join("")}
          </tbody>
        </table>
      </div>
    </div>`;

  const cc = chartColors();
  makeChart("sh", "a-skill-heat", {
    type: "bar",
    data: {
      labels: (d.skill_heatmap || []).map(x => x.skill),
      datasets: [
        { label: "Jobs Demanding", data: (d.skill_heatmap || []).map(x => x.job_demand), backgroundColor: cc.coral, borderRadius: 4 },
        { label: "Students Skilled", data: (d.skill_heatmap || []).map(x => x.student_supply), backgroundColor: cc.cyan, borderRadius: 4 },
      ],
    },
    options: { responsive: true, maintainAspectRatio: false, scales: { x: { ticks: { color: cc.text, font: { size: 10 } } }, y: { grid: { color: cc.grid }, ticks: { color: cc.muted } } }, plugins: { legend: { labels: { color: cc.text, font: { size: 10 } } } } },
  }, { title: "Campus Skill-Demand vs Student-Supply Gap", caption: "Identifies high-demand recruiter skills where student supply is scarce — directly informing campus training bootcamps." });

  makeChart("ab", "a-branch", {
    type: "bar",
    data: { labels: (d.branch_stats || []).map(b => `${b.branch} (${b.students})`), datasets: [{ data: (d.branch_stats || []).map(b => b.avg_prob), backgroundColor: (d.branch_stats || []).map((_, i) => i === 0 ? cc.mint : cc.azure), borderRadius: 8 }] },
    options: { responsive: true, maintainAspectRatio: false, scales: { x: { ticks: { color: cc.text, font: { size: 10 } } }, y: { max: 100, grid: { color: cc.grid }, ticks: { color: cc.muted } } }, plugins: { legend: { display: false } } },
  }, { title: "Branch-Wise Placement Readiness (%)", caption: "Average ensemble probability broken down by BCA specialization track." });
}

async function toggleVerifyStudent(cid, verified) {
  await api(`/api/admin/verify-student/${cid}`, { method: "POST", body: JSON.stringify({ verified }) });
  toast(verified ? "Student endorsed as Placement Cell Verified." : "Verification removed.", "ok");
  await refreshRoleData(); renderActiveTab();
}

function renderAdminMLLab(ws) {
  const lab = STATE.data.ml_lab, cm = lab.confusion_matrix, h = lab.health, corr = lab.correlation, drift = STATE.data.drift;
  ws.innerHTML = `
    <div class="space-y-6">
      <div class="panel rounded-2xl p-4 border-l-4 border-emerald-400 flex flex-wrap items-center justify-between gap-3">
        <div class="text-xs">
          <strong>Champion Model:</strong> <span class="font-bold" style="color:var(--mint)">${esc(lab.best_model)}</span> (selected by Macro-F1 across 6 algorithms).
          <span style="color:var(--muted)">Training Set: <strong class="mono">${h.rows}</strong> rows · ${h.placed_pct}% Placed · ${h.missing_cells} missing cells (${esc(h.status)}).</span>
        </div>
        <button onclick="retrainModels()" class="btn-primary text-xs"><i data-lucide="refresh-cw" class="w-3.5 h-3.5"></i> Retrain All 6 Models</button>
      </div>

      <div class="grid lg:grid-cols-12 gap-5">
        <div class="lg:col-span-7 panel rounded-2xl p-5">
          <div class="flex justify-between items-center mb-3"><h3 class="font-extrabold text-sm">6-Model Benchmark (Accuracy, Macro-F1, 5-Fold CV, ROC-AUC)</h3><button onclick="openChartZoom('mlb')" class="btn-ghost p-1.5"><i data-lucide="maximize-2" class="w-3.5 h-3.5"></i></button></div>
          <div class="h-72"><canvas id="ml-bench"></canvas></div>
        </div>
        <div class="lg:col-span-5 panel rounded-2xl p-5">
          <div class="flex justify-between items-center mb-3"><h3 class="font-extrabold text-sm">Multi-Model ROC Curve Comparison</h3><button onclick="openChartZoom('roc')" class="btn-ghost p-1.5"><i data-lucide="maximize-2" class="w-3.5 h-3.5"></i></button></div>
          <div class="h-72"><canvas id="ml-roc"></canvas></div>
        </div>
      </div>

      <!-- DATA DRIFT DETECTOR (MLOps) -->
      <div class="panel rounded-2xl p-5 space-y-3">
        <div class="flex items-center justify-between">
          <div><h3 class="font-extrabold text-sm">MLOps Data Drift Monitor (Training CSV vs Live SQLite Batch)</h3><p class="text-xs" style="color:var(--muted)">Flags statistical distribution shifts using standardized z-score distance.</p></div>
          <span class="chip ${drift.overall.includes("Healthy") ? "chip-ok" : "chip-warn"}">${esc(drift.overall)}</span>
        </div>
        <div class="grid sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs mono">
          ${(drift.items || []).map(it => `
            <div class="p-3 rounded-xl bg-[var(--surface-elev)] border border-[var(--border)] space-y-1">
              <div class="font-sans font-bold text-[11px]">${esc(it.feature)}</div>
              <div class="text-[10px]" style="color:var(--muted)">Train ${it.train_mean} → Live <strong style="color:var(--text)">${it.live_mean}</strong></div>
              <span class="chip text-[9px] py-0 ${it.status === "Aligned" ? "chip-ok" : it.status === "Mild Shift" ? "chip-warn" : "chip-miss"}">${esc(it.status)} (z=${it.z_shift})</span>
            </div>`).join("")}
        </div>
      </div>

      <div class="grid lg:grid-cols-12 gap-5">
        <div class="lg:col-span-8 panel rounded-2xl p-5 overflow-x-auto">
          <h3 class="font-extrabold text-sm mb-3">Exact 20% Test-Split & 5-Fold CV Metrics</h3>
          <table class="w-full text-xs text-left mono">
            <thead class="border-b border-[var(--border)] font-sans" style="color:var(--muted)"><tr><th class="py-2">Model</th><th>Acc</th><th>Rec(1)</th><th>Rec(0)</th><th>Macro-F1</th><th>5-Fold CV</th><th>ROC-AUC</th></tr></thead>
            <tbody class="divide-y divide-[var(--border)]">
              ${lab.results.map((r, i) => `<tr class="${i === 0 ? "bg-emerald-500/10 font-bold" : ""}"><td class="py-2 font-sans">${esc(r.model)} ${i === 0 ? `<span class="chip chip-ok ml-1">Best</span>` : ""}</td><td>${r.accuracy}</td><td>${r.recall_placed}</td><td>${r.recall_not_placed}</td><td style="color:var(--cyan)">${r.macro_f1}</td><td>${r.cv_macro_f1}</td><td style="color:var(--mint)">${r.roc_auc}</td></tr>`).join("")}
            </tbody>
          </table>
        </div>
        <div class="lg:col-span-4 panel rounded-2xl p-5">
          <h3 class="font-extrabold text-sm mb-3">Confusion Matrix (${esc(lab.best_model)})</h3>
          <div class="grid grid-cols-2 gap-2.5 text-center mono">
            <div class="p-4 rounded-xl bg-emerald-500/12 border border-emerald-500/30"><div class="text-[10px] font-sans" style="color:var(--muted)">True Neg</div><div class="text-2xl font-extrabold mt-1" style="color:var(--mint)">${cm[0][0]}</div></div>
            <div class="p-4 rounded-xl bg-rose-500/12 border border-rose-500/30"><div class="text-[10px] font-sans" style="color:var(--muted)">False Pos</div><div class="text-2xl font-extrabold mt-1" style="color:var(--coral)">${cm[0][1]}</div></div>
            <div class="p-4 rounded-xl bg-amber-500/12 border border-amber-500/30"><div class="text-[10px] font-sans" style="color:var(--muted)">False Neg</div><div class="text-2xl font-extrabold mt-1" style="color:var(--amber)">${cm[1][0]}</div></div>
            <div class="p-4 rounded-xl bg-sky-500/12 border border-sky-500/30"><div class="text-[10px] font-sans" style="color:var(--muted)">True Pos</div><div class="text-2xl font-extrabold mt-1" style="color:var(--cyan)">${cm[1][1]}</div></div>
          </div>
        </div>
      </div>

      <div class="panel rounded-2xl p-5 overflow-x-auto">
        <h3 class="font-extrabold text-sm mb-1">Feature Correlation Matrix Heatmap (Pearson r)</h3>
        <p class="text-xs mb-3" style="color:var(--muted)">Exact linear correlation between all 8 features and the Placed outcome.</p>
        <table class="w-full text-[11px] text-center mono border-collapse">
          <thead><tr><th class="p-1.5 text-left font-sans">Feature</th>${corr.labels.map(l => `<th class="p-1.5 font-sans" style="color:var(--muted)">${esc(l.slice(0, 6))}</th>`).join("")}</tr></thead>
          <tbody>
            ${corr.matrix.map((row, ri) => `<tr><td class="p-1.5 text-left font-bold font-sans">${esc(corr.labels[ri])}</td>${row.map(v => {
              const alpha = Math.min(0.85, Math.abs(v) * 0.85);
              const bg = v >= 0 ? `rgba(16,185,129,${alpha})` : `rgba(244,63,94,${alpha})`;
              return `<td class="p-1.5 rounded" style="background:${bg};color:#FFF;">${v.toFixed(2)}</td>`;
            }).join("")}</tr>`).join("")}
          </tbody>
        </table>
      </div>
    </div>`;

  const cc = chartColors();
  makeChart("mlb", "ml-bench", {
    type: "bar",
    data: {
      labels: lab.results.map(r => r.model),
      datasets: [
        { label: "Accuracy", data: lab.results.map(r => r.accuracy), backgroundColor: cc.base, borderRadius: 4 },
        { label: "Macro-F1", data: lab.results.map(r => r.macro_f1), backgroundColor: cc.cyan, borderRadius: 4 },
        { label: "5-Fold CV", data: lab.results.map(r => r.cv_macro_f1), backgroundColor: cc.azure, borderRadius: 4 },
        { label: "ROC-AUC", data: lab.results.map(r => r.roc_auc), backgroundColor: cc.mint, borderRadius: 4 },
      ],
    },
    options: { responsive: true, maintainAspectRatio: false, scales: { x: { ticks: { color: cc.text, font: { size: 9.5 } } }, y: { min: 0, max: 1, grid: { color: cc.grid }, ticks: { color: cc.muted } } }, plugins: { legend: { labels: { color: cc.text, font: { size: 10 } } } } },
  }, { title: "6-Model Classification Benchmark", caption: "Compares Accuracy, Macro-F1, 5-Fold Stratified Cross-Validation, and ROC-AUC across all 6 models including the Soft-Voting Ensemble." });

  const pal = [cc.mint, cc.cyan, cc.azure, cc.amber, cc.coral, "#A855F7"];
  const rocDs = Object.entries(lab.roc_curves).map(([n, o], i) => ({ label: `${n} (${o.auc})`, data: o.fpr.map((x, j) => ({ x, y: o.tpr[j] })), borderColor: pal[i % pal.length], showLine: true, tension: 0.25, pointRadius: 0, borderWidth: 2 }));
  rocDs.push({ label: "Random Baseline", data: [{ x: 0, y: 0 }, { x: 1, y: 1 }], borderColor: "#64748B", borderDash: [5, 5], showLine: true, pointRadius: 0, borderWidth: 1 });
  makeChart("roc", "ml-roc", {
    type: "scatter", data: { datasets: rocDs },
    options: { responsive: true, maintainAspectRatio: false, scales: { x: { min: 0, max: 1, grid: { color: cc.grid }, ticks: { color: cc.muted } }, y: { min: 0, max: 1, grid: { color: cc.grid }, ticks: { color: cc.muted } } }, plugins: { legend: { position: "bottom", labels: { color: cc.text, font: { size: 9.5 } } } } },
  }, { title: "Multi-Model ROC Curve Comparison", caption: "Curves closer to the top-left corner represent stronger separation between Placed and Needs-Support students across thresholds." });
}

async function retrainModels() {
  toast("Retraining all 6 models + Soft-Voting Ensemble...", "info");
  const res = await api("/api/admin/retrain", { method: "POST" });
  toast(`Retrained. Champion: ${res.best_model}`, "ok"); await refreshRoleData(); renderActiveTab();
}

function renderAdminClustersWorkspace(ws) {
  const sub = STATE.subtab.a_cl || "pca";
  const cl = STATE.data.clusters, f = STATE.data.fairness;
  ws.innerHTML = `
    <div class="space-y-5">
      <div class="subtab-bar">
        <button onclick="setSubtab('a_cl','pca')" class="subtab-btn ${sub === "pca" ? "active" : ""}">K-Means + 2D PCA (${cl.points.length})</button>
        <button onclick="setSubtab('a_cl','roi')" class="subtab-btn ${sub === "roi" ? "active" : ""}">Bootcamp ROI Simulator</button>
        <button onclick="setSubtab('a_cl','fair')" class="subtab-btn ${sub === "fair" ? "active" : ""}">Fairness Audit</button>
        <button onclick="setSubtab('a_cl','batch')" class="subtab-btn ${sub === "batch" ? "active" : ""}">Batch CSV Predictor</button>
      </div>
      <div id="a-cl-body"></div>
    </div>`;

  const body = document.getElementById("a-cl-body");
  if (sub === "roi") {
    body.innerHTML = `
      <div class="grid lg:grid-cols-12 gap-5">
        <div class="lg:col-span-7 panel rounded-2xl p-6 space-y-4">
          <div><h3 class="font-extrabold text-base">Campus Bootcamp ROI Simulator (Macro What-If)</h3><p class="text-xs" style="color:var(--muted)">Simulate running a targeted training bootcamp for all At-Risk & Borderline students across the cohort.</p></div>
          <div class="space-y-4 text-xs">
            <div class="p-3.5 rounded-xl bg-[var(--surface-elev)] border border-[var(--border)]">
              <div class="flex justify-between font-bold mb-1.5"><span>Aptitude Bootcamp Lift</span><span id="roi-apt-v" class="mono" style="color:var(--cyan)">+10 pts</span></div>
              <input id="roi-apt" type="range" min="0" max="25" step="5" value="10" oninput="runBootcampSim()" class="pw-range" />
            </div>
            <div class="p-3.5 rounded-xl bg-[var(--surface-elev)] border border-[var(--border)]">
              <div class="flex justify-between font-bold mb-1.5"><span>Hands-On Capstone Projects Added</span><span id="roi-proj-v" class="mono" style="color:var(--mint)">+1 project</span></div>
              <input id="roi-proj" type="range" min="0" max="3" step="1" value="1" oninput="runBootcampSim()" class="pw-range" />
            </div>
            <label class="flex items-center gap-2 font-bold cursor-pointer"><input id="roi-bl" type="checkbox" onchange="runBootcampSim()" class="w-4 h-4 accent-emerald-500" /> Include Remedial Backlog Clearance Drive</label>
          </div>
        </div>
        <div class="lg:col-span-5 panel rounded-2xl p-6 space-y-4 border-t-2 border-emerald-400">
          <div class="text-[10px] uppercase tracking-wider font-bold" style="color:var(--mint)">Simulated Campus Impact</div>
          <div id="roi-output" class="space-y-3 text-xs"></div>
        </div>
      </div>`;
    runBootcampSim();
  } else if (sub === "fair") {
    const tbl = rows => `<table class="w-full text-xs text-left"><thead class="border-b border-[var(--border)]" style="color:var(--muted)"><tr><th class="py-2">Group</th><th>Students</th><th>Avg Prob %</th><th>Predicted Placed %</th></tr></thead><tbody class="divide-y divide-[var(--border)]">${rows.map(r => `<tr><td class="py-2 font-bold">${esc(r.group)}</td><td class="mono">${r.students}</td><td class="mono font-bold" style="color:var(--cyan)">${r.avg_prob}%</td><td class="mono font-bold" style="color:var(--mint)">${r.predicted_placed}%</td></tr>`).join("")}</tbody></table>`;
    body.innerHTML = `<div class="grid md:grid-cols-2 gap-5"><div class="panel rounded-2xl p-5"><h3 class="font-extrabold text-sm mb-3">Parity by CGPA Band</h3>${tbl(f.by_cgpa)}</div><div class="panel rounded-2xl p-5"><h3 class="font-extrabold text-sm mb-3">Parity by Backlog Status</h3>${tbl(f.by_backlog)}</div></div>`;
  } else if (sub === "batch") {
    body.innerHTML = `
      <div class="panel rounded-2xl p-6 space-y-4">
        <div class="flex flex-wrap justify-between items-center gap-3">
          <div><h3 class="font-extrabold text-base">Batch CSV Placement Predictor</h3><p class="text-xs" style="color:var(--muted)">Upload any CSV with the 8 academic features to score an entire cohort at once.</p></div>
          <button onclick="downloadBatchTemplate()" class="btn-ghost text-xs"><i data-lucide="download" class="w-3.5 h-3.5"></i> Download Template CSV</button>
        </div>
        <input id="batch-file" type="file" accept=".csv" onchange="uploadBatchCSV()" class="input-field text-xs max-w-md" />
        <div id="batch-out"></div>
      </div>`;
  } else {
    body.innerHTML = `
      <div class="space-y-5">
        <div class="grid lg:grid-cols-12 gap-5">
          <div class="lg:col-span-8 panel rounded-2xl p-5">
            <div class="flex justify-between items-center mb-1"><h3 class="font-extrabold text-sm">K-Means (k=3) + 2D PCA Projection (${cl.points.length} Students)</h3><button onclick="openChartZoom('pca')" class="btn-ghost p-1.5"><i data-lucide="maximize-2" class="w-3.5 h-3.5"></i></button></div>
            <p class="text-xs mb-3" style="color:var(--muted)">Explained variance: PC1 ${cl.variance[0]}% · PC2 ${cl.variance[1]}% · Hover any student dot for details</p>
            <div class="h-80"><canvas id="pca-scatter"></canvas></div>
          </div>
          <div class="lg:col-span-4 space-y-3">
            ${cl.summary.map(s => `<div class="panel rounded-xl p-4 border-l-4 ${s.group === "High-potential" ? "border-emerald-400" : s.group === "Borderline" ? "border-amber-400" : "border-rose-500"}"><div class="font-extrabold text-sm">${esc(s.group)}</div><div class="text-xs mt-1 mono" style="color:var(--muted)">${s.students} students · CGPA ${s.avg_cgpa} · Prob ${s.avg_prob}%</div></div>`).join("")}
          </div>
        </div>
        <div class="panel rounded-2xl p-5 overflow-x-auto">
          <h3 class="font-extrabold text-sm mb-3">At-Risk Priority Coaching Roster (${cl.at_risk.length})</h3>
          <table class="w-full text-xs text-left"><thead class="border-b border-[var(--border)]" style="color:var(--muted)"><tr><th class="py-2">Student</th><th>Program</th><th>CGPA</th><th>Backlogs</th><th>ML Prob</th></tr></thead><tbody class="divide-y divide-[var(--border)]">${cl.at_risk.map(p => `<tr><td class="py-2 font-bold">${esc(p.name)}</td><td style="color:var(--muted)">${esc(p.branch)}</td><td class="mono">${p.cgpa}</td><td class="mono font-bold" style="color:var(--coral)">${p.backlogs}</td><td class="mono">${p.prob}%</td></tr>`).join("")}</tbody></table>
        </div>
      </div>`;
    const cc = chartColors(), gc = { "High-potential": cc.mint, "Borderline": cc.amber, "At-risk": cc.coral };
    makeChart("pca", "pca-scatter", {
      type: "scatter",
      data: { datasets: ["High-potential", "Borderline", "At-risk"].map(g => ({ label: g, data: cl.points.filter(p => p.group === g).map(p => ({ x: p.x, y: p.y, meta: p })), backgroundColor: gc[g], pointRadius: 6, pointHoverRadius: 9 })) },
      options: { responsive: true, maintainAspectRatio: false, scales: { x: { grid: { color: cc.grid }, ticks: { color: cc.muted } }, y: { grid: { color: cc.grid }, ticks: { color: cc.muted } } }, plugins: { legend: { labels: { color: cc.text } }, tooltip: { callbacks: { label: ctx => { const m = ctx.raw.meta; return `${m.name} (${m.branch}): CGPA ${m.cgpa}, Backlogs ${m.backlogs}, Prob ${m.prob}%`; } } } } },
    }, { title: "Unsupervised K-Means (k=3) + 2D PCA Cohort Clustering", caption: "Projects 8-dimensional student profiles into 2 principal components to isolate the At-Risk coaching cohort automatically." });
  }
}

async function runBootcampSim() {
  const apt = parseInt(document.getElementById("roi-apt").value);
  const proj = parseInt(document.getElementById("roi-proj").value);
  const bl = document.getElementById("roi-bl").checked;
  document.getElementById("roi-apt-v").textContent = `+${apt} pts`;
  document.getElementById("roi-proj-v").textContent = `+${proj} project(s)`;
  const res = await api("/api/admin/bootcamp-sim", { method: "POST", body: JSON.stringify({ boost_aptitude: apt, boost_projects: proj, clear_backlogs: bl }) });
  document.getElementById("roi-output").innerHTML = `
    <div class="grid grid-cols-2 gap-3">
      <div class="p-3.5 rounded-xl bg-[var(--surface-elev)] border border-[var(--border)]"><div style="color:var(--muted)">Campus Readiness</div><div class="text-2xl font-extrabold mono mt-0.5" style="color:var(--mint)">${res.after_avg}%</div><div class="mono text-[11px]" style="color:var(--cyan)">+${res.delta}% vs ${res.before_avg}%</div></div>
      <div class="p-3.5 rounded-xl bg-[var(--surface-elev)] border border-[var(--border)]"><div style="color:var(--muted)">Newly Ready Students</div><div class="text-2xl font-extrabold mono mt-0.5" style="color:var(--cyan)">+${res.newly_ready}</div><div class="text-[11px]" style="color:var(--muted)">out of ${res.impacted} trained</div></div>
    </div>
    <p style="color:var(--muted)">Training <strong>${res.impacted}</strong> borderline/at-risk students lifts overall cohort readiness from <strong class="mono">${res.before_avg}%</strong> to <strong class="mono" style="color:var(--mint)">${res.after_avg}%</strong>.</p>`;
}

function downloadBatchTemplate() {
  const csv = "cgpa,backlogs,internships,certifications,projects_count,communication_score,extracurricular_score,aptitude_score\n8.2,0,2,2,3,7.8,7.0,80\n6.1,1,0,0,1,5.2,4.5,52\n";
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = "placewise_batch_template.csv"; a.click();
}
async function uploadBatchCSV() {
  const f = document.getElementById("batch-file").files[0]; if (!f) return;
  const fd = new FormData(); fd.append("file", f);
  try {
    const res = await api("/api/admin/batch-predict", { method: "POST", body: fd });
    document.getElementById("batch-out").innerHTML = `<div class="p-4 rounded-xl bg-[var(--surface-elev)] border border-emerald-500/35 text-xs">Scored <strong class="mono">${res.total}</strong> students: <span class="font-bold" style="color:var(--mint)">${res.likely} Likely Placed</span> · <span class="font-bold" style="color:var(--coral)">${res.support} Needs Support</span></div>`;
    toast(`Scored ${res.total} students.`, "ok");
  } catch (e) { toast(e.message, "err"); }
}

function renderAdminCalendarWorkspace(ws) {
  const d = STATE.data;
  ws.innerHTML = `
    <div class="grid lg:grid-cols-12 gap-6">
      <div class="lg:col-span-7 panel rounded-2xl p-5 space-y-3">
        <h3 class="font-extrabold text-sm">Campus Placement Calendar (Drives & Interviews)</h3>
        <div class="space-y-2 max-h-[440px] overflow-y-auto pr-1">
          ${(d.calendar_events || []).map(ev => `
            <div class="p-3 rounded-xl bg-[var(--surface-elev)] border border-[var(--border)] flex items-center justify-between text-xs">
              <div><span class="chip ${ev.type === "Drive" ? "chip-info" : "chip-ok"}">${ev.type}</span> <strong>${esc(ev.title)}</strong><div class="text-[11px] mt-0.5" style="color:var(--muted)">${esc(ev.meta)}</div></div>
              <div class="mono font-bold shrink-0" style="color:var(--cyan)">${esc(ev.date)}</div>
            </div>`).join("")}
        </div>
      </div>
      <div class="lg:col-span-5 space-y-5">
        <div class="panel rounded-2xl p-5 space-y-3">
          <h3 class="font-extrabold text-sm">Bulk Student Onboarding (CSV)</h3>
          <p class="text-xs" style="color:var(--muted)">Auto-create student accounts & score ML readiness from a college roll-list CSV.</p>
          <button onclick="downloadBulkTemplate()" class="btn-ghost text-xs w-full">Download Roll-List Template CSV</button>
          <input id="bulk-file" type="file" accept=".csv" onchange="uploadBulkStudents()" class="input-field text-xs" />
        </div>
        <div class="panel rounded-2xl p-5 space-y-2.5">
          <h3 class="font-extrabold text-sm">Signed Offer Letters Registry (${(d.offers || []).length})</h3>
          <div class="space-y-2 max-h-60 overflow-y-auto">
            ${(d.offers || []).slice(0, 15).map(o => `
              <div class="p-2.5 rounded-xl bg-[var(--surface-elev)] border border-[var(--border)] flex items-center justify-between text-xs">
                <div><div class="font-bold">${esc(o.student_name)} → ${esc(o.company_name)}</div><div class="mono text-[10px]" style="color:var(--mint)">${esc(o.verify_code)}</div></div>
                <button onclick="openOfferModal('${esc(o.verify_code)}')" class="btn-ghost text-[10px] py-1 px-2">View</button>
              </div>`).join("")}
          </div>
        </div>
      </div>
    </div>`;
}
function downloadBulkTemplate() {
  const csv = "name,email,branch,cgpa,backlogs,internships,certifications,projects_count,communication_score,extracurricular_score,aptitude_score,skills\nRiya Nair,riya.demo@gmail.com,BCA (AI & ML),8.3,0,2,2,3,8.0,7.0,82,\"Python,SQL,Machine Learning\"\n";
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = "bulk_students_template.csv"; a.click();
}
async function uploadBulkStudents() {
  const f = document.getElementById("bulk-file").files[0]; if (!f) return;
  const fd = new FormData(); fd.append("file", f);
  try {
    const res = await api("/api/admin/bulk-students", { method: "POST", body: fd });
    toast(`Onboarded ${res.created} student(s) (${res.skipped} skipped).`, "ok");
    await refreshRoleData(); renderActiveTab();
  } catch (e) { toast(e.message, "err"); }
}

function renderAdminGovernance(ws) {
  const d = STATE.data, cfg = d.settings;
  ws.innerHTML = `
    <div class="space-y-6">
      <div class="grid lg:grid-cols-2 gap-6">
        <form onsubmit="saveAdminSettings(event)" class="panel rounded-2xl p-6 space-y-4">
          <h3 class="font-extrabold text-base">Gmail SMTP & Campus Policy Engine</h3>
          <p class="text-xs" style="color:var(--muted)">Enable Gmail SMTP with a free 16-character App Password to dispatch live HTML emails & Offer Letters.</p>
          <label class="flex items-center gap-2 text-xs font-bold cursor-pointer"><input id="cfg-smtp-on" type="checkbox" ${cfg.smtp_enabled ? "checked" : ""} class="w-4 h-4 accent-emerald-500" /> Enable Live Gmail Email Sending</label>
          <div class="grid sm:grid-cols-2 gap-3 text-xs">
            <div><label style="color:var(--muted)">Sender Gmail Address</label><input id="cfg-smtp-email" class="input-field mt-1" value="${esc(cfg.smtp_email)}" placeholder="yourname@gmail.com" /></div>
            <div><label style="color:var(--muted)">Gmail App Password ${cfg.smtp_password_set ? "(saved)" : ""}</label><input id="cfg-smtp-pass" type="password" class="input-field mt-1" placeholder="xxxx xxxx xxxx xxxx" /></div>
          </div>
          <div class="pt-3 border-t border-[var(--border)] space-y-2.5 text-xs">
            <div class="font-bold" style="color:var(--cyan)">Campus Placement Policies</div>
            <label class="flex items-center gap-2 font-semibold cursor-pointer"><input id="cfg-cap" type="checkbox" ${cfg.policy_one_offer_cap ? "checked" : ""} class="w-4 h-4 accent-emerald-500" /> Enforce 1-Offer Cap (blocks further applications once Offer held)</label>
            <div class="flex items-center gap-3"><label style="color:var(--muted)">Max Active Applications per Student:</label><input id="cfg-max-apps" type="number" min="1" max="50" value="${cfg.policy_max_apps}" class="input-field w-20 text-xs mono" /></div>
          </div>
          <button type="submit" class="btn-primary text-xs w-full py-2.5">Save Email & Policy Settings</button>
          <div class="flex gap-2 pt-2 border-t border-[var(--border)]">
            <input id="test-email-to" class="input-field text-xs" placeholder="Send live test email to..." />
            <button type="button" onclick="sendTestEmail()" class="btn-ghost text-xs shrink-0">Send Test</button>
          </div>
        </form>

        <div class="space-y-5">
          <div class="panel rounded-2xl p-5 space-y-3">
            <h3 class="font-extrabold text-sm">Pending Company Approvals (${d.pending_companies.length})</h3>
            ${d.pending_companies.length ? d.pending_companies.map(c => `
              <div class="p-3 rounded-xl bg-[var(--surface-elev)] border border-[var(--border)] flex items-center justify-between text-xs">
                <div><div class="font-bold">${esc(c.full_name)}</div><div style="color:var(--muted)">${esc(c.email)}</div></div>
                <button onclick="approveCompany(${c.id})" class="btn-primary text-xs py-1.5 px-3">Approve</button>
              </div>`).join("") : `<div class="text-xs" style="color:var(--muted)">All registered partner companies are approved.</div>`}
          </div>
          <div class="panel rounded-2xl p-5 space-y-3">
            <h3 class="font-extrabold text-sm">Campus Dataset Controls</h3>
            <p class="text-xs" style="color:var(--muted)">250 students, 45 companies, 100 open roles, interviews & HMAC-signed offers.</p>
            <div class="flex gap-3">
              <button onclick="loadDemoData()" class="btn-primary text-xs flex-1">Load 250-Student Dataset</button>
              <button onclick="resetDemoData()" class="btn-ghost text-xs flex-1" style="color:var(--coral)">Reset Database</button>
            </div>
          </div>
        </div>
      </div>

      <div class="grid lg:grid-cols-2 gap-6">
        <div class="panel rounded-2xl p-5">
          <h3 class="font-extrabold text-sm mb-3">Live Email Delivery Log (${(d.email_logs || []).length})</h3>
          <div class="space-y-2 max-h-64 overflow-y-auto text-xs">
            ${(d.email_logs || []).length ? d.email_logs.map(e => `
              <div class="p-2.5 rounded-xl bg-[var(--surface-elev)] border border-[var(--border)]">
                <div class="flex justify-between"><strong class="truncate pr-2">${esc(e.subject)}</strong><span class="chip ${e.status.includes("Sent") ? "chip-ok" : e.status.includes("Failed") ? "chip-miss" : "chip-info"}">${esc(e.status)}</span></div>
                <div class="text-[11px]" style="color:var(--muted)">To: ${esc(e.recipient)} · ${esc(e.created_at)} ${e.error ? `· ${esc(e.error)}` : ""}</div>
              </div>`).join("") : `<div style="color:var(--muted)">No emails dispatched yet.</div>`}
          </div>
        </div>
        <div class="panel rounded-2xl p-5">
          <h3 class="font-extrabold text-sm mb-3">Security & Governance Audit Trail (${(d.audit_logs || []).length})</h3>
          <div class="space-y-2 max-h-64 overflow-y-auto text-xs">
            ${(d.audit_logs || []).map(a => `
              <div class="p-2.5 rounded-xl bg-[var(--surface-elev)] border border-[var(--border)] flex justify-between gap-2">
                <div><strong>${esc(a.actor)}</strong> — <span style="color:var(--cyan)">${esc(a.action)}</span><div class="text-[11px]" style="color:var(--muted)">${esc(a.details)}</div></div>
                <div class="mono text-[10px] shrink-0" style="color:var(--muted)">${esc(a.created_at)}</div>
              </div>`).join("")}
          </div>
        </div>
      </div>
    </div>`;
}

async function saveAdminSettings(e) {
  e.preventDefault();
  await api("/api/admin/settings", {
    method: "POST",
    body: JSON.stringify({
      smtp_enabled: document.getElementById("cfg-smtp-on").checked,
      smtp_email: document.getElementById("cfg-smtp-email").value,
      smtp_password: document.getElementById("cfg-smtp-pass").value,
      policy_one_offer_cap: document.getElementById("cfg-cap").checked,
      policy_max_apps: parseInt(document.getElementById("cfg-max-apps").value || 10),
    }),
  });
  toast("Email & Policy settings saved.", "ok"); await refreshRoleData(); renderActiveTab();
}
async function sendTestEmail() {
  const to = document.getElementById("test-email-to").value.trim();
  if (!to) return toast("Enter a recipient email.", "err");
  const res = await api("/api/admin/test-email", { method: "POST", body: JSON.stringify({ recipient: to }) });
  toast(res.message, "ok");
  setTimeout(async () => { await refreshRoleData(); renderActiveTab(); }, 1200);
}
async function approveCompany(uid) {
  await api(`/api/admin/approve/${uid}`, { method: "POST" });
  toast("Company approved & emailed.", "ok"); await refreshRoleData(); renderActiveTab();
}
async function loadDemoData() {
  try { await api("/api/admin/demo/load", { method: "POST" }); toast("250-student sweet-spot dataset loaded.", "ok"); await refreshRoleData(); renderActiveTab(); } catch (e) { toast(e.message, "err"); }
}
async function resetDemoData() {
  if (!confirm("Delete all students, companies, jobs, applications, and offers?")) return;
  await api("/api/admin/demo/reset", { method: "POST" });
  toast("Database reset (Admin preserved).", "info"); await refreshRoleData(); renderActiveTab();
}

window.addEventListener("DOMContentLoaded", boot);
