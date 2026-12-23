"""Source wiring checks for the real native Profile device-link controls."""
import unittest
from pathlib import Path
root=Path(__file__).resolve().parents[1]
android_dir=root/'apps/android/app/src/main/java/com/schoolday/app'
ios_dir=root/'apps/ios/Schoolday'
a=(android_dir/'NativeDeviceLinks.kt').read_text()
i=(ios_dir/'LiveSchooldayView.swift').read_text()
scanner=(ios_dir/'NativeDeviceLinkScanner.swift').read_text()
class NativeDeviceLinks(unittest.TestCase):
    def test_hidden_unless_explicit_capability_and_keyed_by_session(self):
        self.assertIn('if(capabilities?.opt("deviceLink")==true)key(s.id,s.token){NativeDeviceLinks(s)}',(android_dir/'LiveSchoolday.kt').read_text())
        self.assertIn('if service?.capabilities.deviceLink == true { NativeDeviceLinks(session:session).id([session.user.id,session.token]) }',i)
        self.assertIn('service.optJSONObject("capabilities")?.opt("deviceLink")!=true',a)
        self.assertIn('guard service.capabilities.deviceLink==true',i)
    def test_authenticated_expected_account_and_explicit_confirmation(self):
        self.assertIn('con.setRequestProperty("X-Schoolday-Expected-Account",expectedAccount)',(android_dir/'LiveTransport.kt').read_text())
        self.assertIn('req.setValue(expectedAccount, forHTTPHeaderField:"X-Schoolday-Expected-Account")',i)
        self.assertIn('LiveTransport.request("/v1/auth/device-link/"+action,body,session.token,session.id)',a)
        self.assertIn('LiveTransport.request("/v1/auth/device-link/list",JSONObject(),session.token,session.id)',a)
        for action in ['approve','revoke-device','list']:
            self.assertIn('liveRequest("/v1/auth/device-link/'+action+'",',i)
        self.assertIn('expectedAccount:session.user.id',i)
        self.assertIn('JSONObject().put("challenge",challenge).put("confirm",true)',a)
        self.assertIn('JSONObject().put("id",id).put("confirm",true)',a)
        self.assertIn('body=["challenge":challenge,"confirm":true]',i)
        self.assertIn('body=["id":id,"confirm":true]',i)
        self.assertIn('You are signed in as ',a)
        self.assertIn('You are signed in as ',i)
    def test_separate_scanner_and_in_memory_scope(self):
        self.assertIn('NativeDeviceLinkCode.decodePixels(w,h,pixels)',a)
        self.assertIn('NativeDeviceLinkCode.scanned(text)',scanner)
        self.assertIn('DisposableEffect(session.id,session.token)',a)
        self.assertIn('pickerGeneration==generation',a)
        self.assertIn('if(!expected||!active||!available',a)
        self.assertIn('if(!active||!available||generation!=ticket)return@launch',a)
        self.assertIn('if(!pickerOpen){generation=UUID.randomUUID();operation?.cancel()',a)
        self.assertIn('generation==ticket.id,scanner?.id==ticket.id',scanner)
        self.assertIn('phase != .background',scanner)
        self.assertIn('generation=UUID();operation?.cancel()',i)
        self.assertIn('!Task.isCancelled && active && available && generation==ticket',i)
        self.assertIn('PasswordVisualTransformation()',a)
        self.assertIn('SecureField("One-time device-link code"',i)
        for source in [a,scanner,i[i.index('private struct NativeDeviceLinks:View'):]]:
            self.assertNotIn('rememberSaveable',source)
            self.assertNotIn('UserDefaults',source)
            self.assertNotIn('print(challenge',source)
if __name__=='__main__':unittest.main()
