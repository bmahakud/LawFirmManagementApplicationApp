"""Conservative mapping into existing fields, retaining unmapped values in source."""
from cases.models import Case


def compatible_fields(preview):
    raw = (preview.get('provider_data') or {}).get('court_record') or {}
    fields, issues = {}, []
    parties = preview.get('parties') or {}
    left, right = parties.get('petitioners') or [], parties.get('respondents') or []
    if left and right:
        title = left[0] + (' & others' if len(left) > 1 else '') + ' v. ' + right[0] + (' & others' if len(right) > 1 else '')
        if len(title) <= 255:
            fields['case_title'] = title
        else:
            issues.append('Party names exceed the case-title length; the official case number is used as the title.')
    for target, source in [('court_no', 'courtNo'), ('district', 'district'), ('state', 'state')]:
        value = raw.get(source)
        if value is not None:
            text = str(value).strip()
            if len(text) <= Case._meta.get_field(target).max_length:
                fields[target] = text
            else:
                issues.append(f'{target.replace("_", " ").capitalize()} exceeds the supported length; review the original court record.')
    stage = (preview.get('status', {}).get('stage') or '').strip()
    stages = {key.replace('_', ' ').casefold(): key for key, label in Case.STAGE_CHOICES}
    stages.update({label.casefold(): key for key, label in Case.STAGE_CHOICES})
    fields['stage'] = stages.get(stage.replace('_', ' ').casefold(), '')
    if stage and not fields['stage']:
        issues.append(f'Court stage “{stage}” has no exact AntLegal equivalent; it remains in court information.')
    status = (preview.get('status', {}).get('case_status') or '').strip().casefold()
    if status not in {'pending', 'open', 'disposed', 'disposed off', 'closed', 'decided', 'running'}:
        issues.append('Case status has no exact AntLegal equivalent; review the original court status.')
    for key in ('petitioners', 'respondents', 'petitioner_advocates', 'respondent_advocates'):
        if len('; '.join(preview.get('parties', {}).get(key) or [])) > 255:
            issues.append(f'Complete {key.replace("_", " ")} are preserved in court information; the Case summary is abbreviated.')
    return fields, issues
