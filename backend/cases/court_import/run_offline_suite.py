"""Run project regression tests in SQLite with network connections disabled.

Run from backend: venv/bin/python -m cases.court_import.run_offline_suite
Legacy top-level live-request scripts are deliberately not imported by this runner.
Uses the project's existing pytest installation; installs nothing.
"""
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from tempfile import NamedTemporaryFile
from unittest.mock import patch


def main():
    import pytest

    root = Path(__file__).resolve().parents[2]
    if Path.cwd() != root:
        raise SystemExit('Run this command from the backend directory.')
    paths = sorted(str(path.relative_to(root)) for path in root.iterdir()
                   if path.is_dir() and (path / 'apps.py').is_file()
                   and any(p.name == 'tests.py' or p.name.startswith('test_')
                           for p in path.rglob('*.py')))
    # Inspected top-level regression modules. Other root scripts perform live
    # HTTP calls or are ad-hoc probes, not isolated test suites.
    paths += ['test_advocate_endpoints.py', 'test_document_visibility.py', 'test_login_bypass.py']
    args = ['--ds=myproject.settings_test', '--tb=short', '--disable-warnings',
            '--continue-on-collection-errors', *paths]
    with NamedTemporaryFile(mode='w', prefix='antlegal-offline-suite-', suffix='.log', delete=False) as log:
        with redirect_stdout(log), redirect_stderr(log), patch(
            'socket.create_connection', side_effect=AssertionError('Offline suite: network forbidden'),
        ), patch('socket.socket.connect', side_effect=AssertionError('Offline suite: network forbidden')), patch(
            'socket.socket.connect_ex', side_effect=AssertionError('Offline suite: network forbidden'),
        ):
            result = pytest.main(args)
    print('Test paths:', ', '.join(paths))
    print('pytest_exit_code:', int(result))
    # Keep detailed captured output in a private temporary log, rather than
    # indiscriminately echoing test/debug output into the terminal conversation.
    print('Detailed local test log:', log.name)
    for line in Path(log.name).read_text().splitlines():
        if line.startswith(('FAILED ', 'ERROR ', '=', 'collected ')):
            print(line)
    return int(result)


if __name__ == '__main__':
    raise SystemExit(main())
