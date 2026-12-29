#!/usr/bin/env python3
"""Fast-forward code, preserving equivalent server-only migration files in a backup.

No database operations, migrations, environment reads or service restarts.
Fetch the intended remote revision before running this script.
"""
import argparse
import ast
from pathlib import Path
import shutil
import subprocess
import tempfile


def git(repo, *args):
    return subprocess.run(['git', '-C', str(repo), *args], check=True, capture_output=True).stdout


def migration_signature(source):
    return ast.dump(ast.parse(source), include_attributes=False)


def update(repo, target, backup_root):
    repo = Path(repo).resolve()
    # Require a fast-forward before moving any local file.
    git(repo, 'merge-base', '--is-ancestor', 'HEAD', target)
    dirty = git(repo, 'diff', '--name-only', 'HEAD').decode().strip()
    if dirty:
        raise RuntimeError('Tracked files have local changes. Review/stash those changes before updating; nothing was moved.')
    incoming = set(git(repo, 'ls-tree', '-r', '--name-only', target).decode().splitlines())
    untracked = git(repo, 'ls-files', '--others', '--exclude-standard', '-z').decode().split('\0')
    matches = []
    # Check every conflict before moving anything. Unknown/different files stop the update.
    for filename in filter(None, untracked):
        if filename not in incoming:
            continue
        path = Path(filename)
        if len(path.parts) != 4 or path.parts[0] != 'backend' or path.parts[2] != 'migrations' or path.suffix != '.py':
            raise RuntimeError('An untracked file conflicts with incoming code. Nothing was moved; reconcile it manually.')
        local = repo / path
        if local.is_symlink():
            raise RuntimeError('Migration symlinks require manual review. Nothing was moved.')
        remote = git(repo, 'show', f'{target}:{filename}').decode()
        if migration_signature(local.read_text()) != migration_signature(remote):
            raise RuntimeError(f'Migration differs from incoming Git version: {filename}. Nothing was moved; retain both for review.')
        matches.append(path)
    backup = None
    moved = []
    try:
        if matches:
            backup_root = Path(backup_root).expanduser()
            backup_root.mkdir(parents=True, exist_ok=True, mode=0o700)
            backup = Path(tempfile.mkdtemp(prefix='migration-reconciliation-', dir=backup_root))
            for relative in matches:
                destination = backup / relative
                destination.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(repo / relative, destination)
                (repo / relative).unlink()
                moved.append(relative)
            print(f'Preserved {len(moved)} equivalent migration files in {backup}', flush=True)
        subprocess.run(['git', '-C', str(repo), 'merge', '--ff-only', target], check=True)
    except Exception:
        # If the update failed, return backed-up files to their original locations.
        for relative in moved:
            if not (repo / relative).exists():
                shutil.copy2(backup / relative, repo / relative)
        raise
    print('Code updated. Migration history preserved; no database changes were made.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--repo', default='.')
    parser.add_argument('--target', default='origin/main')
    parser.add_argument('--backup-root', default='~/deploy-backups')
    args = parser.parse_args()
    try:
        update(args.repo, args.target, args.backup_root)
    except (RuntimeError, subprocess.CalledProcessError, SyntaxError) as error:
        raise SystemExit(str(error))
