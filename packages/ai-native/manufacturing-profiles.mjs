// Orthogonal Product Domain Profile & Manufacturing Process Profile data model (M1).
// Strict M x N separation: one product can use multiple processes across its parts;
// one process can apply to many product domains.
// Missing required material or process parameters MUST return UNKNOWN — never guessed.
//
// Audit note on skills/image2product/scripts/i2p_domain/process_catalog.json:
// Checked repository-wide references: process_catalog.json has zero active runtime imports
// (only documentation references). It is preserved untouched under skills/ to keep the
// frozen 0.73.0-rc.1 distribution lock (npm run verify) green while this module provides
// the live AI-Native M1 Process Profile catalog.

export const PRODUCT_DOMAIN_PROFILE_SCHEMA = 'i2p-product-domain/1.0'
export const MANUFACTURING_PROCESS_PROFILE_SCHEMA = 'i2p-manufacturing-process/1.0'
export const PART_MANUFACTURING_SPEC_SCHEMA = 'i2p-part-manufacturing/1.0'

export const VERIFICATION_AUTHENTICITY_LEVELS = Object.freeze([
  'DFM_SUGGESTED',
  'GEOMETRY_CHECKED',
  'SIMULATED',
  'TOOLING_DESIGNED',
  'TRIAL_VALIDATED',
  'PRODUCTION_VALIDATED'
])

export const PRODUCT_DOMAIN_PROFILES = Object.freeze({
  acoustic_enclosure: {
    schema: PRODUCT_DOMAIN_PROFILE_SCHEMA,
    domain_id: 'acoustic_enclosure',
    display_name: 'Acoustic Enclosure / Consumer Audio',
    product_families: ['wireless_speaker'],
    functional_roles: ['acoustic_chamber', 'driver_baffle', 'bezel_trim', 'internal_chassis', 'control_interface', 'acoustic_grille'],
    domain_constraints: [
      { id: 'airtight_acoustic_seal', kind: 'interface', severity: 'BLOCKER', description: 'Acoustic enclosure seams must seal without air leaks.' },
      { id: 'cosmetic_class_a_exterior', kind: 'appearance', severity: 'HIGH', description: 'Visible outer housing requires sink/parting-line control.' },
      { id: 'driver_concentricity', kind: 'datum_tolerance', severity: 'HIGH', description: 'Driver mount coaxial to baffle opening.' }
    ],
    candidate_processes_by_role: {
      acoustic_chamber: ['injection_molding', 'cnc_machining', 'die_casting', 'additive_manufacturing'],
      bezel_trim: ['cnc_machining', 'injection_molding', 'aluminum_extrusion'],
      internal_chassis: ['sheet_metal', 'die_casting', 'cnc_machining'],
      control_interface: ['cnc_machining', 'injection_molding', 'additive_manufacturing']
    }
  },
  panel_casework: {
    schema: PRODUCT_DOMAIN_PROFILE_SCHEMA,
    domain_id: 'panel_casework',
    display_name: 'Panel Furniture & Casework',
    product_families: ['stepped_6_bay_bookcase'],
    functional_roles: ['horizontal_shelf', 'vertical_divider', 'back_panel', 'joinery_hardware'],
    domain_constraints: [
      { id: 'shelf_deflection_limit', kind: 'structural', severity: 'BLOCKER', description: 'Shelf span deflection must remain within confirmed limit.' },
      { id: 'floor_stability', kind: 'stability', severity: 'BLOCKER', description: 'Loaded casework must satisfy overturning equilibrium.' },
      { id: 'joinery_bore_clearance', kind: 'assembly', severity: 'BLOCKER', description: 'Bore depth and edge margin must respect stock thickness.' }
    ],
    candidate_processes_by_role: {
      horizontal_shelf: ['woodworking_panel'],
      vertical_divider: ['woodworking_panel'],
      back_panel: ['woodworking_panel']
    }
  },
  small_appliance: {
    schema: PRODUCT_DOMAIN_PROFILE_SCHEMA,
    domain_id: 'small_appliance',
    display_name: 'Small Kitchen & Home Appliance',
    product_families: ['coffee_machine'],
    functional_roles: ['exterior_housing', 'structural_frame', 'water_reservoir', 'drip_grate', 'thermal_component', 'handle_trim'],
    domain_constraints: [
      { id: 'thermal_clearance', kind: 'safety', severity: 'BLOCKER', description: 'Hot zones require thermal isolation from polymer shells.' },
      { id: 'food_contact_material', kind: 'compliance', severity: 'BLOCKER', description: 'Wetted surfaces require certified food-contact grade.' }
    ],
    candidate_processes_by_role: {
      exterior_housing: ['injection_molding', 'sheet_metal', 'die_casting'],
      structural_frame: ['sheet_metal', 'die_casting', 'cnc_machining'],
      drip_grate: ['sheet_metal', 'cnc_machining'],
      water_reservoir: ['injection_molding'],
      handle_trim: ['woodworking_panel', 'injection_molding', 'cnc_machining']
    }
  },
  lighting_fixture: {
    schema: PRODUCT_DOMAIN_PROFILE_SCHEMA,
    domain_id: 'lighting_fixture',
    display_name: 'Architectural Lighting Fixture',
    product_families: ['desk_lamp'],
    functional_roles: ['weighted_base', 'articulated_arm', 'hinge_joint', 'lamp_shade', 'optical_diffuser'],
    domain_constraints: [
      { id: 'tip_stability', kind: 'stability', severity: 'BLOCKER', description: 'Base counterweight must prevent tipping at full extension.' },
      { id: 'thermal_led_path', kind: 'thermal', severity: 'HIGH', description: 'LED head requires conductive heat dissipation.' }
    ],
    candidate_processes_by_role: {
      weighted_base: ['cnc_machining', 'die_casting', 'sheet_metal'],
      articulated_arm: ['aluminum_extrusion', 'cnc_machining', 'sheet_metal'],
      lamp_shade: ['sheet_metal', 'injection_molding', 'cnc_machining'],
      optical_diffuser: ['injection_molding', 'additive_manufacturing']
    }
  },
  power_tool: {
    schema: PRODUCT_DOMAIN_PROFILE_SCHEMA,
    domain_id: 'power_tool',
    display_name: 'Handheld Power Tool',
    product_families: ['power_tool_housing'],
    functional_roles: ['clamshell_housing', 'ergonomic_overmold', 'gearbox_housing', 'battery_interface'],
    domain_constraints: [
      { id: 'drop_impact_ribs', kind: 'structural', severity: 'HIGH', description: 'Internal ribs and screw bosses must withstand drop shock.' },
      { id: 'clamshell_parting_fit', kind: 'interface', severity: 'HIGH', description: 'Split housing requires planar parting and alignment bosses.' }
    ],
    candidate_processes_by_role: {
      clamshell_housing: ['injection_molding', 'additive_manufacturing'],
      gearbox_housing: ['die_casting', 'cnc_machining'],
      battery_interface: ['injection_molding']
    }
  },
  industrial_housing: {
    schema: PRODUCT_DOMAIN_PROFILE_SCHEMA,
    domain_id: 'industrial_housing',
    display_name: 'Industrial Instrument Enclosure',
    product_families: ['industrial_enclosure'],
    functional_roles: ['enclosure_body', 'mounting_bracket', 'front_bezel', 'heatsink_rail'],
    domain_constraints: [
      { id: 'ip_gasket_land', kind: 'interface', severity: 'HIGH', description: 'Perimeter flange must support continuous gasket compression.' },
      { id: 'emi_grounding', kind: 'electrical', severity: 'MEDIUM', description: 'Metallic chassis panels require conductive bonding path.' }
    ],
    candidate_processes_by_role: {
      enclosure_body: ['sheet_metal', 'aluminum_extrusion', 'die_casting', 'cnc_machining', 'injection_molding'],
      mounting_bracket: ['sheet_metal', 'cnc_machining'],
      heatsink_rail: ['aluminum_extrusion', 'cnc_machining']
    }
  },
  drinkware_vessel: {
    schema: PRODUCT_DOMAIN_PROFILE_SCHEMA,
    domain_id: 'drinkware_vessel',
    display_name: 'Insulated Drinkware Vessel',
    product_families: ['insulated_tumbler'],
    functional_roles: ['vessel_body', 'threaded_lid', 'sealing_gasket'],
    domain_constraints: [
      { id: 'leakproof_thread_seal', kind: 'interface', severity: 'BLOCKER', description: 'Lid and vessel mouth must compress elastomer gasket uniformly.' }
    ],
    candidate_processes_by_role: {
      vessel_body: ['sheet_metal', 'cnc_machining', 'injection_molding'],
      threaded_lid: ['injection_molding', 'additive_manufacturing']
    }
  }
})

