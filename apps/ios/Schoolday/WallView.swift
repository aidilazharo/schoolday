import SwiftUI
struct WallView:View {
    let db:LocalDatabase
    let user:Account
    let channel:String
    let lang:String
    @State private var posts:[WallPost]=[]
    @State private var messages:[SpaceMessage]=[]
    @State private var expanded:Set<String>=[]
    @State private var text=""
    @State private var comments:[String:String]=[:]
    @State private var failed=false
    @State private var votePost=""
    @State private var voteReason=""
    private var support:Bool{channel.hasPrefix("support-")}
    private var eligibleAge:Bool{(Int((try? db.query("SELECT age FROM demographics WHERE user_id=?",[user.id]))?.first?.first ?? "0") ?? 0) >= 7}
    private var banned:Bool{!((try? db.query("SELECT 1 FROM active_group_bans WHERE channel_id=? AND target=?",[channel,user.id])) ?? []).isEmpty}
    private func accepted(_ id:String)->String{(try? db.query("SELECT comment_id FROM support_acceptance WHERE post_id=?",[id]))?.first?.first ?? ""}
    private func t(_ key:String)->String{SchooldayLanguage.text(key,lang)}
    private struct Entry:Identifiable {
        let id:String;let time:Int64;let post:WallPost?;let message:SpaceMessage?
    }
    private var entries:[Entry]{
        (posts.map{Entry(id:"p:"+$0.id,time:$0.createdAt,post:$0,message:nil)} + messages.map{Entry(id:"m:"+$0.id,time:$0.createdAt,post:nil,message:$0)}).sorted{$0.time==$1.time ? $0.id<$1.id : $0.time<$1.time}
    }
    var body:some View {
        VStack(spacing:0){
            if support{Text("Institution support · Ask 1 point · Accepted answer +1 point").font(.caption).padding(8)}
            if banned{Text("Posting temporarily restricted in this group").font(.caption).padding(8)}
            ScrollViewReader{proxy in
                ScrollView {
                    LazyVStack(alignment:.leading,spacing:12){
                        ForEach(Array(entries.enumerated()),id:\.element.id){index,entry in
                            if index==0 || !Calendar.current.isDate(Date(timeIntervalSince1970:Double(entries[index-1].time)/1000),inSameDayAs:Date(timeIntervalSince1970:Double(entry.time)/1000)){Text(Date(timeIntervalSince1970:Double(entry.time)/1000),style:.date).font(.caption2.bold()).padding(.horizontal,12).padding(.vertical,6).background(.background,in:Capsule()).frame(maxWidth:.infinity)}
                            if let post=entry.post{postCard(post)}
                            if let message=entry.message{bubble(message)}
                        }
                        Color.clear.frame(height:1).id("end")
                    }.frame(maxWidth:.infinity,alignment:.leading).padding(12)
                }.background(Color(uiColor:.systemGroupedBackground)).onChange(of:entries.count){_,_ in proxy.scrollTo("end",anchor:.bottom)}
            }
            Divider()
            HStack {
                TextField(support ? "Ask a question · 1 point":t("Message"),text:$text,axis:.vertical).lineLimit(1...6).textFieldStyle(.roundedBorder)
                Button{act("post",text)}label:{Image(systemName:"paperplane.fill").frame(width:44,height:44)}.accessibilityLabel(t("Send")).buttonStyle(.borderedProminent).buttonBorderShape(.circle).disabled(banned || text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty || text.count>2000)
            }.padding()
        }.task(id:channel){reload()}
         .alert(t("Unable to save locally."),isPresented:$failed){Button(t("OK"),role:.cancel){}}
    }
    private func bubble(_ message:SpaceMessage)->some View{
        VStack(alignment:.leading,spacing:4){
            if message.authorId != user.id{Text(message.name).font(.caption.bold())}
            Text(message.body)
            HStack{Text(Date(timeIntervalSince1970:Double(message.createdAt)/1000),style:.time);Text(t(message.draft ? "Saved locally · Not sent":"Local only"))}.font(.caption2).foregroundStyle(.secondary)
        }.padding(12).foregroundStyle(message.authorId==user.id ? Color.white:Color.primary).background(message.authorId==user.id ? Color(white:0.14):Color(uiColor:.systemBackground),in:RoundedRectangle(cornerRadius:16)).frame(maxWidth:.infinity,alignment:message.authorId==user.id ? .trailing:.leading)
    }
    private func postCard(_ post:WallPost)->some View{
        VStack(alignment:.leading,spacing:6){
            if post.authorId != user.id {Text(post.name).font(.caption.bold())}
            Text(post.body).fixedSize(horizontal:false,vertical:true)
            HStack{Text(Date(timeIntervalSince1970:Double(post.createdAt)/1000),style:.time);Image(systemName:"clock").accessibilityLabel(t("Local only"))}.font(.caption2).foregroundStyle(.secondary)
            HStack(spacing:12){
                Button{act("like","",post.id)}label:{Label(String(post.likes),systemImage:post.liked ? "heart.fill":"heart").frame(minHeight:44)}.disabled(banned || post.authorId==user.id).accessibilityHint("First like transfers one point")
                Button{if expanded.contains(post.id){expanded.remove(post.id)}else{expanded.insert(post.id)}}label:{Label(String(post.comments.count),systemImage:"bubble.left").accessibilityLabel(t("Comments")+" "+String(post.comments.count)).frame(minHeight:44)}
            if !support && eligibleAge && channel != "family" && post.authorId != user.id && !banned{Button{votePost=post.id;voteReason=""}label:{Image(systemName:"flag").frame(minHeight:44)}.accessibilityLabel("Vote to ban")}
            }.font(.caption).buttonStyle(.borderless)
            if votePost==post.id{Text("Five eligible votes; each costs 1 point if activated.").font(.caption);TextField("Reason",text:$voteReason);Button("Confirm ban vote"){act("ban",voteReason,post.id);votePost=""}.disabled(voteReason.trimmingCharacters(in:.whitespacesAndNewlines).count<3)}
            if support{Text(accepted(post.id).isEmpty ? "Awaiting accepted answer":"Answered").font(.caption)}
            if expanded.contains(post.id){
                ForEach(post.comments){comment in VStack(alignment:.leading){Text(comment.name).font(.caption.bold());Text(comment.body);if support && accepted(post.id)==comment.id{Text("✓ Accepted answer").font(.caption.bold())}else if support && accepted(post.id).isEmpty && post.authorId==user.id && comment.authorId != user.id{Button("Accept answer · 1 point"){act("accept",comment.id,post.id)}}}.padding(8).frame(maxWidth:.infinity,alignment:.leading).background(.background,in:RoundedRectangle(cornerRadius:8))}
                HStack{
                    TextField(support ? "Answer":t("Comment"),text:Binding(get:{comments[post.id] ?? ""},set:{comments[post.id]=$0})).textFieldStyle(.roundedBorder)
                    Button(t("Send")){act("comment",comments[post.id] ?? "",post.id)}.disabled(banned || (comments[post.id] ?? "").trimmingCharacters(in:.whitespacesAndNewlines).isEmpty || (comments[post.id] ?? "").count>500)
                }
            }
        }.padding(8).frame(maxWidth:post.body.count>180 || expanded.contains(post.id) ? 600:420,alignment:.leading).background(post.authorId==user.id ? Color(uiColor:.systemGray4):Color(uiColor:.systemBackground),in:RoundedRectangle(cornerRadius:16)).frame(maxWidth:.infinity,alignment:post.authorId==user.id ? .trailing:.leading)
    }
    private func reload(){do{posts=try db.feed(user,channel);messages=try db.spaceMessages(user,channel)}catch{failed=true}}
    private func act(_ action:String,_ body:String,_ id:String=""){do{if action=="chat"{try db.sendSpaceMessage(user,channel,body)}else{try db.wallAction(user,channel,action,body,id)};reload();if action=="post" || action=="chat"{text=""};if action=="comment"{comments[id]=""}}catch{failed=true}}
}
