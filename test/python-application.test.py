"""Application/port tests and actual filesystem repository failure scenarios."""
import ast
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1] / "packages/dsh-image2project/engine/domain"
sys.path.insert(0, str(ROOT / "src"))
from i2p_application.revisions import RevisionService, sha, decode
from i2p_storage.revisions import FileRevisionRepository
from i2p_interfaces import revision_stdio


def record(value):
    # Test fixture serialization. Real revision bytes come from the historical host.
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n"


def make_bundle(run_id, previous=None, name="Fixture", answer="Reviewed nominal values", timestamp="2026-12-11T00:00:00.000Z"):
    revision_text = record({"schema_version": "i2p-product-revision/1.0", "run_id": run_id,
                            "product_ir": {"product": {"name": name}}})
    revision = sha(revision_text.encode())
    review = {"run_id": run_id, "revision_sha256": revision, "confirmed": True,
              "user_answer": answer, "reviewed_at": timestamp, "scope": "NOMINAL_DESIGN_ONLY"}
    transition_text = record({"schema_version": "i2p-revision-transition/1.0", "run_id": run_id,
                              "from_revision": previous["revision_sha256"] if previous else None,
                              "to_revision": revision,
                              "previous_transition_sha256": previous.get("transition_sha256") if previous else None,
                              "review": review})
    transition = sha(transition_text.encode())
    return {"expected_head": previous, "revision_text": revision_text, "review_text": record(review),
            "transition_text": transition_text,
            "head_text": record({"revision_sha256": revision, "transition_sha256": transition})}


class MemoryRepository:
    """A fake port makes transition ordering testable without the filesystem."""

    def __init__(self):
        self.files = {}
        self.events = []
        self.token = str(uuid4())
        self.interrupt = None

    def read(self, kind, identity=None):
        try:
            return self.files[(kind, identity)]
        except KeyError:
            raise FileNotFoundError(kind) from None

    def require_lock(self, token):
        if token != self.token:
            raise ValueError("product lock ownership changed")

    def put_immutable(self, kind, identity, data):
        if (kind, identity) in self.files and self.files[(kind, identity)] != data:
            raise ValueError("immutable record changed")
        self.files[(kind, identity)] = data
        self.events.append(kind)

    def replace_pointer(self, kind, identity, data):
        if self.interrupt == kind:
            raise OSError("simulated write interruption")
        self.files[(kind, identity)] = data
        self.events.append(kind)


class RevisionServiceTests(unittest.TestCase):
    def test_publish_order_stale_head_and_interruption(self):
        repository = MemoryRepository()
        service = RevisionService(repository, "fixture")
        self.assertIsNone(service.head())
        first = service.commit(lock_token=repository.token, **make_bundle("fixture"))
        self.assertEqual(repository.events, ["revision", "transition", "review", "head"])
        head = service.head()
        self.assertEqual(head["revision_sha256"], first["revision_sha256"])
        second = make_bundle("fixture", head, name="Second")
        with self.assertRaisesRegex(ValueError, "lock ownership"):
            service.commit(lock_token="wrong", **second)
        with self.assertRaisesRegex(ValueError, "HEAD changed"):
            service.commit(lock_token=repository.token, **make_bundle("fixture"))
        repository.interrupt = "head"
        with self.assertRaises(OSError):
            service.commit(lock_token=repository.token, **second)
        self.assertEqual(service.head(), head)
        self.assertEqual(service.review(first["revision_sha256"])["user_answer"], "Reviewed nominal values")
        repository.interrupt = None
        saved = service.commit(lock_token=repository.token, **second)
        history = service.history(service.head(), 250)
        self.assertEqual([item["to_revision"] for item in history["transitions"]],
                         [saved["revision_sha256"], first["revision_sha256"]])
        self.assertTrue(service.history(service.head(), 1)["more_transitions"])
        self.assertEqual(service.history(head, 10)["transitions"][0]["to_revision"], first["revision_sha256"])

    def test_all_bundle_validation_precedes_writes(self):
        repository = MemoryRepository()
        service = RevisionService(repository, "fixture")
        bundle = make_bundle("fixture")
        bundle["head_text"] = record({"revision_sha256": "0" * 64, "transition_sha256": "1" * 64})
        with self.assertRaisesRegex(ValueError, "HEAD payload"):
            service.commit(lock_token=repository.token, **bundle)
        self.assertEqual(repository.events, [])
        bundle = make_bundle("fixture")
        review = json.loads(bundle["review_text"])
        review["confirmed"] = False
        bundle["review_text"] = record(review)
        with self.assertRaisesRegex(ValueError, "invalid user review"):
            service.commit(lock_token=repository.token, **bundle)
        self.assertEqual(repository.events, [])

    def test_legacy_head_and_repeated_revision(self):
        repository = MemoryRepository()
        service = RevisionService(repository, "fixture")
        first = make_bundle("fixture", answer="Original review")
        rev = sha(first["revision_text"].encode())
        repository.files[("revision", rev)] = first["revision_text"].encode()
        repository.files[("review", rev)] = first["review_text"].encode()
        repository.files[("head", None)] = record({"revision_sha256": rev}).encode()
        self.assertEqual(service.review(rev)["user_answer"], "Original review")
        self.assertEqual(service.history(service.head(), 10)["transitions"], [])
        result = service.commit(lock_token=repository.token,
                                **make_bundle("fixture", service.head(), answer="Second review"))
        self.assertEqual(result["revision_sha256"], rev)
        self.assertEqual(service.review(rev)["user_answer"], "Second review")
        third = service.commit(lock_token=repository.token, **make_bundle(
            "fixture", service.head(), answer="Third review", timestamp="2026-12-11T00:00:01.000Z"))
        self.assertEqual(third["revision_sha256"], rev)
        self.assertNotEqual(third["transition_sha256"], result["transition_sha256"])
        self.assertEqual(len(service.history(service.head(), 10)["transitions"]), 2)

    def test_tampered_history_blocks_extension(self):
        repository = MemoryRepository()
        service = RevisionService(repository, "fixture")
        result = service.commit(lock_token=repository.token, **make_bundle("fixture"))
        repository.files[("transition", result["transition_sha256"])] += b" "
        head = service.head()
        with self.assertRaisesRegex(ValueError, "transition hash mismatch"):
            service.history(head, 10)
        with self.assertRaisesRegex(ValueError, "transition hash mismatch"):
            service.commit(lock_token=repository.token, **make_bundle("fixture", head, name="Second"))
        self.assertEqual(service.head(), head)


class FileRepositoryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = (Path(self.temp.name).resolve() / "fixture")
        self.root.mkdir()
        (self.root / "manifest.json").write_text('{"run_id":"fixture"}', encoding="utf-8")
        self.repository = FileRevisionRepository(str(self.root), "fixture")
        self.service = RevisionService(self.repository, "fixture")
        self.token = str(uuid4())

    def lock(self):
        folder = self.root / "industrial"
        folder.mkdir(exist_ok=True)
        (folder / ".product.lock").write_text(self.token, encoding="ascii")

    def test_real_commit_and_raw_bytes(self):
        bundle = make_bundle("fixture", name="Synthetic \u4e00\U0001f600")
        with self.assertRaisesRegex(ValueError, "lock not held"):
            self.service.commit(lock_token=self.token, **bundle)
        self.lock()
        result = self.service.commit(lock_token=self.token, **bundle)
        revision = result["revision_sha256"]
        file = self.root / "industrial" / "revisions" / (revision + ".json")
        self.assertEqual(file.read_bytes(), bundle["revision_text"].encode("utf-8"))
        self.assertEqual(sha(file.read_bytes()), revision)
        self.assertEqual(self.repository.read("head"), bundle["head_text"].encode())
        self.assertEqual(self.service.revision(revision)["product_ir"]["product"]["name"], "Synthetic \u4e00\U0001f600")
        self.assertFalse(list(self.root.rglob("*.tmp")))
        with self.assertRaisesRegex(ValueError, "invalid revision"):
            self.repository.read("revision", "../../manifest")
        file.write_bytes(file.read_bytes() + b" ")
        with self.assertRaisesRegex(ValueError, "hash mismatch"):
            self.service.revision(revision)

    def test_exclusive_immutable_and_symlink_refusal(self):
        self.lock()
        result = self.service.commit(lock_token=self.token, **make_bundle("fixture"))
        rev = result["revision_sha256"]
        data = self.repository.read("revision", rev)
        self.repository.put_immutable("revision", rev, data)
        target = self.root / "industrial" / "revisions" / (rev + ".json")
        target.write_bytes(data + b" ")
        with self.assertRaisesRegex(ValueError, "immutable record changed"):
            self.repository.put_immutable("revision", rev, data)
        outside = self.root.parent / "outside"
        outside.mkdir()
        try:
            (self.root / "industrial" / "linked").symlink_to(outside, target_is_directory=True)
        except (OSError, NotImplementedError):
            self.skipTest("symlink creation unavailable on this platform")
        reviews = self.root / "industrial" / "reviews"
        reviews.rename(reviews.with_name("reviews-old"))
        reviews.symlink_to(outside, target_is_directory=True)
        with self.assertRaisesRegex(ValueError, "unsafe directory"):
            self.repository.read("review", rev)
        self.assertEqual(list(outside.iterdir()), [])

    def test_stdio_is_fixed_and_domain_remains_read_only(self):
        def invoke(script, request):
            response = subprocess.run([sys.executable, "-I", "-B", str(ROOT / script)],
                                      input=json.dumps(request), encoding="utf-8",
                                      capture_output=True, timeout=15, check=True)
            return json.loads(response.stdout)
        args = {"root": str(self.root), "run_id": "fixture"}
        request = {"protocol": revision_stdio.PROTOCOL, "operation": "revision_head", "arguments": args}
        self.assertEqual(invoke("application.py", request)["result"], None)
        request["operation"] = "read_arbitrary_file"
        self.assertFalse(invoke("application.py", request)["ok"])
        request["protocol"] = "i2p-python-domain/1.0"
        request["operation"] = "revision_commit"
        self.assertFalse(invoke("core.py", request)["ok"])

    def test_dependency_direction(self):
        # Application services depend on their port and domain only.
        rules = {
            "i2p_application/ports.py": {"typing"},
            "i2p_application/revisions.py": {"hashlib", "json", "math", "re", "typing", "i2p_domain.contracts", ".ports"},
            "i2p_storage/revisions.py": {"os", "re", "stat", "tempfile", "pathlib", "typing", "i2p_application.revisions", "i2p_domain.contracts"},
            "i2p_interfaces/revision_stdio.py": {"sys", "i2p_domain.contracts", "i2p_storage.revisions", "i2p_application.revisions", "i2p_transport.json_stdio"},
            "i2p_transport/json_stdio.py": {"json", "sys"},
        }
        for file, allowed in rules.items():
            for node in ast.walk(ast.parse((ROOT / "src" / file).read_text(encoding="utf-8"))):
                if isinstance(node, ast.Import):
                    imports = [item.name for item in node.names]
                elif isinstance(node, ast.ImportFrom):
                    imports = ["." * node.level + (node.module or "")]
                else:
                    continue
                for name in imports:
                    self.assertIn(name, allowed, file + " has forbidden dependency " + name)


if __name__ == "__main__":
    unittest.main()