export const MATERIAL_PROCESSABILITY_CATALOG = Object.freeze({
  // --- Thermoplastics (Injection Molding & AM) ---
  ABS: {
    material_id: 'ABS',
    aliases: ['ABS_MATTE_CHARCOAL'],
    family: 'ABS',
    polymer_structure: 'amorphous',
    processes: ['injection_molding', 'cnc_machining', 'additive_manufacturing'],
    density_kg_m3: 1050,
    injection_molding: {
      wall_min_mm: 1.1,
      wall_max_mm: 3.6,
      wall_nominal_recommended_mm: [1.5, 3.0],
      max_thickness_ratio: 1.5,
      shrinkage_pct: [0.4, 0.7],
      min_draft_smooth_deg: 1.0,
      min_draft_floor_deg: 0.5,
      texture_draft_deg_per_0_025mm: 1.0,
      rib_thickness_ratio: [0.4, 0.6],
      rib_max_height_ratio: 3.0,
      boss_wall_ratio_max: 0.6,
      root_fillet_ratio_min: 0.25,
      sink_sensitivity: 'MEDIUM',
      cavity_pressure_MPa: [30, 45],
      max_flow_length_ratio: 150
    },
    cnc_machining: { min_wall_mm: 1.2 },
    additive_manufacturing: { min_wall_mm: 1.0, max_overhang_deg: 45 },
    knowledge_class: 'empirical_formula',
    source: 'Protolabs Injection Molding Design Guidelines & Covestro ABS General Design Guide (generic baseline; verify resin datasheet)',
    uncertainty: 'Grade-dependent; filled or high-flow ABS grades shift wall/shrinkage windows by +-15-25%.'
  },
  PC: {
    material_id: 'PC',
    aliases: ['WARM_LED_DIFFUSER', 'TEAL_LED_INDICATOR'],
    family: 'PC',
    polymer_structure: 'amorphous',
    processes: ['injection_molding', 'cnc_machining'],
    density_kg_m3: 1200,
    injection_molding: {
      wall_min_mm: 1.0,
      wall_max_mm: 3.0,
      wall_nominal_recommended_mm: [1.5, 2.8],
      max_thickness_ratio: 1.4,
      shrinkage_pct: [0.5, 0.7],
      min_draft_smooth_deg: 1.0,
      min_draft_floor_deg: 0.5,
      texture_draft_deg_per_0_025mm: 1.0,
      rib_thickness_ratio: [0.4, 0.6],
      rib_max_height_ratio: 3.0,
      boss_wall_ratio_max: 0.6,
      root_fillet_ratio_min: 0.25,
      sink_sensitivity: 'LOW_MEDIUM',
      cavity_pressure_MPa: [45, 65],
      max_flow_length_ratio: 100
    },
    cnc_machining: { min_wall_mm: 1.2 },
    knowledge_class: 'empirical_formula',
    source: 'Covestro Makrolon PC Design Guide & Protolabs Resin Table (generic baseline)',
    uncertainty: 'High melt viscosity; long flow paths require CAE filling verification.'
  },
  PC_ABS: {
    material_id: 'PC_ABS',
    aliases: ['PC_ABS_YELLOW'],
    family: 'PC_ABS',
    polymer_structure: 'amorphous',
    processes: ['injection_molding', 'cnc_machining'],
    density_kg_m3: 1150,
    injection_molding: {
      wall_min_mm: 1.0,
      wall_max_mm: 3.5,
      wall_nominal_recommended_mm: [1.5, 3.0],
      max_thickness_ratio: 1.5,
      shrinkage_pct: [0.5, 0.7],
      min_draft_smooth_deg: 1.0,
      min_draft_floor_deg: 0.5,
      texture_draft_deg_per_0_025mm: 1.0,
      rib_thickness_ratio: [0.4, 0.6],
      rib_max_height_ratio: 3.0,
      boss_wall_ratio_max: 0.6,
      root_fillet_ratio_min: 0.25,
      sink_sensitivity: 'MEDIUM',
      cavity_pressure_MPa: [38, 55],
      max_flow_length_ratio: 130
    },
    cnc_machining: { min_wall_mm: 1.2 },
    knowledge_class: 'empirical_formula',
    source: 'Covestro Bayblend PC/ABS Design Guide & Protolabs Resin Table (generic baseline)',
    uncertainty: 'Blend ratio (PC:ABS) alters viscosity and shrinkage.'
  },
  PP: {
    material_id: 'PP',
    aliases: [],
    family: 'PP',
    polymer_structure: 'semi_crystalline',
    processes: ['injection_molding'],
    density_kg_m3: 905,
    injection_molding: {
      wall_min_mm: 0.9,
      wall_max_mm: 4.0,
      wall_nominal_recommended_mm: [1.2, 3.2],
      max_thickness_ratio: 1.35,
      shrinkage_pct: [1.0, 2.5],
      min_draft_smooth_deg: 1.0,
      min_draft_floor_deg: 0.5,
      texture_draft_deg_per_0_025mm: 1.0,
      rib_thickness_ratio: [0.4, 0.5],
      rib_max_height_ratio: 3.0,
      boss_wall_ratio_max: 0.5,
      root_fillet_ratio_min: 0.25,
      sink_sensitivity: 'HIGH',
      cavity_pressure_MPa: [28, 40],
      max_flow_length_ratio: 200
    },
    knowledge_class: 'empirical_formula',
    source: 'Protolabs & SABIC Polypropylene Molding Design Guidelines (generic baseline)',
    uncertainty: 'High semi-crystalline shrinkage (1.0-2.5%) strongly sensitive to cooling rate and wall transitions.'
  },
  PA66: {
    material_id: 'PA66',
    aliases: ['PA6', 'NYLON'],
    family: 'PA66',
    polymer_structure: 'semi_crystalline',
    processes: ['injection_molding', 'cnc_machining'],
    density_kg_m3: 1140,
    injection_molding: {
      wall_min_mm: 0.8,
      wall_max_mm: 3.0,
      wall_nominal_recommended_mm: [1.0, 2.5],
      max_thickness_ratio: 1.35,
      shrinkage_pct: [0.8, 2.0],
      min_draft_smooth_deg: 1.0,
      min_draft_floor_deg: 0.5,
      texture_draft_deg_per_0_025mm: 1.2,
      rib_thickness_ratio: [0.4, 0.55],
      rib_max_height_ratio: 3.0,
      boss_wall_ratio_max: 0.55,
      root_fillet_ratio_min: 0.25,
      sink_sensitivity: 'HIGH',
      cavity_pressure_MPa: [40, 60],
      max_flow_length_ratio: 170
    },
    cnc_machining: { min_wall_mm: 1.2 },
    knowledge_class: 'empirical_formula',
    source: 'DuPont Zytel PA66 Molding Manual & Protolabs Resin Guidelines (generic baseline)',
    uncertainty: 'Moisture absorption and glass-fiber orientation create anisotropic shrinkage.'
  },
  POM: {
    material_id: 'POM',
    aliases: ['ACETAL', 'DELRIN'],
    family: 'POM',
    polymer_structure: 'semi_crystalline',
    processes: ['injection_molding', 'cnc_machining'],
    density_kg_m3: 1410,
    injection_molding: {
      wall_min_mm: 0.8,
      wall_max_mm: 3.0,
      wall_nominal_recommended_mm: [1.0, 2.5],
      max_thickness_ratio: 1.3,
      shrinkage_pct: [1.8, 2.5],
      min_draft_smooth_deg: 1.0,
      min_draft_floor_deg: 0.5,
      texture_draft_deg_per_0_025mm: 1.0,
      rib_thickness_ratio: [0.4, 0.5],
      rib_max_height_ratio: 3.0,
      boss_wall_ratio_max: 0.5,
      root_fillet_ratio_min: 0.25,
      sink_sensitivity: 'HIGH',
      cavity_pressure_MPa: [40, 60],
      max_flow_length_ratio: 140
    },
    cnc_machining: { min_wall_mm: 1.0 },
    knowledge_class: 'empirical_formula',
    source: 'DuPont Delrin Design Guide & Protolabs Resin Guidelines (generic baseline)',
    uncertainty: 'High crystallization shrinkage makes thick sections prone to internal voids.'
  },

  // --- Metals (CNC, Sheet Metal, Extrusion, Die Casting) ---
  AL_6061_T6: {
    material_id: 'AL_6061_T6',
    aliases: [
      'AL_6061_ANODIZED',
      'AL_6061_ANODIZED_DARK_GREY',
      'AL_6061_ANODIZED_TITANIUM_GREY',
      'AL_6061_ANODIZED_OBSIDIAN',
      'AL_6061_ANODIZED_SILVER',
      'AL_6061'
    ],
    family: 'AL_6061',
    explicit_temper: 'T6',
    temper_dependent_processes: ['sheet_metal'],
    processes: ['cnc_machining', 'sheet_metal', 'aluminum_extrusion'],
    density_kg_m3: 2700,
    cnc_machining: {
      min_wall_mm: 0.8,
      max_pocket_depth_to_tool_dia: 4.0,
      preferred_min_internal_radius_mm: 1.5
    },
    sheet_metal: {
      thickness_range_mm: [0.8, 6.0],
      min_bend_radius_factor_T: 2.0,
      k_factor_typical: 0.42,
      min_hole_to_bend_T_plus_R: 1.5
    },
    aluminum_extrusion: {
      min_wall_mm: 1.25,
      max_wall_thickness_ratio: 2.0,
      max_tongue_ratio: 3.0,
      min_corner_radius_mm: 0.5
    },
    knowledge_class: 'empirical_formula',
    source: 'ASM Handbook Vol. 2 / Aluminum Association Extrusion Standards / Xometry CNC & Sheet Metal Design Guide',
    uncertainty: '6061-T6 cracks on tight sheet bends unless annealed or bent with >=2T inner radius.'
  },
  AL_6063_T5: {
    material_id: 'AL_6063_T5',
    aliases: ['AL_6063'],
    family: 'AL_6063',
    processes: ['aluminum_extrusion', 'cnc_machining'],
    density_kg_m3: 2700,
    cnc_machining: {
      min_wall_mm: 0.8,
      max_pocket_depth_to_tool_dia: 4.0,
      preferred_min_internal_radius_mm: 1.5
    },
    aluminum_extrusion: {
      min_wall_mm: 1.0,
      max_wall_thickness_ratio: 2.0,
      max_tongue_ratio: 3.0,
      min_corner_radius_mm: 0.4
    },
    knowledge_class: 'empirical_formula',
    source: 'Aluminum Extruders Council (AEC) Profile Design Manual (generic baseline)',
    uncertainty: 'Minimum wall thickness increases with Circumscribing Circle Diameter (CCD > 100 mm).'
  },
  AL_5052_H32: {
    material_id: 'AL_5052_H32',
    aliases: ['SHEET_AL_5052', 'AL_5052'],
    family: 'AL_5052',
    processes: ['sheet_metal', 'cnc_machining'],
    density_kg_m3: 2680,
    sheet_metal: {
      thickness_range_mm: [0.5, 6.0],
      min_bend_radius_factor_T: 1.0,
      k_factor_typical: 0.38,
      min_hole_to_bend_T_plus_R: 1.5
    },
    cnc_machining: { min_wall_mm: 0.8 },
    knowledge_class: 'empirical_formula',
    source: 'Xometry & Protolabs Sheet Metal Design Guidelines (5052-H32 bendability)',
    uncertainty: 'Springback and K-factor require press-brake coupon calibration on actual die tooling.'
  },
  SS_304: {
    material_id: 'SS_304',
    aliases: ['SS_304_BRUSHED', 'CHROME_POLISHED'],
    family: 'SS_304',
    processes: ['sheet_metal', 'cnc_machining'],
    density_kg_m3: 7930,
    sheet_metal: {
      thickness_range_mm: [0.5, 6.0],
      min_bend_radius_factor_T: 1.0,
      k_factor_typical: 0.44,
      min_hole_to_bend_T_plus_R: 2.0
    },
    cnc_machining: {
      min_wall_mm: 0.8,
      max_pocket_depth_to_tool_dia: 3.5,
      preferred_min_internal_radius_mm: 2.0
    },
    knowledge_class: 'empirical_formula',
    source: 'AISI 304 Sheet Forming & Xometry Machining Guidelines (generic baseline)',
    uncertainty: 'Work hardening increases forming tonnage and springback compared to carbon steel.'
  },
  SPCC_STEEL: {
    material_id: 'SPCC_STEEL',
    aliases: ['CRS_STEEL', 'SPCC'],
    family: 'SPCC',
    processes: ['sheet_metal'],
    density_kg_m3: 7850,
    sheet_metal: {
      thickness_range_mm: [0.5, 6.0],
      min_bend_radius_factor_T: 1.0,
      k_factor_typical: 0.40,
      min_hole_to_bend_T_plus_R: 1.5
    },
    knowledge_class: 'empirical_formula',
    source: 'JIS G3141 SPCC & Standard Press-Brake Air-Bending Practice',
    uncertainty: 'Actual K-factor depends on V-die opening ratio.'
  },

  // --- Additive Manufacturing Materials ---
  PLA_FDM: {
    material_id: 'PLA_FDM',
    aliases: ['PLA', 'PETG_FDM'],
    family: 'FDM_POLYMER',
    processes: ['additive_manufacturing'],
    density_kg_m3: 1240,
    additive_manufacturing: {
      am_technology: 'FDM',
      min_wall_mm: 1.0,
      recommended_wall_mm: 1.2,
      max_overhang_deg: 45,
      self_supporting_powder: false,
      max_bridge_mm: 10.0
    },
    knowledge_class: 'empirical_formula',
    source: 'Prusa / Xometry FDM Design Guidelines (0.4 mm nozzle baseline)',
    uncertainty: 'Nozzle diameter, layer height, and cooling fan alter overhang and minimum wall limits.'
  },
  SLA_RESIN: {
    material_id: 'SLA_RESIN',
    aliases: ['RESIN_SLA'],
    family: 'SLA_RESIN',
    processes: ['additive_manufacturing'],
    density_kg_m3: 1180,
    additive_manufacturing: {
      am_technology: 'SLA',
      min_wall_mm: 0.6,
      recommended_wall_mm: 1.0,
      max_overhang_deg: 45,
      self_supporting_powder: false,
      max_bridge_mm: 6.0
    },
    knowledge_class: 'empirical_formula',
    source: 'Formlabs / Protolabs SLA Design Guidelines (generic baseline)',
    uncertainty: 'Thin unsupported walls warp during UV post-cure.'
  },
  PA12_SLS: {
    material_id: 'PA12_SLS',
    aliases: ['SLS_NYLON'],
    family: 'SLS_POLYMER',
    processes: ['additive_manufacturing'],
    density_kg_m3: 950,
    additive_manufacturing: {
      am_technology: 'SLS',
      min_wall_mm: 0.7,
      recommended_wall_mm: 1.0,
      max_overhang_deg: 90,
      self_supporting_powder: true,
      max_bridge_mm: 50.0
    },
    knowledge_class: 'empirical_formula',
    source: 'EOS PA2200 / Xometry SLS Design Guidelines (generic baseline)',
    uncertainty: 'Powder bed supports overhangs but hollow cavities still need powder escape holes.'
  },

  // --- Die Casting (Profile baseline for future M2 extension) ---
  ADC12: {
    material_id: 'ADC12',
    aliases: ['A380'],
    family: 'AL_DIE_CAST',
    processes: ['die_casting'],
    density_kg_m3: 2740,
    die_casting: {
      wall_min_mm: 1.2,
      wall_max_mm: 5.0,
      min_draft_outer_deg: 1.0,
      min_draft_inner_deg: 2.0,
      cavity_pressure_MPa: [50, 90]
    },
    knowledge_class: 'empirical_formula',
    source: 'NADCA Product Specification Standards for Die Castings (generic baseline)',
    uncertainty: 'Requires thermal solidification simulation (MAGMA/Flow-3D) for porosity verification.'
  },

  // --- Woodworking / Panel Processing (mapped to existing supply_catalog.json) ---
  WOOD_PANEL: {
    material_id: 'WOOD_PANEL',
    aliases: ['METSA_BIRCH_18', 'METSA_BIRCH_21', 'BIRCH_PLY_18', 'MDF_18', 'MDF', 'WALNUT_WOOD_TRIM'],
    family: 'ENGINEERED_WOOD_PANEL',
    processes: ['woodworking_panel'],
    density_kg_m3: 680,
    woodworking_panel: {
      reuses_existing_methods: ['profile.design', 'engineering.shelf_beam', 'engineering.floor_equilibrium', 'manufacturing.nesting_optimize']
    },
    knowledge_class: 'empirical_formula',
    source: 'Reuses Image2Product skills/image2product/scripts/i2p_domain/supply_catalog.json',
    uncertainty: 'Exact mechanical bounds come from selected supply_catalog.json record.'
  }
})

