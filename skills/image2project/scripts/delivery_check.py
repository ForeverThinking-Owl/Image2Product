"""Read back a review package without executing its contents or extracting paths."""
import ast
import base64
from html import escape
from html.parser import HTMLParser
from io import BytesIO
import posixpath
import re
from urllib.parse import unquote, urlsplit
import zipfile
import zlib

from library import decode, encode, read, require, sha

LIMIT = 128*1024*1024


class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.paths = []

    def handle_starttag(self, tag, attrs):
        self.paths.extend(v for k,v in attrs if k in ("href","src","xlink:href","poster","data") and v)


def references(name, raw):
    if name.lower().endswith((".html",".htm",".svg",".css",".md")):
        text = raw.decode("utf-8-sig",errors="replace")
        links = Links()
        links.feed(text)
        links.close()
        yield from links.paths
        yield from re.findall(r"""url\(\s*['"]?([^)'"]+)""",text,re.I)
        if name.lower().endswith(".md"):
            yield from re.findall(r"\]\(([^)]+)\)",text)


def pdf_types(raw):
    """Only classify supported native ReportLab sheets. Unknown pages stay unknown."""
    counts = dict(part=0,assembly=0,exploded=0,inspection=0,unknown=0)
    if not raw:
        return counts
    if not raw.startswith(b"%PDF-") or b"ReportLab" not in raw[:256]:
        return dict(counts,unknown=1)
    objects = dict(re.findall(rb"(?ms)^(\d+) 0 obj\s*(.*?)^endobj",raw))
    budget = 32*1024*1024
    for page in objects.values():
        if not re.search(rb"/Type\s*/Page\b",page.split(b"stream",1)[0]):
            continue
        label = "unknown"
        try:
            ref = re.search(rb"/Contents\s+(\d+) 0 R",page)
            stream = objects[ref[1]].split(b"stream\n",1)[1].split(b"endstream")[0]
            require(budget>0)
            compressed = base64.a85decode(stream.strip(),adobe=True)
            reader = zlib.decompressobj()
            text = reader.decompress(compressed,budget)
            budget -= len(text)
            if reader.eof and re.search(rb"\(PART DRAWING\s*/\s*R\d+\s*/\s*MM\)\s*Tj",text):
                label = "part"
        except (KeyError,IndexError,TypeError,ValueError,zlib.error):
            pass
        counts[label] += 1
    if not sum(counts.values()):
        counts["unknown"] = 1
    return counts


def dependencies(files):
    issues = []
    for name,raw in files.items():
        if not name.endswith(".py"):
            continue
        try:
            tree = ast.parse(raw.decode("utf-8-sig"))
        except (SyntaxError,UnicodeError,ValueError,RecursionError):
            issues.append("REVIEW_SOURCE "+name)
            continue
        for node in ast.walk(tree):
            if isinstance(node,ast.Constant) and isinstance(node.value,str) and re.match(r"^(?:[A-Za-z]:[\\/]|/|\\\\)",node.value):
                issues.append("ABSOLUTE_SOURCE_PATH "+name)
                break
    return issues


def archive_files(raw):
    from open_design import relative
    try:
        with zipfile.ZipFile(BytesIO(raw)) as archive:
            entries = archive.infolist()
            require(len(entries)<=4096 and sum(e.file_size for e in entries)<=LIMIT,"BUNDLE_LIMIT")
            names = set()
            files = {}
            for e in entries:
                name = e.filename
                relative(name)
                require(name.casefold() not in names and not e.flag_bits&1,"DUPLICATE_OR_ENCRYPTED")
                names.add(name.casefold())
                files[name] = archive.read(e)
            return files
    except (zipfile.BadZipFile,RuntimeError,NotImplementedError,zlib.error,EOFError) as exc:
        raise ValueError("UNREADABLE_BUNDLE") from exc


def copy_files(folder,name):
    from open_design import relative
    path = folder.joinpath(*relative(name))
    if not path.is_dir():
        return archive_files(read(path,limit=LIMIT))
    require(path.resolve()==path,"INVALID_FOLDER")
    files = {}
    remaining = LIMIT
    for child in path.rglob("*"):
        require(child.resolve()==child,"INVALID_COPY_PATH")
        if child.is_dir():
            continue
        require(len(files)<4096,"BUNDLE_LIMIT")
        key = child.relative_to(path).as_posix()
        relative(key)
        files[key] = read(child,limit=remaining)
        remaining -= len(files[key])
    return files


