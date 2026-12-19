"""Check or update LaptopPiano release versions with Python 3.11+."""

import argparse
import json
import re
import shutil
import tempfile
import tomllib
from pathlib import Path


NUMBER = r'(?:0|[1-9][0-9]*)'
VERSION = rf'{NUMBER}\.{NUMBER}\.{NUMBER}'
SHARED = {'laptoppiano-mapper', 'laptoppiano-transcribe'}
PACKAGES = {
    'Cargo.lock': SHARED | {'laptoppiano'},
    'src-tauri/Cargo.lock': SHARED | {'laptoppiano-tauri'},
}
FILES = (
    'Cargo.toml', 'src-tauri/Cargo.toml', 'src-tauri/tauri.conf.json', 'ui/package.json',
    *PACKAGES, 'README.md', 'README.zh-CN.md', '.github/ISSUE_TEMPLATE/bug_report.yml',
)


def parse_version(value):
    if not isinstance(value, str) or not re.fullmatch(VERSION, value):
        raise ValueError(f'expected X.Y.Z, got {value!r}')
    return tuple(map(int, value.split('.')))


def fields(name, text):
    if name in PACKAGES:
        packages = tomllib.loads(text)['package']
        local = [package['name'] for package in packages if 'source' not in package]
        if sorted(local) != sorted(PACKAGES[name]):
            raise ValueError(f'unexpected local packages {local}')
        for package in local:
            yield rf'^\[\[package\]\]\s+name\s*=\s*"{re.escape(package)}"\s+version\s*=\s*"([^"]+)"'
    elif name.endswith('.toml'):
        manifest = tomllib.loads(text)
        if name == 'Cargo.toml':
            section = 'workspace.package'
            package = manifest['workspace']['package']
        else:
            section = 'package'
            package = manifest['package']
        value = re.escape(package['version'])
        yield rf'^\[{re.escape(section)}\][^\n]*\n(?:[^\[\n][^\n]*\n|\n)*?version\s*=\s*"({value})"'
    elif name.endswith('.json'):
        parse_version(json.loads(text)['version'])
        yield r'"version"\s*:\s*"([^"]+)"'
    elif name.endswith('.md'):
        for suffix in ('x64-setup.exe', 'universal.dmg'):
            yield rf'`LaptopPiano_([^`\s]+)_{re.escape(suffix)}`'
    else:
        yield r'^ +id: version\s+attributes:\s+label: LaptopPiano Version\s+placeholder: "v([^"]+)"'


def prepare(root, target=None):
    current = None
    changes = {}
    for name in FILES:
        path = root / name
        original = path.read_bytes()
        text = original.decode('utf-8')
        try:
            for pattern in fields(name, text):
                matches = list(re.finditer(pattern, text, re.MULTILINE))
                if len(matches) != 1:
                    raise ValueError(f'expected one version field, found {len(matches)}')
                match = matches[0]
                value = match.group(1)
                parse_version(value)
                if current is None:
                    current = value
                if value != current:
                    raise ValueError(f'expected {current}, found {value}')
                if target is not None:
                    text = text[:match.start(1)] + target + text[match.end(1):]
        except (KeyError, TypeError, ValueError) as error:
            raise ValueError(f'{name} has an invalid version field ({error})') from error
        changes[path] = (original, text.encode('utf-8'))
    return current, changes


def set_version(root, target):
    requested = parse_version(target)
    current, changes = prepare(root, target)
    if requested <= parse_version(current):
        raise ValueError(f'{target} must be greater than {current}')

    with tempfile.TemporaryDirectory(dir=root / 'tools') as directory:
        staged = {}
        for index, (path, (original, updated)) in enumerate(changes.items()):
            backup = Path(directory) / f'{index}.old'
            pending = Path(directory) / f'{index}.new'
            shutil.copy2(path, backup)
            if backup.read_bytes() != original:
                raise ValueError(f'{path.name} changed during the update')
            pending.write_bytes(updated)
            shutil.copymode(path, pending)
            staged[path] = (backup, pending)

        replaced = []
        try:
            for path, (backup, pending) in staged.items():
                pending.replace(path)
                replaced.append((backup, path))
        except OSError:
            for backup, path in reversed(replaced):
                backup.replace(path)
            raise


def check(root, tag):
    current, _ = prepare(root)
    if tag is not None and tag != f'v{current}':
        raise ValueError(f'expected tag v{current}, got {tag!r}')
    changelog = (root / 'CHANGELOG.md').read_text(encoding='utf-8')
    heading = rf'^## \[{re.escape(current)}\](?: - [0-9]{{4}}-[0-9]{{2}}-[0-9]{{2}})?[ \t]*$'
    if not re.search(heading, changelog, re.MULTILINE):
        raise ValueError(f'CHANGELOG.md needs a section for [{current}]')
    return current


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    commands.add_parser('set').add_argument('version', metavar='X.Y.Z')
    commands.add_parser('check').add_argument('--tag', metavar='vX.Y.Z')
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    try:
        if args.command == 'set':
            set_version(root, args.version)
            print(args.version)
        else:
            print(check(root, args.tag))
    except (OSError, ValueError) as error:
        parser.error(str(error))


if __name__ == '__main__':
    main()
