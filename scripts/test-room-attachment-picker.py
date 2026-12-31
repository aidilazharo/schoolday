"""Contracts for the actual room-picker wiring; simulator UI remains a separate test."""
import unittest
from pathlib import Path

root=Path(__file__).resolve().parents[1]
ios=(root/'apps/ios/Schoolday/LiveSchooldayView.swift').read_text()
android=(root/'apps/android/app/src/main/java/com/schoolday/app/InstitutionRooms.kt').read_text()

class PickerWiring(unittest.TestCase):
    def test_ios_commits_document_only_after_bounded_validation(self):
        section=ios.split('.fileImporter(isPresented:$showDocuments',1)[1].split('.confirmationDialog',1)[0]
        self.assertIn('startAccessingSecurityScopedResource()', section)
        self.assertIn('stopAccessingSecurityScopedResource()', section)
        self.assertIn('guard bytes.count+chunk.count<=10*1024*1024',section)
        self.assertNotIn('Data(contentsOf:url)',section)
        self.assertLess(section.index('guard RoomAttachmentValidation.valid'),section.index('previewImage=nil;previewVideo=bytes'))
    def test_ios_stale_photo_never_commits(self):
        section=ios.split('.task(id:photoItem)',1)[1].split('.fileImporter',1)[0]
        self.assertEqual(section.count('attachmentRevision==revision,!busy,!accessDenied,room.canPost'),2)
        self.assertIn('private func clearAttachment(){invalidatePhotoSelection()',ios)
        self.assertIn('guard !busy,!photoLoading,!accessDenied,room.canPost',ios)
    def test_scope_and_picker_callbacks_are_invalidated(self):
        self.assertIn('.id([current.id,token])',ios)
        self.assertIn('key(current.id,token){RoomThread',android)
        self.assertIn('guard let revision, cameraPickerRevision==revision,attachmentRevision==revision',ios)
        self.assertIn('guard let revision,documentPickerRevision==revision,attachmentRevision==revision',ios)
        self.assertIn('guard let revision,photosPickerRevision==revision,attachmentRevision==revision',ios)
        self.assertIn('cameraPickerRevision=nil;documentPickerRevision=nil;photosPickerRevision=nil;',ios)
        self.assertIn('DisposableEffect(room.id,token){onDispose{attachmentScopeActive=false',android)
        self.assertEqual(android.count('val expected=pickerOpen&&pickerRevision==attachmentRevision'),2)
        # Revocation must invalidate the ticket, but keep the launcher occupied until its old callback arrives.
        self.assertIn('if(!room.canPost){resetAttachment();pickerRevision=null}',android)
        self.assertNotIn('if(!room.canPost){resetAttachment();pickerOpen=false}',android)
    def test_android_replacement_checked_before_commit(self):
        section=android.split('fun pick(uri:Uri?)',1)[1].split('val galleryPicker=',1)[0]
        self.assertIn('RoomAttachmentValidation.valid(bytes,type)',section)
        self.assertIn('require(payload.isNotEmpty()&&payload.size<=10*1024*1024)',section)
        self.assertLess(section.index('revision!=attachmentRevision||busy||!postingAllowed'),section.index('resetAttachment();attachmentPreview=result.first'))
        self.assertIn('Button(enabled=loaded&&!busy&&!attachmentReading&&!pickerOpen&&attachmentBytes!=null',android)
        self.assertIn('require(scan.optString("state")=="quarantined"&&scan.optString("scanStatus")=="clean")',android)

    def test_large_photos_are_normalized_before_upload(self):
        self.assertIn('data.count<=32*1024*1024',ios)
        self.assertIn('bytes.count<=10*1024*1024',ios)
        self.assertIn('val sourceLimit=if(type.startsWith("image/"))32*1024*1024 else 10*1024*1024',android)
        self.assertIn('require(payload.isNotEmpty()&&payload.size<=10*1024*1024)',android)
    def test_ios_queue_exposes_readiness_and_terminal_failure(self):
        section=ios.split('@MainActor private func syncQueuedMedia()',1)[1].split('@MainActor private func acknowledgeText',1)[0]
        self.assertIn('request.setValue(String(bytes.count),forHTTPHeaderField:"Content-Length")',section)
        self.assertIn('if ["failed","deleting","deleted"].contains(file.state)',section)
        self.assertIn('[400,404,410,411,413,415,422].contains(status)',section)
        self.assertLess(section.index('file.state=="quarantined",file.scanStatus=="clean"'),section.index('liveRequest(photosPath,'))
        self.assertIn('Text(entry.failure ?? (entry.accepted ? "Sent" : "Pending delivery"))',ios)
        self.assertIn('Text(online ? photoAvailability',ios)

if __name__=='__main__':
    unittest.main()
