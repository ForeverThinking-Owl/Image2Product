"""Self-contained desktop localization and a same-revision, script-free fallback."""
from pathlib import Path
import re

I18N = Path(__file__).with_name("workspace-i18n.js").read_bytes()
MARK = b'<script data-i2p-display data-locale=""'
STUDIO = b'<div id="studio">'
FALLBACK = """<style>
#i2p-static{max-width:740px;margin:1.5rem auto;text-align:center;padding:1rem;font:16px/1.6 system-ui;color:#18372e}
#i2p-static svg{display:block;width:100%;height:55vh;margin:1rem auto}
body[data-studio=ready] #i2p-static{display:none}
body:not([data-studio=ready]) #studio{position:absolute;visibility:hidden;width:100%;left:0;top:0}
body:not([data-studio=ready]) #studio #i2p-language{position:fixed;visibility:visible;right:12px;top:10px;z-index:30}
@media print{#studio{display:none}}
</style><section id="i2p-static" translate="no">
<b>静态结构图 · Static panel layout · R{REV}</b>
{SVG}
<div>若 3D 未显示，请在本机浏览器中打开此页。下方可查看工程记录。</div>
<div>If 3D is unavailable, open this page in a local browser or read the engineering record below.</div>
</section>""".encode()


def localized_view(body, locale=""):
    """Older verified pages get the same fallback at read time, without rewriting the archive."""
    if MARK in body:
        return body.replace(MARK,b'<script data-i2p-display data-locale="'+locale.encode()+b'"',1)
    if STUDIO in body:
        svg = re.search(b'<svg aria-label="Panel arrangement"[^>]*>.*?</svg>',body,re.S)
        rev = re.search(rb'REVISION ([0-9]+)',body)
        if svg and rev:
            section = FALLBACK.replace(b"{REV}",rev[1]).replace(b"{SVG}",svg[0])
            body = body.replace(STUDIO,section+STUDIO,1)
    script = MARK.replace(b'""',b'"'+locale.encode()+b'"')+b'>'+I18N+b'</script>'
    before, end, tail = body.rpartition(b"</body>")
    return before + script + end + tail if end else body + script
