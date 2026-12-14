"""Offline appearance workspace markup. Only the installed adapter supplies executable code."""
import json
from html import escape


def workspace(studio,doc,exported):
    data = json.dumps(studio["data"],ensure_ascii=False,separators=(",",":"),allow_nan=False).replace("<","\\u003c")
    mode = "Verified mesh" if exported else "Draft volumes"
    title = "Surface & motion"
    revision = str(doc["revision"])
    label = escape(doc["project_id"][:8])
    link = '<a class="solid" href="appearance.glb" download>Download GLB ↓</a>' if exported else '<a class="solid" href="#record">Review inputs ↓</a>'
    drawings = '<a href="drawings.html">Drawings</a>' if exported and "drawings" in doc["product_ir"] else ""
    install = bool(studio["data"].get("installation"))
    guide = '<a href="assembly.html">Assembly guide</a>' if install and exported else ""
    tab = '<button data-tab="install">Assemble</button>' if install else ""
    controls = """<div data-panel="install" hidden>
<div class="eyebrow" id="assemblyState"></div><p id="assemblyLimits"></p>
<div id="installationControls">
<select id="assemblyStep" class="wide" aria-label="Assembly step"></select>
<div class="pair tools"><button id="backStep">Previous</button><button id="nextStep">Next</button></div>
<p id="stepInstruction"></p><div class="pair"><label for="entry">Entry side</label><select id="entry"></select></div>
<p id="pathResult" role="status"></p><div class="pair"><button id="insert" class="solid">Replay</button><output id="seated"></output></div>
<input type="range" id="seat" aria-label="Insertion progress" min="0" max="100" value="100">
<div id="positionList"></div><p><label><input type="checkbox" id="reviewStep"> Reviewed this step</label></p>
<small id="reviewCount"></small></div>
<p>Nominal panel sweeps only. Check real hardware, handling and stability separately. Checks and review marks stay local to this view.</p></div>""" if install else ""
    return f"""
<div id="studio">
<header class="mast"><div class="signature"><span class="mark">i</span> Image2Project <span class="rule"></span> <span class="muted">{title}</span></div>
<div class="actions">{guide}{drawings}<a href="#record">Engineering ↓</a>{link}</div></header>
<div class="workspace">
<div class="stage">
<div class="meta"><span>{mode}　/　R{revision}</span><span id="extent"></span></div>
<div id="viewport">
<canvas id="view" aria-label="Orbit the design or select a part" tabindex="0"></canvas>
<div id="loading" role="status">Preparing local scene…</div>
<div class="camera"><button id="perspective">3D</button><button id="frontView">Front</button><button id="sideView">Side</button>
<button id="topView">Top</button><button id="reset" title="Reset camera, motion and separation">Reset</button></div>
<div id="sceneHint">Drag to orbit　·　Scroll to zoom　·　Pick a surface</div>
</div>
<div class="timeline"><div class="line"><label for="spread">Explode</label><input id="spread" type="range" value="0" min="0" max="100"><output id="separation">0%</output></div>
<div id="travelRow" hidden><div class="line"><select id="mechanism" aria-label="Moving panel"></select><button id="play">Play</button>
<input aria-label="Travel" type="range" id="travel" value="0" min="0" max="100"><output id="amount">0°</output></div><div id="motionNote"></div></div>
</div></div>
<div class="rail">
<div class="tabbar{" withSteps" if install else ""}"><button data-tab="parts" aria-pressed="true">Inspect</button>{tab}<button data-tab="finish">Finishes</button><button data-tab="edits">Changes</button></div>
<div class="railbody">{controls}
<div data-panel="parts"><div class="pair"><select id="part" aria-label="Selected component"></select><button id="isolate">Isolate</button></div>
<div class="pair tools"><button id="ghost">X-ray</button><button id="metal">Hide fittings</button><button id="clear">Show all</button></div>
<div id="properties"></div></div>
<div data-panel="finish" hidden><div class="eyebrow">Apply to</div>
<select id="scope" aria-label="Finish target"></select><div id="palette"></div>
<div class="pair"><label for="color">Tint</label><input id="color" type="color"></div>
<div class="pair"><label for="grain">Grain</label><select id="grain"><option value="u">U · first axis</option><option value="v">V · second axis</option><option value="long">Long side</option><option value="short">Short side</option></select></div>
<div class="pair"><label for="rough">Roughness</label><output id="roughValue"></output></div>
<input id="rough" aria-label="Roughness" type="range" min="0" max="100">
<div class="pair"><label for="metallic">Metallic</label><output id="metalValue"></output></div>
<input id="metallic" aria-label="Metallic factor" type="range" min="0" max="100">
<div class="pair tools"><button id="compare">View original</button><button id="undo">Reset target</button></div>
<p>Face overrides take precedence. These are visual estimates. Confirm color, texture and gloss on real samples.</p>
<button class="solid wide" id="toChanges">Review changes →</button></div>
<div data-panel="edits" hidden><div class="eyebrow">Project {label} · revision {revision}</div>
<div id="recomputed"></div><div id="sizes"></div><div id="pending"></div>
<p>Finish trials are local. Dimensions update after the agent recalculates the project. Send the copied edit or attach the edit file to continue this revision.</p>
<button class="solid wide" id="copy">Copy edit</button><div class="pair tools"><button id="save">Save edit file</button><button id="discard">Discard edits</button></div>
<textarea id="editText" aria-label="Edit to send to the host" readonly hidden></textarea><p id="feedback" role="status"></p>
</div></div></div></div>
</div>
<script type="application/json" id="i2p-data">{data}</script>
<script type="module">{studio["script"]}</script>"""
