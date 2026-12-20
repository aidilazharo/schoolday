#!/usr/bin/env python3
"""Source contracts for the chat search controls; not a VoiceOver/device test."""
from pathlib import Path
import re
import unittest

IOS = Path(__file__).resolve().parents[1] / "apps/ios/Schoolday/LiveSchooldayView.swift"


class ChatSearchAccessibility(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        source = IOS.read_text()
        group = source.index('TextField("Search groups or institutions",text:$search)')
        room = source.index('TextField("Search recent messages",text:$messageSearch)')
        cls.groups = source[source.rfind('HStack', 0, group):source.index('.padding(.horizontal,12)', group)]
        cls.room = source[source.rfind('HStack', 0, room):source.index('if !hiddenMessageIDs.isEmpty', room)]

    def test_search_reset_buttons_have_named_rectangular_minimum_hit_areas(self):
        for source, name, reset in (
            (self.groups, "Clear search", 'search=""'),
            (self.room, "Close search", 'showMessageSearch=false;messageSearch=""'),
        ):
            with self.subTest(button=name):
                self.assertRegex(
                    source,
                    r'Button\s*\{\s*' + re.escape(reset) + r'\s*\}\s*label:\s*\{'
                    r'\s*Image\(systemName:\s*"xmark\.circle\.fill"\)'
                    r'\s*\.frame\(minWidth:\s*44,\s*minHeight:\s*44\)'
                    r'\s*\.contentShape\(Rectangle\(\)\)\s*\}'
                    r'\s*\.accessibilityLabel\("' + re.escape(name) + r'"\)',
                )

    def test_fields_are_named_without_announcing_the_decorative_magnifier(self):
        for source, name, binding in (
            (self.groups, "Search groups or institutions", "search"),
            (self.room, "Search recent messages", "messageSearch"),
        ):
            with self.subTest(field=name):
                self.assertRegex(
                    source,
                    r'Image\(systemName:\s*"magnifyingglass"\)[^;]*?\.accessibilityHidden\(true\)',
                )
                self.assertRegex(
                    source,
                    r'TextField\("' + re.escape(name) + r'",\s*text:\s*\$' + binding
                    + r'\)[^;\n]*?\.accessibilityLabel\("' + re.escape(name) + r'"\)',
                )


if __name__ == "__main__":
    unittest.main()
