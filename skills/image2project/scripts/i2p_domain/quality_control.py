"""Deterministic quality case policy; only trusted host-verified inspection snapshots enter it."""
import hashlib
import json
import re
from .contracts import require, trim, length

MAX_EVENTS = 24
STATES = ('PASS', 'FAIL', 'INCOMPLETE', 'INDETERMINATE')
ACTIONS = ('REMEASURE', 'PROCESS_CORRECTION', 'REWORK', 'DESIGN_CHANGE')
CAUSES = ('UNKNOWN', 'MEASUREMENT', 'PROCESS', 'TOOLING', 'MATERIAL', 'DESIGN', 'HANDLING')


def exact(value, keys):
    require(isinstance(value, dict) and set(value) == set(keys), 'unexpected quality record fields')


def text(value, limit=1000):
    require(isinstance(value, str) and trim(value) and length(value) <= limit, 'actual quality record text required')
    require(trim(value).upper() not in ('UNKNOWN', 'TBD', 'N/A', 'NONE', 'UNSPECIFIED'), 'unresolved evidence must be explicit')
    return value


def digest(value):
    require(isinstance(value, str) and re.fullmatch(r'[a-f0-9]{64}', value), 'invalid quality digest')
    return value


def identifier(value):
    require(isinstance(value, str) and re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_-]{0,59}', value), 'invalid quality identity')
    return value


def status(value, optional=False):
    require(value in STATES or (optional and value == 'NOT_RUN'), 'invalid inspection status')
    return value


def fingerprint(value):
    # Reject an identical embedded evidence bundle even if it is reformatted or rebound to a new revision.
    def clean(v):
        if isinstance(v, dict):
            return {k: clean(x) for k, x in v.items() if k not in ('revision_sha256', 'source_locator', 'axis_error_source', 'uncertainty_source_locator')}
        if isinstance(v, list):
            return [clean(x) for x in v]
        return v
    return hashlib.sha256(json.dumps(clean(value), sort_keys=True, ensure_ascii=True, separators=(',', ':')).encode('ascii')).hexdigest()


def snapshot(binding, report, evidence_text):
    """Project a recomputed integrated report and its archived source into a bounded case snapshot."""
    exact(binding, ('job_id', 'revision_sha256', 'receipt_sha256', 'report_sha256', 'source_sha256', 'reinspection'))
    for k in ('revision_sha256', 'receipt_sha256', 'report_sha256', 'source_sha256'):
        digest(binding[k])
    identifier(binding['job_id'])
    raw = evidence_text.encode('utf-8')
    require(0 < len(raw) <= 1024*1024 and hashlib.sha256(raw).hexdigest() == binding['source_sha256'], 'quality evidence digest mismatch')
    data = json.loads(evidence_text)
    require(data['schema_version'] == 'i2p-integrated-quality/1.0' and data['revision_sha256'] == binding['revision_sha256'] and data['units'] == 'mm', 'quality evidence identity mismatch')
    sid = identifier(data['specimen_set_id'])
    require(report['specimen_set_id'] == sid and report['revision_sha256'] == binding['revision_sha256'] and report['source_sha256'] == binding['source_sha256'], 'quality report identity mismatch')
    specimens = {}
    def specimen(key, value):
        value = identifier(value)
        require(specimens.setdefault(key, value) == value, 'inconsistent specimen identity')
    for name in ('surface', 'hole_group', 'bore', 'functional'):
        child = data[name]
        if child is not None:
            for pid, row in child['parts'].items():
                specimen('panel/'+pid, row['specimen_id'])
    if data['functional'] is not None:
        for cid, row in data['functional']['connectors'].items():
            specimen('pin/'+cid, row['pin_specimen_id'])
    require(len(set(specimens.values())) == len(specimens), 'specimen reused across features')
    findings = {}
    def add(key, category, result):
        status(result)
        if result != 'PASS':
            findings[key] = {'category': category, 'status': result}
    parts, holes, connectors = report['parts'], report['holes'], report['connectors']
    require(4 <= len(parts) <= 55 and len(holes) <= 1024 and len(connectors) <= 512, 'quality finding inventory exceeds profile')
    required = {row['part_id'] for row in holes.values()} | {p for row in connectors.values() for p in row['part_ids']}
    for pid, row in parts.items():
        add('surface/'+pid, 'SURFACE', row['surface_status'])
        datum = status(row['datum_registration_status'], True)
        if pid in required or datum != 'NOT_RUN':
            add('datum/'+pid, 'DATUM', 'INCOMPLETE' if datum == 'NOT_RUN' else datum)
        add('part/'+pid, 'PART_SUMMARY', row['status'])
    for hid, row in holes.items():
        datum = parts[row['part_id']]['datum_registration_status']
        add('bore/'+hid, 'BORE_FORM', row['form_status'] if datum == 'PASS' else 'INCOMPLETE')
        # Base-limit position is diagnostic; missing observation alone is a coverage finding.
        if status(row['base_axis_status']) == 'INCOMPLETE':
            add('axis_evidence/'+hid, 'MEASUREMENT_COVERAGE', 'INCOMPLETE')
    for cid, row in connectors.items():
        add('functional/'+cid, 'FUNCTIONAL_SIZE_AND_FIT', row['status'])
    add('design_fit/product', 'NOMINAL_DESIGN_FIT', report['declared_design_fit_status'])
    add('integrated/product', 'INTEGRATED_SUMMARY', report['inspection_status'])
    return {**binding, 'specimen_set_id': sid, 'specimens': specimens, 'evidence_fingerprint': fingerprint(data),
            'inspection_status': report['inspection_status'], 'design_fit_status': report['declared_design_fit_status'], 'findings': findings}


