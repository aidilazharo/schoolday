package com.schoolday.app

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.Alignment
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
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
    var serviceHealth by remember{mutableStateOf<JSONObject?>(null)}
    var serviceError by remember{mutableStateOf(false)}
    var checking by remember{mutableStateOf(false)}
    suspend fun refreshService(){
        if(!LiveTransport.configured()||checking)return
        checking=true
        try {
            val v=LiveTransport.request("/v1/auth/status")
            val caps=v.getJSONObject("capabilities")
            caps.getBoolean("accountAuthentication");caps.getBoolean("accountRegistration")
            capabilities=caps;serviceHealth=v.optJSONObject("serviceHealth");serviceError=false
            if(caps.optBoolean("accountRegistration")!=true)registering=false
        }catch(e:CancellationException){throw e}catch(_:Exception){capabilities=null;serviceHealth=null;serviceError=true}
        finally{checking=false}
    }
    LaunchedEffect(Unit){while(true){refreshService();delay(60000)}}
    val authReady=capabilities?.optBoolean("accountAuthentication")==true && (serviceHealth==null||(serviceHealth?.optString("authentication")=="ready"&&serviceHealth?.optString("database")=="ready"&&serviceHealth?.optString("email")!="not_configured"))
    val dotColor=when{
        !LiveTransport.configured()||serviceError->Color(0xFFDC2626)
        checking||serviceHealth==null||!authReady||serviceHealth?.optString("email")!="configured"->Color(0xFFD97706)
        else->Color(0xFF16A34A)
    }
    val dotLabel=when{
        !LiveTransport.configured()||serviceError->"API unavailable or not configured"
        checking->"Checking services"
        capabilities==null->"Waiting for service status"
        capabilities?.optBoolean("accountAuthentication")!=true->"Authentication disabled"
        serviceHealth==null->"API reachable; detailed readiness not verified"
        !authReady->"Required services unavailable"
        serviceHealth?.optString("email")!="configured"->"Email configuration unverified"
        else->"API, database and authentication ready; email configured"
    }
    var fullName by remember{mutableStateOf("")}
    var nric by remember{mutableStateOf("")}
    var email by remember{mutableStateOf("")}
    var adult by remember{mutableStateOf(false)}
    var consent by remember{mutableStateOf(false)}
    var challenge by remember{mutableStateOf("")}
    var code by remember{mutableStateOf("")}
    var session by remember{mutableStateOf<LiveSession?>(null)}
    var restoring by remember{mutableStateOf(true)}
    var page by remember(session?.id){mutableStateOf("Chats")}
    var target by remember{mutableStateOf("")}
    var pairing by remember{mutableStateOf("")}
    var chat by remember{mutableStateOf<LiveChat?>(null)}
    var accepted by remember{mutableStateOf(false)}
    var peerId by remember{mutableStateOf("")}
    var nearbyEnabled by remember{mutableStateOf(false)}
    var nearbyStatus by remember{mutableStateOf("Nearby Wi-Fi off")}
    var nearby by remember{mutableStateOf<NearbyLan?>(null)}
    var pending by remember{mutableStateOf<Map<String,String>>(emptyMap())}
    val outbox=remember(context){EncryptedOutbox(context)}
    LaunchedEffect(chat,session){
        val c=chat;val s=session
        if(c!=null&&s!=null)try{
            val saved=outbox.load(s.id,c.id)
            if(chat===c&&session===s)pending=saved+pending
        }catch(e:CancellationException){throw e}catch(_:Exception){localStoreWarning=true}
    }
    var lines by remember{mutableStateOf<List<LiveLine>>(emptyList())}
    var message by remember{mutableStateOf("")}
    var status by remember{mutableStateOf("")}
    var busy by remember{mutableStateOf(false)}
    LaunchedEffect(capabilities){
        if(capabilities!=null&&capabilities?.optBoolean("privateSync")!=true)nearbyEnabled=false
    }
    val lifecycle=generateSequence(context){ current ->
        (current as? android.content.ContextWrapper)?.baseContext?.takeIf{it!==current}
    }.filterIsInstance<androidx.lifecycle.LifecycleOwner>().firstOrNull()?.lifecycle
    DisposableEffect(chat,session,peerId,nearbyEnabled,lifecycle){
        val c=chat;val s=session
        var active:NearbyLan?=null
        fun stop(){active?.close();active=null;nearby=null}
        fun start(){
            if(c==null||s==null||peerId.isEmpty()||!nearbyEnabled||active!=null)return
            nearbyStatus="Looking for paired contact…"
            active=NearbyLan(context,c,s.id,peerId,{line->
                if(chat===c&&session===s&&!lines.any{it.id==line.id})lines=(lines+line).takeLast(500)
            },{nearbyStatus=it}).also{it.start()}
            nearby=active
        }
        val observer=androidx.lifecycle.LifecycleEventObserver{_,event->
            if(event==androidx.lifecycle.Lifecycle.Event.ON_START)start()
            if(event==androidx.lifecycle.Lifecycle.Event.ON_STOP)stop()
        }
        lifecycle?.addObserver(observer)
        if(lifecycle?.currentState?.isAtLeast(androidx.lifecycle.Lifecycle.State.STARTED)==true)start()
        onDispose{lifecycle?.removeObserver(observer);stop()}
    }

    fun act(fn:suspend ()->Unit){
        if(busy)return
        busy=true;status=""
        scope.launch{try{fn()}catch(e:CancellationException){throw e}catch(e:Exception){status=e.message?:"Request failed"}finally{busy=false}}
    }
    fun enter(c:LiveChat){chat=c;accepted=false;peerId="";nearbyEnabled=false;pending=emptyMap();lines=emptyList()}
    fun reset(){LiveSessionStore.clear(context);nearbyEnabled=false;peerId="";pending=emptyMap();session=null;chat=null;pairing="";target="";lines=emptyList();accepted=false;message="";adult=false;consent=false;status=""}
    LaunchedEffect(Unit){
        val token=LiveSessionStore.load(context)
        if(token==null)restoring=false
        else while(restoring){
            try{val restored=parseLiveSession(LiveTransport.request("/v1/auth/session",token=token));if(restoring){session=restored;restoring=false}}
            catch(e:CancellationException){throw e}
            catch(e:LiveHttpError){if(e.status==401){if(restoring){reset();restoring=false}}else delay(60000)}
            catch(_:Exception){delay(60000)}
        }
    }
    LaunchedEffect(session?.token){
        val s=session ?: return@LaunchedEffect
        while(true){
            delay(60000)
            try{LiveTransport.request("/v1/auth/session",token=s.token)}
            catch(e:CancellationException){throw e}
            catch(e:LiveHttpError){if(e.status==401&&session===s){reset();break}}
            catch(_:Exception){}
        }
    }
    suspend fun refresh(c:LiveChat,s:LiveSession){
        try {
            val v=LiveTransport.request("/v1/chat/"+c.id+"/messages",token=s.token)
            val array=v.getJSONArray("messages")
            val result=(0 until array.length()).map{i->
                val m=array.getJSONObject(i);val id=m.getString("id");val sender=m.getString("sender")
                LiveLine(id,sender==s.id,LiveTransport.open(c,id,sender,m.getString("ciphertext")))
            }
            if(chat===c&&session===s){
                accepted=v.getBoolean("accepted");peerId=if(accepted)v.optString("peerId") else ""
                if(!accepted)nearbyEnabled=false
                lines=(lines+result).distinctBy{it.id}.takeLast(500)
                if(accepted){
                    for((id,ciphertext) in pending.toMap()){
                        if(chat!==c||session!==s)break
                        LiveTransport.request("/v1/chat/"+c.id+"/messages",JSONObject().put("id",id).put("ciphertext",ciphertext),s.token)
                        outbox.remove(s.id,c.id,id)
                        if(chat===c&&session===s)pending=pending-id
                    }
                }
            }
        }catch(e:CancellationException){throw e}catch(e:Exception){if(chat===c&&session===s)status="Unable to refresh. Reconnect or sign in again."}
    }
    LaunchedEffect(chat,session,capabilities){val c=chat;val s=session;if(c!=null&&s!=null&&(capabilities?.optBoolean("privateSync")==true||(capabilities==null&&accepted)))while(true){refresh(c,s);delay(3000)}}
    Surface(Modifier.fillMaxSize()){
      Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding()){
        Row(Modifier.fillMaxWidth().padding(horizontal=16.dp,vertical=8.dp),verticalAlignment=Alignment.CenterVertically){
        Text("schoolday",style=MaterialTheme.typography.headlineLarge,fontFamily=androidx.compose.ui.text.font.FontFamily.Serif,fontStyle=androidx.compose.ui.text.font.FontStyle.Italic,fontWeight=androidx.compose.ui.text.font.FontWeight.Bold)
        Spacer(Modifier.weight(1f))
        Row(Modifier.clickable(enabled=!checking){scope.launch{refreshService()}}.semantics{contentDescription=dotLabel+". Check again"},verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(6.dp)){
            Box(Modifier.size(8.dp).background(dotColor,CircleShape))
            Text("v"+BuildConfig.VERSION_NAME,style=MaterialTheme.typography.labelSmall)
        }
        }
        HorizontalDivider()
        key(session?.token){StartupQuiz(session?.token)}
        val activeSession=session
        if(activeSession!=null&&page=="Chats"){
            key(activeSession.id){InstitutionRooms(activeSession.token,capabilities?.optBoolean("institutionRooms")==true,Modifier.weight(1f))}
        }else{
        Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(20.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
        if(localStoreWarning)Text("Local storage unavailable. Online features remain available.",style=MaterialTheme.typography.bodySmall)
        if(!LiveTransport.configured())Text("Account service is not configured. Ask the Schoolday administrator.",color=MaterialTheme.colorScheme.error)
        if(serviceError){Text("Unable to check account service availability.");TextButton(onClick={scope.launch{refreshService()}}){Text("Retry connection")}}
        if(capabilities!=null&&!authReady){Text(if(capabilities?.optBoolean("accountAuthentication")==true)"Authentication dependencies are unavailable." else "Account authentication is temporarily unavailable.");TextButton(onClick={scope.launch{refreshService()}},enabled=!checking){Text("Retry connection")}}
        if(capabilities?.optBoolean("accountAuthentication")==true&&capabilities?.optBoolean("accountRegistration")==false)Text("New registrations are currently closed. Existing users can sign in.")
        val s=session
        if(restoring&&s==null){Text("Checking your saved sign-in…");TextButton(onClick={LiveSessionStore.clear(context);restoring=false}){Text("Use another account")}}
        else if(s==null){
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
                }},enabled=!busy&&LiveTransport.configured()&&authReady&&email.isNotBlank()&&(!registering||(capabilities?.optBoolean("accountRegistration")==true&&adult&&consent&&fullName.isNotBlank()&&nric.isNotBlank())),modifier=Modifier.fillMaxWidth()){Text("Send login code")}
            }else{
                Text("Check your email for the six-digit login code.")
                OutlinedTextField(code,{code=it.filter{c->c in '0'..'9'}.take(6)},label={Text("Login code")},singleLine=true,modifier=Modifier.fillMaxWidth())
                Button(onClick={act{
                    val v=LiveTransport.request("/v1/auth/verify",JSONObject().put("requestId",challenge).put("code",code))
                    val verified=parseLiveSession(v);LiveSessionStore.save(context,verified.token);session=verified
                    challenge="";code="";nric="";fullName="";email=""
                }},enabled=!busy&&code.length==6){Text("Verify code")}
                TextButton(onClick={challenge="";code="";status=""},enabled=!busy){Text("Use another email or request a new code")}
            }
        }else{
            if(page=="Profile"){
            Text(s.name,style=MaterialTheme.typography.headlineSmall);Text(s.email)
            OutlinedButton(onClick={act{try{LiveTransport.request("/v1/auth/logout",JSONObject(),s.token)}catch(e:LiveHttpError){if(e.status!=401)throw e};reset()}},enabled=!busy){Text("Sign out")}
            HorizontalDivider()
            if(capabilities?.optBoolean("walletSettlement")==true)LivePointsWallet(token=s.token)
            }
            if(page=="Private"){
            if(capabilities?.optBoolean("privateSync")==true||(capabilities==null&&chat!=null&&accepted)){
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
                if(accepted&&peerId.isNotEmpty()){
                    Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
                        Switch(checked=nearbyEnabled,onCheckedChange={nearbyEnabled=it})
                        Text("Nearby Wi-Fi (foreground)")
                    }
                    if(nearbyEnabled)Text(nearbyStatus,style=MaterialTheme.typography.bodySmall)
                    Text("Keep both chats open on the same Wi-Fi. First pair online. Encrypted pending messages are retained on this device and retried after reopening this chat.",style=MaterialTheme.typography.bodySmall)
                }
                if(pending.isNotEmpty())Text("Pending cloud sync: "+pending.size,style=MaterialTheme.typography.bodySmall)
                lines.forEach{l->Card(Modifier.fillMaxWidth()){Column(Modifier.padding(10.dp)){Text(if(l.own)"You" else "Contact",style=MaterialTheme.typography.labelSmall);Text(l.text)}}}
                OutlinedTextField(message,{message=it},label={Text("Message")},modifier=Modifier.fillMaxWidth())
                Button(onClick={act{
                    val text=message.trim();require(text.isNotEmpty()&&text.toByteArray(Charsets.UTF_8).size<=4096){"Enter up to 4096 UTF-8 bytes."}
                    val id=UUID.randomUUID().toString()
                    require(pending.size<100){"Too many pending messages. Reconnect first."}
                    val encrypted=LiveTransport.seal(c,id,s.id,text)
                    outbox.put(s.id,c.id,id,encrypted)
                    if(chat!==c||session!==s)return@act
                    pending=pending+(id to encrypted)
                    message=""
                    lines=(lines+LiveLine(id,true,text)).takeLast(500)
                    val direct=nearby?.send(id,encrypted)==true
                    if(direct){status="Nearby contact received the message. Cloud sync pending."}
                    else try{
                        LiveTransport.request("/v1/chat/"+c.id+"/messages",JSONObject().put("id",id).put("ciphertext",encrypted),s.token)
                        outbox.remove(s.id,c.id,id)
                        if(chat===c&&session===s)pending=pending-id
                        status="Message saved to relay."
                    }catch(e:kotlinx.coroutines.CancellationException){throw e}catch(_:Exception){status="Message pending. Reconnect or keep both nearby chats open."}
                }},enabled=!busy&&accepted&&message.isNotBlank()){Text("Send")}
                OutlinedButton(onClick={act{refresh(c,s)}},enabled=!busy){Text("Refresh messages")}
            }
            }else Text("Private messaging is not currently available.")
            }
        }
        if(status.isNotBlank())Text(status)
        HorizontalDivider()
        }
        }
        if(activeSession!=null){
            HorizontalDivider()
            NavigationBar(containerColor=Color.White){
                listOf("Chats" to "▤","Private" to "◉","Profile" to "○").forEach{(name,symbol)->
                    NavigationBarItem(selected=page==name,onClick={if(!busy){page=name;if(name!="Private")nearbyEnabled=false}},icon={Text(symbol)},label={Text(name)},enabled=!busy)
                }
            }
        }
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

