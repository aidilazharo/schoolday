"""Cross-platform source regression for the on-demand institution room notice."""
from pathlib import Path
import unittest
ROOT=Path(__file__).resolve().parents[1]
NOTICE="Institution room · Visible to authorized members and service administrators. Not end-to-end encrypted."
class RoomPrivacy(unittest.TestCase):
    def test_ios_menu_and_alert(self):
        s=(ROOT/"apps/ios/Schoolday/LiveSchooldayView.swift").read_text()
        self.assertEqual(s.count(NOTICE),1)
        self.assertIn('Button("Room privacy",systemImage:"info.circle"){showRoomPrivacy=true}',s)
        self.assertIn('.alert("Room privacy",isPresented:$showRoomPrivacy)',s)
        self.assertIn('showSafety=false; showRoomPrivacy=false;',s)
    def test_android_menu_dialog_and_scroll(self):
        s=(ROOT/"apps/android/app/src/main/java/com/schoolday/app/InstitutionRooms.kt").read_text()
        self.assertEqual(s.count(NOTICE),1)
        self.assertIn('if(showRoomPrivacy)AlertDialog(',s)
        self.assertIn('DropdownMenuItem(text={Text("Room privacy")}',s)
        self.assertIn('listState.scrollToItem(visibleMessages.lastIndex)',s)
        self.assertNotIn('listState.scrollToItem(visibleMessages.lastIndex+1)',s)
    def test_web_only_room_header(self):
        s=(ROOT/"apps/app/src/InstitutionRooms.tsx").read_text()
        self.assertEqual(s.count(NOTICE),1)
        self.assertIn('<dialog ref={dialog} aria-label="Room privacy"',s)
        self.assertIn("{panel==='room'&&activeRoom&&<RoomPrivacyInfo/>}",(ROOT/"apps/app/src/LiveApp.tsx").read_text())
if __name__=="__main__":unittest.main()