export const MANUFACTURING_PROCESS_PROFILES = Object.freeze({
  injection_molding: {
    schema: MANUFACTURING_PROCESS_PROFILE_SCHEMA,
    process_id: 'injection_molding',
    display_name: 'Injection Molding',
    status: 'IMPLEMENTED_M1',
    compatible_material_families: ['ABS', 'PC', 'PC_ABS', 'PP', 'PA66', 'POM'],
    required_process_inputs: ['material_id', 'pull_direction'],
    optional_process_inputs: ['surface_texture_class', 'texture_depth_mm', 'class_a_faces', 'rib_specs', 'boss_specs'],
    deterministic_checks: [
      'dfm.im.wall_thickness',
      'dfm.im.draft_angle',
      'dfm.im.undercut',
      'dfm.im.parting_line',
      'dfm.im.core_cavity_feasibility',
      'dfm.im.rib_boss_geometry',
      'dfm.im.ejection_feasibility'
    ],
    empirical_risk_checks: [
      'dfm.im.sink_mark_risk'
    ],
    simulation_only_candidates: [
      'dfm.im.gate_location_candidate',
      'dfm.im.cooling_layout_risk',
      'dfm.im.weld_line_risk'
    ],
    verification_ladder: VERIFICATION_AUTHENTICITY_LEVELS,
    typical_tolerance_standard: 'ISO 20457 (TG5-TG7 typical, resin-dependent)',
    source: 'ISO 20457 + Protolabs / Covestro / DuPont Injection Molding Design Guides',
    limitations: [
      'M1 deterministic checks verify geometry and empirical guidelines only.',
      'Gate locations, cooling circuits, weld lines, warpage, and quantitative sink depth require independent moldflow CAE (SIMULATED) and physical mold trials (TRIAL_VALIDATED).'
    ]
  },
  cnc_machining: {
    schema: MANUFACTURING_PROCESS_PROFILE_SCHEMA,
    process_id: 'cnc_machining',
    display_name: 'CNC Machining',
    status: 'IMPLEMENTED_M1',
    compatible_material_families: ['AL_6061', 'AL_6063', 'AL_5052', 'SS_304', 'ABS', 'PC', 'PC_ABS', 'PA66', 'POM'],
    required_process_inputs: ['material_id'],
    optional_process_inputs: ['setup_directions', 'min_tool_diameter_mm', 'pockets'],
    deterministic_checks: [
      'dfm.cnc.tool_accessibility',
      'dfm.cnc.internal_corner_radius',
      'dfm.cnc.machining_direction_candidates',
      'dfm.cnc.deep_pocket_slender_feature'
    ],
    empirical_risk_checks: [],
    simulation_only_candidates: ['cam_toolpath_collision', 'chatter_modal_analysis'],
    verification_ladder: VERIFICATION_AUTHENTICITY_LEVELS,
    typical_tolerance_standard: 'ISO 2768-m / ISO 2768-f',
    source: 'ISO 2768 + Standard 3-Axis / 5-Axis CNC Machining Practice (Xometry / Protolabs)',
    limitations: [
      'Visibility-based accessibility checks do not replace full CAM toolpath, holder collision, or fixture clamping verification.'
    ]
  },
  sheet_metal: {
    schema: MANUFACTURING_PROCESS_PROFILE_SCHEMA,
    process_id: 'sheet_metal',
    display_name: 'Sheet Metal Forming',
    status: 'IMPLEMENTED_M1',
    compatible_material_families: ['AL_5052', 'AL_6061', 'SS_304', 'SPCC'],
    required_process_inputs: ['material_id'],
    optional_process_inputs: ['sheet_thickness_mm', 'bends', 'flanges', 'holes_near_bends'],
    deterministic_checks: [
      'dfm.sm.sheet_thickness',
      'dfm.sm.bend_radius',
      'dfm.sm.bend_interference',
      'dfm.sm.flat_pattern_unfold'
    ],
    empirical_risk_checks: [],
    simulation_only_candidates: ['springback_fea', 'press_brake_punch_die_collision'],
    verification_ladder: VERIFICATION_AUTHENTICITY_LEVELS,
    typical_tolerance_standard: 'ISO 2768-m / DIN 6930',
    source: 'DIN 6930 + Standard Press-Brake Bending & Flat Pattern Allowances',
    limitations: [
      'Flat pattern allowance uses nominal empirical K-factor; actual springback and K-factor must be calibrated on test coupons.'
    ]
  },
  additive_manufacturing: {
    schema: MANUFACTURING_PROCESS_PROFILE_SCHEMA,
    process_id: 'additive_manufacturing',
    display_name: 'Additive Manufacturing (3D Printing)',
    status: 'IMPLEMENTED_M1',
    compatible_material_families: ['FDM_POLYMER', 'SLA_RESIN', 'SLS_POLYMER', 'ABS'],
    required_process_inputs: ['material_id'],
    optional_process_inputs: ['build_direction', 'am_technology'],
    deterministic_checks: [
      'dfm.am.min_wall_thickness',
      'dfm.am.overhang_angle',
      'dfm.am.support_requirement',
      'dfm.am.print_orientation_candidates'
    ],
    empirical_risk_checks: [],
    simulation_only_candidates: ['thermal_residual_warpage', 'anisotropic_layer_strength'],
    verification_ladder: VERIFICATION_AUTHENTICITY_LEVELS,
    typical_tolerance_standard: 'ISO/ASTM 52900 (process-dependent +-0.1 to +-0.5 mm)',
    source: 'ISO/ASTM 52900 + FDM / SLA / SLS Design Guidelines',
    limitations: [
      'Geometric overhang and wall checks do not replace slicer toolpath preview, support removal access review, or physical test prints.'
    ]
  },
  woodworking_panel: {
    schema: MANUFACTURING_PROCESS_PROFILE_SCHEMA,
    process_id: 'woodworking_panel',
    display_name: 'Woodworking & Panel Processing',
    status: 'REUSED_EXISTING_ENGINE',
    compatible_material_families: ['ENGINEERED_WOOD_PANEL'],
    required_process_inputs: ['material_id'],
    optional_process_inputs: ['shelf_load_N', 'deflection_limit_mm'],
    deterministic_checks: [
      'dfm.wood.panel_engineering'
    ],
    empirical_risk_checks: [],
    simulation_only_candidates: [],
    verification_ladder: VERIFICATION_AUTHENTICITY_LEVELS,
    typical_tolerance_standard: 'Image2Product Panel/Casework Local Engineering Methods',
    source: 'Directly reuses skills/image2product/scripts/native/{panel,casework,profile-assembly,nesting,mechanics,dimensions}.mjs',
    limitations: [
      'Delegates to existing verified Image2Product panel, bore, connection, beam, stability, and nesting calculators.'
    ]
  },
  aluminum_extrusion: {
    schema: MANUFACTURING_PROCESS_PROFILE_SCHEMA,
    process_id: 'aluminum_extrusion',
    display_name: 'Aluminum Extrusion',
    status: 'IMPLEMENTED_M1',
    compatible_material_families: ['AL_6063', 'AL_6061'],
    required_process_inputs: ['material_id', 'extrusion_axis'],
    optional_process_inputs: ['hollow_void_count', 'tongue_features'],
    deterministic_checks: [
      'dfm.ext.section_continuity',
      'dfm.ext.wall_thickness_variation',
      'dfm.ext.profile_complexity'
    ],
    empirical_risk_checks: [],
    simulation_only_candidates: ['extrusion_die_flow_simulation', 'quench_distortion'],
    verification_ladder: VERIFICATION_AUTHENTICITY_LEVELS,
    typical_tolerance_standard: 'EN 755-9 / ASTM B221',
    source: 'Aluminum Extruders Council (AEC) & EN 755-9 Profile Design Guidelines',
    limitations: [
      'Cross-section continuity and wall ratio checks do not substitute for extrusion die flow simulation or die trial run.'
    ]
  },
  die_casting: {
    schema: MANUFACTURING_PROCESS_PROFILE_SCHEMA,
    process_id: 'die_casting',
    display_name: 'High-Pressure Die Casting',
    status: 'PROFILE_AND_EXTENSION_INTERFACE_M1',
    compatible_material_families: ['AL_DIE_CAST'],
    required_process_inputs: ['material_id', 'pull_direction'],
    optional_process_inputs: ['surface_texture_class', 'machining_allowance_mm'],
    deterministic_checks: [
      'dfm.dc.wall_thickness',
      'dfm.dc.draft_angle',
      'dfm.dc.undercut'
    ],
    empirical_risk_checks: ['dfm.dc.thermal_hotspot_porosity_risk'],
    simulation_only_candidates: ['solidification_porosity_cae', 'die_thermal_fatigue'],
    verification_ladder: VERIFICATION_AUTHENTICITY_LEVELS,
    typical_tolerance_standard: 'NADCA Standard / Precision',
    source: 'NADCA Product Specification Standards (Profile & M2 extension hook)',
    limitations: [
      'Die Casting M1 provides Profile and extension hooks; full die-casting DFM and solidification validation are deferred beyond M1.'
    ]
  }
})

