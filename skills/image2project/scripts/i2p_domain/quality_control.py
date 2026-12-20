"""Shared input checks for project inspections and corrective actions."""
import re
from .contracts import require, trim, length

MAX_EVENTS = 24
ACTIONS = ('REMEASURE', 'PROCESS_CORRECTION', 'REWORK', 'DESIGN_CHANGE')
CAUSES = ('UNKNOWN', 'MEASUREMENT', 'PROCESS', 'TOOLING', 'MATERIAL', 'DESIGN', 'HANDLING')


def exact(value, keys):
    require(isinstance(value, dict) and set(value) == set(keys), 'unexpected quality record fields')


def text(value, limit=1000):
    require(isinstance(value, str) and trim(value) and length(value) <= limit, 'actual quality record text required')
    require(trim(value).upper() not in ('UNKNOWN', 'TBD', 'N/A', 'NONE', 'UNSPECIFIED'), 'unresolved evidence must be explicit')
    return value


def identifier(value):
    require(isinstance(value, str) and re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_-]{0,59}', value), 'invalid quality identity')
    return value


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
