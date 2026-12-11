"""Read-only CadQuery environment probe; job/artifact orchestration stays in the gateway."""
import json
import os
import subprocess
import sys
from pathlib import Path

def probe(configuration=None):
    configuration=configuration or {}
    here=Path(__file__).resolve()
    package_root=here.parents[5]
    script=package_root/"engine"/"cadquery_cabinet.py"
    if not script.is_file():
        return {"available":False,"status":"NOT_INSTALLED","reason":"CadQuery adapter script is missing"}
    choices=[os.environ.get("I2P_CAD_PYTHON"),configuration.get("cadPythonPath"),
             configuration.get("pythonPath"),os.environ.get("I2P_PYTHON"),sys.executable]
    for python in dict.fromkeys(x for x in choices if isinstance(x,str) and x):
        try:
            result=subprocess.run([python,str(script),"--probe"],capture_output=True,text=True,
                                  timeout=30,check=False,creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
            if result.returncode:
                continue
            line=result.stdout.strip().splitlines()[-1]
            value=json.loads(line)
            if value.get("ok") is True and isinstance(value.get("version"),str) and isinstance(value.get("mesh_validator"),str):
                return {"available":True,"status":"READY","python":python,"version":value["version"],
                        "mesh_validator":value["mesh_validator"],"execution_owner":"gateway.cadquery.assembly"}
        except (OSError,ValueError,IndexError,subprocess.TimeoutExpired):
            continue
    return {"available":False,"status":"NOT_INSTALLED",
            "reason":"CadQuery and trimesh required in configured CAD Python environment; no automatic installation"}
