import SwiftUI
import CoreImage
import CoreImage.CIFilterBuiltins
import UIKit

private enum FeatureQuery {
    static let children = "SELECT u.id,u.name,d.age,p.balance,COALESCE(q.enabled,0) FROM family_links f JOIN users u ON u.id=f.child_id JOIN demographics d ON d.user_id=u.id JOIN points_accounts p ON p.user_id=u.id LEFT JOIN quiz_permissions q ON q.child_id=u.id JOIN roles r ON r.user_id=f.parent_id AND r.role='Parent' WHERE f.parent_id=? AND d.age<18 ORDER BY d.age"
    static let parents = "SELECT u.name FROM family_links f JOIN users u ON u.id=f.parent_id WHERE f.child_id=? ORDER BY u.name"
    static let quiz = "SELECT q.id,q.prompt,q.a,q.b,q.c,q.d,COALESCE(t.status,''),CASE WHEN d.age<18 THEN COALESCE(p.enabled,0) ELSE 0 END FROM demographics d JOIN quiz_questions q ON d.age BETWEEN q.min_age AND q.max_age LEFT JOIN quiz_attempts t ON t.user_id=d.user_id AND t.question_id=q.id LEFT JOIN quiz_permissions p ON p.child_id=d.user_id WHERE d.user_id=? ORDER BY q.id"
    static let activity = "SELECT reason,delta FROM point_activity WHERE user_id=? ORDER BY created_at DESC,id DESC"
    static let requests = "SELECT r.actor,r.target,r.kind,r.status,u.name FROM identity_requests r JOIN users u ON u.id=CASE WHEN r.actor=? THEN r.target ELSE r.actor END WHERE r.actor=? OR r.target=?"
    static let avatar = "SELECT style FROM avatars WHERE user_id=?"
    static let token = "SELECT token FROM identity_tokens WHERE user_id=?"
    static let age = "SELECT age FROM demographics WHERE user_id=?"
    static let resolve = "SELECT user_id FROM identity_tokens WHERE token=?"
}
struct FamilyFeatures:View {
    let db:LocalDatabase
    let user:Account
    let screen:String
    var onChange:()->Void = {}
    var guardianContext=true
    @State private var familyChild=""
    @State private var gateMask=0
    @State private var gateMinutes="30"
    private let gateCategories=["Games","Entertainment","Social apps"]
    @State private var revision=0
    @State private var choice="star"
    @State private var showQR=false
    @State private var child=""
    @State private var amount="10"
    @State private var code=""
    @State private var purpose="friend"
    @State private var feedback=""
    @State private var pending:String?
    @State private var confirmAction:(()->Void)?
    private let styles=["initials","star","leaf","book","cat","rocket"]
    private let symbols=["person.crop.circle","star","leaf","book","cat","paperplane"]
    private func rows(_ sql:String,_ args:[String]?=nil)->[[String]] {
        _=revision
        return (try? db.query(sql,args ?? [user.id])) ?? []
    }
    private var balance:Int{_ = revision; return (try? db.points(user)) ?? 0}
    private var token:String{rows(FeatureQuery.token).first?.first ?? ""}
    private var payload:String{"schoolday:identity:v1:"+token}
    private var current:String{rows(FeatureQuery.avatar).first?.first ?? "initials"}
    private var kids:[[String]]{guardianContext ? rows(FeatureQuery.children):[]}
    private var age:Int{Int(rows(FeatureQuery.age).first?.first ?? "") ?? 0}
    private func act(_ kind:String,_ target:String="",_ amount:Int=0,_ value:String=""){
        do{
            _=try db.query("INSERT INTO feature_actions VALUES(?,?,?,?,?,?,?)",[UUID().uuidString,user.id,kind,target,String(amount),value,String(Int64(Date().timeIntervalSince1970*1000))])
            revision+=1;onChange();feedback="Saved locally."
        }catch{feedback="Action rejected. Check permissions, balance or answer."}
    }
    private func ask(_ message:String,_ action:@escaping ()->Void){pending=message;confirmAction=action}
    private func qrImage()->UIImage?{
        guard !token.isEmpty else{return nil}
        let filter=CIFilter.qrCodeGenerator()
        filter.message=Data(payload.utf8)
        filter.correctionLevel="M"
        guard let output=filter.outputImage?.transformed(by:CGAffineTransform(scaleX:8,y:8)),let image=CIContext().createCGImage(output,from:output.extent) else{return nil}
        return UIImage(cgImage:image)
    }
    private func printQR(){
        guard let image=qrImage() else{return}
        let renderer=UIGraphicsImageRenderer(size:CGSize(width:image.size.width+64,height:image.size.height+64))
        let padded=renderer.image{ context in UIColor.white.setFill();context.fill(CGRect(origin:.zero,size:CGSize(width:image.size.width+64,height:image.size.height+64)));image.draw(at:CGPoint(x:32,y:32))}
        let controller=UIPrintInteractionController.shared
        controller.printingItem=padded
        if UIDevice.current.userInterfaceIdiom == .pad {
            guard let scene=UIApplication.shared.connectedScenes.compactMap({$0 as? UIWindowScene}).first(where:{$0.activationState == .foregroundActive}),let view=scene.windows.first(where:{$0.isKeyWindow})?.rootViewController?.view else{feedback="Printing unavailable.";return}
            controller.present(from:CGRect(x:view.bounds.midX,y:view.bounds.midY,width:1,height:1),in:view,animated:true,completionHandler:nil)
        }else{controller.present(animated:true,completionHandler:nil)}
    }
    private func useCode(){
        let prefix="schoolday:identity:v1:"
        let entered=code.trimmingCharacters(in:.whitespacesAndNewlines)
        guard entered.hasPrefix(prefix) else{feedback="Invalid identity";return}
        let value=String(entered.dropFirst(prefix.count))
        guard let target=rows(FeatureQuery.resolve,[value]).first?.first else{feedback="Unknown identity";return}
        act(purpose,target,0,value)
    }
    var body:some View{
        Group{
            if screen=="Rewards"{rewards}
            if screen=="Profile"{profile}
            if screen=="Family"{family}
            if screen=="Quiz"{quiz}
            if !feedback.isEmpty{Text(feedback).font(.caption)}
        }.confirmationDialog(pending ?? "",isPresented:Binding(get:{pending != nil},set:{if !$0{pending=nil}}),titleVisibility:.visible){
            Button("Confirm"){let action=confirmAction;confirmAction=nil;pending=nil;action?()}
            Button("Cancel",role:.cancel){confirmAction=nil;pending=nil}
        }
    }
    private var rewards:some View{
        Group{
            Section("Points balance"){Text(String(balance)).font(.largeTitle.bold())}
            if age>=18{Section("Buy points"){
                Text("Demo only · No real payment").font(.caption)
                ForEach([100,200,500],id:\.self){n in Button("\(n) points · RM \(n/10)"){ask("Simulate purchase?"){act("buy","",n)}}}
            }}
            if !kids.isEmpty{Section("Transfer to children"){
                Picker("Child",selection:$child){Text("Select child").tag("");ForEach(kids,id:\.self){c in Text(c[1]+" · "+c[3]+" points").tag(c[0])}}
                TextField("Points",text:$amount).keyboardType(.numberPad)
                Button("Transfer points"){if let n=Int(amount){ask("Transfer \(n) points?"){act("transfer",child,n)}}}.disabled(child.isEmpty || (Int(amount) ?? 0)<1 || (Int(amount) ?? 0)>balance)
            }}
            Section("Activity"){ForEach(Array(rows(FeatureQuery.activity).enumerated()),id:\.offset){item in HStack{Text(item.element[0]);Spacer();Text(item.element[1])}}}
        }
    }
    private var profile:some View{
        Group{
            Section("Avatar"){
                Image(systemName:symbols[styles.firstIndex(of:choice) ?? 0]).font(.system(size:44))
                Picker("Avatar",selection:$choice){ForEach(styles,id:\.self){style in Label(style,systemImage:symbols[styles.firstIndex(of:style) ?? 0]).tag(style)}}
                Text("10 points will be deducted. Balance: \(balance)").font(.caption)
                Button("Save avatar · 10 points"){ask("Deduct 10 points?"){act("avatar","",0,choice)}}.disabled(choice==current || balance<10)
            }
            Section("QR identity"){
                Button(showQR ? "Hide QR":"Show QR"){showQR.toggle()}
                if showQR{if let image=qrImage(){Image(uiImage:image).interpolation(.none).resizable().scaledToFit().frame(maxWidth:240,maxHeight:240).padding(12).background(Color.white)};Button("Print QR",action:printQR);Button("Copy identity code"){UIPasteboard.general.string=payload}}
                Text("Local demo identifier, not proof of identity.").font(.caption)
                Picker("Use identity",selection:$purpose){Text("Friend request").tag("friend");Text("Parent link request").tag("parent");Text("Demo attendance").tag("attendance")}
                TextField("Paste scanned QR identity",text:$code).textInputAutocapitalization(.never).autocorrectionDisabled()
                Button("Continue",action:useCode).disabled(code.isEmpty)
                Text("Parent requests require verification. Staff-only attendance is a demo.").font(.caption)
                ForEach(rows(FeatureQuery.requests,[user.id,user.id,user.id]),id:\.self){r in
                    VStack(alignment:.leading){Text(r[4]+" · "+r[2]+" · "+r[3]);if r[1]==user.id && r[2]=="friend" && r[3]=="pending"{Button("Accept"){act("accept",r[0])}}}
                }
            }
        }
    }
    private var adults:[[String]]{rows("SELECT f.parent_id,f.adult_id,u.name,COALESCE(c.status,'none') FROM adult_family_demo f JOIN users u ON u.id=CASE WHEN f.parent_id=? THEN f.adult_id ELSE f.parent_id END LEFT JOIN adult_consent_current c ON c.parent_id=f.parent_id AND c.adult_id=f.adult_id WHERE f.parent_id=? OR f.adult_id=? ORDER BY u.name",[user.id,user.id,user.id]).filter{$0[0] != user.id || guardianContext}}
    private var linkedParents:[[String]]{rows(FeatureQuery.parents)}
    private var selectedChild:[String]?{kids.first(where:{$0[0]==familyChild}) ?? kids.first}
    private var selectedChildId:String{selectedChild?.first ?? ""}
    private func loadPolicy(){let row=rows("SELECT p.mask,p.minutes FROM gate_policies p JOIN family_links f ON f.child_id=p.child_id JOIN demographics d ON d.user_id=f.child_id AND d.age<18 JOIN roles r ON r.user_id=f.parent_id AND r.role='Parent' WHERE f.parent_id=? AND f.child_id=? ORDER BY p.rowid DESC LIMIT 1",[user.id,selectedChildId]).first;gateMask=Int(row?.first ?? "0") ?? 0;gateMinutes=row?[1] ?? "30"}
    private func savePolicy(){guard !selectedChildId.isEmpty else{return};do{_=try db.query("INSERT INTO gate_policies VALUES(?,?,?,?,?)",[UUID().uuidString,user.id,selectedChildId,String(gateMask),gateMinutes]);revision+=1;feedback="Access policy saved locally."}catch{feedback="Unable to save access policy."}}
    private func childSummary(_ c:[String])->some View{
        VStack(alignment:.leading,spacing:8){
            Text(c[1]).font(.headline)
            Text("Age "+c[2]+" · "+c[3]+" points").font(.caption)
            ForEach(rows("SELECT DISTINCT e.institution,e.level FROM education_contexts e JOIN family_links f ON f.child_id=e.user_id JOIN demographics d ON d.user_id=f.child_id AND d.age<18 JOIN roles r ON r.user_id=f.parent_id AND r.role='Parent' WHERE f.parent_id=? AND f.child_id=? AND e.role='Student' ORDER BY e.institution,e.level",[user.id,c[0]]),id:\.self){i in Text(i[0]+" · "+i[1]).font(.caption)}
            Text("Completed quizzes: "+(rows("SELECT count(*) FROM quiz_attempts q JOIN family_links f ON f.child_id=q.user_id JOIN demographics d ON d.user_id=f.child_id AND d.age<18 JOIN roles r ON r.user_id=f.parent_id AND r.role='Parent' WHERE f.parent_id=? AND f.child_id=? AND q.status='correct'",[user.id,c[0]]).first?.first ?? "0"))
            ForEach(rows("SELECT a.day FROM attendance_demo a JOIN family_links f ON f.child_id=a.student JOIN demographics d ON d.user_id=f.child_id AND d.age<18 JOIN roles r ON r.user_id=f.parent_id AND r.role='Parent' WHERE f.parent_id=? AND f.child_id=? ORDER BY a.day DESC LIMIT 5",[user.id,c[0]]),id:\.self){d in Text("Demo attendance · "+d[0]).font(.caption)}
            if let age=Int(c[2]),age>=7 && age<18{Toggle("Allow quiz skip · 5 points",isOn:Binding(get:{c[4]=="1"},set:{act("permission",c[0],$0 ? 1:0)}))}
        }
    }
    private var guardianPolicy:some View{
        Section("Recreational access (demo)"){
            ForEach(Array(gateCategories.enumerated()),id:\.offset){item in Toggle(item.element,isOn:Binding(get:{(gateMask & (1<<item.offset)) != 0},set:{enabled in if enabled{gateMask |= 1<<item.offset}else{gateMask &= ~(1<<item.offset)}}))}
            Picker("Unlock duration",selection:$gateMinutes){ForEach(["15","30","60"],id:\.self){Text($0+" minutes").tag($0)}}
            Button("Save local access policy",action:savePolicy)
            Text("No phone apps are actually restricted.").font(.caption)
        }
    }
    private var childrenSection:some View{
        Group{
            Section("Linked children"){Picker("Family member",selection:Binding(get:{selectedChildId},set:{familyChild=$0})){ForEach(kids,id:\.self){c in Text(c[1]).tag(c[0])}};if let c=selectedChild{childSummary(c)}}
            if let c=selectedChild,(Int(c[2]) ?? 0)>=7{guardianPolicy}
        }.onAppear{loadPolicy()}.onChange(of:selectedChildId){_,_ in loadPolicy()}
    }
    private func consent(_ r:[String],_ kind:String){
        do{_=try db.query("INSERT INTO adult_consent_events(id,parent_id,adult_id,actor_id,kind) VALUES(?,?,?,?,?)",[UUID().uuidString,r[0],r[1],user.id,kind]);revision+=1;onChange();feedback="Consent updated locally."}catch{feedback="Consent action rejected."}
    }
    private func adultRow(_ r:[String])->some View{
        VStack(alignment:.leading,spacing:8){
            Text(r[2]).font(.headline)
            Text("Institution sharing · "+r[3]+" · Local demo only").font(.caption)
            if user.id==r[0] && ["none","rejected","revoked","expired"].contains(r[3]){Button("Request institution access"){consent(r,"requested")}}
            if user.id==r[1] && r[3]=="requested"{Text("Share institution membership for 30 days. No grades, points or device access.").font(.caption);Button("Approve"){consent(r,"approved")};Button("Decline"){consent(r,"rejected")}}
            if ["requested","approved"].contains(r[3]){Button("Revoke / cancel",role:.destructive){consent(r,"revoked")}}
            if user.id==r[0] && r[3]=="approved"{ForEach(rows("SELECT DISTINCT institution,level FROM adult_shared_institutions WHERE parent_id=? AND adult_id=? ORDER BY institution,level",[r[0],r[1]]),id:\.self){i in Text(i[0]+" · "+i[1]).font(.caption)}}
            Text("No parental controls or confidential academic records.").font(.caption)
        }
    }
    private var adultFamilySection:some View{
        Section("Adult family relationships"){
            ForEach(adults,id:\.self){r in
                adultRow(r)
            }
        }
    }
    private var family:some View{
        Group{
            if kids.isEmpty && linkedParents.isEmpty && adults.isEmpty{Text("No linked family members.")}
            if !adults.isEmpty{adultFamilySection}
            if !kids.isEmpty{childrenSection}
            if !linkedParents.isEmpty{Section("Linked parents"){ForEach(linkedParents,id:\.self){p in Text(p[0])}}}
        }
    }
    private var quiz:some View{
        Section("Quiz · age \(age)"){
            ForEach(rows(FeatureQuery.quiz),id:\.self){q in VStack(alignment:.leading,spacing:12){
                Text(q[1]).font(.headline)
                if !q[6].isEmpty{Text(q[6]=="correct" ? "Completed":"Skipped")}
                else{
                    ForEach(0..<4,id:\.self){j in Button(q[j+2]){act("answer",q[0],j)}.buttonStyle(.bordered)}
                    if q[7]=="1"{Button("Skip · 5 points"){ask("Deduct 5 points?"){act("skip",q[0])}}.disabled(balance<5)}
                    else{Text("Quiz skip not enabled by parent.").font(.caption)}
                }
            }}
        }
    }
}
