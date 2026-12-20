"""Desktop transaction owner. Validate every staged change before advancing HEAD."""
import os
from library import CALCULATION_FORMAT, calculation_identity, calculation_record
from dataclasses import replace
from functools import partial

from itertools import islice

from decision import decide, remember, assess_trials, comparison_record, explain
import decision_view
import collaborative_review as joint
import design_target
import design_loop
import concepts
import candidates
import construction
import local_consent
import production_guide
import calculation_view
import model_calculations
from layout_policy import correction_scope, protect_revision, comparison_choices
from design_memory import recall
from library import require, atomic, directory, read, review_file, history, encode, decode, sha
import desktop_command as command
import desktop_flow as app
import desktop_delivery as delivery
from i2p_domain import design_optimization as optimization, engineering_review


PLAN = ("design plan","设计决策","验证计划","失败追溯")


def visited(store,pin,doc):
    """Stop at a manual revision or review, even if its model matches a prior design."""
    if "optimization" in doc:
        for _,previous in islice(history(store,pin,doc),1,9):
            yield optimization.state_key(previous["product_ir"])
            if "optimization" not in previous:
                break


def prepare(operation,request):
    if operation!="project_continue":
        return command.prepare(operation,request),None
    args = dict(request)
    if args.get("reply","").strip().lower().rstrip("。.!！") in ("optimize","优化"):
        args.pop("reply")
        require("optimization" not in args,"Use a single optimization request")
        args["optimization"] = {}
    if "optimization" not in args:
        return command.prepare(operation,request),None
    options = args.pop("optimization")
    require(set(args)<={"project_id","selection","expected_revision","request_id"} and isinstance(options,dict)
            and set(options)<={"mode","objective","choices","weights","study_sha256","reuse_experience","max_rounds","min_gain"},"Use optimization separately")
    require(isinstance(options.get("reuse_experience",True),bool),"Invalid experience preference")
    draft = options.get("mode","compare")=="draft"
    require(draft or options.get("mode","compare")=="compare","Invalid optimization mode")
    if "weights" in options:
        require(isinstance(options["weights"],dict),"Invalid scoring weights")
    rounds = options.get("max_rounds",design_loop.ROUNDS)
    require(type(rounds) is int and 1<=rounds<=4,"Use one to four search rounds")
    optimization.domain(options.get("choices",{}),rounds if options.get("choices") else 1)
    if draft:
        require(options.get("choices") and "expected_revision" in args and "request_id" in args,
                "Draft needs authorized choices, expected_revision and request_id")
    else:
        require("study_sha256" not in options,"Use study_sha256 only for a draft")
    # A replay must match the original search, even when different grids have the same winner.
    cmd = command.prepare(operation,args)
    return replace(cmd,digest=command.request_digest(request)),options


def handoff(response,study,applied):
    step = "REVIEW_DRAFT" if applied else study["next"]
    response["optimization"] = dict(study,applied=applied,next=step)
    if (not applied and study["generated"] and study["status"]=="NO_IMPROVEMENT"
            and not study["baseline"]["failed"]):
        return
    if "guide" not in response or response["next"] in ("COMPLETE_BRIEF","CORRECT_FEATURES"):
        return
    messages = {
        "CHECK_AUTHORIZED_CHOICES": "Use only already authorized alternatives in draft mode. Otherwise explain tradeoffs and ask which changes are allowed.",
        "SUPPLY_INPUTS": "Use sourced inputs if available. Ask only for missing evidence relevant to the objective. Never guess loads or limits.",
        "DEFINE_CHOICES": "Use allowed alternatives for this objective. Keep other dimensions fixed.",
        "STOP": "Keep this revision. Report the remaining constraints and do not repeat the same search.",
        "REVIEW_MEMBERS": "Review explicit members individually. Keep the current revision.",
        "REVIEW_DRAFT": "Check the new report, per-bay loads including self weight, support load paths and fitting evidence. Show the draft for explicit review."
    }
    if study["strategy"]=="REVIEW_SLIDING":
        messages[step] = "Sliding check failed. Review sourced floor friction and horizontal actions. A wider footprint alone cannot fix sliding."
    elif study["strategy"]=="REVIEW_CONTACTS" and step=="DEFINE_CHOICES":
        messages[step] = "Check sourced floor contact alternatives for this assembly. Never infer support geometry from its envelope."
    elif study["strategy"]=="CHANGE_FITTINGS" and step in ("STOP","DEFINE_CHOICES"):
        messages[step] = "Check the affected joint IDs, declared stock pairs and rated alternatives. Keep the higher calculated or declared demand."
    response["guide"].update(actor="HOST",instruction=messages[step],optimization_step=step,
                             strategy=study["strategy"])


