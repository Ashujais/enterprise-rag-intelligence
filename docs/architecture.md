# Architecture

## Pipeline

1. `npm run seed` creates synthetic enterprise silos: PDFs, Markdown reports, CSV tables, SQL dumps, JSON logs, and policy files.
2. `npm run index` loads each source with a format-specific parser.
3. Documents are chunked and enriched with source metadata.
4. The indexer builds lexical statistics and deterministic hashed semantic vectors.
5. At query time, the router predicts likely silos and intent.
6. The policy engine filters every candidate before scoring.
7. Hybrid retrieval ranks only authorized chunks.
8. Prompt-injection scanning removes unsafe retrieved text.
9. The generator synthesizes an extractive, citation-backed answer.
10. The audit logger appends an integrity-hashed event.

## RBAC And ABAC

The policy engine combines role-based and attribute-based controls:

- Role allow/deny lists.
- Department and need-to-know rules.
- Sensitivity clearance: public, internal, confidential, restricted, secret.
- Tenant isolation.
- PII access flags.
- Legal-hold restrictions.
- Query purpose validation.

This is deliberately enforced before retrieval scoring so unauthorized documents cannot influence ranking, confidence, generation, citations, or explainability.

## Retrieval

The retriever uses a local hybrid strategy:

- BM25-style lexical matching for exact enterprise terms.
- Hashed semantic vectors for fuzzy intent matching.
- Query-router boosts for likely silos and topics.
- Recency and source-diversity reranking.

The design is dependency-free but follows the same control points used by vector databases or search platforms in production.

## Answer Generation

The included generator is extractive. It selects the strongest evidence sentences from authorized chunks and cites every claim. If accessible evidence is weak or absent, it says so instead of inventing an answer.

A production LLM adapter should preserve the same contract:

- Input only authorized chunks.
- Require citations for claims.
- Refuse unsupported questions.
- Never expose blocked-source names or policy internals beyond safe summaries.

## Deployment Pattern

Recommended production components:

- Ingestion service with source-specific connectors.
- Encrypted vector and lexical indexes.
- Central authorization service.
- Query API with identity-aware middleware.
- LLM gateway with prompt-injection and DLP controls.
- Audit/event stream to SIEM.
- Evaluation service for leakage, relevance, groundedness, and latency.