/**
 * Resolve a material_id (or catalog alias like ABS_MATTE_CHARCOAL, AL_6061_ANODIZED, METSA_BIRCH_18)
 * to its processability catalog entry. Returns null if unknown (NEVER fabricates defaults).
 */
/**
 * Canonical traceable material/temper/treatment/appearance record.
 * Strictly prevents appearance/finish IDs (e.g. AL_6061_ANODIZED_DARK_GREY) from silently
 * fabricating heat-treatment temper claims (e.g. T6): temper stays UNKNOWN unless explicitly
 * declared in the ID (AL_6061_T6) or explicit temper field.
 */
export function resolveCanonicalMaterialRecord(materialId, {
  temper = null,
  surface_treatment = null,
  coating_thickness_um = null,
  appearance_color_hex = null,
  process_id = null
} = {}) {
  const key = typeof materialId === 'string' ? materialId.trim() : ''
  const dfmEntry = resolveMaterialProcessability(key)

  // Detect explicit temper token in ID (e.g. _T6, _T5, _H32, _O, _T4) or explicit argument
  const idTemperMatch = /(?:^|_)(T[1-9][0-9]?|H[1-9][0-9]?|O|F)(?:_|$)/.exec(key)
  const resolvedTemper = temper
    ? String(temper).trim().toUpperCase()
    : (idTemperMatch ? idTemperMatch[1] : 'UNKNOWN')
  const temperEvidence = temper
    ? 'USER_STATED'
    : (idTemperMatch ? 'CATALOG_EXPLICIT' : 'UNKNOWN')

  // Detect surface treatment & nominal coating thickness (affects tight tolerances/interfaces when > 0)
  let resolvedTreatment = surface_treatment ?? 'NONE'
  let resolvedCoatingUm = coating_thickness_um
  if (!surface_treatment) {
    if (/HARD_ANODIZ/i.test(key)) {
      resolvedTreatment = 'HARD_ANODIZE_TYPE_III'
      resolvedCoatingUm = resolvedCoatingUm ?? 35
    } else if (/OBSIDIAN/i.test(key) && /ANODIZ/i.test(key)) {
      resolvedTreatment = 'OBSIDIAN_HARD_ANODIZED'
      resolvedCoatingUm = resolvedCoatingUm ?? 25
    } else if (/ANODIZ/i.test(key)) {
      resolvedTreatment = 'ANODIZED_TYPE_II'
      resolvedCoatingUm = resolvedCoatingUm ?? 15
    } else if (/POWDER_COAT/i.test(key)) {
      resolvedTreatment = 'POWDER_COAT'
      resolvedCoatingUm = resolvedCoatingUm ?? 60
    } else if (/CHROME/i.test(key)) {
      resolvedTreatment = 'ELECTROPLATED_CHROME'
      resolvedCoatingUm = resolvedCoatingUm ?? 15
    } else if (/BRUSHED/i.test(key)) {
      resolvedTreatment = 'MECHANICAL_BRUSHED'
      resolvedCoatingUm = resolvedCoatingUm ?? 0
    } else {
      resolvedCoatingUm = resolvedCoatingUm ?? 0
    }
  } else if (resolvedCoatingUm === null || resolvedCoatingUm === undefined) {
    resolvedCoatingUm = /HARD_ANODIZ/i.test(resolvedTreatment)
      ? 35
      : /ANODIZ/i.test(resolvedTreatment)
        ? 15
        : /POWDER/i.test(resolvedTreatment)
          ? 60
          : 0
  }

  const baseAlloy = dfmEntry?.family
    ?? (/^AL_6061/i.test(key) ? 'AL_6061'
      : /^AL_6063/i.test(key) ? 'AL_6063'
      : /^AL_5052|^SHEET_AL_5052/i.test(key) ? 'AL_5052'
      : /^SS_304/i.test(key) ? 'SS_304'
      : key || 'UNKNOWN')

  const requiresTemperForRef = Boolean(dfmEntry?.explicit_temper) && resolvedTemper === 'UNKNOWN'
  return {
    material_id: key || null,
    base_alloy: baseAlloy,
    temper: resolvedTemper,
    temper_evidence: temperEvidence,
    surface_treatment: resolvedTreatment,
    coating_thickness_um: Number(resolvedCoatingUm ?? 0),
    affects_interface_tolerance: Number(resolvedCoatingUm ?? 0) > 0,
    appearance_color_hex: appearance_color_hex ?? null,
    process_id: process_id ?? (dfmEntry?.processes?.[0] ?? null),
    dfm_catalog_ref: dfmEntry?.material_id ?? null,
    dfm_catalog_ref_temper: dfmEntry?.explicit_temper ?? null,
    temper_assumption_unverified: requiresTemperForRef,
    temper_dependent_processes: dfmEntry?.temper_dependent_processes ?? []
  }
}

