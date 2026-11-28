import SwiftUI
struct LocalCalendarView:View{
 let db:LocalDatabase;let user:Account;let role:String
 @State private var title=""
 @State private var details=""
 @State private var channel=""
 @State private var start=Date()
 @State private var end=Date().addingTimeInterval(3600)
 @State private var feedback=""
 @State private var revision=0
 private var scopes:[[String]]{(try? db.query("SELECT s.channel_id,c.title FROM calendar_scope_access s JOIN channels c ON c.id=s.channel_id WHERE s.user_id=? AND s.role=? AND s.role IN ('Teacher','School Admin') ORDER BY c.position",[user.id,role])) ?? []}
 private var events:[[String]]{_ = revision;return (try? db.query("SELECT e.id,e.title,e.details,e.starts_at,e.ends_at,COALESCE(c.title,'Personal'),COALESCE(r.response,''),COALESCE(e.channel_id,'') FROM calendar_event_access a JOIN calendar_events e ON e.id=a.event_id LEFT JOIN channels c ON c.id=e.channel_id LEFT JOIN calendar_rsvps r ON r.event_id=e.id AND r.user_id=a.user_id WHERE a.user_id=? AND a.role=? ORDER BY e.starts_at,e.id",[user.id,role])) ?? []}
 private func create(){let a=Int64(start.timeIntervalSince1970*1000);let b=Int64(end.timeIntervalSince1970*1000);guard !title.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty,a>0,b>a else{feedback="Enter valid title and start/end times.";return};do{_=try db.query("INSERT INTO calendar_events(id,owner_id,creator_role,channel_id,title,details,starts_at,ends_at) VALUES(?,?,?,NULLIF(?,''),?,?,?,?)",[UUID().uuidString,user.id,role,channel,title.trimmingCharacters(in:.whitespacesAndNewlines),details,String(a),String(b)]);title="";details="";revision+=1;feedback="Event saved locally."}catch{feedback="Unable to save event."}}
 private func respond(_ id:String,_ response:String){do{_=try db.query("INSERT OR REPLACE INTO calendar_rsvps(event_id,user_id,role,response) VALUES(?,?,?,?)",[id,user.id,role,response]);revision+=1;feedback="Response saved locally."}catch{feedback="Unable to save response."}}
 private func date(_ value:String)->String{Date(timeIntervalSince1970:(Double(value) ?? 0)/1000).formatted(date:.abbreviated,time:.shortened)}
 private func eventRow(_ e:[String])->some View{VStack(alignment:.leading,spacing:8){Text(e[1]).font(.headline);Text(e[5]+" · "+date(e[3])+" – "+date(e[4])).font(.caption);if !e[2].isEmpty{Text(e[2])};if !e[7].isEmpty{Picker("RSVP",selection:Binding(get:{e[6]},set:{respond(e[0],$0)})){Text("Respond").tag("");ForEach(["going","maybe","declined"],id:\.self){Text($0.capitalized).tag($0)}}}}}
 var body:some View{Form{Section("Create event"){Text("Local calendar · Not synchronized").font(.caption);Picker("Calendar",selection:$channel){Text("Personal").tag("");ForEach(scopes,id:\.self){s in Text(s[1]).tag(s[0])}};TextField("Title",text:$title);DatePicker("Start",selection:$start);DatePicker("End",selection:$end);TextField("Details",text:$details,axis:.vertical);Button("Save event",action:create).disabled(title.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty || end<=start);if !feedback.isEmpty{Text(feedback).font(.caption)}};Section("Events"){if events.isEmpty{Text("No events yet.")};ForEach(events,id:\.self){e in eventRow(e)}}}}
}
