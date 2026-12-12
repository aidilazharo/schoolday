package com.schoolday.app
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.LocalContext
import android.content.Intent
import android.net.Uri
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONObject
import org.json.JSONArray
import java.util.UUID

internal val liveLearnModules=setOf("Quiz","Courses","Materials","Assignments","Grades","Research")
private val kinds=mapOf("Courses" to "courses","Materials" to "resources","Assignments" to "tasks","Research" to "research")
private val states=mapOf("courses" to listOf("planned","studying","completed"),"resources" to listOf("saved","reviewed"),"tasks" to listOf("pending","in_progress","completed"),"research" to listOf("idea","researching","completed"))
private fun JSONArray.objects()=(0 until length()).map{getJSONObject(it)}
private fun JSONObject.institutions():String {val a=getJSONArray("institutions");return (0 until a.length()).map{institutionDisplayName(a.getString(it))}.joinToString(" · ").ifBlank{"No joined institutions"}}
@Composable internal fun LiveLeaderboard(token:String){
 val root="/v1/auth/awards/leaderboard"
 val scope=rememberCoroutineScope()
 var data by remember(token){mutableStateOf<JSONObject?>(null)}
 var profile by remember(token){mutableStateOf<JSONObject?>(null)}
 var error by remember{mutableStateOf("")}
 var busy by remember{mutableStateOf(false)}
 var consent by remember{mutableStateOf(false)}
 var revision by remember{mutableIntStateOf(0)}
 LaunchedEffect(token,revision){data=null;profile=null;error="";try{data=LiveTransport.request(root,token=token)}catch(e:CancellationException){throw e}catch(e:Exception){error=e.message?:"Rankings unavailable"}}
 fun run(action:suspend ()->Unit){if(busy)return;busy=true;error="";scope.launch{try{action()}catch(e:CancellationException){throw e}catch(e:Exception){error=e.message?:"Rankings unavailable"}finally{busy=false}}}
 Text(if(profile==null)"Top 5 rankings" else "Public profile",style=MaterialTheme.typography.titleLarge)
 if(error.isNotBlank())Text(error,color=MaterialTheme.colorScheme.error)
 val selected=profile
 if(selected!=null){
  TextButton(onClick={profile=null}){Text("‹ Rankings")}
  Text(selected.getString("fullName"),style=MaterialTheme.typography.headlineSmall)
  Text("Rank "+selected.getInt("rank")+" · "+selected.getLong("points")+" activity points")
  Text(selected.institutions());Text("Joined groups do not verify affiliation.",style=MaterialTheme.typography.bodySmall)
 }else data?.let{v->
  val leaders=v.getJSONArray("leaders").objects()
  if(leaders.isEmpty())Text("No participants yet.")
  leaders.forEach{r->OutlinedButton(onClick={run{profile=LiveTransport.request(root+"/profile/"+r.getString("id"),token=token).getJSONObject("profile")}},enabled=!busy,modifier=Modifier.fillMaxWidth()){
   Text(r.getInt("rank").toString(),modifier=Modifier.padding(end=12.dp));Column(Modifier.weight(1f)){Text(r.getString("fullName"));Text(r.institutions(),style=MaterialTheme.typography.bodySmall)};Text(r.getLong("points").toString()+" pts")
  }}
  Text("Optional: share your full name, activity points and joined institution names with signed-in members. Withdraw anytime.",style=MaterialTheme.typography.bodySmall)
  TextButton(onClick={if(v.getBoolean("enabled"))run{LiveTransport.request(root+"/visibility",JSONObject().put("enabled",false),token);revision++}else consent=true},enabled=!busy){Text(if(v.getBoolean("enabled"))"Leave rankings" else "Join rankings")}
 }
 if(profile==null&&data==null&&error.isBlank())CircularProgressIndicator()
 TextButton(onClick={revision++},enabled=!busy){Text("Refresh rankings")}
 if(consent)AlertDialog(onDismissRequest={consent=false},title={Text("Join rankings?")},text={Text("Share your full name, total activity points and joined institution names with signed-in Schoolday members.")},confirmButton={TextButton(onClick={consent=false;run{LiveTransport.request(root+"/visibility",JSONObject().put("enabled",true),token);revision++}}){Text("Join")}},dismissButton={TextButton(onClick={consent=false}){Text("Cancel")}})
 HorizontalDivider()
}
@Composable internal fun LiveLearning(module:String,token:String,modifier:Modifier=Modifier,onBack:()->Unit,onQuiz:()->Unit){
 val root="/v1/auth/learn";val kind=kinds[module];val context=LocalContext.current
 val scope=rememberCoroutineScope()
 var data by remember{mutableStateOf<JSONObject?>(null)}
 var draft by remember{mutableStateOf<JSONObject?>(null)}
 var delete by remember{mutableStateOf<String?>(null)}
 var revision by remember{mutableIntStateOf(0)}
 var error by remember{mutableStateOf("")}
 var busy by remember{mutableStateOf(false)}
 var loading by remember{mutableStateOf(true)}
 LaunchedEffect(module,token,revision){loading=true;error="";try{data=LiveTransport.request(root+(if(kind==null)"/progress" else "/records"),token=token)}catch(e:CancellationException){throw e}catch(e:Exception){error=e.message?:"Learning unavailable"}finally{loading=false}}
 fun run(action:suspend ()->Unit){if(busy)return;busy=true;error="";scope.launch{try{action()}catch(e:CancellationException){throw e}catch(e:Exception){error=e.message?:"Unable to save"}finally{busy=false}}}
 fun field(k:String,v:String){draft=draft?.let{JSONObject(it.toString()).put(k,v)}}
 Column(modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
  TextButton(onClick=onBack){Text("‹ Learn")}
  Text(when(module){"Quiz"->"Assessments";"Materials"->"Resources";"Assignments"->"Tasks";"Grades"->"Progress";else->module},style=MaterialTheme.typography.headlineSmall)
  if(error.isNotBlank())Text(error,color=MaterialTheme.colorScheme.error)
  if(module=="Quiz"){Button(onClick=onQuiz){Text("General knowledge quiz")};SubjectPractice()}
  if(loading)CircularProgressIndicator()
  else if(kind==null)data?.let{v->
   val attempts=v.getLong("attempts");val correct=v.getLong("correct")
   Text("$correct correct out of $attempts attempts · "+v.getLong("quizPoints")+" quiz points")
   if(attempts>0)Text("Accuracy: "+(100.0*correct/attempts).toInt()+"%")
   if(module=="Grades")v.getJSONArray("counts").objects().forEach{r->Text(r.getString("kind")+": "+r.getInt("done")+"/"+r.getInt("total"));LinearProgressIndicator(progress={r.getInt("done").toFloat()/r.getInt("total").coerceAtLeast(1)},modifier=Modifier.fillMaxWidth())}
   Text("Recent quiz attempts",style=MaterialTheme.typography.titleMedium)
   v.getJSONArray("history").objects().forEach{r->Text((if(r.getBoolean("correct"))"Correct" else "Incorrect")+" · "+r.getInt("delta")+" point · "+java.text.DateFormat.getDateTimeInstance().format(java.util.Date(r.getLong("created"))))}
  }else{
   Text("Private personal learning records. Not official school records.")
   Button(onClick={draft=JSONObject().put("id",UUID.randomUUID().toString()).put("kind",kind).put("title","").put("subject","").put("notes","").put("link","").put("dueDate","").put("status",states.getValue(kind).first())},enabled=!busy){Text("Add record")}
   draft?.let{d->
    listOf(Triple("title","Title",160),Triple("subject","Subject",160),Triple("notes","Notes",4000),Triple("link","HTTPS resource or reference",2048),Triple("dueDate","Due date (YYYY-MM-DD)",10)).forEach{(k,label,max)->OutlinedTextField(d.optString(k),{field(k,it.take(max))},label={Text(label)},modifier=Modifier.fillMaxWidth(),enabled=!busy)}
    states.getValue(kind).forEach{s->Row{RadioButton(selected=d.optString("status")==s,onClick={field("status",s)},enabled=!busy);Text(s.replace('_',' '),modifier=Modifier.padding(top=12.dp))}}
    Row{Button(onClick={run{LiveTransport.request(root+"/save",d,token);draft=null;revision++}},enabled=!busy&&d.optString("title").isNotBlank()){Text("Save")};TextButton(onClick={draft=null},enabled=!busy){Text("Cancel")}}
   }
   val records=data?.getJSONArray("records")?.objects()?.filter{it.getString("kind")==kind}.orEmpty()
   if(records.isEmpty())Text("No records yet.")
   records.forEach{r->Card(Modifier.fillMaxWidth()){Column(Modifier.padding(12.dp)){Text(r.getString("title"),style=MaterialTheme.typography.titleMedium);Text(r.getString("subject")+" · "+r.getString("status").replace('_',' '));if(r.getString("dueDate").isNotBlank())Text("Due "+r.getString("dueDate"));Text(r.getString("notes"));val link=r.getString("link");if(link.startsWith("https://"))TextButton(onClick={try{context.startActivity(Intent(Intent.ACTION_VIEW,Uri.parse(link)))}catch(_:Exception){error="Unable to open link"}}){Text("Open external resource")};Row{TextButton(onClick={draft=JSONObject(r.toString())},enabled=!busy){Text("Edit")};TextButton(onClick={delete=r.getString("id")},enabled=!busy){Text("Delete")}}}}}
  }
  TextButton(onClick={revision++},enabled=!busy&&!loading){Text("Refresh")}
 }
 delete?.let{id->AlertDialog(onDismissRequest={delete=null},title={Text("Delete private record?")},confirmButton={TextButton(onClick={delete=null;run{LiveTransport.request(root+"/delete",JSONObject().put("id",id),token);draft=null;revision++}}){Text("Delete")}},dismissButton={TextButton(onClick={delete=null}){Text("Cancel")}})}
}

