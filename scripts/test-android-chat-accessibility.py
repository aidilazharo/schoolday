#!/usr/bin/env python3
"""Android chat search source contracts; does not run Compose or TalkBack."""
import re
import unittest
from pathlib import Path

ROOMS = Path(__file__).resolve().parents[1] / (
    "apps/android/app/src/main/java/com/schoolday/app/InstitutionRooms.kt"
)


class ChatSearchAccessibility(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.source = ROOMS.read_text()
        cls.groups = cls.source.split("OutlinedTextField(search,", 1)[1].split("if(!enabled)", 1)[0]
        cls.messages = cls.source.split("if(showMessageSearch)OutlinedTextField(", 1)[1].split(
            "if(hidden.isNotEmpty())", 1
        )[0]

    def test_search_labels_persist_after_typing(self):
        for source, name in (
            (self.groups, "Search groups or institutions"),
            (self.messages, "Search recent messages"),
        ):
            with self.subTest(field=name):
                self.assertRegex(source, r'label\s*=\s*\{\s*Text\("' + re.escape(name) + r'"\)\s*\}')

    def test_search_buttons_use_the_shared_labelled_48dp_control(self):
        for source, name, reset in (
            (self.groups, "Clear search", 'search=""'),
            (self.messages, "Close search", 'showMessageSearch=false;messageSearch=""'),
        ):
            with self.subTest(button=name):
                self.assertRegex(
                    source, r'ChatTool\("close",\s*"' + re.escape(name)
                    + r'",\s*onClick\s*=\s*\{' + re.escape(reset) + r'\}\)',
                )
        tool = self.source.split("private fun ChatTool(", 1)[1].split("@Composable", 1)[0]
        self.assertRegex(tool, r'IconButton\(onClick=onClick,modifier=Modifier.size\(48\.dp\)'
                         r'\.semantics\{contentDescription=label\}\)')
        glyphs = self.source.split("private fun ChatToolGlyph(", 1)[1].split("val path=", 1)[0]
        self.assertRegex(glyphs, r'"close"\s*->\s*"M[^"]+"')


if __name__ == "__main__":
    unittest.main()
