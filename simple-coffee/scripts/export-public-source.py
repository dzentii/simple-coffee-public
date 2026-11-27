#!/usr/bin/env python3
"""Export current tracked and non-ignored source files without Git history."""
import argparse
import subprocess
import tarfile
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('output', type=Path, help='New .tar.gz archive outside this repository')
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
output = args.output.resolve()
if output.is_relative_to(root):
    parser.error('Choose an output path outside the repository')
paths = subprocess.check_output(
    ['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], cwd=root
).decode().split('\0')
count = 0
with output.open('xb') as stream, tarfile.open(fileobj=stream, mode='w:gz') as archive:
    for name in sorted(set(filter(None, paths))):
        relative = Path(name)
        if relative.is_absolute() or '..' in relative.parts or '.git' in relative.parts:
            raise ValueError('Unsafe source path')
        source = root / relative
        if source.is_symlink():
            raise ValueError(f'Symlink requires manual review: {name}')
        if not source.is_file():
            continue
        # Also exclude ignored files that were previously tracked.
        if subprocess.run(['git', 'check-ignore', '--no-index', '-q', name], cwd=root).returncode == 0:
            continue
        info = archive.gettarinfo(str(source), arcname=f'simple-coffee/{name}')
        info.uid = info.gid = 0
        info.uname = info.gname = ''
        with source.open('rb') as contents:
            archive.addfile(info, contents)
        count += 1
print(f'Exported {count} files to {output} (without Git metadata or history)')
