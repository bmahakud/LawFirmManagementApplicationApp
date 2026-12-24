"""Read-only eCourtsIndia CNR adapter. No automatic retries or PDF requests."""
from copy import deepcopy
from datetime import date
import json
import re
from urllib.parse import urlsplit

import requests
from django.conf import settings

from .parser import normalize_cnr, preview_case_text, _case_type
from .providers import ProviderUnavailable


class ECourtsIndiaError(ProviderUnavailable):
    def __init__(self, code, detail, status=503):
        self.code, self.detail, self.status = code, detail, status
        super().__init__(detail)


def _date(value, warnings, field):
    if not value:
        return None
    if isinstance(value, str) and re.fullmatch(r'\d{4}-\d{2}-\d{2}', value):
        try:
            return date.fromisoformat(value).isoformat()
        except ValueError:
            pass
    warnings.append(f'{field} has an unsupported date and remains empty.')
    return None


def _names(value):
    if value is None:
        return None
    if not isinstance(value, list) or any(not isinstance(item, str) for item in value):
        raise ECourtsIndiaError('provider_invalid_record', 'The provider returned an unsupported party or judge format.')
    return [item.strip() for item in value if item.strip()] or None


def _metadata(rows):
    if not isinstance(rows, list):
        return None
    return [' · '.join(f'{key}: {value}' for key, value in row.items() if value is not None and value != '')
            for row in rows if isinstance(row, dict)] or None


def preview_response(payload, expected_cnr):
    """Map the documented JSON record while retaining complete source metadata."""
    try:
        record = payload['data']['courtCaseData']
        if not isinstance(record, dict) or normalize_cnr(record.get('cnr')) != normalize_cnr(expected_cnr):
            raise ValueError()
    except (TypeError, KeyError, ValueError):
        raise ECourtsIndiaError('provider_invalid_record', 'The provider record is missing or does not match the requested CNR.') from None

    for field in ('caseTypeRaw', 'caseType', 'registrationNumber', 'filingNumber', 'courtName', 'benchName', 'caseStatus', 'purpose', 'actsAndSections'):
        if record.get(field) is not None and not isinstance(record[field], str):
            raise ECourtsIndiaError('provider_invalid_record', 'The provider returned an unsupported court field format.')
    for field in ('historyOfCaseHearings', 'judgmentOrders', 'interimOrders', 'filedDocuments', 'interlocutoryApplications', 'provisions'):
        if record.get(field) is not None and (not isinstance(record[field], list) or
                any(not isinstance(item, dict) for item in record[field])):
            raise ECourtsIndiaError('provider_invalid_record', 'The provider returned unsupported court metadata.')

    # Reuse the conservative preview envelope and CNR validation.
    result = preview_case_text('CNR: ' + normalize_cnr(record['cnr']), expected_cnr=expected_cnr)
    warnings = []
    ids = result['identifiers']
    raw_type = record.get('caseTypeRaw') or record.get('caseType')
    kind = raw_type.strip() if isinstance(raw_type, str) else None
    registration = record.get('registrationNumber')
    registration = registration.strip() if isinstance(registration, str) and registration.strip() else None
    ids.update(case_type=kind, registration_number=registration,
               filing_number=record.get('filingNumber') or None,
               filing_date=_date(record.get('filingDate'), warnings, 'Filing date'),
               registration_date=_date(record.get('registrationDate'), warnings, 'Registration date'))
    # Upstream caseNumber is an internal identifier. Never use it as a court number.
    match = re.fullmatch(r'(?:(.+?)/)?([0-9]+)/([0-9]{4})', registration or '')
    if match:
        ids['case_number'], ids['case_year'] = match.group(2), match.group(3)
        if not kind and match.group(1):
            ids['case_type'] = match.group(1)
    elif registration:
        warnings.append('Registration number is preserved, but its case number and year could not be separated.')
    if ids['case_type']:
        try:
            _case_type(ids['case_type'])
        except ValueError:
            # Keep the raw display value in source metadata, not a fabricated code.
            ids['case_type'] = None
            warnings.append('The display case type is retained in source metadata; its format needs manual review.')
    result['parties'] = {
        'petitioners': _names(record.get('petitioners')),
        'respondents': _names(record.get('respondents')),
        'petitioner_advocates': _names(record.get('petitionerAdvocates')),
        'respondent_advocates': _names(record.get('respondentAdvocates')),
    }
    result['court'] = {'court_name': record.get('courtName') or None,
                       'bench': record.get('benchName') or None, 'judges': _names(record.get('judges'))}
    result['status'] = {'case_status': record.get('caseStatus') or None,
                        'stage': record.get('purpose') or None,
                        'decision_date': _date(record.get('decisionDate'), warnings, 'Decision date')}
    result['hearing_dates'] = {
        'previous_hearing_date': _date(record.get('lastHearingDate'), warnings, 'Previous hearing date'),
        'next_hearing_date': _date(record.get('nextHearingDate'), warnings, 'Next hearing date'),
        'listing_date': None,
    }
    provisions = record.get('provisions') if isinstance(record.get('provisions'), list) else []
    result['provisions'] = {
        'acts': record.get('actsAndSections') or '; '.join(dict.fromkeys(
            item['act'] for item in provisions if isinstance(item, dict) and isinstance(item.get('act'), str))) or None,
        'sections': '; '.join(str(item['number']) for item in provisions
                              if isinstance(item, dict) and item.get('number') is not None) or None,
    }
    result['hearing_history'] = _metadata(record.get('historyOfCaseHearings'))
    result['orders'] = _metadata((record.get('judgmentOrders') or []) + (record.get('interimOrders') or []))
    result['filed_documents'] = _metadata(record.get('filedDocuments'))
    result['interlocutory_applications'] = _metadata(record.get('interlocutoryApplications'))
    # Only the court record is retained, never the response envelope, headers or token.
    result['provider_data'] = {'provider': 'ecourtsindia', 'court_record': deepcopy(record)}
    result['source_mode'] = 'configured_provider'
    result['warnings'] = warnings + ['Provider data requires review against the official court record.']
    if str(record.get('caseStatus', '')).upper() in {'DISPOSED', 'CLOSED', 'DECIDED'}:
        result['warnings'].append('This case is disposed or closed. Its source hearing dates do not imply an upcoming hearing.')
    result['missing_fields'] = [
        section + '.' + key for section in ('identifiers', 'parties', 'court', 'status', 'hearing_dates', 'provisions')
        for key, value in result[section].items() if value is None
    ]
    return result


