# Security Model

The system treats retrieval as a privileged data operation. RBAC and ABAC are enforced before ranking and before generation.

## Controls

- User identity is resolved from `data/policies/access-control.json`.
- Every source carries metadata from `data/policies/source-metadata.json`.
- Access checks include role, department, sensitivity clearance, tenant, PII privilege, legal hold, and purpose.
- Unauthorized chunks are removed before scoring, answer synthesis, citations, and UI rendering.
- Standard traces report blocked counts and policy categories, not restricted source names.
- Retrieved content is scanned for prompt-injection patterns before answer generation.
- All queries are written to `data/audit/audit.log.jsonl` with a hash chain.

## Production Hardening Checklist

- Replace demo user selection with SSO/JWT claims from an identity provider.
- Store policies in a central authorization service such as OPA, Cedar, or a verified IAM layer.
- Encrypt indexes and audit logs at rest.
- Apply row-level database security in addition to application-level filtering.
- Run ingestion in a segmented service account with source-specific scopes.
- Add DLP scanning, secrets detection, and retention policies.
- Monitor blocked-access spikes and suspicious query patterns.
- Keep LLM prompts free of unauthorized metadata and blocked-source names.