@Composable private fun SubjectPractice(){
 var pack by remember{mutableStateOf<JSONObject?>(null)}
 var error by remember{mutableStateOf("")}
 var level by remember{mutableIntStateOf(1)}
 var subject by remember{mutableStateOf("Matematik")}
 var index by remember{mutableIntStateOf(0)}
 var answer by remember{mutableStateOf("")}
 var yearsOpen by remember{mutableStateOf(false)}
 var subjectsOpen by remember{mutableStateOf(false)}
 LaunchedEffect(Unit){try{pack=LiveTransport.request("/v1/quiz/subject-practice")}catch(e:CancellationException){throw e}catch(_:Exception){error="Subject practice unavailable."}}
 Text("School subject practice",style=MaterialTheme.typography.titleLarge)
 Text("Choose your actual school year. Practice does not change points.")
 if(error.isNotEmpty())Text(error)
 pack?.let{p->
  val levels=p.getJSONArray("levels").objects()
  val available=p.getJSONArray("questions").objects().filter{it.getInt("minLevel")<=level&&it.getInt("maxLevel")>=level}
  val subjects=available.map{it.getString("subject")}.distinct().sorted()
  Box{OutlinedButton(onClick={yearsOpen=true}){Text(levels.first{it.getInt("id")==level}.getString("label"))};DropdownMenu(expanded=yearsOpen,onDismissRequest={yearsOpen=false}){levels.forEach{l->DropdownMenuItem(text={Text(l.getString("label")+" (age "+l.getInt("typicalAge")+")")},onClick={level=l.getInt("id");subject="Matematik";index=0;answer="";yearsOpen=false})}}}
  Box{OutlinedButton(onClick={subjectsOpen=true}){Text(subject)};DropdownMenu(expanded=subjectsOpen,onDismissRequest={subjectsOpen=false}){subjects.forEach{s->DropdownMenuItem(text={Text(s)},onClick={subject=s;index=0;answer="";subjectsOpen=false})}}}
  val qs=available.filter{it.getString("subject")==subject}
  if(qs.isNotEmpty()){
   val q=qs[index%qs.size]
   Text((index%qs.size+1).toString()+"/"+qs.size)
   Text(q.getString("prompt"),style=MaterialTheme.typography.titleMedium)
   q.getJSONArray("options").objects().forEach{o->OutlinedButton(onClick={answer=o.getString("id")},enabled=answer.isEmpty(),modifier=Modifier.fillMaxWidth()){Text(o.getString("text"))}}
   if(answer.isNotEmpty()){Text((if(answer==q.getString("correctAnswer"))"Correct! " else "Not quite. ")+q.getString("explanation"));TextButton(onClick={index++;answer=""}){Text("Next question")}}
  }
 }
 HorizontalDivider()
}
