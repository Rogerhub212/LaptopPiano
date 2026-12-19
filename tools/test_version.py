import json
import shutil
import subprocess
import sys
import tempfile
import tomllib
import unittest
from pathlib import Path
from unittest.mock import patch

import version


TOOLS = Path(__file__).resolve().parent
FILES = (
    'Cargo.toml', 'src-tauri/Cargo.toml', 'src-tauri/tauri.conf.json', 'ui/package.json',
    'Cargo.lock', 'src-tauri/Cargo.lock', 'README.md', 'README.zh-CN.md',
    '.github/ISSUE_TEMPLATE/bug_report.yml', 'CHANGELOG.md', 'tools/version.py',
)


class VersionTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(dir=TOOLS)
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        for name in FILES:
            target = self.root / name
            target.parent.mkdir(exist_ok=True, parents=True)
            shutil.copyfile(TOOLS.parent / name, target)
        self.current = json.loads((self.root / 'ui/package.json').read_bytes())['version']
        major, minor, micro = map(int, self.current.split('.'))
        self.next = f'{major}.{minor}.{micro + 10}'

    def cli(self, *args, succeeds=True):
        result = subprocess.run(
            [sys.executable, '-B', self.root / 'tools/version.py', *args], cwd=self.root,
            capture_output=True, text=True,
        )
        self.assertEqual(result.returncode == 0, succeeds, result.stderr or result.stdout)
        if not succeeds:
            self.assertTrue(result.stderr)
            self.assertNotIn('Traceback', result.stderr)
        return result.stdout.strip()

    def snapshot(self):
        return {name: (self.root / name).read_bytes() for name in FILES}

    def test_set_preserves_bytes_and_only_updates_project_versions(self):
        for index, name in enumerate(FILES[:-1]):
            path = self.root / name
            data = path.read_bytes().replace(b'\r\n', b'\n')
            path.write_bytes(data if index % 2 else data.replace(b'\n', b'\r\n'))
        before = self.snapshot()
        self.cli('set', self.next)
        after = self.snapshot()
        for name, data in after.items():
            with self.subTest(name=name):
                if name in ('CHANGELOG.md', 'tools/version.py'):
                    self.assertEqual(data, before[name])
                elif name.endswith('.lock'):
                    expected = before[name]
                    for package in tomllib.loads(expected.decode())['package']:
                        if 'source' not in package:
                            prefix = f'name = "{package["name"]}"\nversion = "'.encode()
                            if b'\r\n' in expected:
                                prefix = prefix.replace(b'\n', b'\r\n')
                            expected = expected.replace(prefix + self.current.encode(), prefix + self.next.encode())
                    self.assertEqual(data, expected)
                else:
                    self.assertEqual(data, before[name].replace(self.current.encode(), self.next.encode()))
        self.cli('check', succeeds=False)
        changelog = self.root / 'CHANGELOG.md'
        changelog.write_bytes(f'## [{self.next}] - 2026-12-19\n'.encode() + before['CHANGELOG.md'])
        self.assertEqual(self.cli('check', '--tag', f'v{self.next}'), self.next)

    def test_check_requires_matching_tag_and_section(self):
        self.assertEqual(self.cli('check'), self.current)
        for tag in (self.current, f'v{self.next}', f'v{self.current}-rc.1', ''):
            self.cli('check', '--tag', tag, succeeds=False)
        (self.root / 'CHANGELOG.md').write_text(f'See [{self.current}]\n## [{self.current}0]\n')
        self.cli('check', succeeds=False)

    def test_set_rejects_invalid_or_non_increasing_versions(self):
        before = self.snapshot()
        for target in ('0.0.0', self.current, 'v1.0.0', '1.0', '1.0.0-rc.1', '01.0.0'):
            with self.subTest(target=target):
                self.cli('set', target, succeeds=False)
                self.assertEqual(before, self.snapshot())

    def test_inconsistent_or_missing_fields_prevent_all_edits(self):
        for name, marker in (
            ('Cargo.toml', '[workspace.package]'), ('src-tauri/Cargo.toml', self.current),
            ('src-tauri/tauri.conf.json', '"version"'), ('ui/package.json', self.current),
            ('Cargo.lock', '"laptoppiano"'), ('src-tauri/Cargo.lock', '"laptoppiano-mapper"'),
            ('README.md', '_x64-setup.exe'), ('README.zh-CN.md', '_universal.dmg'),
            ('.github/ISSUE_TEMPLATE/bug_report.yml', f'v{self.current}'),
        ):
            with self.subTest(name=name):
                path = self.root / name
                original = path.read_bytes()
                path.write_bytes(original.replace(marker.encode(), b'9.9.9', 1))
                before = self.snapshot()
                self.cli('check', succeeds=False)
                self.cli('set', self.next, succeeds=False)
                self.assertEqual(before, self.snapshot())
                path.write_bytes(original)

    def test_replace_error_rolls_back_previous_files(self):
        before = self.snapshot()
        replace = Path.replace
        calls = 0

        def fail_once(source, target):
            nonlocal calls
            calls += 1
            if calls == 3:
                raise OSError('simulated write error')
            return replace(source, target)

        with patch.object(Path, 'replace', fail_once), self.assertRaisesRegex(OSError, 'simulated'):
            version.set_version(self.root, self.next)
        self.assertGreater(calls, 3)
        self.assertEqual(before, self.snapshot())