def validate_action(action, findings):
    exact(action, ('kind', 'finding_ids', 'cause_category', 'cause_status', 'cause_detail', 'cause_source_locator', 'containment', 'corrective_action', 'owner', 'approval'))
    require(action['kind'] in ACTIONS and action['cause_category'] in CAUSES, 'unsupported action or cause category')
    ids = action['finding_ids']
    require(isinstance(ids, list) and len(ids) == len(findings) and set(ids) == set(findings), 'review must address every current finding')
    require(action['cause_status'] in ('UNDETERMINED', 'HYPOTHESIS', 'EVIDENCE_SUPPORTED'), 'invalid cause authority')
    if action['cause_status'] == 'UNDETERMINED':
        require(action['cause_category'] == 'UNKNOWN' and action['cause_source_locator'] is None, 'unresolved cause must remain unknown')
    elif action['cause_status'] == 'EVIDENCE_SUPPORTED':
        require(action['cause_category'] != 'UNKNOWN', 'supported cause needs category')
        text(action['cause_source_locator'])
    elif action['cause_source_locator'] is not None:
        text(action['cause_source_locator'])
    for key in ('cause_detail', 'containment', 'corrective_action', 'owner'):
        text(action[key])
    exact(action['approval'], ('confirmed', 'user_answer'))
    require(action['approval']['confirmed'] is True, 'actual corrective action review required')
    text(action['approval']['user_answer'], 4000)


def validate_snapshot(s):
    exact(s, ('job_id', 'revision_sha256', 'receipt_sha256', 'report_sha256', 'source_sha256', 'reinspection', 'specimen_set_id', 'specimens', 'evidence_fingerprint', 'inspection_status', 'design_fit_status', 'findings'))
    for key in ('revision_sha256', 'receipt_sha256', 'report_sha256', 'source_sha256', 'evidence_fingerprint'):
        digest(s[key])
    identifier(s['job_id']); identifier(s['specimen_set_id'])
    require(isinstance(s['specimens'], dict) and isinstance(s['findings'], dict), 'invalid snapshot inventories')
    require(len(s['specimens']) <= 567 and len(s['findings']) <= 3000, 'snapshot inventory limit')
    for value in s['specimens'].values():
        identifier(value)
    require(len(set(s['specimens'].values())) == len(s['specimens']), 'duplicate physical specimen')
    for value in s['findings'].values():
        exact(value, ('category', 'status')); require(status(value['status']) != 'PASS', 'passing check is not a finding')
    for k in ('inspection_status', 'design_fit_status'):
        status(s[k])
    require(s['findings'] or s['inspection_status'] == s['design_fit_status'] == 'PASS', 'missing blocking findings')


