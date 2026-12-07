package com.schoolday.app

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.util.UUID

@Composable fun LiveSchoolday(){
    val context=LocalContext.current
    val scope=rememberCoroutineScope()
    var localStoreWarning by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        localStoreWarning = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
            try { LiveLocalStore(context.applicationContext).use { it.writableDatabase }; false } catch (_: Exception) { true }
        }
    }
    var registering by remember{mutableStateOf(false)}
    var capabilities by remember{mutableStateOf<JSONObject?>(null)}
    var serviceError by remember{mutableStateOf(false)}
    suspend fun refreshService(){
        if(!LiveTransport.configured())return
        serviceError=false
        try { capabilities=LiveTransport.request("/v1/auth/status").getJSONObject("capabilities");if(capabilities?.optBoolean("accountRegistration")!=true)registering=false }
        catch(e:CancellationException){throw e}catch(_:Exception){capabilities=null;serviceError=true}
    }
    LaunchedEffect(Unit){refreshService()}
    var fullName by remember{mutableStateOf("")}
    var nric by remember{mutableStateOf("")}
    var email by remember{mutableStateOf("")}
    var adult by remember{mutableStateOf(false)}
    var consent by remember{mutableStateOf(false)}
    var challenge by remember{mutableStateOf("")}
    var code by remember{mutableStateOf("")}
    var session by remember{mutableStateOf<LiveSession?>(null)}
    var target by remember{mutableStateOf("")}
    var pairing by remember{mutableStateOf("")}
    var chat by remember{mutableStateOf<LiveChat?>(null)}
    var accepted by remember{mutableStateOf(false)}
    var lines by remember{mutableStateOf<List<LiveLine>>(emptyList())}
    var message by remember{mutableStateOf("")}
    var status by remember{mutableStateOf("")}
    var busy by remember{mutableStateOf(false)}
    fun act(fn:suspend ()->Unit){
        if(busy)return
        busy=true;status=""
        scope.launch{try{fn()}catch(e:CancellationException){throw e}catch(e:Exception){status=e.message?:"Request failed"}finally{busy=false}}
    }
    fun enter(c:LiveChat){chat=c;accepted=false;lines=emptyList()}
    fun reset(){session=null;chat=null;pairing="";target="";lines=emptyList();accepted=false;message="";adult=false;consent=false;status=""}
    suspend fun refresh(c:LiveChat,s:LiveSession){
        try {
            val v=LiveTransport.request("/v1/chat/"+c.id+"/messages",token=s.token)
            val array=v.getJSONArray("messages")
            val result=(0 until array.length()).map{i->
                val m=array.getJSONObject(i);val id=m.getString("id");val sender=m.getString("sender")
                LiveLine(id,sender==s.id,LiveTransport.open(c,id,sender,m.getString("ciphertext")))
            }
            if(chat===c&&session===s){accepted=v.getBoolean("accepted");lines=result}
        }catch(e:CancellationException){throw e}catch(e:Exception){if(chat===c&&session===s)status="Unable to refresh. Reconnect or sign in again."}
    }
    LaunchedEffect(chat,session,capabilities){val c=chat;val s=session;if(c!=null&&s!=null&&capabilities?.optBoolean("privateSync")==true)while(true){refresh(c,s);delay(3000)}}
    Surface(Modifier.fillMaxSize()){
      Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding().verticalScroll(rememberScrollState()).padding(20.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
        Text("schoolday",style=MaterialTheme.typography.headlineLarge)
        Text("v"+BuildConfig.VERSION_NAME,style=MaterialTheme.typography.labelSmall)
        StudyToPlayPreview()
        if(localStoreWarning)Text("Local storage unavailable. Online features remain available.",style=MaterialTheme.typography.bodySmall)
        if(!LiveTransport.configured())Text("Account service is not configured. Ask the Schoolday administrator.",color=MaterialTheme.colorScheme.error)
        if(serviceError){Text("Unable to check account service availability.");TextButton(onClick={scope.launch{refreshService()}}){Text("Retry connection")}}
        if(capabilities?.optBoolean("accountAuthentication")==false)Text("Account authentication is temporarily unavailable.")
        if(capabilities?.optBoolean("accountAuthentication")==true&&capabilities?.optBoolean("accountRegistration")==false)Text("New registrations are currently closed. Existing users can sign in.")
        val s=session
        if(s==null){
            Text(if(registering)"Register" else "Sign in",style=MaterialTheme.typography.headlineSmall)
            if(challenge.isEmpty()){
                Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                    OutlinedButton(onClick={registering=false},enabled=!busy){Text("Login")}
                    OutlinedButton(onClick={registering=true},enabled=!busy&&capabilities?.optBoolean("accountRegistration")==true){Text("Register")}
                }
                if(registering){
                    OutlinedTextField(fullName,{fullName=it},label={Text("Full name")},singleLine=true,modifier=Modifier.fillMaxWidth())
                    OutlinedTextField(nric,{nric=it},label={Text("NRIC (12 digits)")},visualTransformation=PasswordVisualTransformation(),singleLine=true,modifier=Modifier.fillMaxWidth())
                }
                OutlinedTextField(email,{email=it},label={Text("Email")},singleLine=true,modifier=Modifier.fillMaxWidth())
                if(registering){
                    Text("Adults aged 18 or older can register using a verified email address. NRIC is used for duplicate detection; a keyed digest, not the original number, is stored. Email verification is not NRIC verification.",style=MaterialTheme.typography.bodySmall)
                    Row{Checkbox(adult,{adult=it});Text("I am 18 or older")}
                    Row{Checkbox(consent,{consent=it});Text("I consent to the account data processing described above")}
                }
                Button(onClick={act{
                    val b=JSONObject().put("email",email)
                    if(registering)b.put("fullName",fullName).put("nric",nric).put("adult",adult).put("consent",consent)
                    val v=LiveTransport.request(if(registering)"/v1/auth/register" else "/v1/auth/login",b)
                    challenge=v.getString("requestId");nric="";status="If eligible, a six-digit code has been sent."
                }},enabled=!busy&&LiveTransport.configured()&&capabilities?.optBoolean("accountAuthentication")==true&&email.isNotBlank()&&(!registering||(capabilities?.optBoolean("accountRegistration")==true&&adult&&consent&&fullName.isNotBlank()&&nric.isNotBlank())),modifier=Modifier.fillMaxWidth()){Text("Send login code")}
            }else{
                Text("Check your email for the six-digit login code.")
                OutlinedTextField(code,{code=it.filter{c->c in '0'..'9'}.take(6)},label={Text("Login code")},singleLine=true,modifier=Modifier.fillMaxWidth())
                Button(onClick={act{
                    val v=LiveTransport.request("/v1/auth/verify",JSONObject().put("requestId",challenge).put("code",code))
                    val u=v.getJSONObject("user");session=LiveSession(v.getString("token"),u.getString("id"),u.getString("fullName"),u.getString("email"))
                    challenge="";code="";nric="";fullName="";email=""
                }},enabled=!busy&&code.length==6){Text("Verify code")}
                TextButton(onClick={challenge="";code="";status=""},enabled=!busy){Text("Use another email or request a new code")}
            }
        }else{
            Text(s.name,style=MaterialTheme.typography.headlineSmall);Text(s.email)
            OutlinedButton(onClick={act{reset();LiveTransport.request("/v1/auth/logout",JSONObject(),s.token)}},enabled=!busy){Text("Sign out")}
            HorizontalDivider()
            if(capabilities?.optBoolean("walletSettlement")==true)LivePointsWallet(token=s.token)
            if(capabilities?.optBoolean("privateSync")==true){
            Text("Private chat",style=MaterialTheme.typography.titleLarge)
            Text("Invite a registered user by email. Share the pairing code privately; it contains the encryption key. Keep it to reopen this chat.",style=MaterialTheme.typography.bodySmall)
            OutlinedTextField(target,{target=it},label={Text("Recipient email")},singleLine=true,modifier=Modifier.fillMaxWidth())
            Button(onClick={act{
                val v=LiveTransport.request("/v1/chat/invite",JSONObject().put("email",target),s.token)
                val id=v.getString("conversationId");val key=LiveTransport.newKey()
                pairing=id+"."+LiveTransport.hex(key);enter(LiveChat(id,key))
            }},enabled=!busy&&target.isNotBlank()){Text("Create invitation")}
            OutlinedTextField(pairing,{pairing=it},label={Text("Pairing code")},modifier=Modifier.fillMaxWidth())
            OutlinedButton(onClick={val clip=context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager;clip.setPrimaryClip(ClipData.newPlainText("Private pairing code",pairing));status="Pairing code copied. Share privately."},enabled=pairing.isNotEmpty()){Text("Copy private pairing code")}
            Button(onClick={act{
                val p=pairing.trim().split(".");require(p.size==2){"Invalid pairing code"}
                val id=UUID.fromString(p[0]).toString();val key=LiveTransport.bytes(p[1]);require(key.size==32){"Invalid pairing key"}
                LiveTransport.request("/v1/chat/join",JSONObject().put("conversationId",id),s.token);enter(LiveChat(id,key))
            }},enabled=!busy&&pairing.isNotBlank()){Text("Join or reopen conversation")}
            val c=chat
            if(c!=null){
                Text(if(accepted)"Messages" else "Recipient has not joined",style=MaterialTheme.typography.titleLarge)
                lines.forEach{l->Card(Modifier.fillMaxWidth()){Column(Modifier.padding(10.dp)){Text(if(l.own)"You" else "Contact",style=MaterialTheme.typography.labelSmall);Text(l.text)}}}
                OutlinedTextField(message,{message=it},label={Text("Message")},modifier=Modifier.fillMaxWidth())
                Button(onClick={act{
                    val text=message.trim();require(text.isNotEmpty()&&text.toByteArray(Charsets.UTF_8).size<=4096){"Enter up to 4096 UTF-8 bytes."}
                    val id=UUID.randomUUID().toString()
                    LiveTransport.request("/v1/chat/"+c.id+"/messages",JSONObject().put("id",id).put("ciphertext",LiveTransport.seal(c,id,s.id,text)),s.token)
                    message="";refresh(c,s)
                }},enabled=!busy&&accepted&&message.isNotBlank()){Text("Send")}
                OutlinedButton(onClick={act{refresh(c,s)}},enabled=!busy){Text("Refresh messages")}
            }
            }else Text("Messaging and points purchases are not yet available.")
        }
        if(status.isNotBlank())Text(status)
        HorizontalDivider()
        Text("Schoolday account service. Adult accounts only until guardian authorization and school access are available. Internet required; not an emergency service. Sessions and pairing keys are not saved on this device.",style=MaterialTheme.typography.bodySmall)
      }
    }
}

