"""Fixed, offline review payload. Presentation data stays separate from engineering inputs."""
from base64 import b64encode
from .appearance_glb import motion_frames, styled_glb, veneer
from library import sha
from .fitting_schedules import table
from i2p_domain.project_appearance import PALETTE

ARTIFACTS = {"appearance.glb","appearance.json","surfaces.csv"}


def presentation(ir,geometry,model,revision_pin,encode,contract=None):
    glb,proof = styled_glb(ir,geometry,model)
    proof.update(appearance_glb_sha256=sha(glb),revision_sha256=revision_pin)
    if contract:
        proof["geometry_contract"] = contract
    appearance = ir["appearance"]
    report = dict(appearance=appearance,verification=proof,motions=motion_frames(ir))
    return {"appearance.glb":glb,"appearance.json":encode(report),"surfaces.csv":surface_table(appearance)}


def surface_table(appearance):
    return table("surface scope finish srgb texture grain_axis roughness metallic sample",
                  ([name,f["scope"],f["name"],f["color"],f["texture"],
                    f["axis"] if f["texture"]=="wood" else "",f["roughness"],f["metalness"],"UNVERIFIED"]
                   for name,f in sorted(appearance["faces"].items())))


def studio_page(doc,runtime,page,geometry=None,glb=None):
    ir = doc["product_ir"]
    if not runtime or "appearance" not in ir:
        return page(doc,geometry is not None)
    plan = ir["fabrication"]
    data = dict(project=doc["project_id"],revision=doc["revision"],palette=PALETTE,look=ir["appearance"],
                installation=ir.get("installation"),parts=ir["parts"],features=plan["features"],hardware=plan["hardware"],
                origin=ir["origin_mm"],envelope=ir["envelope_mm"],movements=motion_frames(ir),
                joints=ir["connections"],checks=ir["criteria"],delta=doc["delta"],
                grain=b64encode(veneer()).decode(),editable_dimensions="members" not in ir["facts"],
                model=b64encode(glb).decode() if glb else None,
                drawing_parts=ir.get("drawings",{}).get("parts",{}) if geometry else {},
                members=geometry["members"] if geometry else None,assets=runtime["assets"])
    if "geometry_contract" in doc:
        data["geometry_contract"] = doc["geometry_contract"]
    return page(doc,geometry is not None,studio=dict(data=data,style=runtime["style"],script=runtime["script"]))