export function resolveMaterialProcessability(materialId) {
  if (!materialId || typeof materialId !== 'string') return null
  const key = materialId.trim()
  if (MATERIAL_PROCESSABILITY_CATALOG[key]) return MATERIAL_PROCESSABILITY_CATALOG[key]
  for (const entry of Object.values(MATERIAL_PROCESSABILITY_CATALOG)) {
    if (entry.aliases?.includes(key)) return entry
  }
  return null
}

export function getProcessProfile(processId) {
  if (!processId || typeof processId !== 'string') return null
  return MANUFACTURING_PROCESS_PROFILES[processId] ?? null
}

export function getProductDomainProfile(domainId) {
  if (!domainId || typeof domainId !== 'string') return null
  if (PRODUCT_DOMAIN_PROFILES[domainId]) return PRODUCT_DOMAIN_PROFILES[domainId]
  for (const dom of Object.values(PRODUCT_DOMAIN_PROFILES)) {
    if (dom.product_families?.includes(domainId)) return dom
  }
  return null
}

export function listProcessProfiles() {
  return Object.values(MANUFACTURING_PROCESS_PROFILES)
}

export function listProductDomainProfiles() {
  return Object.values(PRODUCT_DOMAIN_PROFILES)
}

export function listMaterialProcessability() {
  return Object.values(MATERIAL_PROCESSABILITY_CATALOG)
}

