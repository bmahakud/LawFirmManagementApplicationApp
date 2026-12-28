"""Renew private excerpt links at read time; never persist temporary signatures anew."""
from copy import deepcopy
import re
from urllib.parse import unquote, urlsplit

from django.conf import settings
from django.core.files.storage import default_storage


def excerpt_name(value, case_id):
    if not isinstance(value, str) or not value or value.startswith('data:'):
        return None
    try:
        path = unquote(urlsplit(value).path)
    except ValueError:
        return None
    prefix = f'draft_versions/excerpts/{case_id}/'
    # Historical URLs include the storage location/bucket/media prefix.
    candidate = path[path.find(prefix):] if prefix in path else ''
    if re.fullmatch(re.escape(prefix) + r'[A-Za-z0-9_-]+\.(?:png|jpg|jpeg|webp)', candidate):
        return candidate
    return None


def snapshot_excerpt_names(snapshot, case_id):
    if not isinstance(snapshot, dict):
        return set()
    names = set()
    for collection in ('nodes', 'anchors', 'excerpts'):
        items = snapshot.get(collection)
        if isinstance(items, list):
            names.update(name for item in items if isinstance(item, dict)
                         for name in [excerpt_name(item.get('imageUrl'), case_id)] if name)
    return names


def excerpt_url(name, request=None):
    ttl = max(60, min(3600, int(getattr(settings, 'DRAFT_EXCERPT_URL_TTL_SECONDS', 900))))
    try:
        url = default_storage.url(name, expire=ttl)
    except TypeError:  # Local filesystem storage does not accept expire.
        url = default_storage.url(name)
    return request.build_absolute_uri(url) if request and url.startswith('/') else url


def refresh_excerpt_urls(snapshot, case_id, request=None):
    result = deepcopy(snapshot or {})
    if not isinstance(result, dict):
        return result
    urls = {}
    for collection in ('nodes', 'anchors', 'excerpts'):
        items = result.get(collection)
        if not isinstance(items, list):
            continue
        for item in items:
            if not isinstance(item, dict):
                continue
            name = excerpt_name(item.get('imageUrl'), case_id)
            if name:
                if name not in urls:
                    urls[name] = excerpt_url(name, request)
                item['imageUrl'] = urls[name]
    return result


def excerpt_transport_urls(snapshot, case_id, request=None):
    """Transport metadata stays outside editable JSON, preventing false edit conflicts."""
    if not isinstance(snapshot, dict):
        return {}
    result, signed = {}, {}
    for collection in ('nodes', 'anchors', 'excerpts'):
        items = snapshot.get(collection)
        if not isinstance(items, list):
            continue
        for item in items:
            if not isinstance(item, dict):
                continue
            original = item.get('imageUrl')
            name = excerpt_name(original, case_id)
            if name:
                if name not in signed:
                    signed[name] = excerpt_url(name, request)
                result[original] = signed[name]
    return result
