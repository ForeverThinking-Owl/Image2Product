"""Desktop transaction owner. Core proposes a revision. Only this adapter advances HEAD."""
import os
from functools import partial

from library import atomic, directory, read, review_file
from i2p_application import projects as app
from i2p_domain import engineering_review


class Session:
    def __init__(self,repository,root,workspace,core,env,viewer,configuration,guided):
        self.repository,self.root,self.workspace = repository,root,workspace
        self.core,self.env,self.viewer = core,env,viewer
        self.configuration,self.guided = configuration,guided
        self.show = partial(app.output,guided=guided)

    def rules(self):
        # No notebook, chat, draft contribution, URL or tool argument is a rule source.
        path = directory(self.workspace,"Knowledge")/"engineering-rules.json"
        if not os.path.lexists(path):
            return None
        try:
            return app.decode(read(path,limit=128*1024))
        except (ValueError,OSError,RecursionError) as exc:
            raise ValueError("Invalid Knowledge/engineering-rules.json") from exc

    def commit(self,store,cmd,old,proposal):
        env = app.project_guide.public_environment(self.env) if cmd.start else old["initial_environment"]
        doc = proposal.record(app.now(),None if cmd.start else old["image"],env)
        report = proposal.report
        # Keep private rule details out of exported project.json. Write the immutable
        # evidence first. An interruption can leave an unreferenced report, never a
        # published revision pointing to a partial report.
        body = app.encode(report)
        digest = app.sha(body)
        path = store.folder/("review-"+digest+".json")
        if os.path.lexists(path):
            read(path,digest)
        else:
            atomic(path,body)
        doc.update(desktop_core=self.core,review_sha256=report["report_sha256"],review_file_sha256=digest)
        page = app.studio_page(doc,self.viewer,app.page)
        doc["page_sha256"] = app.sha(page)
        pin = store.commit(app.encode(doc),page,proposal.claims)
        result = app.committed(self.show,store,pin,doc,cmd,self.env,report)
        return result,pin,doc

    def dispatch(self,operation,request):
        publish = operation=="project_publish"
        cmd = None if publish else app.prepare(operation,request)
        key = request["project_id"] if publish else cmd.project_id
        store = self.repository(self.root,key,bool(cmd and cmd.start))
        with store.locked():
            pin,doc = store.load()
            if doc and "review_sha256" in doc:
                report = review_file(store.folder,doc)[1]
            else:
                report = None
            if publish:
                result = app.publish(store,pin,doc,request,self.viewer,self.configuration,self.show)
            else:
                result = app.plan_locked(self.repository,self.root,store,pin,doc,cmd,self.show,
                                         self.guided,True,policy=self.rules)
                if isinstance(result,app.Proposal):
                    report = result.report
                    result,pin,doc = self.commit(store,cmd,doc,result)
            if "export_task" in result:
                return result
            action = cmd.action if cmd else ""
            # Take all handoff fields from the same locked revision, including retries.
            if doc and result.get("revision")==doc["revision"]:
                ir = doc["product_ir"]
                result["_design_report"] = report or result.get("_design_report") or engineering_review.review(ir)
                response = app.present(store,result,action,self.guided)
                response["review_binding"] = dict(revision_sha256=pin,core=self.core["commit"] if not report
                    else doc["desktop_core"]["commit"],origin="ARCHIVED" if report else "RECONSTRUCTED")
                if report:
                    response["files"]["engineering_review"] = str(store.folder/("review-"+doc["review_file_sha256"]+".json"))
                response["calculation"] = dict(engineering_review.load_summary(ir),revision_sha256=pin,
                                               core=doc["desktop_core"]["commit"])
                return response
            return app.present(store,result,action,self.guided)
