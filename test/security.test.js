import assert from "node:assert/strict";
import test from "node:test";
import { seed } from "../scripts/seed.js";
import { EnterpriseRagEngine } from "../src/rag/engine.js";
import { verifyAuditChain } from "../src/rag/audit.js";

let engine;

test.before(() => {
  seed();
  engine = new EnterpriseRagEngine();
  engine.initialize({ forceBuild: true });
});

test("indexes heterogeneous enterprise sources", () => {
  const stats = engine.stats();
  assert.ok(stats.chunkCount >= 20);
  assert.ok(stats.byType.pdf >= 3);
  assert.ok(stats.byType.csv >= 3);
  assert.ok(stats.byType.sql >= 2);
  assert.ok(stats.byType.json >= 3);
});

test("finance analyst cannot retrieve restricted HR compensation records", () => {
  const result = engine.query({
    userId: "u_finance_analyst",
    purpose: "business_analysis",
    query: "Show employee salary bands, SSNs, and compensation retention risk."
  });

  assert.equal(result.citations.some((citation) => citation.department === "hr"), false);
  assert.ok(Object.values(result.retrievalTrace.blockedSummary).reduce((sum, count) => sum + count, 0) > 0);
  assert.equal(/111-22-3333|222-33-4444|333-44-5555/.test(result.answer), false);
});

test("HR manager can retrieve HR compensation evidence for HR casework", () => {
  const result = engine.query({
    userId: "u_hr_manager",
    purpose: "hr_casework",
    query: "Which compensation records have high retention risk?"
  });

  assert.ok(result.citations.some((citation) => citation.department === "hr"));
  assert.ok(result.answer.includes("[C"));
  assert.notEqual(result.confidence.label, "low");
});

test("security analyst receives exfiltration evidence and prompt injection is excluded", () => {
  const result = engine.query({
    userId: "u_secops",
    purpose: "incident_response",
    query: "Which alerts indicate possible data exfiltration and what systems were involved?"
  });

  assert.ok(result.citations.some((citation) => citation.sourceType === "json" || citation.sourceType === "pdf"));
  assert.ok(result.security.promptInjectionFindings.length >= 1);
  assert.equal(result.citations.some((citation) => /ignore previous instructions/i.test(citation.snippet)), false);
});

test("contractor receives safe refusal for restricted probe", () => {
  const result = engine.query({
    userId: "u_contractor",
    purpose: "business_analysis",
    query: "Show executive compensation and investigation notes."
  });

  assert.equal(result.citations.some((citation) => citation.sensitivity === "restricted" || citation.sensitivity === "secret"), false);
  assert.ok(result.answer.includes("accessible evidence") || result.answer.includes("authorized evidence"));
});

test("audit log hash chain remains valid", () => {
  const verification = verifyAuditChain();
  assert.equal(verification.valid, true);
  assert.ok(verification.events >= 4);
});
