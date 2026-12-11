"""Tripo adapter declaration; paid API execution remains behind the consent-aware legacy tools."""
def probe(configuration=None):
    return {"available":None,"status":"DELEGATED_TO_LEGACY_TOOLS",
            "execution_owner":"i2p_tripo_*","requires_explicit_cost_consent":True,
            "note":"Use the existing balance/status tools for live account checks; this descriptor never submits a paid task."}
