"""Nominal sheet formats for the shelf. No strength or local availability inference."""
from .rotating_corner_shelf import PROFILE_ID, derive

ALGORITHM = "furniture.rotating_shelf_materials"
_MEDITE = "https://mdfosb.com/en/products/medite-premier"
_EGGER = "https://www.egger.com/en/furniture-interior-design/decors/H1180_37?country=GB"


def _card(key, label, family, gauge, length, width, grain, basis, locator, applicability):
    return {"id": key, "family": family, "label": label, "thickness_mm": gauge,
            "sheet_length_mm": length, "sheet_width_mm": width, "directional": grain,
            "basis": basis, "reference_date": "2026-12-13",
            "source": {"locator": locator, "applicability": applicability}}


def _cards():
    # Fresh records keep caller mutations out of subsequent selections.
    for thickness in (16, 18, 22):
        yield _card(f"PREMIER_{thickness}", f"MEDITE PREMIER {thickness} mm", "MDF",
                    thickness, 2440, 1220, False, "PUBLISHED_FORMAT",
                    _MEDITE + " | Specification and sizes, 1220 x 2440 mm",
                    "Plain indoor board. Nominal stock dimensions only. No added face thickness included.")
    yield _card("OAK_MDF_18", "Oak-effect faced MDF, 18 mm overall", "MDF",
                18, 2440, 1220, True, "DESIGN_ASSUMPTION", "Shelf study | faced MDF, design envelope",
                "Both faces included in 18 mm. Long grain. Verify the supplier, measured thickness and finish.")
    yield _card("OAK_MFC_18", "Oak-effect faced chipboard, 18 mm overall", "MFC",
                18, 2800, 2070, True, "DESIGN_ASSUMPTION", _EGGER + " | H1180 ST37, decor reference only",
                "Directional oak reference. Sheet size, total gauge and long grain are study assumptions. "
                "Confirm the panel variant and stock with a supplier.")


def get_material(material_id):
    for card in _cards():
        if material_id == card["id"]:
            return card
    raise ValueError("Unknown shelf material_id. Query " + ALGORITHM + ".")


def compare(parameters):
    gauge = derive(parameters)["nominal_inputs"]["panel_mm"]
    return {"schema_version": "i2p-shelf-materials/1.0", "profile_id": PROFILE_ID,
            "units": "mm", "panel_mm": gauge,
            "materials": [{**card, "gauge_matches": card["thickness_mm"] == gauge} for card in _cards()],
            "scope": "Match total panel thickness only. Check each oriented blank with stock_spec. "
                     "Verify supply, finish and measured gauge before choosing a lot.",
            "authority": "ENGINEERING_DRAFT", "production_release": "NONE"}