def bounded_handoff(step, study, options, scope):
    """Keep a completed comparison from telling the host to repeat the same search."""
    if not study or step["action"] in ("CHECK_RECORDS","CHECK_HOST_HISTORY","RECONCILE_TARGET",
                                       "REVISE_DESIGN","DISCUSS_FINDINGS"):
        return
    if "convergence" not in study:
        return
    step["comparison"] = study["status"]
    step["stop"] = study["convergence"]["stop"]
    if options and options.get("mode")=="draft" and study.get("winner"):
        step.update(instruction="Review the rebuilt draft, open evidence and original failed checks. Do not repeat the write.")
        return
    if not study.get("winner"):
        if study["next"]=="STOP":
            step.pop("compare_once",None)
            if step.get("failures"):
                step["instruction"] = "Keep this revision. Report the limiting checks. Resume search only with new evidence or permitted alternatives."
        elif study.get("missing"):
            step.pop("compare_once",None)
            step["inputs"] = study["missing"]
        return
    if "study_sha256" not in study:
        # A compact archived summary is never a write capability.
        return
    step.pop("compare_once",None)
    step["candidate"] = study["winner"]["changes"]
    if study["generated"]:
        if step.get("failures"):
            step["instruction"] = "Show the proposed repair and remaining risks. Use only explicitly authorized choices to draft."
        return
    params = options or {}
    choices = comparison_choices(scope,params.get("choices"),study["objective"],study["convergence"]["max_rounds"])
    step["draft_if_authorized"] = dict(params,mode="draft",choices=choices,study_sha256=study["study_sha256"])
    if step.get("failures"):
        step["instruction"] = "With edit authority, send draft_if_authorized as optimization using guide.resume and a fresh request_id. Recheck the draft."


