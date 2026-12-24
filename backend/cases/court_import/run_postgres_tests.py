"""Run import/trigger/concurrency tests in a new disposable PostgreSQL database.

Never points the runner at an existing test database, never prints settings, and
never enables a provider. Run from backend with its existing development venv.
"""
from contextlib import redirect_stdout, redirect_stderr
from pathlib import Path
from tempfile import NamedTemporaryFile
import os
import sys
import uuid


def main():
    os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'myproject.settings')
    result = 1
    with NamedTemporaryFile(mode='w', prefix='antlegal-pg-import-tests-', suffix='.log', delete=False) as log:
        with redirect_stdout(log), redirect_stderr(log):
            try:
                import django
                django.setup()
                from django.conf import settings
                from django.db import connection
                from django.test.runner import DiscoverRunner
                if connection.vendor != 'postgresql':
                    raise RuntimeError('PostgreSQL is not configured')
                name = 'antlegal_import_test_' + uuid.uuid4().hex
                with connection.cursor() as cursor:
                    cursor.execute('SELECT 1 FROM pg_database WHERE datname = %s', [name])
                    if cursor.fetchone():
                        raise RuntimeError('Refusing to use an existing test database')
                settings.DATABASES['default'].setdefault('TEST', {})['NAME'] = name
                settings.OTP_TEST_MODE = True
                settings.ECOURTSINDIA_ENABLED = False
                result = DiscoverRunner(verbosity=1, interactive=False).run_tests(sys.argv[1:] or ['cases.court_import'])
            except Exception as exc:
                print('PostgreSQL test setup error type:', type(exc).__name__)
    print('Detailed private test log:', log.name)
    for line in Path(log.name).read_text().splitlines():
        if line.startswith(('Ran ', 'OK', 'FAILED', 'FAIL:', 'ERROR:', 'Found ', 'System check', 'PostgreSQL test setup error type:')):
            print(line)
    return int(bool(result))


if __name__ == '__main__':
    raise SystemExit(main())
