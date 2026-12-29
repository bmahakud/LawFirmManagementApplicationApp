import importlib.util
from pathlib import Path
import subprocess
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('update_code', Path(__file__).with_name('update_code.py'))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class UpdateCodeTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.repo = Path(self.temp.name) / 'repo'
        self.repo.mkdir()
        self.run_git('init', '-q')
        self.run_git('config', 'user.email', 'synthetic@example.invalid')
        self.run_git('config', 'user.name', 'Synthetic Test')
        (self.repo / 'README').write_text('Synthetic repository')
        self.run_git('add', '.')
        self.run_git('commit', '-qm', 'base')
        self.base = self.run_git('rev-parse', 'HEAD').strip()
        self.migration = Path('backend/documents/migrations/0030_merge.py')
        target_file = self.repo / self.migration
        target_file.parent.mkdir(parents=True)
        target_file.write_text('from django.db import migrations\nclass Migration(migrations.Migration):\n    dependencies = []\n    operations = []\n')
        self.run_git('add', '.')
        self.run_git('commit', '-qm', 'tracked migration')
        self.target = self.run_git('rev-parse', 'HEAD').strip()
        self.run_git('checkout', '-q', self.base)
        self.backups = Path(self.temp.name) / 'backups'

    def run_git(self, *args):
        return subprocess.check_output(['git', '-C', str(self.repo), *args], text=True)

    def write_server_migration(self, changes=False):
        path = self.repo / self.migration
        path.parent.mkdir(parents=True, exist_ok=True)
        source = self.run_git('show', f'{self.target}:{self.migration.as_posix()}')
        path.write_text('# server timestamp differs\n' + source.replace('operations = []', 'operations = [1]' if changes else 'operations = []'))
        return path

    def test_equivalent_files_are_backed_up_and_become_tracked(self):
        path = self.write_server_migration()
        original = path.read_text()
        module.update(self.repo, self.target, self.backups)
        self.assertEqual(self.run_git('rev-parse', 'HEAD').strip(), self.target)
        saved = list(self.backups.glob('migration-reconciliation-*/backend/documents/migrations/*.py'))
        self.assertEqual(len(saved), 1)
        self.assertEqual(saved[0].read_text(), original)
        self.assertEqual(self.run_git('status', '--porcelain'), '')

    def test_different_migration_is_not_moved_or_overwritten(self):
        path = self.write_server_migration(changes=True)
        original = path.read_text()
        with self.assertRaisesRegex(RuntimeError, 'differs'):
            module.update(self.repo, self.target, self.backups)
        self.assertEqual(path.read_text(), original)
        self.assertEqual(self.run_git('rev-parse', 'HEAD').strip(), self.base)
        self.assertFalse(self.backups.exists())

    def test_tracked_changes_stop_update_before_moving_files(self):
        path = self.write_server_migration()
        (self.repo / 'README').write_text('Keep my work')
        with self.assertRaisesRegex(RuntimeError, 'Tracked files'):
            module.update(self.repo, self.target, self.backups)
        self.assertTrue(path.exists())
        self.assertFalse(self.backups.exists())

    def test_normal_subsequent_update_needs_no_reconciliation(self):
        module.update(self.repo, self.target, self.backups)
        module.update(self.repo, self.target, self.backups)
        self.assertFalse(self.backups.exists())

    def test_failed_merge_restores_server_migration(self):
        from unittest.mock import patch
        path = self.write_server_migration()
        original = path.read_text()
        real_run = subprocess.run
        def fail_merge(command, **kwargs):
            if 'merge' in command:
                raise subprocess.CalledProcessError(1, command)
            return real_run(command, **kwargs)
        with patch.object(module.subprocess, 'run', side_effect=fail_merge):
            with self.assertRaises(subprocess.CalledProcessError):
                module.update(self.repo, self.target, self.backups)
        self.assertEqual(path.read_text(), original)