/**
 * Create a standardized Part Manufacturing Declaration binding a part to its orthogonal
 * material_id, process_id, geometry_ref, revision_id, dimensional_constraints, and manufacturing_constraints.
 */
export function createPartManufacturingSpec({
  part_id,
  product_id = null,
  revision_id = null,
  material_id = null,
  process_id = null,
  geometry_ref = null,
  dimensional_constraints = {},
  manufacturing_constraints = {},
  functional_role = null,
  temper = null,
  surface_treatment = null,
  coating_thickness_um = null,
  appearance_color_hex = null
} = {}) {
  if (!part_id || typeof part_id !== 'string') {
    throw new Error('PART_ID_REQUIRED')
  }
  const canonical_material = resolveCanonicalMaterialRecord(material_id, {
    temper,
    surface_treatment,
    coating_thickness_um,
    appearance_color_hex,
    process_id
  })
  return {
    schema: PART_MANUFACTURING_SPEC_SCHEMA,
    part_id,
    product_id,
    revision_id,
    functional_role,
    material_id: material_id ?? null,
    process_id: process_id ?? null,
    geometry_ref: geometry_ref ?? null,
    canonical_material,
    dimensional_constraints: { ...dimensional_constraints },
    manufacturing_constraints: { ...manufacturing_constraints }
  }
}

