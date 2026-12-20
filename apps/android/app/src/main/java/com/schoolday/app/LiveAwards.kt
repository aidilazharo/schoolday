package com.schoolday.app
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.text.DateFormat
import java.util.Date
import java.util.UUID

internal val liveAwardModules=setOf("Rewards","Certificates","Portfolio","Career")
private val kinds=mapOf("Certificates" to "credentials","Portfolio" to "portfolio","Career" to "career")
private val statuses=mapOf("credentials" to listOf("recorded"),"portfolio" to listOf("planned","in_progress","completed"),"career" to listOf("planned","applied","interview","offer","closed"))
private const val root="/v1/auth/awards"
private data class Award(val id:String,val title:String,val organization:String,val details:String,val status:String)
private fun parseAward(r:JSONObject)=Award(r.getString("id"),r.getString("title"),r.getString("organization"),r.getString("details"),r.getString("status"))
@Composable internal fun LiveAwards(module:String,token:String,modifier:Modifier=Modifier,onBack:()->Unit){
 val kind=kinds[module]
 val scope=rememberCoroutineScope()
 var historyFilter by remember{mutableStateOf("All")}
 var wallet by remember{mutableStateOf<JSONObject?>(null)}
 var records by remember{mutableStateOf(emptyList<Award>())}
 var draft by remember{mutableStateOf<Award?>(null)}
 var delete by remember{mutableStateOf<String?>(null)}
 var loading by remember{mutableStateOf(true)}
 var busy by remember{mutableStateOf(false)}
 var error by remember{mutableStateOf("")}
 var revision by remember{mutableIntStateOf(0)}
 LaunchedEffect(module,token,revision){
  loading=true;error=""
  try{
   if(kind==null)wallet=LiveTransport.request(root+"/wallet",token=token)
   else{val a=LiveTransport.request(root+"/records",token=token).getJSONArray("records");records=(0 until a.length()).map{a.getJSONObject(it)}.filter{it.getString("kind")==kind}.map(::parseAward)}
  }catch(e:CancellationException){throw e}catch(e:Exception){error=e.message?:"Unable to load Awards"}finally{loading=false}
 }
 fun run(action:suspend ()->Unit){if(busy)return;busy=true;error="";scope.launch{try{action()}catch(e:CancellationException){throw e}catch(e:Exception){error=e.message?:"Unable to save record"}finally{busy=false}}}
 Column(modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
  TextButton(onClick=onBack,enabled=!busy){Text("‹ Awards")}
  Text(when(module){"Rewards"->"Wallet";"Certificates"->"Credentials";else->module},style=MaterialTheme.typography.headlineSmall)
  if(error.isNotBlank())Text(error,color=MaterialTheme.colorScheme.error)
  if(loading)CircularProgressIndicator()
  else if(kind==null){
   wallet?.let{w->
    Text(w.getInt("balance").toString()+" points",style=MaterialTheme.typography.headlineMedium)
    Text("Activity points · Non-cash, not redeemable.")
    LivePayments(token)
    Text("Recent activity",style=MaterialTheme.typography.titleMedium)
    val h=w.getJSONArray("history");val entries=(0 until h.length()).map{h.getJSONObject(it)}.sortedByDescending{it.getLong("created")}
    val earned=entries.sumOf{maxOf(0,it.getInt("delta"))};val lost=entries.sumOf{minOf(0,it.getInt("delta"))}
    Card(Modifier.fillMaxWidth()){Row(Modifier.padding(14.dp),horizontalArrangement=Arrangement.SpaceBetween){Column{Text("Earned");Text("+$earned",color=androidx.compose.ui.graphics.Color(0xFF16803D),style=MaterialTheme.typography.headlineSmall)};Column{Text("Spent / lost");Text(lost.toString(),color=MaterialTheme.colorScheme.error,style=MaterialTheme.typography.headlineSmall)}}}
    Text("Totals from recent activity only",style=MaterialTheme.typography.labelSmall)
    Row(horizontalArrangement=Arrangement.spacedBy(5.dp)){listOf("All","Earned","Spent / lost").forEach{f->FilterChip(selected=historyFilter==f,onClick={historyFilter=f},label={Text(f)})}}
    val filtered=entries.filter{historyFilter=="All"||(if(historyFilter=="Earned")it.getInt("delta")>0 else it.getInt("delta")<0)}
    if(filtered.isEmpty())Text("No matching activity.")
    filtered.groupBy{DateFormat.getDateInstance(DateFormat.MEDIUM).format(Date(it.getLong("created")))}.forEach{(day,rows)->
     Text(day,style=MaterialTheme.typography.labelLarge)
     Card(Modifier.fillMaxWidth()){Column(Modifier.padding(horizontal=12.dp)){rows.forEachIndexed{i,r->val d=r.getInt("delta");val kindName=r.getString("kind");val label=when(kindName){"welcome"->"Welcome points";"quiz"->"Startup quiz";else->"Tic-Tac-Toe"}
      Row(Modifier.fillMaxWidth().padding(vertical=12.dp),verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){Surface(shape=androidx.compose.foundation.shape.RoundedCornerShape(10.dp),color=MaterialTheme.colorScheme.surfaceVariant){Text(when(kindName){"quiz"->"?";"welcome"->"✦";else->"◇"},modifier=Modifier.padding(12.dp))};Spacer(Modifier.width(12.dp));Column(Modifier.weight(1f)){Text(label,style=MaterialTheme.typography.bodyLarge);Text(DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(r.getLong("created"))),style=MaterialTheme.typography.labelSmall)};Text((if(d>0)"+" else "")+d+" pts",color=if(d>0)androidx.compose.ui.graphics.Color(0xFF16803D) else if(d<0)MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface,style=MaterialTheme.typography.titleMedium)}
      if(i<rows.lastIndex)HorizontalDivider()
     }}}
    }
   }
  }else{
   Text(when(kind){"credentials"->"Private, self-reported qualifications and certificates. Not institution verified.";"portfolio"->"Private projects and achievements.";else->"Private career goals and application tracker."})
   Button(onClick={draft=Award(UUID.randomUUID().toString(),"","","",statuses.getValue(kind).first())},enabled=!busy){Text("Add record")}
   draft?.let{d->
    OutlinedTextField(d.title,{draft=d.copy(title=it.take(160))},label={Text(if(kind=="career")"Role or goal" else "Title")},modifier=Modifier.fillMaxWidth(),enabled=!busy)
    OutlinedTextField(d.organization,{draft=d.copy(organization=it.take(160))},label={Text(if(kind=="career")"Employer" else if(kind=="credentials")"Issuer" else "Organization")},modifier=Modifier.fillMaxWidth(),enabled=!busy)
    OutlinedTextField(d.details,{draft=d.copy(details=it.take(2000))},label={Text("Details")},modifier=Modifier.fillMaxWidth(),enabled=!busy)
    Text("Status")
    statuses.getValue(kind).forEach{s->Row{RadioButton(selected=d.status==s,onClick={draft=d.copy(status=s)},enabled=!busy);Text(s.replace('_',' '),modifier=Modifier.padding(top=12.dp))}}
    Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
     Button(onClick={run{val r=LiveTransport.request(root+"/save",JSONObject().put("id",d.id).put("kind",kind).put("title",d.title).put("organization",d.organization).put("details",d.details).put("status",d.status),token);val saved=parseAward(r.getJSONObject("record"));records=listOf(saved)+records.filter{it.id!=saved.id};draft=null}},enabled=!busy&&d.title.isNotBlank()){Text("Save")}
     TextButton(onClick={draft=null},enabled=!busy){Text("Cancel")}
    }
   }
   if(records.isEmpty())Text("No records yet.")
   records.forEach{r->Card(Modifier.fillMaxWidth()){Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){Text(r.title,style=MaterialTheme.typography.titleMedium);Text(r.organization);Text(r.details);Text(r.status.replace('_',' '));Row{TextButton(onClick={draft=r},enabled=!busy){Text("Edit")};TextButton(onClick={delete=r.id},enabled=!busy){Text("Delete")}}}}}
  }
  OutlinedButton(onClick={revision++},enabled=!busy&&!loading){Text("Refresh")}
 }
 delete?.let{id->AlertDialog(onDismissRequest={delete=null},title={Text("Delete private record?")},confirmButton={TextButton(onClick={delete=null;run{LiveTransport.request(root+"/delete",JSONObject().put("id",id),token);records=records.filter{it.id!=id};if(draft?.id==id)draft=null}}){Text("Delete")}},dismissButton={TextButton(onClick={delete=null}){Text("Cancel")}})}
}

