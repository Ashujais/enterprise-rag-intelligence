const state = {
  users: [],
  selectedUser: null
};

const elements = {
  healthDot: document.querySelector("#health-dot"),
  healthText: document.querySelector("#health-text"),
  userSelect: document.querySelector("#user-select"),
  userClaims: document.querySelector("#user-claims"),
  purposeSelect: document.querySelector("#purpose-select"),
  sourceStats: document.querySelector("#source-stats"),
  form: document.querySelector("#query-form"),
  queryInput: document.querySelector("#query-input"),
  runButton: document.querySelector("#run-button"),
  answer: document.querySelector("#answer"),
  confidenceLabel: document.querySelector("#confidence-label"),
  confidenceMeter: document.querySelector("#confidence-meter"),
  citations: document.querySelector("#citations"),
  citationCount: document.querySelector("#citation-count"),
  security: document.querySelector("#security"),
  auditChip: document.querySelector("#audit-chip"),
  routing: document.querySelector("#routing"),
  intentChip: document.querySelector("#intent-chip"),
  trace: document.querySelector("#trace"),
  candidateChip: document.querySelector("#candidate-chip"),
  auditList: document.querySelector("#audit-list"),
  auditChain: document.querySelector("#audit-chain")
};

init();

async function init() {
  document.querySelectorAll("[data-sample]").forEach((button) => {
    button.addEventListener("click", () => {
      elements.queryInput.value = button.dataset.sample;
    });
  });

  elements.userSelect.addEventListener("change", () => {
    state.selectedUser = state.users.find((user) => user.id === elements.userSelect.value);
    renderUserClaims();
  });

  elements.form.addEventListener("submit", async (event) => {
    event.preventDefault();
    await runQuery();
  });

  await Promise.all([loadHealth(), loadUsers(), loadAudit()]);
  renderUserClaims();
}

async function loadHealth() {
  try {
    const payload = await getJson("/api/health");
    elements.healthDot.classList.toggle("ok", payload.ok);
    elements.healthDot.classList.toggle("error", !payload.ok);
    elements.healthText.textContent = payload.ok ? `${payload.stats.chunkCount} indexed chunks` : "Index unavailable";
    renderSourceStats(payload.stats);
  } catch (error) {
    elements.healthDot.classList.add("error");
    elements.healthText.textContent = error.message;
  }
}

async function loadUsers() {
  const payload = await getJson("/api/users");
  state.users = payload.users;
  elements.userSelect.innerHTML = state.users
    .map((user) => `<option value="${escapeHtml(user.id)}">${escapeHtml(user.name)} - ${escapeHtml(user.title)}</option>`)
    .join("");
  state.selectedUser = state.users[0];
}

async function loadAudit() {
  const payload = await getJson("/api/audit?limit=8");
  elements.auditChain.textContent = payload.chain.valid ? `${payload.chain.events} valid` : "invalid";
  elements.auditList.innerHTML = payload.events.length
    ? payload.events
        .slice()
        .reverse()
        .map(
          (event) => `<div class="audit-event">
            <strong>${escapeHtml(event.userId)} · ${escapeHtml(event.purpose)}</strong>
            <span>${escapeHtml(new Date(event.timestamp).toLocaleString())}</span>
            <code>${escapeHtml(event.hash.slice(0, 22))}</code>
          </div>`
        )
        .join("")
    : `<div class="empty">No audit events yet.</div>`;
}

async function runQuery() {
  const query = elements.queryInput.value.trim();
  if (!query || !state.selectedUser) {
    return;
  }

  elements.runButton.disabled = true;
  elements.runButton.textContent = "Running";

  try {
    const result = await postJson("/api/query", {
      userId: state.selectedUser.id,
      purpose: elements.purposeSelect.value,
      query
    });
    renderResult(result);
    await loadAudit();
  } finally {
    elements.runButton.disabled = false;
    elements.runButton.textContent = "Run query";
  }
}

function renderUserClaims() {
  const user = state.selectedUser;
  if (!user) return;
  elements.userClaims.innerHTML = [
    ["Role", user.roles.join(", ")],
    ["Department", user.department],
    ["Clearance", user.clearance],
    ["Tenant", user.tenant]
  ]
    .map(([label, value]) => `<div class="claim-row"><span>${label}</span><span>${escapeHtml(value)}</span></div>`)
    .join("");
}

function renderSourceStats(stats) {
  if (!stats) {
    elements.sourceStats.innerHTML = `<div class="empty">No source stats.</div>`;
    return;
  }
  const rows = [
    ["Sources", stats.sources],
    ["Chunks", stats.chunkCount],
    ...Object.entries(stats.byType).map(([type, count]) => [type, count])
  ];
  elements.sourceStats.innerHTML = rows
    .map(([label, value]) => `<div class="metric-row"><span>${escapeHtml(label)}</span><span>${value}</span></div>`)
    .join("");
}

