"""Focused document history suite, disposable PostgreSQL DB and local browser.

RUN_SHARED_HISTORY_BROWSER=1 venv/bin/python -m documents.run_shared_history_tests
Requires the existing local Next frontends at ports 3000 and 3001 for browser mode.
"""
import os
import sys
from pathlib import Path
from contextlib import redirect_stdout, redirect_stderr
from tempfile import NamedTemporaryFile, TemporaryDirectory
from uuid import uuid4


def main():
    os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'myproject.settings')
    result = 1
    with NamedTemporaryFile(mode='w', prefix='antlegal-shared-history-', suffix='.log', delete=False) as log, TemporaryDirectory() as media:
        with redirect_stdout(log), redirect_stderr(log):
            try:
                import django
                django.setup()
                from django.conf import settings
                from django.db import connection
                from django.test import override_settings
                from django.test.runner import DiscoverRunner
                if connection.vendor != 'postgresql' or connection.settings_dict.get('HOST') not in {'localhost', '127.0.0.1', '::1'}:
                    raise RuntimeError('This runner requires local development PostgreSQL')
                name = 'antlegal_history_test_' + uuid4().hex
                with connection.cursor() as cursor:
                    cursor.execute('SELECT 1 FROM pg_database WHERE datname = %s', [name])
                    if cursor.fetchone(): raise RuntimeError('Refusing an existing test database')
                settings.DATABASES['default'].setdefault('TEST', {})['NAME'] = name
                with override_settings(MEDIA_ROOT=media, OTP_TEST_MODE=True,
                    ALLOWED_HOSTS=['localhost', '127.0.0.1', 'testserver'],
                    EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend',
                    STORAGES={'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
                              'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'}}):
                    result = DiscoverRunner(verbosity=1, interactive=False).run_tests(sys.argv[1:] or [
                        'documents.test_shared_versions', 'documents.test_annotation_shares', 'documents.test_shared_history_browser'])
            except Exception as cause:
                print('History test setup error type:', type(cause).__name__)
    print('Private test log:', log.name)
    for line in Path(log.name).read_text().splitlines():
        if line.startswith(('Ran ', 'OK', 'FAILED', 'FAIL:', 'ERROR:', 'Found ', 'System check', 'History test setup error type:')):
            print(line)
    return int(bool(result))


if __name__ == '__main__':
    raise SystemExit(main())