// Session-scoped memory snapshot avoids writing other members' identities to disk.
private data class RankingSnapshot(val token:String,val data:JSONObject,val at:Long)
private var rankingSnapshot:RankingSnapshot?=null
@Composable internal fun AutomaticActivityLeaderboard(token:String,onBack:()->Unit){
 val scope=rememberCoroutineScope()
 var data by remember(token){val snapshot=rankingSnapshot;if(snapshot?.token!=token||System.currentTimeMillis()-(snapshot?.at?:0)>300000)rankingSnapshot=null;mutableStateOf(rankingSnapshot?.data)}
 var error by remember(token){mutableStateOf("")}
 var selected by remember(token){mutableStateOf<JSONObject?>(null)}
 LaunchedEffect(token){
  while(true){
   try{val next=LiveTransport.request(root+"/leaderboard",token=token);data=next;rankingSnapshot=RankingSnapshot(token,next,System.currentTimeMillis());selected?.let{old->val rows=next.getJSONArray("leaders");selected=(0 until rows.length()).map{rows.getJSONObject(it)}.firstOrNull{it.getString("id")==old.getString("id")}};error=""}
   catch(e:CancellationException){throw e}
   catch(e:Exception){if(e is LiveHttpError&&(e.status==401||e.status==403)){data=null;selected=null;rankingSnapshot=null};error=""}
   kotlinx.coroutines.delay(20000)
  }
 }
 val profile=selected
 androidx.activity.compose.BackHandler(enabled=profile!=null){selected=null}
 if(profile!=null){
  TextButton(onClick={selected=null}){Text("‹ Back to rankings")}
  Text(if(profile.optBoolean("publicProfile"))"Public profile" else "Ranking details",style=MaterialTheme.typography.titleLarge,modifier=Modifier.semantics { heading() })
  if(profile.optBoolean("publicProfile"))SchooldayPublicProfileContent(profile.getString("fullName"),profile.optInt("rank"),profile.optLong("points"),true)
  else{Text(profile.getString("fullName"));Text("Rank "+profile.optInt("rank")+" · "+profile.optLong("points")+" activity points")}
  return
 }
 TextButton(onClick=onBack){Text("‹ Awards")}
 Text("Top 10 rankings",style=MaterialTheme.typography.titleMedium,modifier=Modifier.semantics { heading() })
 if(error.isNotEmpty())Text(error,color=MaterialTheme.colorScheme.error)
 val ranking=data
 if(ranking==null)Text("Rankings will appear after the first sync.",style=MaterialTheme.typography.bodyMedium)
 else if(ranking!=null){
  if(!ranking.optBoolean("automatic"))Text("Automatic rankings require the updated API.")
  else {
   val rows=ranking.getJSONArray("leaders")
   if(rows.length()==0)Text("No ranked members yet.")
   for(n in 0 until rows.length()){
    val r=rows.getJSONObject(n)
    TextButton(onClick={selected=r;scope.launch{try{val fresh=LiveTransport.request(root+"/leaderboard/profile/"+r.getString("id"),token=token).getJSONObject("profile");if(selected?.optString("id")==r.optString("id"))selected=fresh}catch(e:CancellationException){throw e}catch(e:Exception){if(e is LiveHttpError&&(e.status==401||e.status==403)){selected=null;data=null}}}},modifier=Modifier.fillMaxWidth()){
     RankingRow(r)
    }
   }
  }
 }
}

@Composable private fun RankingRow(member: JSONObject) {
 val rank = member.getInt("rank")
 val name = member.getString("fullName")
 val points = member.getLong("points")
 val school = member.optJSONObject("primaryInstitution")
 if (LocalDensity.current.fontScale >= 1.30f) {
  Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
   Text(name, style = MaterialTheme.typography.titleMedium)
   Text("Rank $rank")
   if (school != null) GroupAvatar(liveInstitutionLogoChannel(school.optString("id")), institutionDisplayName(school.optString("name")), 36.dp)
   Text("$points points")
  }
 } else {
  Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
   Text(rank.toString(), modifier = Modifier.widthIn(min = 24.dp))
   Text(name, modifier = Modifier.weight(1f))
   Box(Modifier.width(42.dp), contentAlignment = Alignment.Center) {
    if (school != null) GroupAvatar(liveInstitutionLogoChannel(school.optString("id")), institutionDisplayName(school.optString("name")), 36.dp)
   }
   Text("$points pts", textAlign = androidx.compose.ui.text.style.TextAlign.End)
  }
 }
}