def replay(case_id, events):
    """Replay immutable case events; no automatic revision, action or release."""
    identifier(case_id)
    require(isinstance(events, list) and 1 <= len(events) <= MAX_EVENTS, 'quality case event limit')
    state = None; jobs = set(); sources = set(); fingerprints = set(); acquisitions = set(); specimens = {}; redesigned = False
    for item in events:
        exact(item, ('sha256', 'event')); event = item['event']; kind = event['kind']; event_id = digest(item['sha256'])
        if kind == 'OPEN':
            exact(event, ('kind', 'snapshot')); s = event['snapshot']; validate_snapshot(s)
            require(state is None and s['job_id'] == case_id and s['reinspection'] is None and bool(s['findings']), 'open requires an unbound inspection with findings')
            state = {'phase': 'OPEN', 'latest': s, 'action': None, 'execution': None, 'execution_sha256': None, 'revision_sha256': s['revision_sha256'], 'cycle': 1}
            specimens.update(s['specimens'])
        else:
            require(state is not None, 'missing case opening')
            if kind == 'REVIEW':
                exact(event, ('kind', 'action'))
                require(state['phase'] in ('OPEN', 'ACTION_REVIEWED'), 'case is not awaiting corrective review')
                validate_action(event['action'], state['latest']['findings'])
                state.update(phase='ACTION_REVIEWED', action=event['action'], execution=None, execution_sha256=None)
            elif kind == 'EXECUTION':
                exact(event, ('kind', 'execution')); e = event['execution']
                exact(e, ('actor', 'source_locator', 'detail', 'completed', 'revision_sha256', 'transition_sha256'))
                require(state['phase'] == 'ACTION_REVIEWED' and type(e['completed']) is bool, 'reviewed corrective action required')
                for key in ('actor', 'source_locator', 'detail'): text(e[key])
                rev = digest(e['revision_sha256']); old = state['latest']['revision_sha256']
                if state['action']['kind'] == 'DESIGN_CHANGE' and e['completed']:
                    require(rev != old, 'design correction requires a new reviewed revision'); digest(e['transition_sha256'])
                else:
                    require(rev == old and e['transition_sha256'] is None, 'non-design correction must preserve reviewed revision')
                state.update(execution=e)
                if e['completed']:
                    state.update(phase='AWAITING_REINSPECTION', execution_sha256=event_id, revision_sha256=rev)
                    redesigned = redesigned or state['action']['kind'] == 'DESIGN_CHANGE'
            elif kind == 'REINSPECT':
                exact(event, ('kind', 'snapshot')); s = event['snapshot']; validate_snapshot(s)
                require(state['phase'] == 'AWAITING_REINSPECTION', 'completed action required before reinspection')
                b = s['reinspection']; exact(b, ('case_id', 'execution_sha256', 'acquisition_id', 'source_locator', 'acquired_after_execution'))
                require(b['case_id'] == case_id and b['execution_sha256'] == state['execution_sha256'] and b['acquired_after_execution'] is True, 'reinspection is not bound to this completed action')
                acquisition = identifier(b['acquisition_id']); text(b['source_locator'])
                require(acquisition not in acquisitions and s['job_id'] not in jobs and s['source_sha256'] not in sources and s['evidence_fingerprint'] not in fingerprints, 'reinspection evidence replay')
                require(s['revision_sha256'] == state['revision_sha256'] and s['specimen_set_id'] == state['latest']['specimen_set_id'], 'reinspection revision or specimen set mismatch')
                require(all(s['specimens'].get(k) == v for k, v in specimens.items()), 'reinspection must retain every previously identified physical specimen')
                specimens.update(s['specimens']); acquisitions.add(acquisition)
                closed = not s['findings'] and s['inspection_status'] == s['design_fit_status'] == 'PASS' and bool(s['specimens'])
                phase = ('CLOSED_REVIEWED_DESIGN' if redesigned else 'CLOSED_CONDITIONAL') if closed else 'OPEN'
                state.update(phase=phase, latest=s, action=None, execution=None, execution_sha256=None, cycle=state['cycle']+(not closed))
            else:
                raise ValueError('unsupported quality event')
        if kind in ('OPEN', 'REINSPECT'):
            jobs.add(s['job_id']); sources.add(s['source_sha256']); fingerprints.add(s['evidence_fingerprint'])
    return {**state, 'redesign_in_history': redesigned, 'record_count': len(events), 'production_release': 'NONE', 'authority': 'ENGINEERING_DRAFT', 'execution_authority': 'HOST_REPORTED_NOT_PHYSICALLY_VERIFIED'}
