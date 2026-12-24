"""Resolve complete imported party names without changing editable Case summaries."""


def complete_names(case, key, current):
    text = str(current or '')
    if not getattr(case, 'court_imported', False):
        return [text] if text else []
    source = getattr(case, 'court_import_provenance', None)
    if not source:
        return [text] if text else []
    for record in (source.latest_court_fields, source.original_court_fields):
        names = (record or {}).get('parties', {}).get(key) or []
        names = [name for name in names if isinstance(name, str) and name.strip()]
        if not names:
            continue
        full = '; '.join(names)
        # Only replace known import abbreviations; never overwrite a different
        # manually edited party name with a source value.
        abbreviated = text.endswith('…') and full.startswith(text[:-1])
        if not text or text == full or abbreviated:
            return names
    return [text] if text else []


def case_party_details(case):
    counsel_key = 'respondent_advocates' if getattr(case, 'representing', '') == 'petitioner' else 'petitioner_advocates' if getattr(case, 'representing', '') == 'respondent' else None
    return {
        'petitioners': complete_names(case, 'petitioners', getattr(case, 'petitioner_name', None)),
        'respondents': complete_names(case, 'respondents', getattr(case, 'respondent_name', None)),
        'opposing_counsel': complete_names(case, counsel_key, getattr(case, 'opposing_counsel', None)) if counsel_key else ([case.opposing_counsel] if getattr(case, 'opposing_counsel', None) else []),
    }
