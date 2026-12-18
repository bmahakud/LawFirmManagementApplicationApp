"""Conservative parser for one labelled plain-text record, not a portal scraper.

Expected identifiers verify the pasted record; they never fill missing source data.
Rejected previews are diagnostic only and must not be treated as importable data.
"""

import re
from datetime import date


def normalize_cnr(value):
    """Normalize ASCII formatting separators, rejecting Unicode lookalikes."""
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9 \t\r\n\f\v-]+", value):
        raise ValueError("CNR must contain ASCII letters/digits and optional spaces/hyphens")
    result = re.sub(r"[\s-]", "", value, flags=re.ASCII).upper()
    if not re.fullmatch(r"[A-Z0-9]{16}", result, flags=re.ASCII):
        raise ValueError("CNR must normalize to 16 ASCII alphanumeric characters")
    return result


def _spaces(value):
    return " ".join(value.split())


def _case_type(value):
    if not isinstance(value, str) or not value.isascii():
        raise ValueError("Case type must be ASCII text")
    result = re.sub(r"\s+", "", value).upper()
    if not re.fullmatch(r"[A-Z][A-Z0-9().-]*", result):
        raise ValueError("Unsupported case type format")
    return result


def _serial(value):
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]+", value.strip()):
        raise ValueError("Case number must be a digit string; leading zeros are significant")
    return value.strip()


def _year(value):
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}", value.strip()) or int(value) == 0:
        raise ValueError("Case year must be a four-digit string")
    return value.strip()


def _date(value):
    """ISO, English month-name, or unambiguous day-first numeric dates only."""
    value = _spaces(value)
    if re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        return date.fromisoformat(value).isoformat()
    match = re.fullmatch(r"([0-9]{1,2})([/-])([0-9]{1,2})\2([0-9]{4})", value)
    if match:
        day, _, month, year = match.groups()
        if int(day) <= 12 and int(month) <= 12:
            raise ValueError("ambiguous numeric date; use ISO YYYY-MM-DD or an English month name")
        return date(int(year), int(month), int(day)).isoformat()
    match = re.fullmatch(r"([0-9]{1,2}) ([A-Za-z]+) ([0-9]{4})", value)
    if match:
        day, month, year = match.groups()
        months = ("january", "february", "march", "april", "may", "june", "july",
                  "august", "september", "october", "november", "december")
        lookup = {name: i + 1 for i, name in enumerate(months)}
        lookup.update({name[:3]: i + 1 for i, name in enumerate(months)})
        return date(int(year), lookup[month.lower()], int(day)).isoformat()
    raise ValueError("unsupported date format")


# Explicit labels only. No inference from court codes, titles, counsel or prose.
LABELS = {
    "cnr": "cnr_number", "cnr number": "cnr_number",
    "case number": "case_display", "case no": "case_display", "case no.": "case_display",
    "case type": "case_type", "case year": "case_year", "year": "case_year",
    "filing number": "filing_number", "filing date": "filing_date",
    "registration number": "registration_number", "registration date": "registration_date",
    "diary number": "diary_number", "court": "court_name", "court name": "court_name",
    "high court": "court_name", "bench": "bench", "judge": "judges", "judges": "judges",
    "petitioner": "petitioners", "petitioners": "petitioners",
    "respondent": "respondents", "respondents": "respondents",
    "petitioner advocate": "petitioner_advocates", "petitioner advocates": "petitioner_advocates",
    "respondent advocate": "respondent_advocates", "respondent advocates": "respondent_advocates",
    "status": "case_status", "case status": "case_status", "stage": "stage", "case stage": "stage",
    "previous hearing date": "previous_hearing_date", "last hearing date": "previous_hearing_date",
    "next hearing date": "next_hearing_date", "listing date": "listing_date",
    "acts": "acts", "sections": "sections",
    "hearing history": "hearing_history", "order metadata": "orders", "orders": "orders",
}
LIST_FIELDS = {"petitioners", "respondents", "petitioner_advocates", "respondent_advocates", "judges", "hearing_history", "orders"}
DATE_FIELDS = {"filing_date", "registration_date", "previous_hearing_date", "next_hearing_date", "listing_date"}
EMPTY_VALUES = {"", "-", "--", "n/a", "not available", "not provided", "unknown", "null"}


