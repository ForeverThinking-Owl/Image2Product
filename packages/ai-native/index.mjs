// Public entry point for Phase 1 AI-Native Product Creation Loop modules.
export {
  INTENT_STATUSES,
  createIntentField,
  isConfirmedRequirement,
  confirmIntentField,
  buildProductIntent,
  extractConfirmedRequirements,
  extractProposedParameters,
  extractUnknowns,
  parseModificationRequest
} from './intent.mjs'

export {
  DEFAULT_STEPPED_PARAMS,
  listCatalogMaterials,
  getCatalogMaterial,
  compileSteppedBookcaseRecipe,
  proposeSteppedCandidates
} from './construction.mjs'

export {
  VISUAL_INTERFACE_SCHEMA,
  THREE_JS_VIEWER_AUDIT,
  buildVisualInterfaceState,
  validateSelectionNotStale
} from './visual-interface.mjs'

export {
  LIVING_PRODUCT_SCHEMA,
  deriveLivingProductState
} from './state.mjs'

export {
  AUTONOMY_POLICY,
  createProductAgentTools
} from './tools.mjs'

export {
  LOOP_STAGES,
  createGenerativeConstructionLoop
} from './loop.mjs'

// Phase 2 exports (additive; Phase 1 exports above preserved verbatim)
export {
  HOST_ADAPTERS,
  checkVersionCompatibility,
  listSupportedHosts,
  detectHosts,
  installHost,
  upgradeHost,
  uninstallHost,
  diagnoseHost,
  probeMcpServer
} from './installer.mjs'

export {
  inspectImageLocally,
  createVisionProviderRegistry,
  inferProductTypeFromMultimodal,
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
  proposeProductCandidates,
  runGenericEngineeringChecks,
  evaluateCompletionState
} from './construction-graph.mjs'

export { exportPdfProductPackage } from './pdf-package.mjs'
export { startLivingWorkspaceServer } from './living-workspace.mjs'
export { createProductAgentRuntime } from './runtime.mjs'
export { buildMcpToolDefinitions, serveAiNativeMcp } from './mcp-server.mjs'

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
