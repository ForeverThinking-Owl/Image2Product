"""Run the installed CAD environment with one fixed drawing worker and bounded outputs."""
import tempfile
from pathlib import Path
from .cadquery_adapter import candidates, digest, parse_report, regular, require, run_process, write_json

WORKER = Path(__file__).with_name("project_plot_engine.py").resolve()


def export(pages,views,configuration):
    choices = candidates(configuration)
    require(choices,"Set I2P_CAD_PYTHON to a CAD interpreter with ezdxf and ReportLab")
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        write_json(folder/"plots.json",dict(pages=pages,views=views))
        result,_ = run_process(choices[0],WORKER,[],60,cwd=folder,isolated=True)
        report = parse_report(result)
        require(report.get("ok") and report["pages"]==len(pages) and report["setups"]==len(views) and
                report["features"]==sum(len(v["cuts"]) for v in views),"Incomplete drawing export")
        pdf = regular(folder,"drawings.pdf")
        require(pdf.startswith(b"%PDF-") and pdf.rstrip().endswith(b"%%EOF"),"Incomplete PDF")
        files = {"drawings.pdf":pdf}
        for i,v in enumerate(views):
            files[v["setup"]+".dxf"] = regular(folder,f"{i:03}.dxf",2*1024*1024)
        return files,dict(report,worker_sha256=digest(WORKER.read_bytes()))
