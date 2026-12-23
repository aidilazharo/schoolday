package com.schoolday.app
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import android.content.Intent
import android.net.Uri
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.text.DateFormat
import java.util.Date
import java.util.UUID

internal val liveMeModules=setOf("FamilyControls","Security","Support")
private const val root="/v1/auth/me"
private const val privacyPath=root+"/privacy/requests"
private fun privacyLabel(kind:String)=if(kind=="delete")"Request account deletion" else "Request data export"
private fun privacyExplanation(kind:String)=if(kind=="delete")"Schoolday will review the request. This does not immediately delete your account." else "Schoolday will review the request and contact you to arrange secure delivery."
private fun privacyStatus(status:String)=when(status){"submitted"->"Submitted";"in_review"->"In review";"closed"->"Closed";else->"Unknown status"}
private val diagnosticAreas=linkedMapOf("startup" to "Startup","sign_in" to "Sign-in","navigation" to "Navigation","notifications" to "Notifications","other" to "Other")
private val diagnosticSymptoms=linkedMapOf("not_loading" to "Does not load","slow" to "Slow or unresponsive","unexpected" to "Unexpected behaviour","unavailable" to "Unavailable")
private val categories=listOf("technical","safety","account","privacy","feedback")
@Composable internal fun LiveMe(module:String,token:String,modifier:Modifier=Modifier,onBack:()->Unit){
 val scope=rememberCoroutineScope()
 val context=LocalContext.current
 var data by remember{mutableStateOf<JSONObject?>(null)}
 var email by remember{mutableStateOf("")}
 var category by remember{mutableStateOf("technical")}
 var subject by remember{mutableStateOf("")}
 var details by remember{mutableStateOf("")}
 var ticketId by remember{mutableStateOf("")}
 var diagnosticArea by remember(token,module){mutableStateOf("")}
 var diagnosticSymptom by remember(token,module){mutableStateOf("")}
 var diagnosticConsent by remember(token,module){mutableStateOf(false)}
 var diagnosticId by remember(token,module){mutableStateOf("")}
 fun resetDiagnosticSelection(){diagnosticConsent=false;diagnosticId=""}
 fun clearDiagnostic(){diagnosticArea="";diagnosticSymptom="";resetDiagnosticSelection()}
 var loading by remember{mutableStateOf(true)}
 var busy by remember{mutableStateOf(false)}
 var error by remember{mutableStateOf("")}
 var notice by remember{mutableStateOf("")}
 var revision by remember{mutableIntStateOf(0)}
 var revoke by remember(token,module){mutableStateOf(false)}
 var privacy by remember(token,module){mutableStateOf<JSONObject?>(null)}
 var privacyConfirmation by remember(token,module){mutableStateOf<String?>(null)}
 fun date(n:Long)=DateFormat.getDateTimeInstance().format(Date(n))
 fun open(uri:String){try{context.startActivity(Intent(Intent.ACTION_VIEW,Uri.parse(uri)))}catch(_:Exception){error="Unable to open link"}}
 LaunchedEffect(module,token,revision){
  loading=true;error="";data=null;privacy=null
  try{
   data=LiveTransport.request(root+when(module){"FamilyControls"->"/family";"Security"->"/settings";else->"/support"},token=token)
   if(module=="Support"&&data?.opt("diagnosticsAvailable")!=true)clearDiagnostic()
   if(module=="Security")try{privacy=LiveTransport.request(privacyPath,token=token)}
   catch(e:CancellationException){throw e}catch(_:Exception){/* Keep policy and contact fallback for older servers. */}
  }
  catch(e:CancellationException){throw e}catch(e:Exception){clearDiagnostic();error=e.message?:"Unable to load account settings"}finally{loading=false}
 }
 fun run(action:suspend ()->Unit){if(busy)return;busy=true;error="";notice="";scope.launch{try{action();revision++}catch(e:CancellationException){throw e}catch(e:Exception){error=e.message?:"Request failed"}finally{busy=false}}}
 fun respond(id:String,action:String){run{LiveTransport.request(root+"/family/respond",JSONObject().put("id",id).put("action",action),token);if(action=="accept")notice="Sharing enabled for 30 days."}}
 Column(modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
  TextButton(onClick=onBack,enabled=!busy){Text("‹ Me")}
  Text(when(module){"FamilyControls"->"Family";"Security"->"Settings";else->"Help & safety"},style=MaterialTheme.typography.headlineSmall)
  if(error.isNotBlank())Text(error,color=MaterialTheme.colorScheme.error)
  if(notice.isNotBlank())Text(notice)
  if(module=="FamilyControls"){
   Text("Invite another adult to share joined institution names for 30 days. They must accept in Schoolday. No messages, grades, points or device control are shared. No email is sent.")
   OutlinedTextField(email,{email=it.take(254)},label={Text("Family member email")},singleLine=true,modifier=Modifier.fillMaxWidth(),enabled=!busy)
   Button(onClick={run{LiveTransport.request(root+"/family/invite",JSONObject().put("email",email),token);email="";notice="Request saved. Ask your family member to open Family in Schoolday."}},enabled=!busy&&email.isNotBlank()){Text("Send request")}
   Text("Family requests",style=MaterialTheme.typography.titleMedium)
   val links=data?.optJSONArray("links")
   if(loading)CircularProgressIndicator() else if(links==null||links.length()==0)Text("No family requests yet.") else for(i in 0 until links.length()){
    val r=links.getJSONObject(i);val id=r.getString("id");val outgoing=r.getBoolean("outgoing");val status=r.getString("status");val contact=r.getString("contact")
    Card(Modifier.fillMaxWidth()){Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
     Text(r.optString("name").ifBlank{contact},style=MaterialTheme.typography.titleMedium)
     Text((if(outgoing)"Sent" else "Received")+" · "+status)
     if(status in listOf("pending","accepted"))Text("Expires "+date(r.getLong("expiresAt")))
     if(!outgoing&&status=="pending"){Text("Accepting shares your joined institution names with "+contact+" for 30 days.");Row{TextButton(onClick={respond(id,"accept")},enabled=!busy){Text("Accept sharing")};TextButton(onClick={respond(id,"decline")},enabled=!busy){Text("Decline")}}}
     if(outgoing&&status=="accepted"){Text("Shared institutions");val institutions=r.getJSONArray("institutions");if(institutions.length()==0)Text("No active memberships shared.");for(j in 0 until institutions.length())Text(institutions.getString(j))}
     if(status in listOf("pending","accepted"))TextButton(onClick={respond(id,"revoke")},enabled=!busy){Text(if(status=="accepted")"Stop sharing" else "Cancel request")}
    }}
   }
  }else if(module=="Security"){
   Text("Login sessions last 30 days after verification. Never share your login code.")
   Text("Active sessions",style=MaterialTheme.typography.titleMedium)
   val sessions=data?.optJSONArray("sessions")
   if(loading)CircularProgressIndicator() else if(sessions!=null){
    Text(sessions.length().toString()+" active sessions")
    var other=false
    for(i in 0 until sessions.length()){val r=sessions.getJSONObject(i);val current=r.getBoolean("current");if(!current)other=true;Text((if(current)"This session" else "Other session")+" · Expires "+date(r.getLong("expiresAt")))}
    Button(onClick={revoke=true},enabled=!busy&&other){Text("Sign out other sessions")}
   }
   Text("Privacy and account data",style=MaterialTheme.typography.titleMedium)
   Text("Schoolday reviews these requests. Submitting a request does not immediately delete your account or download your data.")
   val privacyRequests=privacy?.optJSONArray("requests")
   if(privacyRequests!=null){
    OutlinedButton(onClick={privacyConfirmation="export"},enabled=!busy){Text(privacyLabel("export"))}
    OutlinedButton(onClick={privacyConfirmation="delete"},enabled=!busy){Text(privacyLabel("delete"))}
    for(i in 0 until privacyRequests.length()){
     val r=privacyRequests.getJSONObject(i)
     Text(privacyLabel(r.getString("kind"))+" · "+privacyStatus(r.getString("status"))+" · "+date(r.getLong("created")))
     Text("Reference: "+r.getString("reference"),style=MaterialTheme.typography.bodySmall)
    }
   }else if(!loading)TextButton(onClick={open("mailto:cs@schoolday.my")}){Text("In-app requests unavailable. Contact support.")}
   BasicProfileCopy(token)
   TextButton(onClick={open("https://schoolday.my/privacy/")}){Text("Privacy policy")}
  }else{
   Text("For immediate danger, contact local emergency services. Do not include passwords, login codes, NRIC or private messages.")
   TextButton(onClick={open("mailto:cs@schoolday.my")}){Text("Contact cs@schoolday.my")}
   Text("Requests are stored privately for review; this is not a live emergency or moderation service.")
   if(!loading&&data?.opt("diagnosticsAvailable")==true){
    Text("Private technical diagnostic",style=MaterialTheme.typography.titleMedium)
    Text("Choose labels yourself. No logs, messages, device identifiers or attachments are collected.")
    Text("Area")
    diagnosticAreas.forEach{(value,label)->Row{RadioButton(selected=diagnosticArea==value,onClick={diagnosticArea=value;resetDiagnosticSelection()},enabled=!busy);Text(label,modifier=Modifier.padding(top=12.dp))}}
    Text("Symptom")
    diagnosticSymptoms.forEach{(value,label)->Row{RadioButton(selected=diagnosticSymptom==value,onClick={diagnosticSymptom=value;resetDiagnosticSelection()},enabled=!busy);Text(label,modifier=Modifier.padding(top=12.dp))}}
    val complete=diagnosticArea in diagnosticAreas&&diagnosticSymptom in diagnosticSymptoms
    Text("Preview: Platform: Android; Area: "+(diagnosticAreas[diagnosticArea]?:"Not selected")+"; Symptom: "+(diagnosticSymptoms[diagnosticSymptom]?:"Not selected")+".")
    Row{Checkbox(checked=diagnosticConsent,onCheckedChange={diagnosticConsent=it},enabled=!busy&&complete);Text("Send these diagnostic labels to Schoolday support",modifier=Modifier.padding(top=12.dp))}
    Button(onClick={
     if(!busy&&!loading&&data?.opt("diagnosticsAvailable")==true&&complete&&diagnosticConsent){
      if(diagnosticId.isEmpty())diagnosticId=UUID.randomUUID().toString()
      val request=JSONObject().put("id",diagnosticId).put("diagnostic",JSONObject().put("platform","android").put("area",diagnosticArea).put("symptom",diagnosticSymptom).put("consent",true))
      run{val r=LiveTransport.request(root+"/support/create",request,token);clearDiagnostic();notice="Private diagnostic submitted. Reference: "+r.getString("reference")}
     }
    },enabled=!busy&&complete&&diagnosticConsent){Text("Submit private diagnostic")}
   }
   Text("Category")
   categories.forEach{c->Row{RadioButton(selected=category==c,onClick={category=c},enabled=!busy);Text(c,modifier=Modifier.padding(top=12.dp))}}
   OutlinedTextField(subject,{subject=it.take(160)},label={Text("Subject")},modifier=Modifier.fillMaxWidth(),enabled=!busy)
   OutlinedTextField(details,{details=it.take(2000)},label={Text("Description")},modifier=Modifier.fillMaxWidth(),enabled=!busy)
   Button(onClick={if(ticketId.isEmpty())ticketId=UUID.randomUUID().toString();run{val r=LiveTransport.request(root+"/support/create",JSONObject().put("id",ticketId).put("category",category).put("subject",subject).put("details",details),token);notice="Request recorded. Reference: "+r.getString("reference");subject="";details="";ticketId=""}},enabled=!busy&&subject.isNotBlank()&&details.isNotBlank()){Text("Submit request")}
   Text("My requests",style=MaterialTheme.typography.titleMedium)
   val tickets=data?.optJSONArray("requests")
   if(loading)CircularProgressIndicator() else if(tickets==null||tickets.length()==0)Text("No support requests yet.") else for(i in 0 until tickets.length()){
    val r=tickets.getJSONObject(i);Card(Modifier.fillMaxWidth()){Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){Text(r.getString("subject"),style=MaterialTheme.typography.titleMedium);Text(r.getString("category")+" · "+r.getString("status")+" · "+date(r.getLong("created")));Text(r.getString("details"));Text("Reference: "+r.getString("id"),style=MaterialTheme.typography.bodySmall)}}
   }
  }
  OutlinedButton(onClick={revision++},enabled=!busy&&!loading){Text("Refresh")}
 }
 privacyConfirmation?.let{kind->
  AlertDialog(onDismissRequest={privacyConfirmation=null},title={Text(privacyLabel(kind)+"?")},
   text={Text(privacyExplanation(kind))},
   confirmButton={TextButton(onClick={privacyConfirmation=null;run{
    val r=LiveTransport.request(privacyPath,JSONObject().put("kind",kind).put("confirmed",true),token)
    notice=(if(r.getBoolean("alreadyOpen"))"A request is already open." else "Request submitted for review.")+" Reference: "+r.getJSONObject("request").getString("reference")
   }}){Text("Submit request")}},
   dismissButton={TextButton(onClick={privacyConfirmation=null}){Text("Cancel")}})
 }
 if(revoke)AlertDialog(onDismissRequest={revoke=false},title={Text("Sign out every other session?")},confirmButton={TextButton(onClick={revoke=false;run{val r=LiveTransport.request(root+"/sessions/revoke-others",JSONObject(),token);notice="Revoked "+r.getInt("revoked")+" other sessions."}}){Text("Sign out others")}},dismissButton={TextButton(onClick={revoke=false}){Text("Cancel")}})
}

