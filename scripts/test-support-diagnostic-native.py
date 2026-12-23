"""Source contract for the actual authenticated Help & safety native forms."""
from pathlib import Path
import unittest

ROOT=Path(__file__).resolve().parents[1]
ANDROID=(ROOT/'apps/android/app/src/main/java/com/schoolday/app/LiveMe.kt').read_text()
ANDROID_ROUTE=(ROOT/'apps/android/app/src/main/java/com/schoolday/app/LiveSchoolday.kt').read_text()
IOS=(ROOT/'apps/ios/Schoolday/LiveSchooldayView.swift').read_text()
IOS_FORM=IOS[IOS.index('private struct LiveMeView:View'):IOS.index('private struct LiveBasicProfileCopy:View')]

class NativeSupportDiagnostic(unittest.TestCase):
    def test_session_scoped_main_entry(self):
        self.assertIn('key(activeSession.id,activeSession.token,page){LiveMe(',ANDROID_ROUTE)
        self.assertIn('LiveMeView(module:page,token:session.token,onBack:{returnToSubmenu()}).id(session.user.id+page+session.token)',IOS)
    def test_fail_closed_capability_and_preview(self):
        self.assertIn('if(!loading&&data?.opt("diagnosticsAvailable")==true)',ANDROID)
        self.assertIn('if diagnosticsAvailable && !loading',IOS_FORM)
        self.assertIn('diagnosticsAvailable=r.diagnosticsAvailable==true',IOS_FORM)
        for text in (ANDROID,IOS_FORM):
            for label in ('startup','sign_in','navigation','notifications','other','not_loading','slow','unexpected','unavailable','Preview: Platform:','Send these diagnostic labels to Schoolday support'):
                self.assertIn(label,text)
            self.assertIn('clearDiagnostic()',text)
    def test_consent_reset_retry_and_exact_transport(self):
        self.assertIn('diagnosticConsent=false;diagnosticId=""',ANDROID)
        self.assertIn('diagnosticConsent=false;diagnosticId=""',IOS_FORM)
        for setter in ('diagnosticArea=value;resetDiagnosticSelection()', 'diagnosticSymptom=value;resetDiagnosticSelection()'):
            self.assertIn(setter,ANDROID)
        for setter in ('diagnosticArea=$0;resetDiagnosticSelection()', 'diagnosticSymptom=$0;resetDiagnosticSelection()'):
            self.assertIn(setter,IOS_FORM)
        self.assertIn('&&complete&&diagnosticConsent',ANDROID)
        self.assertIn('guard !busy, !loading, diagnosticsAvailable, diagnosticComplete, diagnosticConsent else{return}',IOS_FORM)
        self.assertIn('if(diagnosticId.isEmpty())diagnosticId=UUID.randomUUID().toString()',ANDROID)
        self.assertIn('if diagnosticId.isEmpty{diagnosticId=UUID().uuidString.lowercased()}',IOS_FORM)
        self.assertIn('JSONObject().put("id",diagnosticId).put("diagnostic",JSONObject().put("platform","android").put("area",diagnosticArea).put("symptom",diagnosticSymptom).put("consent",true))',ANDROID)
        self.assertIn('["id":diagnosticId,"diagnostic":["platform":"ios","area":diagnosticArea,"symptom":diagnosticSymptom,"consent":true]]',IOS_FORM)
        self.assertIn('LiveTransport.request(root+"/support/create",request,token);clearDiagnostic()',ANDROID)
        self.assertIn('liveRequest(root+"/support/create",request,token:token);clearDiagnostic()',IOS_FORM)

if __name__=='__main__':unittest.main()