@Composable
private fun LivePointsWallet(token: String) {
    var opened by remember { mutableStateOf(false) }
    var data by remember(token) { mutableStateOf<JSONObject?>(null) }
    var status by remember(token) { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    suspend fun refresh() {
        busy = true
        try {
            data = LiveTransport.request("/v1/wallet", token=token)
            status = ""
        } catch (e: kotlinx.coroutines.CancellationException) { throw e }
        catch (_: Exception) { status = "Wallet unavailable. Messaging remains free." }
        finally { busy = false }
    }
    LaunchedEffect(token) { refresh() }
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(12.dp), verticalArrangement=Arrangement.spacedBy(6.dp)) {
            TextButton(onClick={opened=!opened}) { Text("Points wallet · " + (data?.optInt("balance")?.toString() ?: "—")) }
            if(opened) {
                Text("Google Play Billing is not enabled. No real purchases are available.", style=MaterialTheme.typography.bodySmall)
                TextButton(onClick={scope.launch { refresh() }}, enabled=!busy){Text("Refresh balance")}
                data?.optJSONArray("packages")?.let { packs ->
                    for(i in 0 until packs.length()) {
                        val p = packs.getJSONObject(i)
                        Row(Modifier.fillMaxWidth(), horizontalArrangement=Arrangement.SpaceBetween){
                            Text(p.getInt("points").toString()+" points")
                            Text("RM "+String.format(java.util.Locale.ROOT,"%.2f",p.getInt("amountSen")/100.0))
                        }
                    }
                }
                Text("Planned optional extras (no deductions yet)",fontWeight=androidx.compose.ui.text.font.FontWeight.Bold)
                data?.optJSONArray("actions")?.let { actions ->
                    for(i in 0 until actions.length()) {
                        val a=actions.getJSONObject(i)
                        Text(a.getString("title")+" · "+(if(a.getInt("points")==0)"Free" else a.getInt("points").toString()+" pts"))
                    }
                }
                Text("Basic messaging, learning and safety remain free.",style=MaterialTheme.typography.bodySmall)
                if(status.isNotBlank())Text(status)
            }
        }
    }
}
