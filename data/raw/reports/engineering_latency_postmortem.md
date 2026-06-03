# Engineering Latency Postmortem

On 2026-05-18 the analytics API exceeded its 300ms p95 SLO for 42 minutes.

Root cause was an index regression in the customer aggregation query after deployment rel-9.18.

Mitigation added a covering index, reduced p95 latency from 612ms to 188ms, and introduced a canary check against enterprise accounts.

Follow-up work moves high-cardinality audit joins into a nightly materialized view.
