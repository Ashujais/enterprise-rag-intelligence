import { tokenize, unique } from "./text.js";

const ROUTE_RULES = [
  {
    domain: "finance",
    sourceTypes: ["csv", "sql", "report", "pdf"],
    terms: ["revenue", "arr", "forecast", "budget", "invoice", "margin", "finance", "q4", "risk"]
  },
  {
    domain: "hr",
    sourceTypes: ["csv", "pdf", "report"],
    terms: ["employee", "compensation", "salary", "retention", "attrition", "headcount", "benefit", "hr"]
  },
  {
    domain: "security",
    sourceTypes: ["json", "log", "pdf", "report"],
    terms: ["alert", "incident", "exfiltration", "login", "audit", "siem", "severity", "ip", "zero", "trust"]
  },
  {
    domain: "compliance",
    sourceTypes: ["pdf", "report", "sql"],
    terms: ["soc", "sox", "control", "gdpr", "evidence", "compliance", "audit", "legal", "policy"]
  },
  {
    domain: "engineering",
    sourceTypes: ["json", "report", "sql"],
    terms: ["latency", "deployment", "api", "service", "slo", "error", "engineering", "database", "runbook"]
  },
  {
    domain: "operations",
    sourceTypes: ["csv", "json", "report"],
    terms: ["ticket", "sla", "capacity", "outage", "operations", "region", "uptime", "support"]
  },
  {
    domain: "customer_success",
    sourceTypes: ["csv", "report", "json"],
    terms: ["customer", "renewal", "churn", "account", "contract", "support", "nps"]
  }
];

export function routeQuery(query) {
  const tokens = tokenize(query);
  const tokenSet = new Set(tokens);
  const domains = {};
  const sourceTypes = {};
  const rationale = [];

  for (const rule of ROUTE_RULES) {
    const matches = rule.terms.filter((term) => tokenSet.has(term));
    if (!matches.length) {
      domains[rule.domain] = 0.08;
      continue;
    }

    const score = Math.min(1, 0.22 + matches.length / Math.max(3, rule.terms.length));
    domains[rule.domain] = score;
    for (const sourceType of rule.sourceTypes) {
      sourceTypes[sourceType] = Math.max(sourceTypes[sourceType] ?? 0, 0.35 + score / 2);
    }
    rationale.push(`${rule.domain}: ${matches.slice(0, 4).join(", ")}`);
  }

  if (!Object.keys(sourceTypes).length) {
    for (const type of ["pdf", "report", "csv", "sql", "json", "log"]) {
      sourceTypes[type] = 0.16;
    }
    rationale.push("broad enterprise search: no dominant silo terms");
  }

  const sensitiveTerms = ["salary", "compensation", "ssn", "pii", "investigation", "legal", "secret", "executive"];
  const sensitivityHint = sensitiveTerms.some((term) => tokenSet.has(term)) ? "restricted" : "normal";

  return {
    query,
    tokens,
    domains,
    sourceTypes,
    sensitivityHint,
    intent: inferIntent(tokens),
    rationale
  };
}

export function routeBoost(route, metadata) {
  const department = String(metadata.department ?? "").toLowerCase();
  const sourceType = String(metadata.sourceType ?? "").toLowerCase();
  const tags = Array.isArray(metadata.tags) ? metadata.tags.map((tag) => String(tag).toLowerCase()) : [];

  const domainScore = route.domains[department] ?? 0;
  const typeScore = route.sourceTypes[sourceType] ?? 0;
  const tagScore = tags.reduce((score, tag) => Math.max(score, route.domains[tag] ?? 0), 0);

  return Math.min(1, 0.15 + domainScore * 0.5 + typeScore * 0.35 + tagScore * 0.25);
}

function inferIntent(tokens) {
  const set = new Set(tokens);
  const intents = [];
  if (["why", "root", "cause", "reason"].some((token) => set.has(token))) intents.push("root_cause");
  if (["summarize", "summary", "overview"].some((token) => set.has(token))) intents.push("summary");
  if (["compare", "versus", "trend"].some((token) => set.has(token))) intents.push("comparison");
  if (["risk", "gap", "issue", "incident"].some((token) => set.has(token))) intents.push("risk_assessment");
  if (["cite", "citation", "evidence", "source"].some((token) => set.has(token))) intents.push("evidence_lookup");
  return unique(intents).join(",") || "enterprise_qa";
}