@Composable private fun BasicProfileCopy(token:String){
 val path=root+"/privacy/profile-copy"
 val scope=rememberCoroutineScope()
 val context=LocalContext.current
 val lifecycle=generateSequence(context){(it as? android.content.ContextWrapper)?.baseContext}
  .filterIsInstance<androidx.lifecycle.LifecycleOwner>().firstOrNull()?.lifecycle
 var available by remember(token){mutableStateOf(false)}
 var challenge by remember(token){mutableStateOf<JSONObject?>(null)}
 var profile by remember(token){mutableStateOf<JSONObject?>(null)}
 var code by remember(token){mutableStateOf("")}
 var error by remember(token){mutableStateOf("")}
 var busy by remember(token){mutableStateOf(false)}
 var confirm by remember(token){mutableStateOf(false)}
 var epoch by remember(token){mutableIntStateOf(0)}
 fun clear(){epoch++;challenge=null;profile=null;code="";error="";confirm=false}
 LaunchedEffect(token){
  try{available=LiveTransport.request(path,token=token).optBoolean("available")}
  catch(e:CancellationException){throw e}catch(_:Exception){available=false}
 }
 DisposableEffect(lifecycle,token){
  val observer=androidx.lifecycle.LifecycleEventObserver{_,event->if(event==androidx.lifecycle.Lifecycle.Event.ON_STOP)clear()}
  lifecycle?.addObserver(observer);onDispose{lifecycle?.removeObserver(observer)}
 }
 fun run(action:suspend (Int)->Unit){
  if(busy)return
  val captured=epoch;busy=true;error=""
  scope.launch{try{action(captured)}catch(e:CancellationException){throw e}catch(e:Exception){
   if(captured==epoch){error=e.message?:"Unable to show profile copy.";code=""}
  }finally{busy=false}}
 }
 if(!available)return
 Text("Basic profile copy",style=MaterialTheme.typography.titleMedium)
 Text("View your account ID, name, registered email and creation date. For a broader export, submit a request for review.")
 if(error.isNotBlank())Text(error,color=MaterialTheme.colorScheme.error)
 if(challenge==null&&profile==null)OutlinedButton(onClick={confirm=true},enabled=!busy){Text("Send verification code")}
 challenge?.let{r->
  Text("Use the code sent to your registered email before "+DateFormat.getTimeInstance().format(Date(r.getLong("expiresAt")))+".")
  OutlinedTextField(code,{code=it.filter{c->c in '0'..'9'}.take(6)},label={Text("Profile copy code")},singleLine=true,enabled=!busy)
  Button(onClick={run{captured->
   val result=LiveTransport.request(path+"/verify",JSONObject().put("requestId",r.getString("requestId")).put("code",code),token)
   if(captured==epoch){clear();profile=result.getJSONObject("profile")}
  }},enabled=!busy&&code.length==6){Text("View basic profile")}
  TextButton(onClick={clear()},enabled=!busy){Text("Cancel")}
 }
 profile?.let{p->
  Text("Account ID: "+p.getString("accountId"));Text("Full name: "+p.getString("fullName"))
  Text("Registered email: "+p.getString("email"));Text("Created: "+DateFormat.getDateTimeInstance().format(Date(p.getLong("created"))))
  TextButton(onClick={clear()}){Text("Hide profile copy")}
 }
 if(confirm)AlertDialog(onDismissRequest={confirm=false},title={Text("Send verification code?")},text={Text("A one-time code will be sent to the email registered to this account.")},
  confirmButton={TextButton(onClick={confirm=false;run{captured->
   val result=LiveTransport.request(path+"/start",JSONObject().put("confirmed",true),token)
   if(captured==epoch)challenge=result
  }}){Text("Send code")}},dismissButton={TextButton(onClick={confirm=false}){Text("Cancel")}})
}
