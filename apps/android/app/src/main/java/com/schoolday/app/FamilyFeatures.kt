package com.schoolday.app

import android.graphics.Bitmap
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.print.PrintHelper
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.UUID

private object FeatureQuery {
    const val children="SELECT u.id,u.name,d.age,p.balance,COALESCE(q.enabled,0) FROM family_links f JOIN users u ON u.id=f.child_id JOIN demographics d ON d.user_id=u.id JOIN points_accounts p ON p.user_id=u.id LEFT JOIN quiz_permissions q ON q.child_id=u.id JOIN roles r ON r.user_id=f.parent_id AND r.role='Parent' WHERE f.parent_id=? AND d.age<18 ORDER BY d.age"
    const val parents="SELECT u.name FROM family_links f JOIN users u ON u.id=f.parent_id WHERE f.child_id=? ORDER BY u.name"
    const val quiz="SELECT q.id,q.prompt,q.a,q.b,q.c,q.d,COALESCE(t.status,''),CASE WHEN d.age<18 THEN COALESCE(p.enabled,0) ELSE 0 END FROM demographics d JOIN quiz_questions q ON d.age BETWEEN q.min_age AND q.max_age LEFT JOIN quiz_attempts t ON t.user_id=d.user_id AND t.question_id=q.id LEFT JOIN quiz_permissions p ON p.child_id=d.user_id WHERE d.user_id=? ORDER BY q.id"
    const val activity="SELECT reason,delta FROM point_activity WHERE user_id=? ORDER BY created_at DESC,id DESC"
    const val requests="SELECT r.actor,r.target,r.kind,r.status,u.name FROM identity_requests r JOIN users u ON u.id=CASE WHEN r.actor=? THEN r.target ELSE r.actor END WHERE r.actor=? OR r.target=?"
    const val avatar="SELECT style FROM avatars WHERE user_id=?"
    const val token="SELECT token FROM identity_tokens WHERE user_id=?"
    const val age="SELECT age FROM demographics WHERE user_id=?"
    const val resolve="SELECT user_id FROM identity_tokens WHERE token=?"
}
@Composable fun FamilyFeatures(db:LocalDatabase,user:Account,screen:String,guardianContext:Boolean=true,onChange:()->Unit={}){
 val context=LocalContext.current
 val clipboard=LocalClipboardManager.current
 val scope=rememberCoroutineScope()
 var revision by remember{mutableStateOf(0)}
 var busy by remember{mutableStateOf(false)}
 var feedback by remember{mutableStateOf("")}
 var confirm by remember{mutableStateOf<Pair<String,()->Unit>?>(null)}
 fun rows(sql:String,vararg args:String):List<List<String>>{revision;return runCatching{db.rows(sql,*(if(args.isEmpty())arrayOf(user.id) else args))}.getOrDefault(emptyList())}
 val balance=runCatching{db.points(user)}.getOrDefault(0)
 val age=rows(FeatureQuery.age).firstOrNull()?.firstOrNull()?.toIntOrNull()?:0
 val kids=if(guardianContext)rows(FeatureQuery.children) else emptyList()
 val token=rows(FeatureQuery.token).firstOrNull()?.firstOrNull()?:""
 val payload="schoolday:identity:v1:"+token
 val current=rows(FeatureQuery.avatar).firstOrNull()?.firstOrNull()?:"initials"
 val styles=listOf("initials","star","leaf","book","cat","rocket")
 val icons=listOf("Aa","★","❋","▤","🐱","🚀")
 var choice by remember{mutableStateOf(current)}
 var showQR by remember{mutableStateOf(false)}
 var child by remember{mutableStateOf("")}
 var amount by remember{mutableStateOf("10")}
 var purpose by remember{mutableStateOf("friend")}
 var code by remember{mutableStateOf("")}
 fun act(kind:String,target:String="",n:Int=0,value:String=""){
  if(busy)return
  busy=true
  scope.launch{
   try{withContext(Dispatchers.IO){db.writableDatabase.execSQL("INSERT INTO feature_actions VALUES(?,?,?,?,?,?,?)",arrayOf(UUID.randomUUID().toString(),user.id,kind,target,n,value,System.currentTimeMillis()))};revision++;onChange();feedback="Saved locally."}
   catch(e:kotlinx.coroutines.CancellationException){throw e}
   catch(e:Exception){feedback="Action rejected. Check permissions, balance or answer."}
   finally{busy=false}
  }
 }
 fun consent(r:List<String>,kind:String){if(busy)return;busy=true;scope.launch{try{withContext(Dispatchers.IO){db.writableDatabase.execSQL("INSERT INTO adult_consent_events(id,parent_id,adult_id,actor_id,kind) VALUES(?,?,?,?,?)",arrayOf(UUID.randomUUID().toString(),r[0],r[1],user.id,kind))};revision++;onChange();feedback="Consent updated locally."}catch(e:kotlinx.coroutines.CancellationException){throw e}catch(e:Exception){feedback="Consent action rejected."}finally{busy=false}}}
 fun ask(message:String,action:()->Unit){confirm=message to action}
 val bitmap=remember(token){if(token.isBlank())null else runCatching{
  val matrix=QRCodeWriter().encode(payload,BarcodeFormat.QR_CODE,300,300)
  val pixels=IntArray(matrix.width*matrix.height){j->if(matrix[j%matrix.width,j/matrix.width])android.graphics.Color.BLACK else android.graphics.Color.WHITE}
  Bitmap.createBitmap(pixels,matrix.width,matrix.height,Bitmap.Config.ARGB_8888)
 }.getOrNull()}
 Column(verticalArrangement=Arrangement.spacedBy(10.dp)){
 if(screen=="Rewards"){
  Text("Points balance",style=MaterialTheme.typography.titleMedium);Text(balance.toString(),style=MaterialTheme.typography.headlineLarge)
  if(age>=18){Text("Buy points",style=MaterialTheme.typography.titleMedium);Text("Demo only · No real payment")
   listOf(100,200,500).forEach{n->Button(onClick={ask("Simulate purchase?"){act("buy","",n)}},enabled=!busy,modifier=Modifier.fillMaxWidth()){Text(n.toString()+" points · RM "+n/10)}}
  }
  if(kids.isNotEmpty()){Text("Transfer to children",style=MaterialTheme.typography.titleMedium)
   FeaturePicker("Child",kids.map{it[0] to (it[1]+" · "+it[3]+" points")},child,{child=it})
   OutlinedTextField(amount,{amount=it},label={Text("Points")},modifier=Modifier.fillMaxWidth())
   Button(onClick={val n=amount.toIntOrNull()?:0;ask("Transfer "+n+" points?"){act("transfer",child,n)}},enabled=!busy&&child.isNotEmpty()&&(amount.toIntOrNull()?:0) in 1..balance){Text("Transfer points")}
  }
  Text("Activity",style=MaterialTheme.typography.titleMedium);rows(FeatureQuery.activity).forEach{r->Text(r[0]+" · "+r[1])}
 }
 if(screen=="Profile"){
  Text("Avatar",style=MaterialTheme.typography.titleMedium);Text(icons[styles.indexOf(choice).coerceAtLeast(0)],style=MaterialTheme.typography.headlineLarge)
  FeaturePicker("Avatar",styles.mapIndexed{j,v->v to icons[j]},choice,{choice=it})
  Text("10 points will be deducted. Balance: "+balance)
  Button(onClick={ask("Deduct 10 points?"){act("avatar","",0,choice)}},enabled=!busy&&choice!=current&&balance>=10){Text("Save avatar · 10 points")}
  HorizontalDivider();Text("QR identity",style=MaterialTheme.typography.titleMedium)
  Button(onClick={showQR=!showQR}){Text(if(showQR)"Hide QR" else "Show QR")}
  if(showQR){bitmap?.let{Image(it.asImageBitmap(),"Schoolday QR identity",Modifier.widthIn(max=240.dp).fillMaxWidth().aspectRatio(1f));Button(onClick={PrintHelper(context).apply{scaleMode=PrintHelper.SCALE_MODE_FIT}.printBitmap("Schoolday identity",it)}){Text("Print QR")}};Button(onClick={clipboard.setText(AnnotatedString(payload))}){Text("Copy identity code")}}
  Text("Local demo identifier, not proof of identity.")
  FeaturePicker("Use identity",listOf("friend" to "Friend request","parent" to "Parent link request","attendance" to "Demo attendance"),purpose,{purpose=it})
  OutlinedTextField(code,{code=it},label={Text("Paste scanned QR identity")},modifier=Modifier.fillMaxWidth())
  Button(onClick={val prefix="schoolday:identity:v1:";val value=code.trim().removePrefix(prefix);val target=if(code.trim().startsWith(prefix))rows(FeatureQuery.resolve,value).firstOrNull()?.firstOrNull() else null;if(target==null)feedback="Unknown identity" else act(purpose,target,0,value)},enabled=!busy&&code.isNotBlank()){Text("Continue")}
  Text("Parent requests require verification. Staff-only attendance is a demo.")
  rows(FeatureQuery.requests,user.id,user.id,user.id).forEach{r->Text(r[4]+" · "+r[2]+" · "+r[3]);if(r[1]==user.id&&r[2]=="friend"&&r[3]=="pending")Button(onClick={act("accept",r[0])},enabled=!busy){Text("Accept")}}
 }
 if(screen=="Family"){
  val adults=rows("SELECT f.parent_id,f.adult_id,u.name,COALESCE(c.status,'none') FROM adult_family_demo f JOIN users u ON u.id=CASE WHEN f.parent_id=? THEN f.adult_id ELSE f.parent_id END LEFT JOIN adult_consent_current c ON c.parent_id=f.parent_id AND c.adult_id=f.adult_id WHERE f.parent_id=? OR f.adult_id=? ORDER BY u.name",user.id,user.id,user.id).filter{it[0]!=user.id||guardianContext}
  if(kids.isEmpty()&&rows(FeatureQuery.parents).isEmpty()&&adults.isEmpty())Text("No linked family members.")
  if(adults.isNotEmpty()){Text("Adult family relationships",style=MaterialTheme.typography.titleMedium);adults.forEach{r->Text(r[2]);Text("Institution sharing · "+r[3]+" · Local demo only");if(user.id==r[0]&&r[3] in listOf("none","rejected","revoked","expired"))Button(onClick={consent(r,"requested")},enabled=!busy){Text("Request institution access")};if(user.id==r[1]&&r[3]=="requested"){Text("Share institution membership for 30 days. No grades, points or device access.");Button(onClick={consent(r,"approved")},enabled=!busy){Text("Approve")};Button(onClick={consent(r,"rejected")},enabled=!busy){Text("Decline")}};if(r[3] in listOf("requested","approved"))Button(onClick={consent(r,"revoked")},enabled=!busy){Text("Revoke / cancel")};if(user.id==r[0]&&r[3]=="approved")rows("SELECT DISTINCT institution,level FROM adult_shared_institutions WHERE parent_id=? AND adult_id=? ORDER BY institution,level",r[0],r[1]).forEach{i->Text(i[0]+" · "+i[1])};Text("No parental controls or confidential academic records.")}}
  if(kids.isNotEmpty()){
   var selected by remember(user.id){mutableStateOf("")};val c=kids.firstOrNull{it[0]==selected}?:kids.first();var mask by remember{mutableStateOf(0)};var minutes by remember{mutableStateOf("30")};val categories=listOf("Games","Entertainment","Social apps")
   LaunchedEffect(c[0]){val p=rows("SELECT p.mask,p.minutes FROM gate_policies p JOIN family_links f ON f.child_id=p.child_id JOIN demographics d ON d.user_id=f.child_id AND d.age<18 JOIN roles r ON r.user_id=f.parent_id AND r.role='Parent' WHERE f.parent_id=? AND f.child_id=? ORDER BY p.rowid DESC LIMIT 1",user.id,c[0]).firstOrNull();mask=p?.firstOrNull()?.toIntOrNull()?:0;minutes=p?.getOrNull(1)?:"30"}
   HorizontalDivider();Text("Linked children",style=MaterialTheme.typography.titleMedium);FeaturePicker("Family member",kids.map{it[0] to it[1]},c[0],{selected=it});Text(c[1]);Text("Age "+c[2]+" · "+c[3]+" points")
   rows("SELECT DISTINCT e.institution,e.level FROM education_contexts e JOIN family_links f ON f.child_id=e.user_id JOIN demographics d ON d.user_id=f.child_id AND d.age<18 JOIN roles r ON r.user_id=f.parent_id AND r.role='Parent' WHERE f.parent_id=? AND f.child_id=? AND e.role='Student' ORDER BY e.institution,e.level",user.id,c[0]).forEach{i->Text(i[0]+" · "+i[1])};Text("Completed quizzes: "+(rows("SELECT count(*) FROM quiz_attempts q JOIN family_links f ON f.child_id=q.user_id JOIN demographics d ON d.user_id=f.child_id AND d.age<18 JOIN roles r ON r.user_id=f.parent_id AND r.role='Parent' WHERE f.parent_id=? AND f.child_id=? AND q.status='correct'",user.id,c[0]).firstOrNull()?.firstOrNull()?:"0"));rows("SELECT a.day FROM attendance_demo a JOIN family_links f ON f.child_id=a.student JOIN demographics d ON d.user_id=f.child_id AND d.age<18 JOIN roles r ON r.user_id=f.parent_id AND r.role='Parent' WHERE f.parent_id=? AND f.child_id=? ORDER BY a.day DESC LIMIT 5",user.id,c[0]).forEach{d->Text("Demo attendance · "+d[0])}
   if((c[2].toIntOrNull()?:0) in 7..17){Row{Checkbox(checked=c[4]=="1",onCheckedChange={act("permission",c[0],if(it)1 else 0)},enabled=!busy);Text("Allow quiz skip · 5 points",modifier=Modifier.padding(top=12.dp))};Text("Recreational access (demo)",style=MaterialTheme.typography.titleMedium);categories.forEachIndexed{n,name->Row{Checkbox(checked=(mask and (1 shl n))!=0,onCheckedChange={v->mask=if(v)mask or (1 shl n) else mask and (1 shl n).inv()},enabled=!busy);Text(name,modifier=Modifier.padding(top=12.dp))}};FeaturePicker("Unlock duration",listOf("15","30","60").map{it to (it+" minutes")},minutes,{minutes=it});Button(onClick={if(!busy){busy=true;val target=c[0];val selectedMask=mask;val selectedMinutes=minutes.toIntOrNull()?:30;scope.launch{try{withContext(Dispatchers.IO){db.writableDatabase.execSQL("INSERT INTO gate_policies VALUES(?,?,?,?,?)",arrayOf(UUID.randomUUID().toString(),user.id,target,selectedMask,selectedMinutes))};revision++;feedback="Access policy saved locally."}catch(e:kotlinx.coroutines.CancellationException){throw e}catch(e:Exception){feedback="Unable to save access policy."}finally{busy=false}}}},enabled=!busy){Text("Save local access policy")};Text("No phone apps are actually restricted.")}
  }
  val parents=rows(FeatureQuery.parents);if(parents.isNotEmpty()){Text("Linked parents",style=MaterialTheme.typography.titleMedium);parents.forEach{Text(it[0])}}
 }
 if(screen=="Quiz"){
  Text("Quiz · age "+age,style=MaterialTheme.typography.titleMedium)
  rows(FeatureQuery.quiz).forEach{q->Text(q[1]);if(q[6].isNotEmpty())Text(if(q[6]=="correct")"Completed" else "Skipped") else {
   (0..3).forEach{j->OutlinedButton(onClick={act("answer",q[0],j)},enabled=!busy,modifier=Modifier.fillMaxWidth()){Text(q[j+2])}}
   if(q[7]=="1")Button(onClick={ask("Deduct 5 points?"){act("skip",q[0])}},enabled=!busy&&balance>=5){Text("Skip · 5 points")} else Text("Quiz skip not enabled by parent.")
  }}
 }
 if(feedback.isNotEmpty())Text(feedback)
 }
 confirm?.let{pending->AlertDialog(onDismissRequest={confirm=null},title={Text(pending.first)},confirmButton={TextButton(onClick={confirm=null;pending.second()}){Text("Confirm")}},dismissButton={TextButton(onClick={confirm=null}){Text("Cancel")}})}
}
@Composable internal fun FeaturePicker(label:String,options:List<Pair<String,String>>,selected:String,onChange:(String)->Unit){
 var open by remember{mutableStateOf(false)}
 Box{OutlinedButton(onClick={open=true},modifier=Modifier.fillMaxWidth()){Text(label+" · "+(options.firstOrNull{it.first==selected}?.second?:"Select"))};DropdownMenu(expanded=open,onDismissRequest={open=false}){options.forEach{(id,name)->DropdownMenuItem(text={Text(name)},onClick={open=false;onChange(id)})}}}
}
@Composable fun FeatureDialog(db:LocalDatabase,user:Account,screen:String,onClose:()->Unit,onChange:()->Unit){
 Dialog(onDismissRequest=onClose,properties=DialogProperties(usePlatformDefaultWidth=false)){
  Surface(modifier=Modifier.padding(20.dp).widthIn(max=500.dp).fillMaxWidth(),shape=MaterialTheme.shapes.large){
   Column(Modifier.verticalScroll(rememberScrollState()).padding(20.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){Text(screen,style=MaterialTheme.typography.headlineSmall);FamilyFeatures(db,user,screen,onChange=onChange);Button(onClick=onClose,modifier=Modifier.fillMaxWidth()){Text("Done")}}
  }
 }
}
