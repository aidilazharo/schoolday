"""Source contracts for the production Compose sheet and its peer headings."""
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
SOURCE = (ROOT / "apps/android/app/src/main/java/com/schoolday/app/LiveSchoolday.kt").read_text()
SHEET = SOURCE.split("if(activeSession!=null)submenuCategory?.let{category->")[1].split("HorizontalDivider")[0]


class ProductionSubmenu(unittest.TestCase):
    def test_heading_parity(self):
        web = (ROOT / "apps/app/src/LiveApp.tsx").read_text()
        ios = (ROOT / "apps/ios/Schoolday/LiveSchooldayView.swift").read_text()
        self.assertIn('<h2 id="live-submenu-title">', web)
        self.assertIn('Text(ModuleNavigation.label(submenuCategory,"en")).font(.title3.bold()).accessibilityAddTraits(.isHeader)', ios)
        self.assertIn('Text(ModuleNavigation.label(category,"en"),modifier=Modifier.weight(1f).semantics{heading()}', SHEET)

    def test_category_changes_restart_at_first_destination(self):
        self.assertIn('val menuScroll = key(category) { rememberScrollState() }', SHEET)
        self.assertIn('.verticalScroll(menuScroll)', SHEET)

    def test_labels_and_status_share_full_remaining_width(self):
        row = SHEET.split('TextButton(onClick={choose(m.id)},enabled=available,')[1]
        self.assertIn('heightIn(min=48.dp)', row)
        self.assertRegex(row, r'Column\(Modifier.weight\(1f\)\) \{\s*Text\(ModuleNavigation.label\(m.id,"en"\)\)\s*Text\(if\(available\)')
        self.assertIn('else "In development"', row)
        self.assertNotIn('maxLines', row)


if __name__ == "__main__":
    unittest.main()
