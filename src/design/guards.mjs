import { loadMeta } from './state.mjs'
import { computeDraftDigest } from './local-edit.mjs'

// Called inside the project write lock, after replay detection.
export async function checkDraftVersion(head, candidate, seq, digest) {
  if (!Number.isSafeInteger(seq) || !digest) throw Error('DRAFT_VERSION_REQUIRED')
  if ((await loadMeta(head)).active_candidate_id !== candidate.candidate_id) throw new Error('STALE_CANDIDATE')
  if (seq!==(candidate.draft_seq??0) || digest!==computeDraftDigest(candidate))
    throw Error('STALE_DRAFT_CONFLICT')
}
export function assertExpectedRevision(head, expected_revision, expected_revision_sha256) {
  if (expected_revision !== undefined && expected_revision !== head.doc.revision) {
    throw new Error(`STALE_REVISION expected=${expected_revision} actual=${head.doc.revision}`)
  }
  if (expected_revision_sha256 !== undefined && expected_revision_sha256 !== (head.doc.head ?? '')) {
    throw new Error('STALE_REVISION_SHA256')
  }
}
