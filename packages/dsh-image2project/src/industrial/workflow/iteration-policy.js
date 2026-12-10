// Deterministic feedback classification, not a free-form LLM decision or release gate.
const stages=["RECOGNIZE","SOLVE","PROFESSIONAL_EXECUTION","DELIVER","CONNECT_HARDWARE"];
const types={
  "recognition_mismatch": {
    "target": "RECOGNIZE",
    "recheck": [
      "recognition",
      "product_ir",
      "web",
      "print",
      "engineering"
    ],
    "revision_required": true,
    "reason": "Correct source observations, profile or selected subject; do not overwrite evidence."
  },
  "design_change": {
    "target": "SOLVE",
    "recheck": [
      "math",
      "product_ir",
      "web",
      "print",
      "engineering"
    ],
    "revision_required": true,
    "reason": "Recalculate only changed constraints and derive the rest; confirm new nominal targets."
  },
  "mathematical_conflict": {
    "target": "SOLVE",
    "recheck": [
      "math",
      "product_ir",
      "web",
      "print",
      "engineering"
    ],
    "revision_required": true,
    "reason": "Resolve the explicit constraint conflict with registered algorithms and new evidence."
  },
  "manufacturing_constraint": {
    "target": "SOLVE",
    "recheck": [
      "math",
      "product_ir",
      "web",
      "print",
      "engineering"
    ],
    "revision_required": true,
    "reason": "Bring actual material/process/device constraints back into design; revise only if design changes."
  },
  "provider_output_mismatch": {
    "target": "PROFESSIONAL_EXECUTION",
    "recheck": [
      "provider_result",
      "web",
      "print",
      "engineering"
    ],
    "revision_required": false,
    "reason": "Regenerate or verify a candidate against the unchanged reviewed design; if constraints change, route to SOLVE."
  },
  "presentation_only": {
    "target": "DELIVER",
    "recheck": [
      "web"
    ],
    "revision_required": false,
    "reason": "Only view, camera, display or presentation format. Actual product appearance or CMF changes are design_change."
  },
  "prototype_scale_only": {
    "target": "PROFESSIONAL_EXECUTION",
    "recheck": [
      "print"
    ],
    "revision_required": false,
    "reason": "Change only the physical preview scale or prototype preparation, not product dimensions."
  },
  "engineering_export_only": {
    "target": "DELIVER",
    "recheck": [
      "engineering"
    ],
    "revision_required": false,
    "reason": "Correct export, drawing representation or document packaging; engineering data changes require SOLVE."
  },
  "provider_dependency": {
    "target": "PROFESSIONAL_EXECUTION",
    "recheck": [
      "provider_availability"
    ],
    "revision_required": false,
    "reason": "Resolve dependency/authorization or select another registered provider, not new product dimensions."
  },
  "artifact_integrity": {
    "target": "PROFESSIONAL_EXECUTION",
    "recheck": [
      "provider_result",
      "web",
      "print",
      "engineering"
    ],
    "revision_required": false,
    "reason": "Check original receipt and regenerate affected digital outputs; never edit released hashes."
  },
  "device_connection": {
    "target": "CONNECT_HARDWARE",
    "recheck": [
      "hardware_profile",
      "hardware_connection"
    ],
    "revision_required": false,
    "reason": "Resolve the optional device connection or authorization; machine limits that change design route to SOLVE."
  },
  "needs_triage": {
    "target": null,
    "recheck": [],
    "revision_required": null,
    "reason": "Clarify the engineering impact before deciding which stage to revisit."
  }
};
export function planIteration({source_stage,feedback_kind,channel,detail}){
 if(!stages.includes(source_stage))throw Error("invalid source_stage");
 if(!Object.hasOwn(types,feedback_kind))throw Error("invalid feedback_kind");
 if(channel!==undefined&&channel!==null&&!["web","print","engineering"].includes(channel))throw Error("invalid delivery channel");
 if(typeof detail!=="string"||!detail.trim()||detail.length>4000)throw Error("feedback requires a concise actual observation or request");
 const rule=types[feedback_kind];
 if(source_stage==="DELIVER"&&(!channel||!["web","print","engineering"].includes(channel)))throw Error("delivery feedback must identify its channel");
 // A request can arrive before or after the affected stage. It is a recommendation, not an autonomous transition.
 return {schema_version:"i2p-iteration-plan/1.0",source_stage,feedback_kind,channel:channel??null,detail:detail.trim(),return_to:rule.target,recheck:rule.recheck.slice(),
  new_product_revision_if_design_changes:rule.revision_required,
  next_action:rule.reason,requires_actual_user_confirmation:rule.revision_required===true,
  scope:"ROUTING_RECOMMENDATION_ONLY",production_release:"NONE"};
}
export const iterationKinds=()=>Object.keys(types);
export const iterationStages=()=>[...stages];