@Composable
private fun StartupQuiz(token:String?) {
    var open by remember(token){mutableStateOf(true)}
    var question by remember(token){mutableStateOf<JSONObject?>(null)}
    var balance by remember(token){mutableStateOf<Int?>(null)}
    var result by remember(token){mutableStateOf<String?>(null)}
    var error by remember(token){mutableStateOf("")}
    var busy by remember(token){mutableStateOf(false)}
    val scope=rememberCoroutineScope()
    LaunchedEffect(token){
        if(token==null){
            val a=(2..9).random();val b=(1..9).random();val c=a+b
            question=JSONObject().put("prompt","$a + $b = ?").put("correct",c).put("options",org.json.JSONArray(listOf(c,c+1,c-1,c+2).shuffled()))
        }else try {
            val q=LiveTransport.request("/v1/auth/startup-quiz",JSONObject(),token)
            question=q;balance=q.getInt("balance")
        }catch(e:CancellationException){throw e}catch(_:Exception){error="Quiz points are unavailable. You can skip."}
    }
    if(balance!=null)Text("Learning points: "+balance)
    if(open) AlertDialog(
        onDismissRequest={if(!busy)open=false},
        title={Text("Quick quiz")},
        text={
            Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
                Text(if(token==null)"Practice mode — sign in to earn learning points." else "Correct: +1 point · Incorrect: −1 point · Skip: 0")
                val q=question
                if(q==null&&error.isEmpty())Text("Loading question…")
                if(q!=null&&q.optBoolean("settled"))Text("Points already recorded for this interval. Try again in a few minutes.")
                if(q!=null&&!q.optBoolean("settled")&&result==null){
                    Text(q.getString("prompt"),style=MaterialTheme.typography.headlineSmall)
                    val choices=q.getJSONArray("options")
                    for(i in 0 until choices.length()){
                        val n=choices.getInt(i)
                        OutlinedButton(onClick={
                            if(!busy&&result==null){
                                busy=true;error=""
                                scope.launch{
                                    try {
                                        if(token==null){
                                            val answer=q.getInt("correct")
                                            result=if(n==answer)"Correct! Sign in to earn points." else "Incorrect. Correct answer: $answer. Sign in to earn points."
                                        }else {
                                            val r=LiveTransport.request("/v1/auth/startup-quiz/answer",JSONObject().put("slot",q.getLong("slot")).put("answer",n),token)
                                            balance=r.getInt("balance")
                                            result=if(r.getBoolean("correct"))"Correct! +1 point" else "Incorrect. −1 point. Correct answer: "+r.getInt("correctAnswer")
                                        }
                                    }catch(e:CancellationException){throw e}catch(_:Exception){error="Score not confirmed. Retry or skip."}finally{busy=false}
                                }
                            }
                        },enabled=!busy,modifier=Modifier.fillMaxWidth()){Text(n.toString())}
                    }
                }
                result?.let{Text(it)}
                if(error.isNotEmpty())Text(error,color=MaterialTheme.colorScheme.error)
            }
        },
        confirmButton={TextButton(onClick={open=false},enabled=!busy){Text(if(result==null)"Skip" else "Continue")}}
    )
}