def preview_case_text(text, *, expected_cnr=None, expected_case_type=None,
                      expected_case_number=None, expected_year=None):
    """Return a JSON-serializable preview; never access network, files or database.

    Invalid caller arguments raise ValueError. Invalid/ambiguous pasted records
    return accepted=False with conflict codes (without echoing the source text).
    Parties may be repeated labelled lines, semicolon-separated names, or numbered
    / bulleted lines immediately following a party label. Commas and 'and' are
    not name separators. Unknown fields are None; dates are date-only ISO strings.
    """
    if not isinstance(text, str) or len(text) > 100000:
        raise ValueError("Paste must be plain text of at most 100000 characters")
    expected = {}
    if expected_cnr is not None:
        expected["cnr_number"] = normalize_cnr(expected_cnr)
    composite = (expected_case_type, expected_case_number, expected_year)
    if any(v is not None for v in composite):
        if not all(v is not None for v in composite):
            raise ValueError("Provide case type, number and year together")
        expected.update(case_type=_case_type(expected_case_type),
                        case_number=_serial(expected_case_number), case_year=_year(expected_year))
    if not expected:
        raise ValueError("Expected CNR or complete case type/number/year is required")

    values, counts, conflicts, warnings = {}, {}, [], []

    def conflict(code, field=None):
        item = {"code": code, "field": field}
        if item not in conflicts:
            conflicts.append(item)

    def store(field, value):
        if field in values and values[field] != value:
            values[field] = None
            conflict("conflicting_values", field)
        elif not any(c["field"] == field for c in conflicts):
            values[field] = value

    def names(field, value):
        for part in value.split(";"):
            part = re.sub(r"^(?:[0-9]+[.)]\s*|[-*•]\s+)", "", part.strip())
            if part and part.lower() not in EMPTY_VALUES:
                values.setdefault(field, []).append(part)

    if re.search(r"<\s*/?\s*[A-Za-z][^>]*>", text):
        conflict("plain_text_required")
    active_list = None
    ignored = False
    for raw_line in text.splitlines():
        line = _spaces(raw_line)
        if not line:
            active_list = None
            continue
        match = re.fullmatch(r"([^:]+):\s*(.*)", line)
        field = LABELS.get(_spaces(match[1]).lower()) if match else None
        if field:
            counts[field] = counts.get(field, 0) + 1
            if field in {"cnr_number", "case_display"} and counts[field] > 1:
                conflict("multiple_records_or_repeated_identity", field)
            value = match[2].strip()
            active_list = field if field in LIST_FIELDS else None
            if value.lower() in EMPTY_VALUES:
                continue
            try:
                if field in LIST_FIELDS:
                    names(field, value)
                elif field == "cnr_number":
                    store(field, normalize_cnr(value))
                elif field == "case_display":
                    if "/" in value:
                        parts = value.rsplit("/", 2)
                        if len(parts) != 3:
                            raise ValueError("Unsupported case number")
                        kind, number, year = parts
                        store("case_type", _case_type(kind))
                        store("case_number", _serial(number))
                        store("case_year", _year(year))
                    else:
                        store("case_number", _serial(value))
                elif field == "case_type":
                    store(field, _case_type(value))
                elif field == "case_year":
                    store(field, _year(value))
                elif field in DATE_FIELDS:
                    store(field, _date(value))
                else:
                    store(field, value)
            except (ValueError, KeyError):
                values[field] = None
                conflict("invalid_or_ambiguous_date" if field in DATE_FIELDS else "invalid_identifier", field)
        elif active_list and re.match(r"^(?:[0-9]+[.)]\s+|[-*•]\s+)", line):
            names(active_list, line)
        else:
            active_list = None
            ignored = True

    for field, wanted in expected.items():
        actual = values.get(field)
        if actual is None:
            conflict("expected_identifier_missing", field)
        elif actual != wanted:
            conflict("identifier_mismatch", field)
    previous = values.get("previous_hearing_date")
    upcoming = values.get("next_hearing_date")
    if previous and upcoming and previous > upcoming:
        conflict("hearing_dates_out_of_order", "next_hearing_date")
    if ignored:
        warnings.append("Unlabelled or unsupported content was ignored; this is not a complete case history parser.")
    if values.get("listing_date"):
        warnings.append("Listing date is retained separately and never used as the next hearing date.")
    warnings.append("User-pasted text is unverified; no court lookup or database write was performed.")
    result = {
        "accepted": not conflicts,
        "source_mode": "pasted_plain_text",
        "identifiers": {k: values.get(k) for k in (
            "cnr_number", "case_type", "case_number", "case_year", "filing_number",
            "filing_date", "registration_number", "registration_date", "diary_number")},
        "parties": {k: values.get(k) for k in (
            "petitioners", "respondents", "petitioner_advocates", "respondent_advocates")},
        "court": {k: values.get(k) for k in ("court_name", "bench", "judges")},
        "status": {k: values.get(k) for k in ("case_status", "stage")},
        "hearing_dates": {k: values.get(k) for k in (
            "previous_hearing_date", "next_hearing_date", "listing_date")},
        "provisions": {k: values.get(k) for k in ("acts", "sections")},
        "hearing_history": values.get("hearing_history"), "orders": values.get("orders"),
        "missing_fields": [], "conflicts": conflicts, "warnings": warnings,
    }
    for section in ("identifiers", "parties", "court", "status", "hearing_dates", "provisions"):
        result["missing_fields"].extend(section + "." + key for key, value in result[section].items() if value is None)
    if any(values.get(k) is None for k in ("previous_hearing_date", "next_hearing_date")):
        warnings.append("Missing hearing dates remain null; no deadline or calendar event is inferred.")
    return result