def verify_files(files, manifest=None):
    broken, problems, total = [], [], 0
    for name,raw in files.items():
        for link in references(name,raw):
            ref = urlsplit(link)
            if not ref.path or ref.scheme in ("https","http","data","mailto") or ref.netloc:
                continue
            total += 1
            target = posixpath.normpath(posixpath.join(posixpath.dirname(name),unquote(ref.path).replace("\\","/")))
            if ref.scheme or target not in files or target.startswith("../"):
                broken.append([name,link[:220]])
    if manifest is None:
        problems.append("NO_CURRENT_HANDOFF")
    else:
        expected = manifest["items"]
        if files.get("manifest.json")!=encode(manifest):
            problems.append("MANIFEST_MISMATCH")
        for key,item in expected.items():
            if key not in files or sha(files[key])!=item["sha256"]:
                problems.append("MISSING_OR_CHANGED "+key)
            for dep,pin in item["dependencies"].items():
                if dep=="model":
                    valid = pin==manifest["model_sha256"]
                else:
                    valid = expected.get(dep,{}).get("sha256")==pin
                if not valid:
                    problems.append("STALE_DEPENDENCY "+key)
        problems.extend("UNDECLARED "+k for k in sorted(files.keys()-expected.keys()-{"manifest.json"}))
        for slot,ref in manifest["calculations"].items():
            key = "evidence/"+ref["id"]+".json"
            if sha(files.get(key,b""))!=ref["id"]:
                problems.append("CALCULATION_MISMATCH "+slot)
        for key in ("documents/receipt.json","documents/status.json","documents/engineering.json"):
            if key in files and sha(files[key])==expected.get(key,{}).get("sha256"):
                doc = decode(files[key])
                if doc.get("revision",manifest["revision"])!=manifest["revision"] or doc.get("project_id",manifest["project_id"])!=manifest["project_id"]:
                    problems.append("MIXED_REVISION "+key)
                if key.endswith("receipt.json"):
                    for name,pin in doc["artifacts"].items():
                        if expected.get("documents/"+name,{}).get("sha256")!=pin:
                            problems.append("DOCUMENT_MISMATCH "+name)
    pdf = pdf_types(files.get("documents/drawings.pdf",files.get("drawings.pdf")))
    if manifest and manifest.get("pdf")!=pdf:
        problems.append("PDF_INVENTORY_MISMATCH")
    return dict(verified=not broken and not problems,links=total,broken_count=len(broken),broken=broken[:128],
                files=len(files),issues=problems[:128],issue_count=len(problems),pdf=pdf,
                contents_sha256=sha(encode({k:sha(v) for k,v in files.items()})))


def verdict(report):
    checks = report["checks"]
    critical = [k for k,v in report["calculations"].items() if v["flags"] and k not in report["recheck"] and v["use"]!="excluded_boundary"]
    stale = list(report["recheck"])
    missing = report["missing_references"]
    goals = checks["status"]
    visual = checks.get("reference_comparison","NOT_VERIFIED")
    gaps = ["FAILED_CASE "+k for k in critical]+["DAMAGED "+k for k in report["damaged"]]
    gaps.extend("RECHECK "+k for k in stale)
    gaps.extend("UNBOUND_MASS "+k for k,v in report["calculations"].items()
                if v.get("mass_basis")=="ASSUMPTION")
    gaps.extend("MISSING_REFERENCE "+k for k in missing)
    if goals!="PASS":
        gaps.append("REQUIREMENTS "+goals)
    if visual not in ("REVIEWED","NOT_APPLICABLE"):
        gaps.append("REFERENCE "+visual)
    if not any(v["use"]=="operating" for v in report["calculations"].values()):
        gaps.append("NO_CALCULATIONS")
    gaps.extend(report.get("gaps",[]))
    failed = critical or goals=="FAIL" or report.get("process",{}).get("issues")
    return dict(revision=report["revision"],revision_sha256=report["revision_sha256"],
                integrity="DAMAGED" if report["damaged"] else "MISSING_REFERENCE" if missing else "INTACT",
                requirements=goals,reference=visual,critical_failures=critical,stale=stale,
                engineering="FAIL" if failed else "REVIEW_REQUIRED",
                documents=report.get("completeness","NOT_PACKAGED"),blockers=list(dict.fromkeys(gaps)),
                next_action="REPAIR_EVIDENCE" if report["damaged"] else "RESOLVE_FAILURES" if failed else "REVIEW_GAPS",
                production_release="NONE",machine_execution="DISABLED",physical_inspection="NOT_ASSESSED")


def cover(report):
    summary = report["verdict"]
    rows = "".join("<li>"+escape(x)+"</li>" for x in summary["blockers"])
    for slot,case in report["calculations"].items():
        if case.get("exclusion"):
            rows += "<li>"+escape(slot+" excluded boundary: "+case["exclusion"])+"</li>"
        for key,values in case.get("load_cases",{}).items():
            rows += "<li>"+escape(f'{slot} / {key} · {case["use"]} · {values["status"]} · '
                                  f'friction {case["friction_coefficient"]} · sliding reserve '
                                  f'{values.get("sliding_reserve_N","unverified")} N · {case["limitation"]}')+"</li>"
    return (f'<!doctype html><meta charset="utf-8"><title>Design review</title>'
            f'<h1>R{summary["revision"]} · {summary["engineering"]}</h1>'
            f'<p>{summary["documents"]} · No production release · Machine execution disabled</p>'
            f'<p>Reference {summary["reference"]} · Requirements {summary["requirements"]}</p>'
            f'<p>PDF page inventory {escape(str(report["pdf"]))}</p><ul>{rows}</ul>'
            '<a href="manifest.json">Review and file inventory</a> '+
            ('<a href="documents/index.html">Documents</a>' if "documents/index.html" in report["items"] else "")).encode()
