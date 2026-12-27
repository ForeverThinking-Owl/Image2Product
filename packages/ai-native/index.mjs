// Public engineering modules and host adapters.
export {
  INTENT_STATUSES,
  createIntentField,
  isConfirmedRequirement,
  buildProductIntent,
  extractConfirmedRequirements,
  extractProposedParameters,
  extractUnknowns,
} from './intent.mjs'

export {
  DEFAULT_STEPPED_PARAMS,
  listCatalogMaterials,
  getCatalogMaterial,
  compileSteppedBookcaseRecipe,
} from './construction.mjs'

export {
  VISUAL_INTERFACE_SCHEMA,
  buildVisualInterfaceState,
  validateSelectionNotStale
} from './visual-interface.mjs'

export {
  LIVING_PRODUCT_SCHEMA,
  deriveLivingProductState
} from './state.mjs'


export {
  inspectImageLocally,
  ingestMultimodalCreativeInput
} from './multimodal.mjs'

export {
  CONSTRUCTION_GRAPH_SCHEMA,
  MULTI_INDUSTRY_MATERIALS,
  PRODUCT_FAMILIES,
  resolveAnyMaterial,
  listAllMaterials,
  listProductFamilies,
  compileProductGraph,
  extractPartManufacturingSpecs,
  runGenericEngineeringChecks,
  evaluateCompletionState
} from './construction-graph.mjs'

export async function exportPdfProductPackage(args) { return (await import('./pdf-package.mjs')).exportPdfProductPackage(args) }
export { createProductAgentRuntime } from './runtime.mjs'
export { createSession, buildMcpToolDefinitions, serveAiNativeMcp } from './mcp-server.mjs'

// Manufacturing Intelligence M1 exports
export {
  PRODUCT_DOMAIN_PROFILE_SCHEMA,
  MANUFACTURING_PROCESS_PROFILE_SCHEMA,
  PART_MANUFACTURING_SPEC_SCHEMA,
  VERIFICATION_AUTHENTICITY_LEVELS,
  PRODUCT_DOMAIN_PROFILES,
  MANUFACTURING_PROCESS_PROFILES,
  MATERIAL_PROCESSABILITY_CATALOG,
  resolveMaterialProcessability,
  getProcessProfile,
  getProductDomainProfile,
  listProcessProfiles,
  listProductDomainProfiles,
  listMaterialProcessability,
  createPartManufacturingSpec,
  resolveProcessCompatibility,
  discoverApplicableDfmChecks
} from './manufacturing-profiles.mjs'

export {
  probeOcctManufacturingApi,
  buildAndInspectManufacturingSolid,
  inspectStepForManufacturing
} from './occt-manufacturing.mjs'

export {
  DFM_RESULT_SCHEMA,
  MeshBVH,
  computeWallThicknessField,
  buildDfmResult,
  evaluatePartDfm
} from './dfm-engine.mjs'

export {
  DFM_EVIDENCE_SCHEMA,
  buildPartInputChannels,
  savePartDfmEvidence,
  loadAllDfmEvidence,
  evaluateSelectiveEvidenceValidity,
  compareDfmReports,
  buildDfmRiskSummaryAndProposals
} from './dfm-evidence.mjs'
