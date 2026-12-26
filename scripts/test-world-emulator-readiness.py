"""Exercise the readiness gate against fictional, local adb responses only."""
import os
from pathlib import Path
import subprocess
import tempfile
import threading
import unittest

ROOT = Path(__file__).resolve().parent
MOCK = r'''#!/usr/bin/env python3
import os, sys
args = ' '.join(sys.argv[1:])
with open(os.environ['COMMAND_LOG'], 'a') as log:
    log.write(args + '\n')
if 'resolve-activity' in args:
    print('com.android.launcher3/.Launcher')
elif 'dumpsys window' in args:
    print(os.environ['MOCK_FOCUS'])
elif 'dumpsys webviewupdate' in args:
    print(os.environ['MOCK_WEBVIEW'])
'''
SLEEP = r'''#!/usr/bin/env python3
import os, signal, time
# End the fictional emulator process, making the script fail closed.
os.kill(int(os.environ['TEST_EMULATOR_PID']), signal.SIGTERM)
time.sleep(.1)
'''


class WorldEmulatorReadiness(unittest.TestCase):
    def run_gate(self, focus, provider, *, ci=True, serial='emulator-5554'):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)
            for name, body in [('adb', MOCK), ('sleep', SLEEP)]:
                p = path / name
                p.write_text(body)
                p.chmod(0o700)
            # The readiness gate can only inspect this explicit local child PID.
            dummy = subprocess.Popen(['/bin/sleep', '60'])
            reaper = threading.Thread(target=dummy.wait, daemon=True)
            reaper.start()
            log = path / 'commands'
            env = dict(os.environ, PATH=f'{tmp}:{os.environ["PATH"]}',
                       GITHUB_ACTIONS='true' if ci else 'false', ANDROID_SERIAL=serial,
                       MOCK_FOCUS=focus, MOCK_WEBVIEW=provider, COMMAND_LOG=str(log),
                       TEST_EMULATOR_PID=str(dummy.pid))
            try:
                result = subprocess.run(['bash', str(ROOT / 'wait-world-emulator-ready.sh'), str(dummy.pid)],
                                        env=env, capture_output=True, text=True, timeout=8)
                return result, log.read_text() if log.exists() else ''
            finally:
                if dummy.poll() is None:
                    dummy.terminate()
                reaper.join(timeout=2)

    def test_ready_focus_and_webview(self):
        result, log = self.run_gate('mCurrentFocus=Window{1 u0 com.android.launcher3/.Launcher}',
                                   'Current WebView package (name, version): (com.android.webview, 123)')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('Disposable Android launcher and WebView ready', result.stdout)
        self.assertLess(log.index('KEYCODE_WAKEUP'), log.index('dumpsys window'))
        self.assertIn('am start -W', log)

    def test_cutover_emulator_requires_launcher(self):
        provider = 'Current WebView package (name, version): (com.android.webview, 123)'
        ready, _ = self.run_gate('mCurrentFocus=Window{1 u0 com.android.launcher3/.Launcher}', provider, serial='emulator-5556')
        self.assertEqual(ready.returncode, 0, ready.stderr)
        blocked, _ = self.run_gate('mCurrentFocus=Window{1 u0 Application Not Responding: com.google.android.apps.nexuslauncher}', provider, serial='emulator-5556')
        self.assertNotEqual(blocked.returncode, 0)

    def test_system_dialog_cannot_pass(self):
        result, _ = self.run_gate('mCurrentFocus=Window{2 Application Not Responding: com.android.launcher3}',
                                  'Current WebView package (name, version): (com.android.webview, 123)')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('readiness failed', result.stderr)

    def test_missing_webview_cannot_pass(self):
        result, _ = self.run_gate('mCurrentFocus=Window{1 u0 com.android.launcher3/.Launcher}',
                                  'Current WebView package (name, version): null')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('readiness failed', result.stderr)

    def test_reject_non_ci_and_non_disposable_serial_before_adb(self):
        for kwargs in [{'ci': False}, {'serial': 'physical-device'}, {'serial': 'emulator-5556', 'ci': False}]:
            with self.subTest(kwargs=kwargs):
                result, log = self.run_gate('', '', **kwargs)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(log, '')


if __name__ == '__main__':
    unittest.main()
