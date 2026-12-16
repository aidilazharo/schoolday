import importlib.util
import json
from pathlib import Path
import subprocess
import unittest
from unittest.mock import Mock

spec = importlib.util.spec_from_file_location("selector", Path(__file__).with_name("select-ios-screenshot-simulator.py"))
selector = importlib.util.module_from_spec(spec)
spec.loader.exec_module(selector)

class SimulatorTests(unittest.TestCase):
    def test_preferred_or_compatible_existing_device(self):
        invoke = Mock(return_value=json.dumps({"devices": {
            "com.apple.CoreSimulator.SimRuntime.iOS-27-0": [
                {"name": "iPhone 16 Pro", "udid": "compatible", "isAvailable": True},
                {"name": "iPhone 17 Pro Max", "udid": "wrong-display", "isAvailable": True}
            ]
        }}))
        self.assertEqual(selector.ensure_simulator("APP_IPHONE_61", "iPhone 17 Pro", invoke), "compatible")
        invoke.assert_called_once()

    def test_creates_compatible_device_when_none_preinstalled(self):
        udid = "12345678-1234-1234-1234-123456789abc"
        invoke = Mock(side_effect=[
            json.dumps({"devices": {}}),
            json.dumps({"devicetypes": [{"name": "iPhone 17 Pro Max", "identifier": "device-max"}]}),
            json.dumps({"runtimes": [
                {"identifier": "com.apple.CoreSimulator.SimRuntime.iOS-27-1", "version": "27.1", "isAvailable": True},
                {"identifier": "com.apple.CoreSimulator.SimRuntime.iOS-27-0", "version": "27.0", "isAvailable": True}
            ]}),
            subprocess.CalledProcessError(1, "simctl"),
            udid,
        ])
        self.assertEqual(selector.ensure_simulator("APP_IPHONE_67", "iPhone 17 Pro Max", invoke), udid)
        self.assertEqual(invoke.call_args.args[-1], "com.apple.CoreSimulator.SimRuntime.iOS-27-0")

    def test_incompatible_model_rejected(self):
        with self.assertRaisesRegex(ValueError, "does not match"):
            selector.ensure_simulator("APP_IPHONE_61", "iPhone 17 Pro Max", Mock())

    def test_missing_runtime_has_actionable_error(self):
        invoke = Mock(side_effect=[json.dumps({"devices": {}}), json.dumps({"devicetypes": []}), json.dumps({"runtimes": []})])
        with self.assertRaisesRegex(ValueError, "Install a compatible iOS runtime"):
            selector.ensure_simulator("APP_IPAD_PRO_3GEN_129", "iPad Pro 13-inch (M5)", invoke)

if __name__ == "__main__":
    unittest.main()
