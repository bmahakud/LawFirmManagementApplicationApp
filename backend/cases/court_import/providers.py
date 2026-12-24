"""Provider boundary. The default implementation never uses a network or key.

Future adapters implement search(criteria) and capture(criteria, candidate_id).
Capture returns {'text': labelled_plain_text}, normalized by the adapter from its
documented upstream schema. Only read-only court lookups belong in adapters.
"""
from django.conf import settings
from django.utils.module_loading import import_string


class ProviderUnavailable(Exception):
    pass


class ManualCourtProvider:
    requires_live_access = False

    def search(self, criteria):
        return {'mode': 'manual_capture_required', 'candidates': []}


def get_provider():
    path = getattr(settings, 'COURT_IMPORT_PROVIDER',
                   'cases.court_import.providers.ManualCourtProvider')
    try:
        if getattr(settings, 'ECOURTSINDIA_ENABLED', False) and path == 'cases.court_import.providers.ManualCourtProvider':
            from .ecourtsindia import ECourtsIndiaProvider
            return ECourtsIndiaProvider()
        provider_class = import_string(path)
        if path == 'cases.court_import.ecourtsindia.ECourtsIndiaProvider':
            if not getattr(settings, 'ECOURTSINDIA_ENABLED', False):
                raise ProviderUnavailable()
            return provider_class()
        # Unknown adapters are treated as live, never implicitly trusted as free.
        if getattr(provider_class, 'requires_live_access', True):
            if not (getattr(settings, 'COURT_IMPORT_PROVIDER_ACCESS_VERIFIED', False) is True
                    and getattr(settings, 'COURT_IMPORT_PROVIDER_NO_CHARGE_VERIFIED', False) is True):
                raise ProviderUnavailable()
        return provider_class()
    except Exception:
        # Do not echo configuration, credentials or provider exceptions to clients.
        raise ProviderUnavailable() from None