class ECourtsIndiaProvider:
    requires_live_access = True

    def search(self, criteria):
        if criteria.get('method') != 'cnr':
            return {'mode': 'manual_capture_required', 'candidates': []}
        self.prepared_capture = self._lookup(criteria['cnr_number'])
        ids = self.prepared_capture['identifiers']
        return {'mode': 'candidates', 'candidates': [{
            'id': ids['cnr_number'], 'cnr_number': ids['cnr_number'],
            'label': '/'.join(str(ids.get(k) or '') for k in ('case_type', 'case_number', 'case_year'))[:500],
        }]}

    def capture(self, criteria, candidate_id):
        cnr = normalize_cnr(criteria.get('cnr_number'))
        preview = criteria.get('_provider_capture')
        if normalize_cnr(candidate_id) != cnr or not isinstance(preview, dict):
            raise ECourtsIndiaError('provider_invalid_record', 'Start a new CNR search before capturing this record.')
        if preview.get('identifiers', {}).get('cnr_number') != cnr:
            raise ECourtsIndiaError('provider_invalid_record', 'The captured record does not match this search.')
        return {'preview': deepcopy(preview)}

    def _lookup(self, cnr):
        key = getattr(settings, 'ECOURTSINDIA_API_KEY', '')
        base = getattr(settings, 'ECOURTSINDIA_BASE_URL', '').rstrip('/')
        parsed = urlsplit(base)
        if not getattr(settings, 'ECOURTSINDIA_ENABLED', False) or not key or key == 'your_private_api_token':
            raise ECourtsIndiaError('provider_not_configured', 'The court provider is not configured. Pasted records remain available.')
        if parsed.scheme != 'https' or not parsed.netloc or parsed.username or parsed.password or parsed.query or parsed.fragment:
            raise ECourtsIndiaError('provider_not_configured', 'The court provider URL is not configured correctly.')
        status_errors = {
            401: ('provider_authentication_failed', 'The court provider rejected its API credentials.'),
            403: ('provider_access_denied', 'The court provider denied access. Check the account permissions or credit balance.'),
            402: ('provider_insufficient_credits', 'The court provider has insufficient credits.'),
            400: ('provider_invalid_record', 'The court provider rejected the CNR.'),
            404: ('provider_case_not_found', 'No court case was found for this CNR.'),
            429: ('provider_rate_limited', 'The court provider rate limit was reached. Try again later.'),
        }
        try:
            # No redirects: a redirect must never forward the Bearer credential.
            with requests.get(base + '/case/' + normalize_cnr(cnr),
                              headers={'Authorization': 'Bearer ' + key, 'Accept': 'application/json'},
                              timeout=(5, 25), allow_redirects=False, stream=True) as response:
                if response.status_code in status_errors:
                    code, detail = status_errors[response.status_code]
                    raise ECourtsIndiaError(code, detail)
                if response.status_code != 200:
                    raise ECourtsIndiaError('provider_unavailable', 'The court provider could not complete the lookup.')
                chunks, size = [], 0
                for chunk in response.iter_content(chunk_size=65536):
                    size += len(chunk)
                    if size > 2_000_000:
                        raise ECourtsIndiaError('provider_invalid_record', 'The court provider response is too large.')
                    chunks.append(chunk)
                payload = json.loads(b''.join(chunks))
        except requests.Timeout:
            raise ECourtsIndiaError('provider_timeout', 'The court lookup timed out. Try again or paste the record.') from None
        except (requests.RequestException, ValueError, TypeError):
            raise ECourtsIndiaError('provider_invalid_record', 'The court provider returned an unavailable or invalid record.') from None
        return preview_response(payload, cnr)
