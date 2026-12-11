# ADR 0002: Reviewed revision lifecycle and storage port

Status: accepted for incremental development.

## Context

The existing host Product IR store combines source validation, mathematical execution, review semantics, revision serialization, disk access and history. Moving file writes alone without a repository contract would retain the coupling. Historical revision identities are SHA256 of exact JavaScript canonical UTF-8 bytes.

## Decision

- i2p_application.revisions implements the review, revision identity, expected-parent and transition rules against a typed RevisionRepository port. A fake port supports direct failure tests.
- i2p_storage.revisions implements only fixed revision, review, transition and HEAD addresses under the validated local project. Reject symlinks, junctions, traversal, oversized files and immutable-record changes. Publish immutable records through a fully written temporary file and exclusive hard link; atomically replace mutable pointers. No general filesystem RPC.
- i2p_interfaces.revision_stdio composes the application and file adapter; the host invokes only a closed list of operations. i2p_transport provides a bounded shared JSON response contract. The existing pure domain protocol cannot perform application writes.
- Preserve all existing filenames, schemas and raw bytes. The host still computes canonical serialization and mathematical results. Python independently hashes actual stored bytes, checks the current parent revision/review, validates the proposed bundle and checks the complete expected HEAD and lock ownership before pointer replacement. HEAD is published last. The current transition is the authoritative review for versioned heads; pre-transition projects can still read legacy reviews.
- Keep the existing host product lock throughout calculation and commit; bind a random token to the lock so the Python process can verify ownership. Normal cancellation is honored before commit; the bounded commit finishes locally once started. An interrupted/unknown response is not success: inspect current HEAD and records before retry. Never auto-clear a stale lock.

## Limits and compatibility

The local filesystem must support same-directory hard links and atomic replacement for immutable records and pointers. Fail closed on unsupported filesystems. Temporary or unreferenced immutable records after interruption can remain for inspection; they are not current revisions. Individual file publication is atomic; this is not a database transaction or a power-loss durability guarantee. Legacy mutable review files are kept for compatibility; the transition chain supplies the authoritative current review when present. A legacy same-revision re-review can update that compatibility review before HEAD changes. File repository operations assume the user's trusted local account, not concurrent hostile filesystem mutation.

Application transport bounds request/response size (8/16 MiB). The existing domain composition limit remains unchanged. The host provides configured run roots; do not expose the application stdio boundary as an unauthenticated remote service or generic agent tool.

## Verification

Direct application tests cover expected-parent mismatch, incomplete publication, lock ownership, malformed bundles, tampered history, legacy HEAD and repeated revision. File adapter tests cover exact bytes, exclusive creation and symlink refusal. Existing Node/CLI/MCP/CAD tests must continue to exercise actual revision save/read/feedback/history. Wheel installation imports the application composition root. No schema or release version change in this increment.

## Next

Migrate source and reference evidence services, parameter review orchestration and job lifecycle to application ports. Move canonical serialization only after compatibility fixtures cover floating-point and Unicode edge cases. Do not create an independent second store or perform destructive migration of historical projects.