/**
 * Orthogonal Process-Domain-Material compatibility check.
 * Explicitly reports missing parameters instead of guessing.
 */
export function resolveProcessCompatibility({ domain_id = null, process_id = null, material_id = null } = {}) {
  const process = getProcessProfile(process_id)
  if (!process) {
    return {
      status: 'UNKNOWN',
      compatible: false,
      reason: process_id ? `UNREGISTERED_PROCESS ${process_id}` : 'MISSING_PROCESS_ID',
      missing_parameters: process_id ? [] : ['process_id']
    }
  }
  const mat = resolveMaterialProcessability(material_id)
  if (!material_id) {
    return {
      status: 'UNKNOWN',
      compatible: false,
      process_id: process.process_id,
      reason: 'MISSING_MATERIAL_ID',
      missing_parameters: ['material_id']
    }
  }
  if (!mat) {
    return {
      status: 'UNKNOWN',
      compatible: false,
      process_id: process.process_id,
      material_id,
      reason: `UNKNOWN_MATERIAL_PROCESSABILITY ${material_id}`,
      missing_parameters: ['material_processability_record']
    }
  }
  const materialCompatible =
    process.compatible_material_families.includes(mat.family) ||
    (mat.processes ?? []).includes(process.process_id)

  const domain = domain_id ? getProductDomainProfile(domain_id) : null
  const domainKnownProcesses = domain
    ? [...new Set(Object.values(domain.candidate_processes_by_role ?? {}).flat())]
    : null

  return {
    status: materialCompatible ? 'COMPATIBLE' : 'INCOMPATIBLE',
    compatible: materialCompatible,
    process_id: process.process_id,
    material_id: mat.material_id,
    material_family: mat.family,
    domain_id: domain?.domain_id ?? domain_id ?? null,
    domain_typical_match: domainKnownProcesses ? domainKnownProcesses.includes(process.process_id) : null,
    source: `${process.source}; ${mat.source}`,
    reason: materialCompatible
      ? 'Material family is compatible with declared manufacturing process.'
      : `Material ${mat.material_id} (${mat.family}) is not compatible with process ${process.process_id}.`
  }
}

