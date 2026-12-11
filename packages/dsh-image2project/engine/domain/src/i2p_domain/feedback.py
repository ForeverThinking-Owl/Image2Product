"""Deterministic routing recommendations; no project mutation."""
from .contracts import CONTRACT, require, trim, length


def plan_iteration(source_stage, feedback_kind, detail, channel=None):
    require(source_stage in CONTRACT["stages"], "invalid source_stage")
    require(isinstance(feedback_kind, str) and feedback_kind in CONTRACT["feedback"], "invalid feedback_kind")
    require(channel is None or channel in ("web", "print", "engineering"), "invalid delivery channel")
    require(isinstance(detail, str) and trim(detail) and length(detail) <= 4000,
            "feedback requires a concise actual observation or request")
    require(source_stage != "DELIVER" or channel in ("web", "print", "engineering"),
            "delivery feedback must identify its channel")
    rule = CONTRACT["feedback"][feedback_kind]
    return {"schema_version": "i2p-iteration-plan/1.0", "source_stage": source_stage,
            "feedback_kind": feedback_kind, "channel": channel, "detail": trim(detail),
            "return_to": rule["target"], "recheck": list(rule["recheck"]),
            "new_product_revision_if_design_changes": rule["revision_required"], "next_action": rule["reason"],
            "requires_actual_user_confirmation": rule["revision_required"] is True,
            "scope": "ROUTING_RECOMMENDATION_ONLY", "production_release": "NONE"}