class Session:
    def __init__(self,repository,root,workspace,engine,env,viewer,configuration,guided):
        self.repository,self.root,self.workspace = repository,root,workspace
        self.engine,self.env,self.viewer = engine,env,viewer
        self.configuration,self.guided = configuration,guided
        self.show = partial(app.output,guided=guided)

    def rules(self):
        # No notebook, chat, draft contribution, URL or tool argument is a rule source.
        path = directory(self.workspace,"Knowledge")/"engineering-rules.json"
        if not os.path.lexists(path):
            return None
        try:
            return decode(read(path,limit=128*1024))
        except (ValueError,OSError,RecursionError) as exc:
            raise ValueError("Invalid Knowledge/engineering-rules.json") from exc

    def commit(self,store,cmd,old,proposal):
        env = app.project_guide.public_environment(self.env) if cmd.start else old["initial_environment"]
        doc = proposal.record(delivery.now(),None if cmd.start else old["image"],env)
        report = proposal.report
        # Keep private rule details out of exported project.json. Write the immutable
        # evidence first. An interruption can leave an unreferenced report, never a
        # published revision pointing to a partial report.
        body = encode(report)
        digest = sha(body)
        path = store.folder/("review-"+digest+".json")
        if os.path.lexists(path):
            read(path,digest)
        else:
            atomic(path,body)
        doc.update(calculation_format=CALCULATION_FORMAT,review_sha256=report["report_sha256"],review_file_sha256=digest)
        from geometry_contract import seal
        seal(doc,report)
        from geometry_review import prepare_edit, protect_edit
        if old and old.get("design_lineage"):
            doc["design_lineage"] = old["design_lineage"]
        elif doc.get("design_target") and (not old or
                (not old.get("design_target",{}).get("source_sha256") and doc["design_target"].get("source_sha256"))):
            from design_lineage import lineage
            prior = lineage(store,doc)
            if prior:
                doc["design_lineage"] = prior
        if doc.get("design_target"):
            from design_lineage import check_locks
            check_locks(doc,old)
        baseline = prepare_edit(store,old,doc)
        if doc["product_ir"].get("geometry"):
            from geometry_review import revision_changes
            compare = store.fetch(baseline["revision_sha256"]) if baseline and baseline["revision_sha256"]!=doc["parent"] else old
            doc["revision_changes"] = revision_changes(doc,compare,baseline)
        page = delivery.desktop_review(doc,self.viewer,delivery.page)
        doc["page_sha256"] = sha(page)
        data = encode(doc)
        protect_edit(store,baseline,doc,sha(data))
        pin = store.commit(data,page,proposal.claims)
        result = self.show(store,pin,doc)
        if cmd.action in command.APPROVE and doc["state"]!="REVIEWED":
            result["notice"] = "Engineering inputs changed. Review the refreshed design."
        if cmd.start:
            result["environment"] = self.env
        return result,pin,doc

    def plan(self,store,pin,doc,cmd,*,trial=False,reference_start=False):
        return app.plan_locked(self.repository,self.root,store,pin,doc,cmd,self.show,
                               self.guided,policy=self.rules,trial=trial,reference_start=reference_start)

    def study(self,store,ir,report,rules,revision,options,prior=()):
        ir = design_target.panel_inputs(ir)
        reason = report["structural_reasoning"]
        inferred = "stability_margin_mm" if "floor_contacts_mm" in options.get("choices",{}) else reason["objective"]
        # For a failed span prefer the multi-objective screen when the yield input is available.
        # Preserve explicit objectives and thresholds expressed in physical units.
        if (reason["strategy"]=="REDUCE_DEFLECTION" and inferred=="deflection" and
                "objective" not in options and not options.get("min_gain") and
                (ir.get("materials",{}).get("metrics") or {}).get("net_yield") is not None):
            preferred = ir["facts"].get("design_constraints",{}).get("value",{}).get("objective")
            if preferred in (None,"balanced"):
                inferred = "balanced"
        objective = options.get("objective",inferred or "deflection")
        rounds = options.get("max_rounds",design_loop.ROUNDS)
        choices = comparison_choices(self.correction_scope,options.get("choices"),objective,rounds)
        if self.correction_scope and objective=="stability_margin_mm":
            return design_loop.outside_scope(report,objective,rounds)
        hints = []
        if not choices and options.get("reuse_experience",True):
            hints = recall(self.root,store.key,ir,reason["strategy"])
        study = design_loop.run(ir,report,rules,revision,objective,choices,options.get("weights"),hints,
                                rounds,options.get("min_gain",0),prior)
        return assess_trials(study,ir,report,rules,revision)

    def optimize(self,store,pin,doc,cmd,options,current,report):
        # The ordinary read path has already checked identity, retries and stale revisions.
        if not current["ok"] or current.get("notice"):
            return current,None
        draft = options.get("mode")=="draft"
        if draft and doc.get("selection"):
            require(cmd.request.get("selection"),"Forward the current product selection")
        rules = self.rules()
        ir = doc["product_ir"]
        if not report or engineering_review.calculate(ir["facts"],rules)[1]["report_sha256"]!=report["report_sha256"]:
            return dict(current,ok=False,next="REFRESH",error="Refresh rules and inspect the new review first."),None
        study = self.study(store,ir,report,rules,doc["revision"]+1,options,list(visited(store,pin,doc)))
        if "study_sha256" in options:
            require(options["study_sha256"]==study["study_sha256"],"Study changed. Compare again.")
        winner = study["winner"]
        if not draft or not winner:
            return current,study
        # Rebuild through the real transaction including all project and remnant guards.
        edit = command.prepare("project_continue",dict(cmd.request,changes=winner["changes"]))
        proposal = self.plan(store,pin,doc,replace(edit,digest=cmd.digest),trial=True)
        require(isinstance(proposal,app.Proposal) and proposal.design["state"]=="DRAFT"
                and proposal.report["report_sha256"]==winner["metrics"]["report_sha256"],
                "Optimization recheck failed. Resume and compare again.")
        proposal.design["turn"] = dict(cmd.request,optimization=options)
        proposal.design["optimization"] = dict(study_sha256=study["study_sha256"],objective=study["objective"],
                convergence=study["convergence"],baseline_revision_sha256=pin,
                lineage=design_loop.lineage(study),
                weights=study["weights"],choices=options["choices"],changes=winner["changes"],baseline_sha256=study["baseline_sha256"],
                report_sha256=proposal.report["report_sha256"],improvement=winner["improvement"])
        if "score" in winner["metrics"]:
            proposal.design["optimization"]["score"] = winner["metrics"]["score"]
        return proposal,study

    def concept_draft(self,store,pin,doc,cmd,selection):
        require(not doc.get("selection") or cmd.request.get("selection"),"Forward the current product selection")
        study,row,members = candidates.draft(store,pin,doc,self.engine,selection)
        edit = command.prepare("project_continue",dict(cmd.request,observations=dict(members=members)))
        proposal = self.plan(store,pin,doc,replace(edit,digest=cmd.digest))
        require(isinstance(proposal,app.Proposal) and proposal.design["state"]=="DRAFT",
                "Panel reconstruction failed. Keep the study as a concept only.")
        candidates.verify_draft(doc,pin,proposal,study,row,members,cmd.request,selection)
        return proposal

    def present_decision(self,store,pin,doc,response,record,fresh):
        decision = response["decision"]
        review = response.get("collaborative_review",{})
        try:
            path,page_hash = decision_view.snapshot(store,pin,doc,record)
            response["files"]["decision"] = str(path)
            summary = explain(record)
            summary.update(page_sha256=page_hash,revision_sha256=pin,origin="CURRENT_SEARCH" if fresh else "ARCHIVED")
            decision["comparison"] = summary
            step = review.get("agent_step",{})
            step["comparison_page"] = "files.decision"
            if (review.get("available") is False or review.get("plugin",{}).get("open_findings")
                    or step.get("action") in ("CHECK_RECORDS","CHECK_HOST_HISTORY","RECONCILE_TARGET")
                    or decision["next_task"]["id"] in ("RECONCILE","RECONCILE_TARGET","CHECK_DELIVERY")):
                summary["instruction"] = "Review unresolved evidence and objections first. Treat the page as a calculation snapshot only."
                step.pop("draft_if_authorized",None)
            elif step.get("failures") and "draft_if_authorized" not in step:
                step["instruction"] = summary["instruction"]
            if "guide" in response:
                response["guide"]["decision_review"] = summary["instruction"]
            if decision["next_task"]["id"] in ("CHECK_AUTHORIZATION","REVISE_STRATEGY","DEFINE_SCOPE"):
                decision["next_task"]["comparison_page"] = "files.decision"
                decision["next_task"]["instruction"] = summary["instruction"]
        except (ValueError,KeyError,IndexError,TypeError,OSError):
            # A derived file failure must never replay a committed design change.
            decision["comparison_warning"] = "Cannot verify the comparison page. Check the report before using any suggestion."
            review.get("agent_step",{}).pop("draft_if_authorized",None)

    def production(self, request,lesson):
        """Read a single verified revision without invoking export or refreshing the audit."""
        require(set(request)<={"project_id","selection","expected_revision","reply"},
                "Request production guidance separately from changes or evidence")
        cmd = command.prepare("project_continue",request)
        store = self.repository(self.root,cmd.project_id,False)
        with store.locked():
            pin,doc = store.load()
            require(doc and doc["project_id"]==cmd.project_id,"Project unavailable")
            if "expected_revision" in request:
                require(type(request["expected_revision"]) is int and request["expected_revision"]==doc["revision"],
                        "Stale revision. Resume before reading the guide.")
            if "selection" in request:
                require(all(doc.get("selection",{}).get(k)==v for k,v in request["selection"].items()),
                        "Product binding mismatch")
            if lesson:
                require("expected_revision" in request and (not doc.get("selection") or request.get("selection")==doc["selection"]),
                        "Use the exact current guide.resume for a presentation change")
            report_path,report = review_file(store.folder,doc)
            cases,damaged = app.project_audit.evidence(store,pin,encode)
            delivery = "MANIFEST_ONLY" if os.path.lexists(store.folder/("delivery-"+pin)) else "PENDING"
            if delivery=="MANIFEST_ONLY":
                store.delivery(pin,app.inventory(doc))
            review = joint.assessment(store,pin,doc,report,dict(cases=cases,damaged_cases=damaged,
                                      delivery=delivery),stage="process",detail=not self.guided)
            resume = dict(project_id=cmd.project_id,expected_revision=doc["revision"])
            if doc.get("selection"):
                resume["selection"] = doc["selection"]
            response = dict(ok=True,project_id=cmd.project_id,revision=doc["revision"],state=doc["state"],
                revision_sha256=pin,collaborative_review=review,manufacturing_status="HOLD",
                production_release="NONE",machine_execution="DISABLED",next="CHECK_RECORDS",
                guide=dict(actor="HOST",resume=resume,instruction="Resolve missing geometry or evidence before planning."),
                files=dict(engineering_review=str(report_path),review=str(store.folder/pin/"index.html")))
            if not doc["product_ir"].get("quality"):
                return dict(response,ok=False,error="Complete panel geometry first.")
            summary,path,digest = production_guide.snapshot(store,pin,doc,
                review["plugin"],review["failed_checks"],review["host"]["outcome"],lesson)
            if lesson and summary["interactive"]:
                production_guide.signal(self.workspace,pin,summary["lesson"],summary["calculation"]["context"])
            response["files"]["production_guide"] = str(path)
            summary["calculation"] = calculation_view.handoff(summary["calculation"],not self.guided,lesson)
            response["production_guide"] = dict(summary,sha256=digest,
                stations=production_guide.handoff(doc["product_ir"],not self.guided))
            response["guide"]["instruction"] = ("Open the matching guide. Identify the part, datum and prerequisite. "
                "Inspect production_guide.calculation. To focus a check use production guide calculation Vnnn "
                "with its exact ID and guide.resume. For an available beam profile, support branches or input comparison, "
                "use production guide curve Vnnn, production guide path Vnnn or production guide compare Vnnn. "
                "Read view full for prior results, cases and review receipts. "
                "Use production_guide.stations in order. If truncated or checking limits, repeat with view full. "
                "Use the 3D views when available. Ask the operator to explain the face, datum, sequence and hold conditions "
                "before revealing answers. Never claim comprehension without a response. Flag failures, missing limits "
                "and unresolved findings. No production release. For a specific misunderstanding use reply production guide "
                "<face|datum|section|joint|inspect> <operation number>, or interference <one-based conflict index> "
                "with the same prefix. For assembly, read trial_assembly in order. Use production guide <phase> <step> "
                "from phases. Focus prefit for the receiving bore, align for entry direction, insert for travel, seating "
                "only with seating_view for final engagement, verify for a retry. Never advance through holds or pending "
                "parts. Reuse guide.resume. Explain the changed view and ask for a retry.")
            return response

    def dispatch(self,operation,request):
        if operation=="project_continue":
            lesson = production_guide.lesson_request(str(request.get("reply","")))
            if lesson is not None:
                return self.production(request,lesson)
        candidate = command.candidate_action(operation,request)
        concept_action = candidate in ("concepts","concept_draft")
        search,selection = request.get("concepts"),request.get("concept_draft")
        exploration = None
        request,stage,submission = joint.request_args(operation,request)
        detail = operation=="project_continue" and request.get("reply","").strip().lower().rstrip("。.!！") in PLAN
        if detail:
            require(set(request)<={"project_id","selection","expected_revision","reply"},"Read the design plan separately")
            request = {k:v for k,v in request.items() if k!="reply"}
        publish = operation=="project_publish"
        starting = operation == "project_start"
        scoped = "correction_scope" in request
        target = None
        if starting or scoped or concept_action:
            if starting:
                require(request.get("proposal_mode","host")=="host","Invalid proposal mode")
                if "design_target" in request:
                    target = design_target.validate(request["design_target"])
                source = design_target.source_type(request, target)
            if scoped:
                require(starting or (operation=="project_continue" and request.get("changes")
                        and request.get("request_id") and type(request.get("expected_revision")) is int
                        and set(request) <= {"project_id","selection","request_id","expected_revision","changes","correction_scope"}),
                        "Bind correction scope to a host start or a separate versioned parameter update")
                correction_scope(request["correction_scope"])
            desktop_fields = {"correction_scope"}
            if concept_action:
                desktop_fields.add(candidate)
            if starting:
                desktop_fields.update(("source_type","proposal_mode","design_target"))
            cmd,options = prepare(operation,{k:v for k,v in request.items() if k not in desktop_fields})
            cmd = replace(cmd,digest=command.request_digest(request))
        else:
            cmd,options = (None,None) if publish else prepare(operation,request)
        study = None
        key = request["project_id"] if publish else cmd.project_id
        store = self.repository(self.root,key,bool(cmd and cmd.start))
        with store.locked():
            pin,doc = store.load()
            if starting and not doc and target:
                from design_lineage import retain_intake
                retain_intake(store,target,request["brief"])
            if starting and doc:
                require(doc["source_type"] == source and doc.get("design_target") == target,
                        "Selected product already has a different source or reference. Resume it or choose another target.")
            prior_scope = doc.get("desktop_correction_scope") if doc else None
            scope = self.correction_scope = request.get("correction_scope",prior_scope)
            if prior_scope and scoped:
                require(scope and all(k in prior_scope and prior_scope[k][0]<=v[0]<=v[1]<=prior_scope[k][1]
                                      for k,v in scope.items()), "Cannot remove or widen a recorded correction scope")
            if scope and options and options.get("mode")=="draft":
                require(options.get("study_sha256"),"Compare this scoped revision before drafting")
            if doc:
                report = review_file(store.folder,doc)[1]
                if submission is not None and doc.get("selection"):
                    require(request.get("selection"),"Forward the current product selection for host review")
            else:
                report = None
            receipt = None
            if publish:
                local_consent.verify(store,pin,doc,report,"export",request.get("job"))
            elif doc and cmd.action in command.APPROVE | command.EXPORT:
                replay = (cmd.action in command.APPROVE and request.get("request_id")
                          and doc["request_id"] == request["request_id"] and doc["command"] == cmd.digest)
                require(replay or request.get("expected_revision")==doc["revision"],"Resume and check the current revision")
                if cmd.action in command.EXPORT:
                    receipt = local_consent.verify(store,pin,doc,report,"export")
                elif doc["state"]!="REVIEWED":
                    local_consent.verify(store,pin,doc,report,"approve")
            if publish:
                result = delivery.publish(store,pin,doc,request,self.viewer,self.configuration,self.show)
            else:
                result = self.plan(store,pin,doc,cmd,reference_start=bool(starting and target))
                if concept_action and not isinstance(result,app.Proposal) and result["ok"] and not result.get("notice"):
                    if selection is not None:
                        result = self.concept_draft(store,pin,doc,cmd,selection)
                    elif not starting:
                        exploration = concepts.compare(doc,search)
                if options is not None:
                    result,study = self.optimize(store,pin,doc,cmd,options,result,report)
                if isinstance(result,app.Proposal):
                    result.design["source_type"] = source if starting else doc["source_type"]
                    design_target.record(result.design,doc,target,request)
                    construction.record(result.design,doc,request,store,pin,workspace=self.workspace)
                    if doc and doc.get("design_target") and result.design["state"]!="REVIEWED":
                        result.design["feature_changes"] = design_target.feature_changes(
                            doc["design_target"]["features"],doc["product_ir"],result.design["product_ir"])
                    if result.design["state"]=="REVIEWED" and result.design.get("design_target"):
                        prior = design_target.comparison(doc)
                        current = design_target.comparison(result.design)
                        scheme = design_target.scheme_review(joint.history(store.folder,pin,report)["entries"],prior)
                        require(scheme and prior==current and doc["product_ir"]==result.design["product_ir"],
                                "Review this exact new design before approval")
                        result.design["reference_review"] = dict(
                            revision_sha256=pin,target_sha256=current["target_sha256"],
                            model_sha256=design_target.digest(result.design["product_ir"]),
                            assessment_sha256=scheme["sha256"],assessment=scheme["assessment"])
                    if doc and result.design["state"] != "REVIEWED":
                        protect_revision(doc,report,result,prior_scope)
                        if scoped and scope != prior_scope:
                            protect_revision(doc,report,result,scope)
                    if scope:
                        result.design["desktop_correction_scope"] = scope
                    if scoped:
                        result.design["turn"] = dict(result.design["turn"],correction_scope=scope)
                    if starting and search is not None:
                        result.design["turn"]["concepts"] = search
                        exploration = concepts.compare(result.design,search)
                    if options is None and result.design["state"]!="REVIEWED":
                        study = self.study(store,result.design["product_ir"],result.report,
                                           result.rules,result.design["revision"]+1,{})
                        result.design["automatic_study"] = remember(study)
                    report = result.report
                    result,pin,doc = self.commit(store,cmd,doc,result)
            if "export_task" in result:
                require(receipt is not None,"Export requires a local confirmation")
                atomic(receipt,result["export_task"]["job"].encode())
                return result
            action = cmd.action if cmd else ""
            # Take all handoff fields from the same locked revision, including retries.
            if doc and result.get("revision")==doc["revision"]:
                ir = doc["product_ir"]
                result["_design_report"] = report
                response = app.present(store,result,action,self.guided)
                if calculation_record(doc):
                    response["calculations"] = model_calculations.summary(calculation_record(doc), not self.guided)
                response["review_binding"] = dict(revision_sha256=pin,core=calculation_identity(doc),origin="ARCHIVED")
                response["review_binding"]["geometry_contract"] = doc["geometry_contract"]
                if doc.get("design_lineage"):
                    response["design_lineage"] = {k:v for k,v in doc["design_lineage"].items() if k!="locks"}
                response["files"]["engineering_review"] = str(store.folder/("review-"+doc["review_file_sha256"]+".json"))
                reasoning = report["structural_reasoning"]
                if "optimization" in doc:
                    response["optimization_receipt"] = doc["optimization"]
                if study:
                    applied = doc.get("optimization",{}).get("study_sha256")==study["study_sha256"]
                    handoff(response,study,applied)
                elif ("automatic_study" in doc and cmd and cmd.action in command.RESUME
                      and response["ok"] and not response.get("notice") and "guide" in response):
                    saved = doc["automatic_study"]
                    if saved["next"]!="STOP" or ir.get("failed"):
                        step = "COMPARE" if saved.get("winner") else saved["next"]
                        response["guide"].update(actor="HOST",optimization_step=step,strategy=saved["strategy"],
                            instruction="Use decision.next_task from this revision. Recheck any archived suggestion against current rules.")
                elif ("guide" in response and response["ok"] and not options and cmd and not cmd.start
                      and cmd.action in command.RESUME and doc["state"]=="DRAFT"
                      and reasoning and (ir.get("failed") or reasoning["strategy"]=="COMPLETE_SERVICE_INPUTS")):
                    response["guide"].update(actor="HOST",optimization_step="COMPARE",strategy=reasoning["strategy"],
                        instruction="Read engineering_review.structural_reasoning and use reply optimize for the active strategy before review.")
                if response["ok"]:
                    try:
                        audit = result.get("audit",{})
                        if "cases" not in audit:
                            cases,damaged = app.project_audit.evidence(store,pin,encode)
                            status = "MANIFEST_ONLY" if os.path.lexists(store.folder/("delivery-"+pin)) else "PENDING"
                            audit = dict(audit,cases=cases,damaged_cases=damaged,delivery=status)
                        response["collaborative_review"] = joint.assessment(
                            store,pin,doc,report,audit,stage,submission,detail=bool(stage or detail))
                        step = response["collaborative_review"]["agent_step"]
                        bounded_handoff(step, study or doc.get("automatic_study"), options, scope)
                        if ("guide" in response and response["next"] in ("REVIEW","REVISE") and not response.get("notice")
                                and options is None and step["action"] != "USER_REVIEW"):
                            response["guide"].update(actor="HOST", instruction=step["instruction"])
                    except (ValueError,TypeError,KeyError,OSError,AttributeError,RecursionError):
                        if stage:
                            raise
                        # A summary failure must not invite replay of an already committed edit.
                        response["collaborative_review"] = dict(available=False,next_action="CHECK_RECORDS")
                response["decision"] = decide(store,pin,doc,report,response,detail or not self.guided)
                if "guide" in response:
                    response["guide"]["decision_step"] = response["decision"]["next_task"]["id"]
                    if (response["ok"] and ir.get("quality") and response["guide"].get("resume")
                            and response.get("collaborative_review",{}).get("stage")):
                        response["guide"]["production_query"] = dict(
                            tool="i2p_project_continue",arguments=dict(response["guide"]["resume"],reply="production guide"),
                            instruction="For shop planning, read this version before explaining work. Report missing evidence and holds.")
                if (response["ok"] and not response.get("notice") and
                        not response.get("optimization",{}).get("applied")):
                    record = (comparison_record(study) if study and options is not None else
                              doc.get("automatic_study",{}).get("comparison"))
                    if record and (record["candidates"] or response["decision"].get("failure_trace") or options is not None):
                        self.present_decision(store,pin,doc,response,record,study is not None)
                if "concept_origin" in doc:
                    response["concept_origin"] = doc["concept_origin"]
                binding = self.engine
                if (response["ok"] and not candidate and cmd and not cmd.start and cmd.action in command.RESUME
                        and not stage and not detail and options is None and "concepts" in doc["turn"]
                        and not response.get("notice")):
                    # Resuming a saved revision must not depend on a new live calculation.
                    binding = doc.get("desktop_core", self.engine)
                    exploration = candidates.archived(store,pin,doc["turn"]["concepts"],binding)
                candidates.present(store,pin,binding,response,exploration,result.get("construction"),self.guided)
                if doc.get("design_target") and not doc.get("construction") and response.get("ok") and not response.get("notice"):
                    target = doc["design_target"]
                    response["reference_design"] = dict(
                        source_bound=bool(target.get("source_sha256")),
                        features=[dict(id=r["id"],kind=r["kind"],count=r.get("count"),proposal=r.get("proposal"),
                                       traced=bool(r.get("visual") or r.get("photo_trace"))) for r in target["features"]],
                        next_step="Recheck visible zones and handle distribution on the original. Use guide.resume with a fresh request_id and construction. Keep one XZ band per traced zone on a common origin. Use upright XY recess {wall_mm,base_mm} for actual storage and tray rims. Include front, handles and bin in one slide. Compare the shape before promotion. A panel layout is not the reference model.")
                if ir.get("geometry"):
                    g = ir["geometry"]
                    response["geometry_model"] = dict(route=g["route"],sha256=g["sha256"],parts=len(g["parts"]),
                                                       authority=g["authority"],review="geometry review")
                return response
            return app.present(store,result,action,self.guided)
