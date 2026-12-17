"""Direct cost of a reviewed quantity schedule. Missing prices never become zero rates."""
from decimal import Decimal, ROUND_HALF_UP, localcontext
import re

from panel_contract import fields as _fields, name_text, require
from .material_plan import code

CHARGES = ("cut_per_m","sheet_setup","sizing_per_m","band_per_m","banding_per_m","finish_per_m2",
           "feature_each","fitting_each","assembly","inspection_each")
KINDS = ("DOWEL_BORE","SUPPORT_BORE","HINGE_CUP","COUNTERSINK","BORE","SLOT")


def D(v):
    return Decimal(str(v))


def price(v):
    require(isinstance(v,str) and re.fullmatch(r"[0-9]{1,10}(?:[.][0-9]{1,8})?",v) and D(v)<=10**9,
            "Supply a nonnegative decimal rate as a string")
    return D(v)


def currency(v):
    require(isinstance(v,str) and re.fullmatch("[A-Z]{3}",v) and v!="XXX","Expected a currency code")


def validate(rates):
    _fields(rates,("currency","source"),(*CHARGES,"hardware","features"),"shop rates")
    currency(rates["currency"])
    name_text(rates["source"],"rate source",240)
    for k in CHARGES:
        if k in rates:
            price(rates[k])
    for key in ("features","hardware"):
        rows = rates.get(key,{})
        require(isinstance(rows,dict) and len(rows)<=64,"Invalid rate table")
        for k,v in rows.items():
            code(k)
            require(key!="features" or k in KINDS,"Unknown machining rate")
            price(v)
    return rates


def money(x):
    return format(x.quantize(D(".01"),rounding=ROUND_HALF_UP),"f")


def text(x):
    return format(x.normalize(),"f") if x else "0"


def cut_length(layout,options):
    """Full-width end trims followed by longitudinal trims on the remaining width."""
    length = sum((D(c["span_end_mm"])-D(c["span_start_mm"]) for c in layout["cut_sequence"]),D(0))
    for sheet in layout["sheets"]:
        o = options[sheet["stock_id"]]
        if o["trim_mm"]:
            length += 2*(D(o["v_mm"])+D(o["u_mm"])-2*D(o["trim_mm"]))
    return (length/1000).quantize(D(".00000000001"),rounding=ROUND_HALF_UP)


def variable(layout,options,rates):
    # Only the stock, opening charge and saw length can vary between layouts.
    amount = D(0)
    for sheet in layout["sheets"]:
        option = options[sheet["stock_id"]]
        if option.get("unit_cost") is None:
            return None
        amount += price(option["unit_cost"])+price(rates.get("sheet_setup","0"))
    return amount+cut_length(layout,options)*price(rates.get("cut_per_m","0"))


def estimate(ir,plan,rates):
    from collections import Counter
    with localcontext() as ctx:
        ctx.prec = 48
        lines,totals,missing = [],{},[]
        def add(category,key,quantity,unit,rate,source=None):
            if not quantity:
                return
            if rate is None:
                missing.append(key)
                amount = None
            else:
                amount = money(D(quantity)*price(rate))
                totals[category] = totals.get(category,D(0))+D(amount)
            lines.append(dict(category=category,item=key,quantity=text(D(quantity)),unit=unit,unit_cost=rate,
                              amount=amount,source=source or rates.get("source") if rate is not None else None))

        def charge(category,key,qty,unit):
            add(category,key,qty,unit,rates.get(key))

        parts = ir["parts"]
        ready = plan["status"]=="PLANNED"
        if ready:
            for o in plan["stock"]:
                add("stock","stock."+o["id"],o["used"],"sheet",o.get("unit_cost"),o["source"])
            charge("cutting","sheet_setup",plan["metrics"]["sheets"],"sheet")
            charge("cutting","cut_per_m",plan["metrics"]["saw_m"],"m")
        else:
            missing.append("verified_layout")
        band = sum((D(op["values"]["length_mm"]) for op in ir["operations"]
                    if op["kind"]=="EDGE_BAND" and parts[op["part_ids"][0]]["core_mm"]),D(0))
        if plan["policy"]["allowance_mm"]:
            length = sum((2*(D(b["u_mm"])+D(b["v_mm"])) for b in plan["blanks"]),D(0))
            charge("cutting","sizing_per_m",length/1000,"m")
        charge("edge","band_per_m",band/1000,"m")
        charge("edge","banding_per_m",band/1000,"m")
        area = sum(2*D(p["finished_mm"][0])*D(p["finished_mm"][1]) for p in parts.values())
        charge("finish","finish_per_m2",area/10**6,"m2")
        fab = ir["fabrication"]
        for row in fab["bom"]:
            sku = row["sku"]
            add("hardware","hardware."+sku,row["quantity"],"pc",rates.get("hardware",{}).get(sku))
        for kind,n in sorted(Counter(c["kind"] for c in fab["features"]).items()):
            if kind!="THREAD_ENVELOPE":
                rate = rates.get("features",{}).get(kind,rates.get("feature_each"))
                add("machining","features."+kind,n,"feature",rate)
        charge("assembly","fitting_each",len(fab["hardware"]),"position")
        charge("assembly","assembly",1,"job")
        charge("inspection","inspection_each",len(parts),"panel")
        subtotal = money(sum(totals.values(),D(0)))
        return dict(currency=plan["currency"],lines=lines,known_subtotal=subtotal if totals else None,
                    categories={k:money(v) for k,v in totals.items()},total=None if missing else subtotal,
                    missing=missing,status="PARTIAL" if missing else "PRICED",
                    scope="Direct planned quantities only. Excludes tax, freight, overhead, profit and unmodeled work.")
