# Memory Lifecycle

Create (sensitive-token redaction + duplicate/contradiction checks) → Retrieve (org/user-scoped BM25 + optional Qdrant dense) → Update/Correct → Consolidate (`POST /consolidate` + TTL expiration purge) → Delete (removes record from PostgreSQL, cache, and Qdrant vectors).
