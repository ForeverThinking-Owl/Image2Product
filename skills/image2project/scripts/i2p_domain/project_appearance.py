"""Visual proposals on stable faces. No material grade, allowance or inspection claims."""
import re
from .design import fingerprint
from panel_contract import require, finite

# Hex swatches are sRGB. Roughness and metallic factors are illustrative.
def swatch(name,color,roughness,texture="solid",metalness=0):
    return dict(name=name,color=color,roughness=roughness,texture=texture,metalness=metalness)


PALETTE = {
    "ivory":swatch("Warm white","#f3ecdd",.72),
    "white":swatch("White","#fafafa",.54),
    "graphite":swatch("Graphite","#36383c",.42),
    "grey":swatch("Stone grey","#abaeae",.58),
    "sage":swatch("Sage","#8ba18e",.64),
    "forest":swatch("Forest","#29564c",.52),
    "clay":swatch("Clay","#b66449",.63),
    "navy":swatch("Ink blue","#30475e",.45),
    "oak":swatch("Light oak","#edc895",.48,"wood"),
    "beech":swatch("Beech","#daa576",.56,"wood"),
    "walnut":swatch("Walnut","#946044",.42,"wood"),
    "ash":swatch("White ash","#f4dfbd",.59,"wood"),
    "core":swatch("Raw core","#b88c62",.81,"wood"),
    "nickel":swatch("Nickel","#c6cbd1",.32,"solid",.84),
    "brass":swatch("Brass","#ddaf63",.34,"solid",.8),
    "neutral":swatch("Unmatched","#bbb8b1",.7)
}
WORDS = {
    "胡桃木":"walnut","胡桃色":"walnut","深木纹":"walnut","dark wood":"walnut","walnut":"walnut",
    "白蜡木":"ash","white ash":"ash","白橡木":"oak","橡木":"oak","浅木纹":"oak","light wood":"oak",
    "oak":"oak","榉木":"beech","原木色":"beech","beech":"beech","natural wood":"beech",
    "暖白":"ivory","米白":"ivory","warm white":"ivory","哑光白":"white","白色":"white","white":"white",
    "墨绿":"forest","深绿":"forest","forest":"forest","鼠尾草绿":"sage","sage":"sage",
    "陶土":"clay","clay":"clay","藏蓝":"navy","navy":"navy","灰色":"grey","grey":"grey","gray":"grey",
    "炭黑":"graphite","黑色":"graphite","black":"graphite","graphite":"graphite",
    "黄铜":"brass","brass":"brass","镍色":"nickel","nickel":"nickel"
}
SCOPE = ("outside","inside","edge","hardware")
TARGET = re.compile(r"[A-Za-z][A-Za-z0-9_]{0,39}[.](?:[xyz]_(?:min|max)|band)")
HEX = re.compile(r"#[a-fA-F0-9]{6}")


def validate(records):
    require(isinstance(records,dict) and len(records)<=64,"Expected finish overrides by face or scope")
    for key,patch in records.items():
        require(isinstance(key,str) and (key in SCOPE or TARGET.fullmatch(key)),"Invalid finish target")
        if patch is None:
            continue
        require(isinstance(patch,dict) and patch and set(patch)<={"preset","color","grain","roughness","metalness"},
                "Unknown finish property")
        for name,value in patch.items():
            if name=="preset":
                require(isinstance(value,str) and value in PALETTE,"Unknown finish preset")
            elif name=="color":
                require(isinstance(value,str) and HEX.fullmatch(value),"Expected six-digit sRGB hex")
            elif name=="grain":
                require(value in ("u","v","short","long"),"Choose a grain direction")
            else:
                finite(value,name,0,1)
    return records


def describe(text):
    text = (text or "").lower()
    patch = {}
    for word,preset in WORDS.items():
        if preset==text or (word in text if not word.isascii() else re.search(r"(?<![a-z])"+word+r"(?![a-z])",text)):
            patch["preset"] = preset
            break
    color = HEX.search(text)
    if color:
        patch["color"] = color.group()
    if re.search(r"哑光|亚光|matte",text):
        patch["roughness"] = .8
    if re.search(r"高光|亮光|gloss",text):
        patch["roughness"] = .18
    if re.search(r"横纹|横向木纹|across grain|grain v",text):
        patch["grain"] = "v"
    if re.search(r"竖纹|纵向木纹|grain u",text):
        patch["grain"] = "u"
    if re.search(r"沿短边|grain along short",text):
        patch["grain"] = "short"
    if re.search(r"沿长边|grain along long",text):
        patch["grain"] = "long"
    return patch


def material(base,patch):
    result = dict(PALETTE[patch["preset"]]) if "preset" in patch else dict(base)
    result.update({k:v for k,v in patch.items() if k!="preset"})
    if "color" in patch:
        result["name"] = patch["color"]
    result.setdefault("grain","u")
    return result


def appearance(parts,plan,v):
    overrides = v.get("finishes",{})
    colors = {}
    for scope,default in (("outside","ivory"),("inside","oak"),("edge","oak"),("hardware","nickel")):
        patch = describe(v.get(scope))
        base = PALETTE["neutral" if scope in v and not patch else default]
        colors[scope] = material(material(base,patch),overrides.get(scope,{}))
    if "edge" not in overrides:
        colors["edge"] = dict(colors["inside"])
    assign = {}
    def apply(key,scope,part,base):
        look = material(base,overrides.get(key,{}))
        if look["grain"] in ("short","long"):
            u,v = part["finished_mm"][:2]
            look["grain"] = "v" if (v<u if look["grain"]=="short" else v>u) else "u"
        axis = part["axes"][int(look["grain"]=="v")]
        if key.endswith(".band"):
            axis = part["axes"][int(key.endswith((".uMin.band",".uMax.band")))]
        assign[key] = dict(look,scope=scope,axis=axis,overridden=key in overrides)
        return assign[key]
    for k,p in parts.items():
        for face in p["surfaces"].values():
            scope = face["scope"]
            face["appearance"] = apply(face["id"],scope,p,colors[scope])
            if face["appearance"]["overridden"] or scope in overrides:
                face["finish"] = face["appearance"]["name"]
        if k in plan["bands"]:
            p["edges"]["vMin"]["appearance"] = apply(k+".band","edge",p,colors["edge"])
        for edge in plan.get("edge_bands_mm",{}).get(k,{}):
            if edge!="vMin":
                p["edges"][edge]["appearance"] = apply(k+"."+edge+".band","edge",p,colors["edge"])
    unknown = set(overrides)-set(SCOPE)-set(assign)
    require(not unknown,"Remove stale or unknown finish targets "+", ".join(sorted(unknown)))
    records = dict(schema_version="i2p-appearance/1.0",scopes=colors,faces=assign,
                   overrides=overrides,core=PALETTE["core"],dowel=PALETTE["beech"],repeat_mm=[1200,260],
                   authority="ILLUSTRATIVE",sample_status="UNVERIFIED")
    return dict(records,appearance_sha256=fingerprint(records))
