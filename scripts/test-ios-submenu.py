"""Production SwiftUI submenu source contracts. Device accessibility is separate."""
from pathlib import Path
import unittest

SOURCE = (Path(__file__).resolve().parents[1] / "apps/ios/Schoolday/LiveSchooldayView.swift").read_text()
SHEET = SOURCE.split("if showSubmenu && session != nil {", 1)[1].split(".animation(", 1)[0]


class IOSSubmenu(unittest.TestCase):
    def test_close_hit_area_inside_button_label(self):
        self.assertRegex(SHEET, r'Button\s*\{\s*showSubmenu=false\s*\} label: \{\s*Text\("Close"\)\s*\.frame\(minWidth:44,minHeight:44\)\s*\.contentShape\(Rectangle\(\)\)')

    def test_category_change_recreates_scroll_view(self):
        self.assertRegex(SHEET, r'(?s)ScrollView\{.*?\.buttonStyle\(\.borderless\)\s*\}\s*\.id\(submenuCategory\)')

    def test_destination_and_status_wrap_together_without_enabling_unavailable_routes(self):
        row = SHEET.split("let available=LivePilotNavigation.allows(m.id)", 1)[1].split("Divider()", 1)[0]
        self.assertIn("submenuLabel(m,available:available)", row)
        row += SOURCE.split("private func submenuLabel(", 1)[1].split("private func selectSubmenu", 1)[0]
        self.assertRegex(row, r'VStack\(alignment:\.leading,spacing:2\) \{\s*Text\(ModuleNavigation.label\(m.id,"en"\)\)\s*Text\(available')
        for token in ('selectSubmenu(m.id)', '"In development"', '.fixedSize(horizontal:false,vertical:true)',
                      '.frame(maxWidth:.infinity,minHeight:44,alignment:.leading)', '.disabled(!available)'):
            self.assertIn(token, row)
        self.assertNotIn(".lineLimit", row)


if __name__ == "__main__":
    unittest.main()