function renderResult(result) {
  elements.answer.classList.remove("empty");
  elements.answer.textContent = result.answer;
  elements.confidenceLabel.textContent = `${capitalize(result.confidence.label)} confidence (${result.confidence.score})`;
  elements.confidenceMeter.className = `meter ${result.confidence.label}`;
  elements.confidenceMeter.querySelector("span").style.width = `${Math.max(8, result.confidence.score * 100)}%`;

  elements.citationCount.textContent = String(result.citations.length);
  elements.citations.classList.toggle("empty", !result.citations.length);
  elements.citations.innerHTML = result.citations.length
    ? result.citations.map(renderCitation).join("")
    : "No authorized citations returned.";

  elements.intentChip.textContent = result.retrievalTrace.route.intent;
  elements.routing.innerHTML = renderRouting(result.retrievalTrace.route);
  elements.candidateChip.textContent = `${result.retrievalTrace.candidates.scoredChunks} scored`;
  elements.trace.innerHTML = renderTrace(result.retrievalTrace);
  elements.security.innerHTML = renderSecurity(result.security, result.retrievalTrace.blockedSummary);
  elements.auditChip.textContent = result.security.auditEventId ? result.security.auditEventId.slice(0, 8) : "No audit event";
}

function renderCitation(citation) {
  return `<article class="citation">
    <strong>[${escapeHtml(citation.id)}] ${escapeHtml(citation.title)}</strong>
    <div class="citation-meta">
      <span class="tag">${escapeHtml(citation.sourceType)}</span>
      <span class="tag">${escapeHtml(citation.department)}</span>
      <span class="tag">${escapeHtml(citation.sensitivity)}</span>
      <span class="tag">score ${citation.score}</span>
    </div>
    <p>${escapeHtml(citation.snippet)}</p>
    <p>${escapeHtml(citation.path)}${citation.recordId ? ` · ${escapeHtml(citation.recordId)}` : ""}</p>
  </article>`;
}

function renderRouting(route) {
  const domains = Object.entries(route.domains)
    .sort((left, right) => right[1] - left[1])
    .slice(0, 5);
  const rows = domains.map(([domain, score]) => barRow(domain, score));
  rows.push(`<div class="trace-box">${escapeHtml(route.rationale.join(" · "))}</div>`);
  return rows.join("");
}

function renderTrace(trace) {
  const blocked = Object.entries(trace.blockedSummary);
  const candidateRows = Object.entries(trace.candidates)
    .map(([key, value]) => `<div class="score-row"><span>${escapeHtml(splitCamel(key))}</span><strong>${value}</strong></div>`)
    .join("");
  const blockedRows = blocked.length
    ? blocked.map(([reason, count]) => `<div class="score-row"><span>${escapeHtml(reason)}</span><strong>${count}</strong></div>`).join("")
    : `<div class="score-row"><span>blocked</span><strong>0</strong></div>`;
  const topRows = trace.topScores
    .slice(0, 5)
    .map(
      (item) => `<div class="score-row">
        <span>${escapeHtml(item.department)} · ${escapeHtml(item.sourceType)}</span>
        <strong>${item.score}</strong>
      </div>`
    )
    .join("");
  return `<div class="trace-box">${candidateRows}</div><div class="trace-box">${blockedRows}</div><div class="trace-box">${topRows}</div>`;
}

function renderSecurity(security, blockedSummary) {
  const blockedTotal = Object.values(blockedSummary).reduce((sum, value) => sum + value, 0);
  const injectionCount = security.promptInjectionFindings.length;
  const rows = [
    `<div class="security-box ok"><strong>RBAC pre-filter</strong><br />${security.rbacEnforcedBeforeRetrieval ? "enabled" : "disabled"}</div>`,
    `<div class="security-box ok"><strong>Unauthorized prompt content</strong><br />${security.unauthorizedContentInPrompt ? "detected" : "none"}</div>`,
    `<div class="security-box ${blockedTotal ? "warn" : "ok"}"><strong>Policy-filtered chunks</strong><br />${blockedTotal}</div>`,
    `<div class="security-box ${injectionCount ? "warn" : "ok"}"><strong>Injection findings</strong><br />${injectionCount}</div>`,
    `<div class="security-box ${security.auditError ? "warn" : "ok"}"><strong>Audit sink</strong><br />${security.auditError ? "warning" : "healthy"}</div>`
  ];
  return rows.join("");
}

function barRow(label, score) {
  const width = Math.round(score * 100);
  return `<div class="bar-row">
    <span>${escapeHtml(label)}</span>
    <div class="bar"><span style="width:${width}%"></span></div>
    <strong>${width}</strong>
  </div>`;
}

async function getJson(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(await response.text());
  }
  return response.json();
}

async function postJson(url, payload) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (!response.ok) {
    throw new Error(await response.text());
  }
  return response.json();
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function capitalize(value) {
  return String(value).charAt(0).toUpperCase() + String(value).slice(1);
}

function splitCamel(value) {
  return String(value).replace(/([a-z])([A-Z])/g, "$1 $2");
}
