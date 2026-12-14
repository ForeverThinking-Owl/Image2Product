"""Local capability discovery. No model credentials, arbitrary commands or recursive scans."""
import platform
import shutil
import sys
import tempfile
from pathlib import Path

from i2p_domain.discovery import host_capabilities
from .contracts import configuration
from .adapters import blender_adapter
from .service import component_probe, probe

# Presence of a command is only a discovery hint. These tools are never launched here.
COMMANDS = {"FreeCAD":("FreeCADCmd","freecadcmd","freecad","FreeCAD"),
            "OpenSCAD":("openscad",),"Gmsh":("gmsh",),"CalculiX":("ccx",),
            "KiCad":("kicad-cli",),"PrusaSlicer":("prusa-slicer","prusa-slicer-console"),
            "Rhino":("Rhino","Rhinoceros"),"AutoCAD":("acad","accoreconsole"),
            "SOLIDWORKS":("SLDWORKS",),"Fusion":("Fusion360",)}


def inspect(root,system,configuration_values=None,host=None):
    declared = host_capabilities(host={} if host is None else host)["host"]
    config = configuration(configuration_values)
    directory = Path(root)
    with tempfile.TemporaryDirectory(dir=directory) as folder:
        path = Path(folder)/"probe"
        path.write_bytes(b"ok")
        if path.read_bytes()!=b"ok":
            raise ValueError("Project storage round trip failed")
    hardware = dict(system,platform=sys.platform,architecture=platform.machine(),
                    python=platform.python_version(),free_disk_mib=shutil.disk_usage(directory).free//1048576)
    cad = component_probe(config)
    ready = bool(cad.get("available") and cad.get("drawings",{}).get("available"))
    found = sorted(label for label,names in COMMANDS.items() if any(shutil.which(n) for n in names))
    blender = dict(status="NOT_FOUND")
    if blender_adapter.candidates(config):
        check = probe("blender",config)
        blender = (dict(status="VERSION_VERIFIED",version=check["version"],scope=check["scope"])
                   if check["available"] else dict(status="FOUND_UNVERIFIED"))
    if ready:
        route = dict(mode="LOCAL_CAD_AFTER_REVIEW",reason="Test solid valid and drawing modules importable.")
    elif cad.get("available"):
        route = dict(mode="DESIGN_AND_WEB",reason="Verify ezdxf and ReportLab in the CAD environment before export.")
    else:
        route = dict(mode="DESIGN_AND_WEB",reason="Verify I2P_CAD_PYTHON and CadQuery before export.")
    return dict(schema_version="i2p-project-environment/1.0",storage="READY",system=hardware,
                node=hardware["node"],viewer="ASSETS_PRESENT",cad=cad,export_ready=ready,blender=blender,
                path_hints=found,hint_scope="PRESENCE_ONLY",host=declared,route=route,
                permission="HOST_MANAGED",production_release="NONE",machine_execution="DISABLED")
