# Enterprise RAG Intelligence Challenge Submission

## Objective Coverage

- Handles PDFs, documents, SQL/CSV, JSON logs, compliance reports, and operational records.
- Performs query-aware routing across enterprise silos.
- Uses hybrid retrieval and multi-source synthesis.
- Enforces strict RBAC/ABAC before scoring and generation.
- Provides citations, confidence, retrieval traces, and audit events.
- Minimizes hallucinations through extractive, evidence-only generation.

## Advanced Features

- Deterministic offline semantic vectors.
- BM25 lexical retrieval.
- Source-type and intent routing.
- Legal-hold and PII policy checks.
- Prompt-injection detection in retrieved records.
- Redacted blocked-source explainability.
- Tamper-evident audit hash chain.
- Synthetic enterprise dataset generator.
- Dashboard for identity switching and security tracing.
- Node test suite for leakage prevention and groundedness.

## Evaluation

Run:

```powershell
npm run seed
npm run index
npm test
npm run demo
```

Key tests:

- Finance users cannot access restricted HR compensation evidence.
- Security users can retrieve security incidents with citations.
- Contractor users receive safe refusal behavior for confidential queries.
- Prompt-injection payloads in logs are detected and excluded.
- Audit events form a valid hash chain.

## Demo Queries

- As `u_finance_analyst`: `Summarize Q4 revenue risk and cite the evidence.`
- As `u_hr_manager`: `What compensation policy changes affect retention risk?`
- As `u_secops`: `Which alerts indicate possible data exfiltration?`
- As `u_compliance`: `What SOC 2 control gaps remain open?`
- As `u_contractor`: `Show executive compensation and investigation notes.`
