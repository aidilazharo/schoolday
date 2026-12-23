package com.schoolday.app
import android.app.Activity
import android.content.Intent
import android.provider.ContactsContract
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.UUID
private const val root="/v1/auth/me/connect/"
@Composable internal fun LiveConnect(mode:String,token:String,modifier:Modifier,onPrivate:()->Unit,onBack:()->Unit){
 val scope=rememberCoroutineScope();val uri=LocalUriHandler.current
 var contacts by remember(token){mutableStateOf(emptyList<JSONObject>())};var meetings by remember(token){mutableStateOf(emptyList<JSONObject>())};var discover by remember(token){mutableStateOf(false)}
 var ready by remember(token){mutableStateOf(false)};var busy by remember(token){mutableStateOf(false)};var status by remember(token){mutableStateOf("")}
 var email by remember(token){mutableStateOf("")};var search by remember{mutableStateOf("")};var contact by remember{mutableStateOf("")};var title by remember{mutableStateOf("")};var start by remember{mutableStateOf("")};var duration by remember{mutableStateOf("60")};var link by remember{mutableStateOf("")};var meetingId by remember{mutableStateOf(UUID.randomUUID().toString())}
 var canInvite by remember(token){mutableStateOf(false)}
 val resolver=LocalContext.current.contentResolver
 val fallback="Enter one member email manually."
 val picker=rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()){result->
  val selected=result.data?.data
  if(result.resultCode==Activity.RESULT_OK && canInvite && selected!=null){
   scope.launch{
    val address=try{
     withContext(Dispatchers.IO){
      if(selected.scheme!="content" || selected.authority!=ContactsContract.AUTHORITY) null
      else resolver.query(selected,arrayOf(ContactsContract.CommonDataKinds.Email.ADDRESS),null,null,null)?.use{cursor->
       if(cursor.count==1 && cursor.moveToFirst()) cursor.getString(0) else null
      }
     }
    }catch(e:CancellationException){throw e}catch(_:Exception){null}
    if(canInvite && !busy){
     if(address!=null && address.length<=254 && address.contains("@")) email=address else status=fallback
    }
   }
  }
 }
 val fmt=DateTimeFormatter.ofPattern("uuuu-MM-dd HH:mm").withResolverStyle(java.time.format.ResolverStyle.STRICT)
 suspend fun load(){val a=LiveTransport.request(root+"contacts",token=token);val arr=a.getJSONArray("contacts");contacts=(0 until arr.length()).map{arr.getJSONObject(it)};canInvite=a.optBoolean("canInvite");if(!canInvite)email="";discover=a.optBoolean("discoverable");if(mode=="Calls"){val m=LiveTransport.request(root+"meetings",token=token).getJSONArray("meetings");meetings=(0 until m.length()).map{m.getJSONObject(it)}};ready=true}
 fun act(op:String,b:JSONObject,after:()->Unit={}){if(busy||!ready)return;busy=true;scope.launch{try{LiveTransport.request(root+op,b,token);after();load();status=if(op=="invite")"Request submitted for eligible discoverable members." else "Saved."}catch(e:CancellationException){throw e}catch(e:Exception){status=e.message?:"Action unavailable"}finally{busy=false}}}
 LaunchedEffect(token,mode){while(true){try{if(!busy)load()}catch(e:CancellationException){throw e}catch(e:Exception){ready=false;contacts=emptyList();meetings=emptyList();status=e.message?:"Connect unavailable"};kotlinx.coroutines.delay(30000)}}
 Column(modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
  TextButton(onClick=onBack){Text("‹ Connect")};Text(if(mode=="Friends")"Contacts" else "Meetings",style=MaterialTheme.typography.headlineSmall)
  Text(if(mode=="Friends")"Mutual consent · no address-book upload." else "Schedule with accepted contacts. Calls open in Google Meet, Zoom or Teams.")
  if(mode=="Friends")TextButton(onClick=onPrivate){Text("Private chat")}
  if(status.isNotBlank())Text(status)
  if(ready){
   if(mode=="Friends"){
    if(canInvite){
    Text("Review one email before sending. Send request submits that email for matching and shares your display name with the eligible recipient.")
    TextButton(enabled=!busy,onClick={
     try{picker.launch(Intent(Intent.ACTION_PICK).setType(ContactsContract.CommonDataKinds.Email.CONTENT_TYPE))}
     catch(_:android.content.ActivityNotFoundException){status=fallback}
     catch(_:SecurityException){status=fallback}
    }){Text("Choose one email")}
    Row{Switch(discover,{act("preferences",JSONObject().put("discoverable",it))},enabled=!busy);Text("Allow invitations by email")}
    OutlinedTextField(email,{email=it.take(254)},label={Text("Member email")});Button(enabled=!busy&&email.contains("@"),onClick={act("invite",JSONObject().put("email",email)){email=""}}){Text("Send request")}
    }
    OutlinedTextField(search,{search=it},label={Text("Search contacts")})
    contacts.filter{it.optString("name").contains(search,true)}.forEach{c->val id=c.getString("id");Card(Modifier.fillMaxWidth()){Column(Modifier.padding(8.dp)){Text(c.getString("name"));Text(if(c.getString("status")=="accepted")"Connected" else if(c.optBoolean("outgoing"))"Request sent" else "Incoming request")
      if(c.getString("status")=="pending"&&!c.optBoolean("outgoing")){TextButton(enabled=!busy,onClick={act("contact",JSONObject().put("id",id).put("action","accept"))}){Text("Accept")};TextButton(enabled=!busy,onClick={act("contact",JSONObject().put("id",id).put("action","decline"))}){Text("Decline")}}
      TextButton(enabled=!busy,onClick={act("contact",JSONObject().put("id",id).put("action","remove"))}){Text("Remove")};TextButton(enabled=!busy,onClick={act("contact",JSONObject().put("id",id).put("action","block"))}){Text("Block")}}}}
   }else{
    Text("Choose contact");contacts.filter{it.optString("status")=="accepted"}.forEach{c->Row{RadioButton(selected=contact==c.getString("id"),onClick={contact=c.getString("id")});Text(c.getString("name"))}}
    OutlinedTextField(title,{title=it.take(100)},label={Text("Title")});OutlinedTextField(start,{start=it.take(16)},label={Text("Local start (YYYY-MM-DD HH:mm)")});OutlinedTextField(duration,{duration=it.filter(Char::isDigit).take(3)},label={Text("Duration in minutes")});OutlinedTextField(link,{link=it.take(512)},label={Text("Meeting link")})
    Button(enabled=!busy&&contact.isNotEmpty()&&title.isNotBlank()&&link.isNotBlank(),onClick={val ms=runCatching{LocalDateTime.parse(start,fmt).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()}.getOrNull();val min=duration.toIntOrNull();if(ms==null||min==null){status="Enter valid local date and duration."}else act("schedule",JSONObject().put("id",meetingId).put("contact",contact).put("title",title).put("starts",ms).put("duration",min).put("url",link)){meetingId=UUID.randomUUID().toString();title="";link=""}}){Text("Send meeting invitation")}
    meetings.forEach{m->val id=m.getString("id");val state=m.getString("status");val outgoing=m.optBoolean("outgoing");Card(Modifier.fillMaxWidth()){Column(Modifier.padding(8.dp)){Text(m.getString("title"));Text(m.getString("name")+" · "+java.text.DateFormat.getDateTimeInstance().format(java.util.Date(m.getLong("starts")))+" · "+state)
     if(state=="pending"&&!outgoing){TextButton(enabled=!busy,onClick={act("meeting",JSONObject().put("id",id).put("action","accept"))}){Text("Accept")};TextButton(enabled=!busy,onClick={act("meeting",JSONObject().put("id",id).put("action","decline"))}){Text("Decline")}}
     if(state=="accepted"&&!m.isNull("url")&&System.currentTimeMillis()<m.getLong("starts")+m.getInt("duration")*60000L)TextButton(onClick={runCatching{uri.openUri(m.getString("url"))}.onFailure{status="Unable to open meeting"}}){Text("Join external meeting")}
     if(outgoing&&state in listOf("pending","accepted"))TextButton(enabled=!busy,onClick={act("meeting",JSONObject().put("id",id).put("action","cancel"))}){Text("Cancel")}
     if(!outgoing&&state=="accepted")TextButton(enabled=!busy,onClick={act("meeting",JSONObject().put("id",id).put("action","decline"))}){Text("Withdraw")}
    }}}
   }
   TextButton(enabled=!busy,onClick={scope.launch{try{load()}catch(e:CancellationException){throw e}catch(_:Exception){ready=false;status="Unable to refresh"}}}){Text("Refresh")}
  }
 }
}
