"""Reviewed revision lifecycle, independent of disk, subprocesses and host tools."""
import hashlib
import json
import math
import re
from typing import Optional

from i2p_domain.contracts import require, trim, length
from .ports import RevisionRepository

REVISION_SCHEMA = "i2p-product-revision/1.0"
TRANSITION_SCHEMA = "i2p-revision-transition/1.0"


def is_digest(value):
    return isinstance(value, str) and re.fullmatch(r"[a-f0-9]{64}", value) is not None


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def decode(data: bytes) -> dict:
    def pairs(entries):
        result = {}
        for key, value in entries:
            require(key not in result, "duplicate record field")
            result[key] = value
        return result

    def finite(value):
        result = float(value)
        require(math.isfinite(result), "nonfinite record value")
        return result

    def invalid(value):
        raise ValueError("nonfinite record value")

    doc = json.loads(data.decode("utf-8"), object_pairs_hook=pairs, parse_float=finite, parse_constant=invalid)
    require(isinstance(doc, dict), "record must be an object")
    return doc


def payload(value: str) -> bytes:
    require(isinstance(value, str), "canonical record text required")
    return value.encode("utf-8")


def validate_head(head: Optional[dict]) -> Optional[dict]:
    if head is not None:
        require(isinstance(head, dict) and is_digest(head.get("revision_sha256")) and
                ("transition_sha256" not in head or is_digest(head["transition_sha256"])),
                "invalid Product IR HEAD")
    return head


class RevisionService:
    """Use the repository port. No provider calls and no engineering formula changes."""

    def __init__(self, repository: RevisionRepository, run_id: str):
        self.repository = repository
        self.run_id = run_id

    def head(self) -> Optional[dict]:
        try:
            data = self.repository.read("head")
        except FileNotFoundError:
            return None
        return validate_head(decode(data))

    def revision(self, revision: str) -> dict:
        require(is_digest(revision), "invalid revision SHA256")
        data = self.repository.read("revision", revision)
        require(sha(data) == revision, "Product IR hash mismatch")
        doc = decode(data)
        require(doc.get("run_id") == self.run_id and doc.get("schema_version") == REVISION_SCHEMA,
                "invalid revision identity")
        require(isinstance(doc.get("product_ir"), dict), "invalid Product IR")
        return doc

    def validate_review(self, review: dict, revision: str) -> dict:
        require(isinstance(review, dict) and review.get("run_id") == self.run_id and
                review.get("revision_sha256") == revision and review.get("confirmed") is True and
                isinstance(review.get("user_answer"), str) and bool(trim(review["user_answer"])) and
                review.get("scope") == "NOMINAL_DESIGN_ONLY", "invalid user review")
        return review

    def validate_transition(self, record: dict, revision: str) -> dict:
        require(record.get("schema_version") == TRANSITION_SCHEMA and record.get("run_id") == self.run_id and
                record.get("to_revision") == revision and is_digest(revision),
                "revision transition identity mismatch")
        parent, previous = record.get("from_revision"), record.get("previous_transition_sha256")
        require((parent is None or is_digest(parent)) and
                (previous is None or is_digest(previous) and parent is not None),
                "invalid revision history chain")
        self.validate_review(record.get("review"), revision)
        return record

    def transition(self, identity: str, revision: str) -> dict:
        require(is_digest(identity), "invalid revision history chain")
        data = self.repository.read("transition", identity)
        require(sha(data) == identity, "revision transition hash mismatch")
        return self.validate_transition(decode(data), revision)

    def review(self, revision: str) -> dict:
        require(is_digest(revision), "invalid revision SHA256")
        head = self.head()
        if head and head["revision_sha256"] == revision and head.get("transition_sha256"):
            return self.transition(head["transition_sha256"], revision)["review"]
        # Compatibility with projects written before the transition chain existed.
        return self.validate_review(decode(self.repository.read("review", revision)), revision)

    def history(self, head: Optional[dict], limit: int) -> dict:
        require(type(limit) is int and 1 <= limit <= 250, "limit must be 1..250")
        validate_head(head)
        if head is None:
            return {"transitions": [], "more_transitions": False}
        current, expected = head.get("transition_sha256"), head["revision_sha256"]
        transitions, seen = [], set()
        while current is not None and len(transitions) < limit:
            require(current not in seen, "invalid revision history chain")
            seen.add(current)
            record = self.transition(current, expected)
            transitions.append({"transition_sha256": current, "from_revision": record.get("from_revision"),
                                "to_revision": record["to_revision"],
                                "reviewed_at": record["review"].get("reviewed_at"),
                                "file": "industrial/history/" + current + ".json"})
            current, expected = record.get("previous_transition_sha256"), record.get("from_revision")
        return {"transitions": transitions, "more_transitions": current is not None}

    def commit(self, expected_head: Optional[dict], lock_token: str, revision_text: str,
               review_text: str, transition_text: str, head_text: str) -> dict:
        """Validate the entire bundle before any write; publish HEAD last.

        The caller holds the same cross-process lock used by the legacy host.
        Exact host canonical bytes are the identity; Python never formats them.
        """
        validate_head(expected_head)
        self.repository.require_lock(lock_token)
        require(self.head() == expected_head, "HEAD changed; regenerate parameter form")

        revision_data, review_data = payload(revision_text), payload(review_text)
        transition_data, head_data = payload(transition_text), payload(head_text)
        revision, transition = sha(revision_data), sha(transition_data)
        doc = decode(revision_data)
        require(doc.get("schema_version") == REVISION_SCHEMA and doc.get("run_id") == self.run_id and
                isinstance(doc.get("product_ir"), dict), "invalid revision identity")
        reviewed = self.validate_review(decode(review_data), revision)
        require(length(reviewed["user_answer"]) <= 4000, "explicit user confirmation of nominal targets required")
        link = self.validate_transition(decode(transition_data), revision)
        parent = expected_head.get("revision_sha256") if expected_head else None
        previous = expected_head.get("transition_sha256") if expected_head else None
        require(link.get("from_revision") == parent and link.get("previous_transition_sha256") == previous and
                link["review"] == reviewed, "revision transition does not match reviewed parent")
        require(decode(head_data) == {"revision_sha256": revision, "transition_sha256": transition},
                "HEAD payload does not bind revision and transition")

        # Do not extend a damaged current revision or transition.
        if parent is not None:
            self.revision(parent)
            self.review(parent)

        self.repository.put_immutable("revision", revision, revision_data)
        self.repository.put_immutable("transition", transition, transition_data)
        self.repository.require_lock(lock_token)
        require(self.head() == expected_head, "HEAD changed; regenerate parameter form")
        self.repository.replace_pointer("review", revision, review_data)
        self.repository.require_lock(lock_token)
        require(self.head() == expected_head, "HEAD changed; regenerate parameter form")
        self.repository.replace_pointer("head", None, head_data)
        return {"revision_sha256": revision, "transition_sha256": transition,
                "parent_revision_sha256": parent}
