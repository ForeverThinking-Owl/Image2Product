"""Validate panel axes, dimension patches and the computed effect of a structured edit."""
import re
from panel_contract import AXES, finite, require

SCHEMA = "i2p-project-intent/1.0"
FIELDS = {*AXES,"thickness_mm"}


def axis(part, field):
    if field=="thickness_mm":
        return part["normal"]
    return AXES[field]


def patch(existing, updates, parts):
    """Restrict edits to measured axes on existing parts. Drop redundant new overrides."""
    require(isinstance(updates,dict) and 0 < len(updates)<=16,"Supply part sizes keyed by part ID")
    result = {k:dict(v) for k,v in existing.items()}
    for pid,values in updates.items():
        require(isinstance(pid,str) and re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{0,38}",pid),"Invalid part ID")
        require(parts and pid in parts, "Unknown panel: "+pid)
        if values is None:
            require(pid in result,"No local size override for "+pid)
            del result[pid]
            continue
        require(isinstance(values,dict) and values and set(values)<=FIELDS,"Unsupported part dimension")
        row = result.setdefault(pid,{})
        for key,value in values.items():
            if value is None:
                require(key in row,"No override for "+pid+"."+key)
                del row[key]
            else:
                size = finite(value, key, 1, 150 if key == "thickness_mm" else 10000)
                if key in row or size != parts[pid]["size_mm"][axis(parts[pid], key)]:
                    row[key] = size
        if not row:
            del result[pid]
    return result


def verify(previous, current, intent):
    """Check the staged result against the turn, independently of record consistency."""
    requested = intent["requested"]
    protected = intent["protected"]
    before,after = previous.get("parts",{}),current["parts"]
    old = previous.get("facts",{})
    new = current["facts"]
    for key in protected:
        if key in AXES:
            a = AXES[key]
            require(previous.get("envelope_mm",{}).get(a)==current.get("envelope_mm",{}).get(a),
                    "Protected envelope changed: "+key)
        elif key in old:
            require(new.get(key,{}).get("value")==old[key]["value"],"Protected value changed: "+key)
    for key,value in requested.items():
        if value is not None and isinstance(value,(str,int,float,bool)):
            require(new.get(key,{}).get("value")==value,"Input lost during design: "+key)
    if "finishes" in requested and before and set(requested)=={"finishes"}:
        require(before.keys()==after.keys() and all(before[k][field]==after[k][field] for k in before
                for field in ("origin_mm","size_mm","normal")),"A surface edit cannot change panel geometry")
        if requested["finishes"]:
            prior = previous.get("appearance",{}).get("faces",{})
            staged = current.get("appearance",{}).get("faces",{})
            affected = {k for k in prior.keys()|staged.keys() if prior.get(k)!=staged.get(k)}
            scopes = set(requested["finishes"])
            # Unspecified edge finishes inherit the inner surface preset.
            if "inside" in scopes and "edge" not in current["appearance"]["overrides"]:
                scopes.add("edge")
            require(prior.keys()==staged.keys() and all(
                prior[k]["scope"]==staged[k]["scope"] and
                (k in requested["finishes"] or staged[k]["scope"] in scopes)
                for k in affected),"Unexpected surface change")
    direct = {}
    if "part_sizes" in requested:
        changes = requested["part_sizes"]
        existing = old.get("part_sizes",{}).get("value",{})
        require(before.keys()==after.keys(),"Part inventory changed during local edit")
        for pid,part in before.items():
            fields = existing.get(pid,{}) if changes is None or changes.get(pid,{}) is None else changes.get(pid,{})
            allowed = set()
            for name in fields:
                a = axis(part,name)
                require(a not in allowed,"Conflicting dimensions for "+pid)
                allowed.add(a)
                measured = after[pid]["size_mm"][a]
                if changes and changes[pid] and fields[name] is not None:
                    require(measured==fields[name],"Requested part size was not achieved")
                direct[pid+"."+name] = [part["size_mm"][a],measured]
            require(part["origin_mm"]==after[pid]["origin_mm"],"Unexpected part movement: "+pid)
            for a in set("xyz")-allowed:
                require(part["size_mm"][a]==after[pid]["size_mm"][a],"Unexpected size change: "+pid)
        require(previous.get("appearance",{}).get("faces",{})==current.get("appearance",{}).get("faces",{}),
                "Unexpected finish change during size edit")
    return dict(schema_version=SCHEMA,status="CHECKED" if requested else "UNASSESSED",
                scope="PART" if direct else "PROJECT",
                fields=sorted(requested),protected=protected,direct_mm=direct)