/**
 * Discover applicable deterministic & empirical DFM checks for a declared part spec.
 */
export function discoverApplicableDfmChecks(partSpec) {
  const process = getProcessProfile(partSpec?.process_id)
  if (!process) {
    return {
      ok: false,
      status: 'UNKNOWN',
      process_id: partSpec?.process_id ?? null,
      applicable_checks: [],
      missing_parameters: partSpec?.process_id ? [] : ['process_id'],
      reason: partSpec?.process_id ? `UNREGISTERED_PROCESS ${partSpec.process_id}` : 'MISSING_PROCESS_ID'
    }
  }
  const missing = []
  if (!partSpec.material_id) missing.push('material_id')
  for (const req of process.required_process_inputs) {
    if (req === 'material_id') continue
    const val = partSpec.manufacturing_constraints?.[req]
    if (val === undefined || val === null) missing.push(req)
  }
  return {
    ok: true,
    status: missing.length ? 'PARTIAL_INPUTS' : 'READY',
    process_id: process.process_id,
    process_status: process.status,
    applicable_checks: [...process.deterministic_checks, ...process.empirical_risk_checks],
    deterministic_checks: [...process.deterministic_checks],
    empirical_risk_checks: [...process.empirical_risk_checks],
    simulation_only_candidates: [...process.simulation_only_candidates],
    missing_parameters: missing,
    source: process.source
  }
}
