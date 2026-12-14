"""Panel fitting envelopes. Only the listed dimensions come from supplier records."""
from .discovery import _fields
from .material_plan import code, known_text
from i2p_math.contracts import finite, require

HE = "https://web.hettich.com/fileadmin/media/DIY/DIY_Neuheiten_2019_de_en_fr.pdf"
FS = "https://www.fischer.co.uk/-/media/fixing-systems/rebrush/fiint/service/informationmaterial/documents/catalogues/wood-screws.pdf#page=104"
BS = "https://d2.blum.com/services/BEC003/bro021_ep_dok_bsg_%24sen_%24aof_%24v1.pdf#page=55"
FP = "https://www.formed-uk.com/5-x-16-shelf-support-pin-nickel-box-of-250.html"


def item(brand, number, method, diameter, length, url, locator, **extra):
    return dict(brand=brand, article=number, method=method, diameter_mm=diameter, length_mm=length,
                source=dict(url=url, locator=locator, accessed_on="2026-12-14"), **extra)


CATALOG = {
    "HE_9223927": item("Hettich","9223927","DOWEL",8,35,HE,"Wooden dowels, EAN 4008057925013"),
    "HE_9223922": item("Hettich","9223922","DOWEL",6,30,HE,"Wooden dowels, EAN 4008057925006"),
    "FP_H08500": item("Formed","H08-500","SUPPORT",5,16,FP,"Nickel shelf support pin, nominal cylinder"),
    "FS_551084": item("fischer","551084","SCREW",3.5,16,FS,"ClassicFast II CZF YC, p.104",
                      head_mm=7, angle_deg=90, thread_mm=11.7),
    "BLUM_71B3550": item("Blum","71B3550","HINGE",35,13,BS,"110 degree screw-on cup boring diagram",
                         envelope="CUP_BORE_ONLY",edge_range_mm=[3,7])
}
POLICY = dict(basis="REVERSIBLE_DESIGN_PROPOSAL",version="panel-layout/1",
              assumptions=["Trial spacing, engagement, webs, screw recess and shelf pin projection require validation.",
                           "Fitting envelopes omit threads, point, knurling, flanges, driving details and hinge mechanisms.",
                           "Stock suitability, fastener capacity, retention, tolerance and physical installation remain open."],
              min_web_mm=3, hole_spacing_web_mm=2, blind_bottom_mm=2, axial_relief_mm=1,
              end_insets_mm=[40,56,32,64,24], max_members=96)


def validate(key, value):
    if key=="joint_service":
        require(isinstance(value,dict) and len(value)<=120,"Expected service declarations by interface")
        for target,row in value.items():
            known_text(target)
            _fields(row,("force_N","source","ratings"),(),"service declaration")
            known_text(row["source"])
            finite(row["force_N"],"per fitting demand",1e-6,1e9)
            ratings = row["ratings"]
            require(isinstance(ratings,dict) and 1<=len(ratings)<=len(CATALOG),"Missing fitting ratings")
            for sku,r in ratings.items():
                require(sku in CATALOG,"Unknown rated fitting")
                _fields(r,("capacity_N","source","stock"),(),"per fitting rating")
                finite(r["capacity_N"],"capacity",1e-6,1e9)
                known_text(r["source"])
                require(isinstance(r["stock"],dict) and len(r["stock"])==2,"Identify both stock records by part")
                for member,stock in r["stock"].items():
                    code(member)
                    require(code(stock)!="PENDING","Missing stock evidence")
    elif key=="joint_rules":
        require(isinstance(value,dict) and len(value)<=120,"Expected interface overrides")
        for target,sku in value.items():
            known_text(target)
            require(isinstance(sku,str) and sku in (*CATALOG,"AUTO","FREE"),"Unknown fitting selection")
    elif key=="movements":
        require(isinstance(value,list) and len(value)<=8,"Expected at most eight moving parts")
        seen = set()
        for row in value:
            _fields(row,("part","anchor","kind"),("axis","travel_mm"),"movement")
            require(code(row["part"]) not in seen and code(row["anchor"])!=row["part"],"Invalid moving member")
            seen.add(row["part"])
            if row["kind"]=="SLIDE":
                require(row.get("axis") in ("x","y","z") and finite(row.get("travel_mm"),"travel",-5000,5000)!=0,
                        "Specify a signed travel along one axis")
            else:
                require(row["kind"]=="HINGE" and len(row)==3,"Expected HINGE or SLIDE")
        require(all(r["anchor"] not in seen for r in value),"Motion needs a stationary anchor")
    elif key=="slots":
        require(isinstance(value,list) and len(value)<=32,"Expected up to 32 slots")
        for slot in value:
            _fields(slot,("id","part","u_mm","v_mm","width_mm","length_mm","depth_mm","radius_mm","source"),(),"slot")
            code(slot["id"])
            code(slot["part"])
            require(isinstance(slot["id"],str) and slot["id"][0].isalpha(),"Start a slot id with a letter")
            known_text(slot["source"])
            for k in ("u_mm","v_mm","width_mm","length_mm","depth_mm","radius_mm"):
                finite(slot[k],k,0 if k in ("u_mm","v_mm") else .1,10000)
            require(2*slot["radius_mm"]<min(slot["width_mm"],slot["length_mm"]),
                    "Corner radius must be less than half the shortest slot dimension")
    elif key=="front":
        require(value in ("LEFT","RIGHT","NONE"),"Expected LEFT, RIGHT or NONE")
    else:
        require(value in ("FIXED","REMOVABLE"),"Expected FIXED or REMOVABLE")
    return value
