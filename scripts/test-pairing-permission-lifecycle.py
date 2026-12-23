"""Source contracts for platform picker and scanner lifecycle wiring."""
from pathlib import Path
import unittest

APPS = Path(__file__).resolve().parents[1] / 'apps'


class PairingPermissions(unittest.TestCase):
    def test_android_cancel_and_disabled_results_are_ignored(self):
        source = (APPS / 'android/app/src/main/java/com/schoolday/app/PairingQrImport.kt').read_text()
        self.assertIn('GetContent()', source)
        self.assertIn('if(uri!=null)decode', source)
        self.assertIn('TakePicturePreview()', source)
        self.assertIn('if(bitmap!=null)decode', source)
        self.assertIn('rememberUpdatedState(enabled)', source)
        self.assertLess(source.index('if(!stillEnabled)return@launch'), source.index('onCode(code)'))

    def test_ios_denial_background_and_cancel(self):
        source = (APPS / 'ios/Schoolday/PairingScanner.swift').read_text()
        self.assertLess(source.index('== .ask'), source.index('requestAccess(for: .video)'))
        self.assertLess(source.index('guard !Task.isCancelled'), source.index('scanning = true'))
        self.assertIn('case .settings:\n                offerSettings = true', source)
        self.assertIn('UIApplication.openSettingsURLString', source)
        self.assertRegex(source, r'next == \.background \{\s+requesting = false\s+scanning = false')
        self.assertLess(source.index('guard scanning, phase != .background'), source.index('onCode(code)'))
        self.assertIn('uiViewController.stopScanning()', source)


if __name__ == '__main__':
    unittest.main()
