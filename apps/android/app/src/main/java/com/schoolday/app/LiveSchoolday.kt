package com.schoolday.app

import kotlinx.coroutines.ensureActive
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.semantics.heading
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import java.util.UUID
@Composable private fun RegistrationReferenceField(value:String,onValueChange:(String)->Unit,label:String,fieldTag:String,keyboardType:androidx.compose.ui.text.input.KeyboardType=androidx.compose.ui.text.input.KeyboardType.Text){
    TextField(value=value,onValueChange=onValueChange,placeholder={Text(label)},singleLine=true,
        keyboardOptions=androidx.compose.foundation.text.KeyboardOptions(keyboardType=keyboardType),
        colors=TextFieldDefaults.colors(focusedContainerColor=Color.Transparent,unfocusedContainerColor=Color.Transparent,unfocusedIndicatorColor=MaterialTheme.colorScheme.outlineVariant),
        modifier=Modifier.fillMaxWidth().testTag(fieldTag).semantics{contentDescription=label})
}

@Composable private fun RegistrationReferenceMenu(label:String,value:String,onClick:()->Unit){
    Row(Modifier.fillMaxWidth().heightIn(min=52.dp).clickable(onClick=onClick),
        verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
        Text(label,modifier=Modifier.weight(1f));Text(value,color=MaterialTheme.colorScheme.onSurfaceVariant,modifier=Modifier.weight(1f),textAlign=androidx.compose.ui.text.style.TextAlign.End);Text("⌄")
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalComposeUiApi::class)
@Composable fun LiveSchoolday(){
    val context=LocalContext.current
    val scope=rememberCoroutineScope()
    var localStoreWarning by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        localStoreWarning = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
            try { LiveAssessmentScores.protectAll(context.applicationContext); LiveLocalStore(context.applicationContext).use { it.writableDatabase }; false } catch (_: Exception) { true }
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
        }catch(e:CancellationException){throw e}catch(_:Exception){serviceError=true}
        finally{checking=false}
    }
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
    val authPrefs=remember{context.getSharedPreferences("schoolday.auth.language",0)}
    var authLanguage by remember{mutableStateOf(authPrefs.getString("language","en")?:"en")}
    var languageMenu by remember{mutableStateOf(false)}
    fun tr(key:String)=RegistrationPresentation.text(authLanguage,key)
    var birthYear by remember{mutableStateOf("")}
    val birthYears=remember(nric){RegistrationPresentation.years(nric,::registrationNricError)}
    var birthYearMenu by remember{mutableStateOf(false)}
    var primaryInstitutionId by remember{mutableStateOf("")};var primaryInstitutionSearch by remember{mutableStateOf("")};var primaryInstitutions by remember{mutableStateOf(RegistrationPresentation.featured())};var primaryInstitutionMenu by remember{mutableStateOf(false)}
    LaunchedEffect(registering){if(registering){
        val cached=withContext(Dispatchers.IO){InstitutionDirectoryCache.read(context)}
        primaryInstitutions=withContext(Dispatchers.IO){InstitutionDirectoryCache.registrationRows(context,cached?.pack)}
        val age=System.currentTimeMillis()-(cached?.checkedAt ?: 0L)
        if(cached==null || age<0 || age>=InstitutionDirectoryCache.refreshMs) try {
            val response=LiveTransport.request("/v1/institutions/MY"+(cached?.let{"?version="+it.pack.getString("version")} ?: ""))
            val next=if(cached!=null && response.optBoolean("unchanged") && response.optString("version")==cached.pack.getString("version")) cached.pack else response
            require(InstitutionDirectoryCache.valid(next))
            require(cached==null || cached.pack.optString("coverage")=="featured-only" || next.optString("coverage")!="featured-only")
            primaryInstitutions=withContext(Dispatchers.IO){
                val (accepted,_)=InstitutionDirectoryCache.write(context,next,cached)
                InstitutionDirectoryCache.registrationRows(context,accepted)
            }
        } catch(e:CancellationException){throw e}catch(_:Exception){ /* Keep the local directory. */ }
    }}
    val nricError=registrationNricError(nric,birthYear)
    var registrationConsent by remember(registering,fullName,nric,email,birthYear,primaryInstitutionId){mutableStateOf(false)}
    var recoveryChallenge by remember{mutableStateOf(false)}
    var challenge by remember{mutableStateOf("")}
    var resendSeconds by remember{mutableStateOf(0)}
    LaunchedEffect(resendSeconds){if(resendSeconds>0){delay(1000);resendSeconds--}}
    var code by remember{mutableStateOf("")}
    var session by remember{mutableStateOf<LiveSession?>(null)}
    var restoring by remember{mutableStateOf(true)}
    val lockActivity = generateSequence(context) { current ->
        (current as? android.content.ContextWrapper)?.baseContext?.takeIf { it !== current }
    }.filterIsInstance<MainActivity>().firstOrNull()
    val lockState = remember { BiometricAccessState() }
    var lockRevision by remember { mutableIntStateOf(0) }
    var lockMessage by remember { mutableStateOf<String?>(null) }
    var lockPrompt by remember { mutableStateOf<android.os.CancellationSignal?>(null) }
    val lockScope = session?.token?.let(LiveBiometricLock::scope)
    val lockEnabled = lockRevision.let { lockScope?.let { LiveBiometricLock.enabled(context, it) } == true }
    val isAppLocked = lockRevision.let { lockScope?.let { lockState.locked(it, lockEnabled) } == true }
    SideEffect {
        val window = lockActivity?.window
        if (LiveBiometricLock.hasLock(context)) window?.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)
        else window?.clearFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)
    }
    DisposableEffect(lockActivity) {
        val observer = androidx.lifecycle.LifecycleEventObserver { _, event ->
            when(event) {
                androidx.lifecycle.Lifecycle.Event.ON_START -> { lockState.enterForeground(); lockRevision++ }
                androidx.lifecycle.Lifecycle.Event.ON_STOP -> {
                    lockState.enterBackground()
                    val prompt = lockPrompt
                    lockPrompt = null
                    prompt?.cancel()
                    lockRevision++
                }
                else -> Unit
            }
        }
        lockActivity?.lifecycle?.addObserver(observer)
        onDispose {
            lockActivity?.lifecycle?.removeObserver(observer)
            lockState.invalidate()
            lockPrompt?.cancel()
        }
    }
    fun verifyBiometrics(activate: Boolean = false, deactivate: Boolean = false) {
        val activity = lockActivity ?: return
        val expected = lockScope ?: return
        val attempt = lockState.begin(expected) ?: return
        val signal = android.os.CancellationSignal()
        lockMessage = null
        lockPrompt = signal
        LiveBiometricLock.authenticate(activity, expected, activate, signal) { ok, reason ->
            if (lockPrompt === signal) {
                lockPrompt = null
                val current = session?.token?.let(LiveBiometricLock::scope)
                val accepted = lockState.finish(attempt, current, ok)
                if (accepted && activate && !LiveBiometricLock.enable(context, expected)) lockMessage = "Could not save app lock."
                else if (accepted && deactivate && !LiveBiometricLock.disable(context, expected)) lockMessage = "Could not turn off app lock."
                else if (!accepted && current == expected) lockMessage = reason
                lockRevision++
            }
        }
    }
    var page by remember(session?.id){mutableStateOf("Chats")}
    var joinedRoomId by remember(session?.id){mutableStateOf("")}
    var groupThreadOpen by remember(session?.id){mutableStateOf(false)}
    var menuCategory by remember(session?.id){mutableStateOf("Connect")}
    var submenuCategory by remember(session?.id){mutableStateOf<String?>(null)}
    var quizRevision by remember(session?.id){mutableStateOf(0)}
    var target by remember{mutableStateOf("")}
    var pairing by remember{mutableStateOf("")}
    var chat by remember{mutableStateOf<LiveChat?>(null)}
    val privateSyncCursor=remember(chat,session){PrivateChatSyncCursor()}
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
    fun sendLoginCode(registration:Boolean,recovery:Boolean=false){if(resendSeconds>0||(registration&&(!registrationConsent||nricError!=null)))return;act{
        val b=JSONObject().put("email",email)
        if(registration)b.put("fullName",fullName).put("nric",nric).put("birthYear",birthYear.toInt()).put("primaryInstitutionId",primaryInstitutionId).put("consent",registrationConsent)
        val v=LiveTransport.request(if(recovery)"/v1/auth/recover" else if(registration)"/v1/auth/register" else "/v1/auth/login",b)
        recoveryChallenge=recovery;challenge=v.getString("requestId");code="";nric="";resendSeconds=60;status=if(recovery)"If eligible, a recovery code has been sent. Check your email." else "If eligible, a six-digit code has been sent. Check spam or junk mail. If you are new to Schoolday, choose Register."
    }}
    fun enter(c:LiveChat){privateSyncCursor.reset();chat=c;accepted=false;peerId="";nearbyEnabled=false;pending=emptyMap();lines=emptyList()}
    fun reset(retiringToken:String?=session?.token){privateSyncCursor.reset();lockActivity?.clearAssistantRequest();lockState.invalidate();val prompt=lockPrompt;lockPrompt=null;prompt?.cancel();lockRevision++;lockMessage=null;retiringToken?.let{val joinsCleared=LiveJoinQueue.clear(context,it);val scoresCleared=LiveAssessmentScores.clear(context,it);if(!joinsCleared||!scoresCleared)localStoreWarning=true};clearSchooldayPush(context);if(LiveSessionStore.clear(context))LiveBiometricLock.clearSession(context) else localStoreWarning=true;nearbyEnabled=false;peerId="";pending=emptyMap();session=null;chat=null;pairing="";target="";lines=emptyList();accepted=false;message="";status=""}
    // One foreground loop owns startup status and session validation. Wake
    // signals are conflated; loss of connectivity never clears saved sign-in.
    val startupWake=remember(context){Channel<Unit>(Channel.CONFLATED)}
    val connectivity=remember(context){context.getSystemService(android.net.ConnectivityManager::class.java)}
    fun networkAvailable():Boolean=runCatching{
        connectivity==null || connectivity.activeNetwork!=null
    }.getOrDefault(true)
    var startupConnected by remember(connectivity){mutableStateOf(networkAvailable())}
    var startupForeground by remember(lifecycle){mutableStateOf(lifecycle?.currentState?.isAtLeast(androidx.lifecycle.Lifecycle.State.STARTED)!=false)}
    DisposableEffect(lifecycle,connectivity,startupWake){
        val observer=androidx.lifecycle.LifecycleEventObserver{_,event->
            when(event){
                androidx.lifecycle.Lifecycle.Event.ON_START->{startupForeground=true;startupConnected=networkAvailable();startupWake.trySend(Unit)}
                androidx.lifecycle.Lifecycle.Event.ON_STOP->{startupForeground=false;startupWake.trySend(Unit)}
                else->Unit
            }
        }
        lifecycle?.addObserver(observer)
        val callback=object:android.net.ConnectivityManager.NetworkCallback(){
            private fun changed(){scope.launch{startupConnected=networkAvailable();startupWake.trySend(Unit)}}
            override fun onAvailable(network:android.net.Network)=changed()
            override fun onLost(network:android.net.Network)=changed()
        }
        val registered=connectivity!=null && runCatching{connectivity?.registerDefaultNetworkCallback(callback)}.isSuccess
        onDispose{
            lifecycle?.removeObserver(observer)
            if(registered)runCatching{connectivity?.unregisterNetworkCallback(callback)}
        }
    }
    LaunchedEffect(session?.token,restoring){startupWake.trySend(Unit)}
    LaunchedEffect(startupWake){
        var serviceFailures=0
        var sessionFailures=0
        while(true){
            val saved=if(restoring && session==null)LiveSessionStore.read(context) else SavedSessionRead.Missing
            if(restoring && session==null && saved==SavedSessionRead.Missing)restoring=false
            if(!startupForeground || !startupConnected){
                if(!startupConnected)serviceError=true
                // A missed/unavailable callback must not strand a saved login.
                withTimeoutOrNull(30_000L){startupWake.receive()}
                startupConnected=networkAvailable()
                continue
            }
            // Status checks preserve the last verified service capabilities.
            refreshService()
            serviceFailures=if(serviceError)(serviceFailures+1).coerceAtMost(5) else 0
            if(!startupForeground || !startupConnected)continue
            val activeSession=session
            val token=activeSession?.token ?: if(restoring)(saved as? SavedSessionRead.Saved)?.token else null
            if(token!=null){
                val result=validateLiveSession(
                    isCurrent={startupForeground && startupConnected && if(activeSession!=null)session===activeSession else restoring && session==null},
                    request={
                        val response=LiveTransport.request("/v1/auth/session",token=token)
                        val fresh=parseLiveSession(response)
                        requireMatchingSession(token,activeSession?.id,fresh.token,fresh.id,response.getLong("expiresAt"),System.currentTimeMillis())
                        fresh
                    },
                    onAuthorized={if(activeSession==null){session=it;restoring=false}},
                    onRetired={reset(token);restoring=false},
                )
                sessionFailures=if(result==LiveSessionCheck.Retry)(sessionFailures+1).coerceAtMost(5) else 0
            }else sessionFailures=if(restoring && saved==SavedSessionRead.Unavailable)(sessionFailures+1).coerceAtMost(5) else 0
            withTimeoutOrNull(startupRetryDelay(maxOf(serviceFailures,sessionFailures))){startupWake.receive()}
        }
    }
    suspend fun refresh(c:LiveChat,s:LiveSession):Boolean {
        if(chat!==c||session!==s)return false
        val attempt=privateSyncCursor.begin()?:return false
        val path="/v1/chat/"+c.id+"/messages"
        fun current()=chat===c&&session===s&&privateSyncCursor.current(attempt)
        try {
            val v=LiveTransport.request(path+attempt.suffix,token=s.token,expectedAccount=s.id)
            if(!current())return false
            val next=v.opt("nextAfter")
            val more=v.opt("hasMore")
            if((!v.isNull("nextAfter")&&next !is String)||(!v.isNull("hasMore")&&more !is Boolean)){
                privateSyncCursor.reset();return false
            }
            val isAccepted=v.getBoolean("accepted")
            if(!isAccepted){
                privateSyncCursor.accept(attempt,false,null,false)
                accepted=false;peerId="";nearbyEnabled=false;lines=emptyList();return false
            }
            val array=v.getJSONArray("messages")
            val result=(0 until array.length()).map{i->
                val m=array.getJSONObject(i);val id=m.getString("id");val sender=m.getString("sender")
                LiveLine(id,sender==s.id,LiveTransport.open(c,id,sender,m.getString("ciphertext")))
            }
            if(!current())return false
            val catchUp=privateSyncCursor.accept(attempt,true,next as? String,more==true)?:return false
            accepted=true;peerId=v.optString("peerId")
            lines=(lines+result).distinctBy{it.id}.takeLast(500)
            for((id,ciphertext) in pending.toMap().entries.filter{privateSyncCursor.mayRetry(it.key)}.take(10)){
                if(!current())break
                try{
                    LiveTransport.request(path,JSONObject().put("id",id).put("ciphertext",ciphertext),s.token,s.id)
                }catch(e:LiveHttpError){
                    if(current()&&e.status==409&&e.message=="Message ID conflict"){
                        privateSyncCursor.retainConflict(id)
                        status="A pending message conflicts with a server record. Reopen this chat to retry."
                        continue
                    }
                    throw e
                }
                outbox.remove(s.id,c.id,id)
                if(current())pending=pending-id
            }
            return catchUp
        }catch(e:CancellationException){throw e}catch(e:Exception){
            if(current()){
                if(e is LiveHttpError){
                    if(e.status==400&&attempt.anchor!=null)privateSyncCursor.reset()
                    if(e.status in setOf(401,403,404,409)){
                        privateSyncCursor.reset();accepted=false;nearbyEnabled=false;peerId="";lines=emptyList()
                    }
                }
                status="Unable to refresh. Reconnect or sign in again."
            }
            return false
        }finally{privateSyncCursor.finish(attempt)}
    }
    LaunchedEffect(chat,session,capabilities){
        val c=chat;val s=session
        if(c!=null&&s!=null&&(capabilities?.optBoolean("privateSync")==true||(capabilities==null&&accepted))){
            var burst=0
            while(true){
                val more=refresh(c,s)
                burst=if(more&&burst<3)burst+1 else 0
                delay(if(burst>0)250 else 3000)
            }
        }
    }
    val assistantRequest=lockActivity?.assistantRequest
    val assistantActive=lockActivity?.assistantActive==true
    LaunchedEffect(assistantRequest,assistantActive,restoring,session?.token,isAppLocked,busy){
        val request=assistantRequest ?: return@LaunchedEffect
        if(restoring)return@LaunchedEffect
        val current=session?.token?.let(LiveBiometricLock::scope)
        if(!request.validFor(current,android.os.SystemClock.elapsedRealtime())){
            lockActivity?.clearAssistantRequest(request)
            return@LaunchedEffect
        }
        if(!assistantActive||isAppLocked||busy)return@LaunchedEffect
        // Only the existing authenticated workspace is selected. The startup
        // quiz and biometric, session and API guards remain in force.
        if(lockActivity?.takeAssistantRequest(request)!=true)return@LaunchedEffect
        if(LivePilotNavigation.allows(request.destination)){
            menuCategory=request.category;submenuCategory=null;joinedRoomId=""
            page=request.destination;nearbyEnabled=false
        }
    }
    Surface(Modifier.fillMaxSize()){
      if (isAppLocked) {
          androidx.activity.compose.BackHandler { /* Do not reveal the signed-in workspace. */ }
          Box(Modifier.fillMaxSize().safeDrawingPadding().padding(24.dp), contentAlignment = Alignment.Center) {
              Column(horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(12.dp)) {
                  Text("Schoolday is locked", style=MaterialTheme.typography.headlineSmall)
                  Button(onClick={verifyBiometrics()},enabled=lockPrompt==null){Text("Unlock with biometrics")}
                  lockMessage?.let{Text(it,style=MaterialTheme.typography.bodySmall)}
                  OutlinedButton(onClick={reset()}){Text("Sign out on this device")}
              }
          }
          return@Surface
      }
      Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding()){
        LaunchedEffect(session?.token){val token=session?.token ?: return@LaunchedEffect;while(true){delay(300000);try{refreshSchooldayPush(context,token){session?.token==token}}catch(e:CancellationException){throw e}catch(_:Exception){}}}
        LaunchedEffect(session?.token){val token=session?.token ?: return@LaunchedEffect;while(true){
            for(id in LiveJoinQueue.pending(context,token)){
                try{LiveTransport.request("/v1/rooms/community/join",JSONObject().put("institutionId",id),token);LiveJoinQueue.remove(context,token,id)}
                catch(e:CancellationException){throw e}catch(e:LiveHttpError){if(e.status in listOf(400,403,404,409,422))continue else break}catch(_:Exception){break}
            };delay(10000)
        }}
        key(session?.token,quizRevision){StartupQuiz(session?.token)}
        fun returnToSubmenu(){submenuCategory=menuCategory;page="Chats";joinedRoomId="";nearbyEnabled=false}
        val activeSession=session
        // Android system back returns to the current module menu; room threads own their back handling.
        androidx.activity.compose.BackHandler(enabled=activeSession!=null && page!="Chats" && !busy){
            when(page){
                "Notifications"->page="Profile"
                "ModuleMenu"->{menuCategory="Connect";joinedRoomId="";page="Chats";nearbyEnabled=false}
                else->returnToSubmenu()
            }
        }
        if(activeSession!=null)PushPermissionOnboarding(activeSession.token){session?.token==activeSession.token}
        SignedInShell(activeSession, page, menuCategory, submenuCategory, busy, groupThreadOpen,
            onCategory = { submenuCategory=it },
            onDestination = { category, destination ->
                menuCategory=category;submenuCategory=null;joinedRoomId="";page=destination;nearbyEnabled=false
            },
            isCurrent = { activeSession != null && session?.token == activeSession.token && session?.id == activeSession.id },
            menuForeground = startupForeground && startupConnected,
            legacy = { user -> LiveTicTacToe(user.token,Modifier.weight(1f)) }
        ) {
        if(activeSession!=null&&page=="Chats"){
            key(activeSession.id){InstitutionRooms(activeSession.token,capabilities?.optBoolean("institutionRooms")==true,Modifier.weight(1f),joinedRoomId,{submenuCategory="Connect"},{groupThreadOpen=it},onChat={id->if(session===activeSession){val key=LiveTransport.newKey();pairing=id+"."+LiveTransport.hex(key);enter(LiveChat(id,key));page="Private"}},metadataAccount=activeSession.id,metadataExpiry=activeSession.expiresAt,metadataEnabled=capabilities?.optBoolean("offlineRoomMetadata")==true)}
        }else if(activeSession!=null&&page=="Institutions"){
            LiveInstitutionDirectory(activeSession.token,capabilities?.optBoolean("institutionRooms")==true,{id->joinedRoomId=id;menuCategory="Connect";page="Chats"},Modifier.weight(1f))
        }else if(activeSession!=null&&(page=="Calls"||page=="Friends")){
            key(activeSession.id,page){LiveConnect(page,activeSession.token,Modifier.weight(1f),onPrivate={page="Private"}){returnToSubmenu()}}
        }else if(activeSession!=null&&page=="Notifications"){
            key(activeSession.id){LiveNotifications(activeSession.token,Modifier.weight(1f),{session?.token==activeSession.token}){page="Profile"}}
        }else if(activeSession!=null&&page in liveLearnModules){
            key(activeSession.id,page){LiveLearning(page,activeSession.token,Modifier.weight(1f),{returnToSubmenu()},{quizRevision++})}
        }else if(activeSession!=null&&page in liveMeModules){
            key(activeSession.id,activeSession.token,page){LiveMe(page,activeSession.token,Modifier.weight(1f)){returnToSubmenu()}}
        }else if(activeSession!=null&&page in liveAwardModules){
            key(activeSession.id,page){LiveAwards(page,activeSession.token,Modifier.weight(1f)){returnToSubmenu()}}
        }else if(activeSession!=null&&page=="VersionUpdates"){
            Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
                TextButton(onClick={page="Profile";menuCategory="Me"}){Text("‹ Profile")}
                Text("Version updates",style=MaterialTheme.typography.headlineSmall,modifier=Modifier.semantics{heading()})
                Text("Version "+BuildConfig.VERSION_NAME,style=MaterialTheme.typography.titleLarge)
                Text("What's new",style=MaterialTheme.typography.titleMedium)
                val notes=BuildConfig.SCHOOLDAY_RELEASE_NOTES.lines().map{it.trim()}.filter{it.isNotEmpty()}
                if(notes.isEmpty())Text("Release notes are unavailable for this build.")
                else notes.forEach{note->Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){Text("•");Text(note,modifier=Modifier.weight(1f))}}
            }
        }else if(activeSession!=null&&page=="Credits"){
            Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
                TextButton(onClick={page="Profile";menuCategory="Me"}){Text("‹ Profile")}
                Text("Credits",style=MaterialTheme.typography.headlineSmall,modifier=Modifier.semantics{heading()})
                Text("Schoolday",style=MaterialTheme.typography.titleLarge)
                TextButton(onClick={page="VersionUpdates"}){Text("Version "+BuildConfig.VERSION_NAME)}
                Text("Developed by the Schoolday project.")
                Text("Technology",style=MaterialTheme.typography.titleMedium)
                Text("Kotlin and Jetpack Compose (Android); Swift and SwiftUI (iOS); React, TypeScript and Vite (web); Node.js and PostgreSQL (API).")
                Text("Thank you to the educators, learners, families, testers and open-source communities supporting Schoolday.")
                val uriHandler=androidx.compose.ui.platform.LocalUriHandler.current
                TextButton(onClick={uriHandler.openUri("https://schoolday.my/")}){Text("schoolday.my")}
            }
        }else if(activeSession!=null&&page=="Rankings"){
            Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp)){
                AutomaticActivityLeaderboard(activeSession.token){returnToSubmenu()}
            }
        }else{
        Column(Modifier.weight(1f).fillMaxWidth().background(if(session==null)MaterialTheme.colorScheme.surfaceVariant else Color.Transparent).verticalScroll(rememberScrollState()).padding(horizontal=if(session==null)12.dp else 20.dp,vertical=if(session==null)8.dp else 20.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
        if(localStoreWarning)Text("Local storage unavailable. Online features remain available.",style=MaterialTheme.typography.bodySmall)
        if(!LiveTransport.configured())Text("Account service is not configured. Ask the Schoolday administrator.",color=MaterialTheme.colorScheme.error)
        if(serviceError){Text("Unable to check account service availability.");TextButton(onClick={scope.launch{refreshService()}}){Text("Retry connection")}}
        if(capabilities!=null&&!authReady){Text(if(capabilities?.optBoolean("accountAuthentication")==true)"Authentication dependencies are unavailable." else "Account authentication is temporarily unavailable.");TextButton(onClick={scope.launch{refreshService()}},enabled=!checking){Text("Retry connection")}}
        if(capabilities?.optBoolean("accountAuthentication")==true&&capabilities?.optBoolean("accountRegistration")==false)Text("New registrations are currently closed. Existing users can sign in.")
        val s=session
        if(s==null && BuildConfig.QUIZ_SPKI.isNotBlank()){
            var publicPractice by remember{mutableStateOf(false)}
            TextButton(onClick={publicPractice=!publicPractice}){Text("Public offline practice on this device")}
            if(publicPractice){
                Text("Anyone using this device can open these downloads. Account downloads stay separate.")
                OfflinePractice("public-device")
            }
        }
        if(restoring&&s==null){Text("Checking your saved sign-in…");TextButton(onClick={reset(LiveSessionStore.load(context));restoring=false}){Text("Use another account")}}
        else if(s==null){
            Surface(shape=RoundedCornerShape(28.dp),color=MaterialTheme.colorScheme.surface,modifier=Modifier.fillMaxWidth().semantics{testTagsAsResourceId=true}){Column(Modifier.padding(horizontal=20.dp,vertical=14.dp)) {
            Text("Schoolday",style=MaterialTheme.typography.displaySmall.copy(fontFamily=androidx.compose.ui.text.font.FontFamily.Serif,fontStyle=androidx.compose.ui.text.font.FontStyle.Italic,fontWeight=androidx.compose.ui.text.font.FontWeight.Black),modifier=Modifier.align(Alignment.CenterHorizontally).padding(vertical=12.dp))
            Spacer(Modifier.height(12.dp))

            if(challenge.isEmpty()){
                SingleChoiceSegmentedButtonRow(modifier=Modifier.fillMaxWidth().padding(bottom=8.dp)){
                    SegmentedButton(selected=!registering,modifier=Modifier.testTag("schoolday-auth-login"),onClick={registering=false;registrationConsent=false},enabled=!busy,shape=SegmentedButtonDefaults.itemShape(index=0,count=2),colors=SegmentedButtonDefaults.colors(activeContainerColor=MaterialTheme.colorScheme.surface,inactiveContainerColor=MaterialTheme.colorScheme.surfaceVariant),icon={}){Text(tr("Login"))}
                    SegmentedButton(selected=registering,modifier=Modifier.testTag("schoolday-auth-register"),onClick={registering=true;registrationConsent=false},enabled=!busy&&capabilities?.optBoolean("accountRegistration")!=false,shape=SegmentedButtonDefaults.itemShape(index=1,count=2),colors=SegmentedButtonDefaults.colors(activeContainerColor=MaterialTheme.colorScheme.surface,inactiveContainerColor=MaterialTheme.colorScheme.surfaceVariant),icon={}){Text(tr("Register"))}
                }
                HorizontalDivider()
                if(registering){
                    RegistrationReferenceField(fullName,{fullName=it.uppercase(java.util.Locale.ROOT);registrationConsent=false},tr("Full name"),"schoolday-auth-full-name")
                }
                RegistrationReferenceField(email,{email=it;registrationConsent=false},tr("Email"),"schoolday-auth-email",androidx.compose.ui.text.input.KeyboardType.Email)
                if(registering){
                    RegistrationReferenceField(nric,{nric=it.filter{ch->ch in '0'..'9'||ch=='-'}.take(14);birthYear=RegistrationPresentation.years(nric,::registrationNricError).singleOrNull()?:"";registrationConsent=false},tr("NRIC (12 digits)"),"schoolday-auth-nric",androidx.compose.ui.text.input.KeyboardType.Number)
                    if(birthYears.size>1)Box{OutlinedButton(onClick={birthYearMenu=true},modifier=Modifier.fillMaxWidth()){LiveNavigationIcon("RegistrationCalendar",false);Spacer(Modifier.width(8.dp));Text(tr("Confirm birth year")+" · "+birthYear.ifEmpty{tr("Not selected")},modifier=Modifier.weight(1f));Text("⌄")};DropdownMenu(expanded=birthYearMenu,onDismissRequest={birthYearMenu=false}){birthYears.forEach{year->DropdownMenuItem(text={Text(year)},onClick={birthYear=year;registrationConsent=false;birthYearMenu=false})}}}
                    if(nricError==null){val (date,state,sex)=RegistrationPresentation.preview(nric,birthYear);Text(tr("Birth date")+": "+date);Text(tr("Birth state")+": "+tr(state));Text(tr("NRIC sex indicator (estimated)")+": "+tr(sex))}
                    RegistrationReferenceField(primaryInstitutionSearch,{primaryInstitutionSearch=it},tr("Search primary institution"),"schoolday-auth-institution-search")
                    Box{RegistrationReferenceMenu(tr("Institution"),primaryInstitutions.firstOrNull{it.optString("id")==primaryInstitutionId}?.optString("name")?.let(RegistrationInstitutionNames::display)?:tr("Not selected")){primaryInstitutionMenu=true};DropdownMenu(expanded=primaryInstitutionMenu,onDismissRequest={primaryInstitutionMenu=false}){DropdownMenuItem(text={Text(tr("Institution"))},onClick={primaryInstitutionId="";registrationConsent=false;primaryInstitutionMenu=false});primaryInstitutions.filter{it.optString("id")==primaryInstitutionId || RegistrationInstitutionNames.matches(it.optString("id"),it.optString("name"),it.optString("canonicalName"),primaryInstitutionSearch)}.take(100).forEach{school->DropdownMenuItem(text={Text(RegistrationInstitutionNames.display(school.optString("name")))},onClick={primaryInstitutionId=school.optString("id");registrationConsent=false;primaryInstitutionMenu=false})}}}
                    if(nric.isNotEmpty()&&nricError!=null)Text(tr(nricError),color=MaterialTheme.colorScheme.error,style=MaterialTheme.typography.bodySmall)
                }
                HorizontalDivider()
                Box{RegistrationReferenceMenu(tr("Language"),RegistrationPresentation.languages.firstOrNull{it.first==authLanguage}?.second?:"English"){languageMenu=true};DropdownMenu(expanded=languageMenu,onDismissRequest={languageMenu=false}){RegistrationPresentation.languages.forEach{(id,label)->DropdownMenuItem(text={Text(label)},onClick={authLanguage=id;authPrefs.edit().putString("language",id).apply();languageMenu=false})}}}
                HorizontalDivider()
                if(registering){
                    Row(Modifier.fillMaxWidth().heightIn(min=52.dp),verticalAlignment=Alignment.CenterVertically){
                        Text(tr("Country"),modifier=Modifier.weight(1f));Text(tr("Malaysia"),color=MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    HorizontalDivider()
                    Row(Modifier.fillMaxWidth().padding(vertical=8.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
                        Text(tr("I agree to registration data processing and the Terms of Service."),style=MaterialTheme.typography.bodyMedium,modifier=Modifier.weight(1f))
                        Switch(checked=registrationConsent,onCheckedChange={registrationConsent=it},enabled=!busy,modifier=Modifier.semantics{contentDescription=tr("I agree to registration data processing and the Terms of Service.")})
                    }
                    val privacyUri=androidx.compose.ui.platform.LocalUriHandler.current
                    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.Center){
                        TextButton(onClick={privacyUri.openUri("https://schoolday.my/privacy/")}){Text(tr("Privacy policy"),style=MaterialTheme.typography.labelSmall)}
                        TextButton(onClick={privacyUri.openUri(if(authLanguage=="ms")"https://schoolday.my/terms/#malay" else "https://schoolday.my/terms")}){Text(tr("Terms of Service"),style=MaterialTheme.typography.labelSmall)}
                    }
                    HorizontalDivider()
                }
                TextButton(onClick={sendLoginCode(registering)},enabled=!busy&&resendSeconds==0&&LiveTransport.configured()&&authReady&&email.isNotBlank()&&(!registering||(registrationConsent&&nricError==null&&capabilities?.optBoolean("accountRegistration")==true&&fullName.isNotBlank()&&nric.isNotBlank())),modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).semantics{contentDescription=tr(if(registering)"Send registration code" else "Send login code")}){Text(if(resendSeconds>0)"Request code in ${resendSeconds}s" else if(registering){if(authLanguage=="en")"Registration Code" else tr("Registration code")} else tr("Send login code"))}
                if(!registering)TextButton(onClick={sendLoginCode(false,recovery=true)},enabled=!busy&&resendSeconds==0&&LiveTransport.configured()&&authReady&&email.isNotBlank()){Text("Recover account")}
            }else{
                Text(if(recoveryChallenge)"Verifying this one-time code signs out your previous sessions and cancels earlier sign-in codes." else tr(if(registering)"Check your email for the six-digit registration code." else "Check your email for the six-digit login code."))
                OutlinedTextField(code,{code=it.filter{c->c in '0'..'9'}.take(6)},label={Text(if(recoveryChallenge)"Recovery code" else tr(if(registering)"Registration code" else "Login code"))},leadingIcon={LiveNavigationIcon("RegistrationCode",false)},singleLine=true,modifier=Modifier.fillMaxWidth())
                Button(onClick={act{
                    val v=LiveTransport.request("/v1/auth/verify",JSONObject().put("requestId",challenge).put("code",code))
                    val verified=parseLiveSession(v);LiveSessionStore.save(context,verified.token);session=verified
                    recoveryChallenge=false;challenge="";code="";nric="";fullName="";email="";birthYear="";primaryInstitutionId="";primaryInstitutionSearch="";if(v.optBoolean("recovered"))status="Account recovered. Your previous sessions are signed out.";if(v.optInt("welcomePointsGranted",0)==100)status="Welcome to Schoolday! You received 100 activity points."
                }},enabled=!busy&&code.length==6){Text(tr("Verify code"))}
                if(!registering)TextButton(onClick={sendLoginCode(false,recovery=recoveryChallenge)},enabled=!busy&&resendSeconds==0){Text(if(resendSeconds>0)"Resend in "+resendSeconds+"s" else if(recoveryChallenge)"Resend recovery code" else tr("Resend same code"))}
                TextButton(onClick={recoveryChallenge=false;challenge="";code="";status=""},enabled=!busy){Text(if(resendSeconds>0)"Change email · resend in ${resendSeconds}s" else "Use another email or request a new code")}
            }
            }}
        }else{
            if(page=="Profile"){
            Column(Modifier.fillMaxWidth().padding(vertical=16.dp),horizontalAlignment=Alignment.CenterHorizontally){key(s.token){ProfileAvatar(s.token,s.name.take(1).uppercase())};Text(s.name.uppercase(java.util.Locale.ROOT),style=MaterialTheme.typography.headlineSmall,textAlign=androidx.compose.ui.text.style.TextAlign.Center,fontWeight=FontWeight.Bold);Text(s.email,style=MaterialTheme.typography.bodyMedium)}
            Card(Modifier.fillMaxWidth()){Column(Modifier.padding(14.dp)){Text("Preferences",style=MaterialTheme.typography.titleMedium);NotificationEntry(s.token){page="Notifications"};HorizontalDivider();TextButton(onClick={menuCategory="Connect";joinedRoomId="";page="Chats"},modifier=Modifier.fillMaxWidth()){Text("Chats",Modifier.weight(1f));Text("›")};HorizontalDivider();TextButton(onClick={menuCategory="Achievements";page="Rankings"},modifier=Modifier.fillMaxWidth()){Text("Rankings",Modifier.weight(1f));Text("›")}}}
            Card(Modifier.fillMaxWidth()){Column(Modifier.padding(14.dp)){
                Text("Privacy & account",style=MaterialTheme.typography.titleMedium);PrivateProfileControls(s.token)
                if(capabilities?.opt("deviceLink")==true)key(s.id,s.token){NativeDeviceLinks(s)}
                OutlinedButton(onClick={verifyBiometrics(activate=!lockEnabled,deactivate=lockEnabled)},enabled=lockPrompt==null && (lockEnabled || LiveBiometricLock.available(context))){
                    Text(if(lockEnabled) "Turn off biometric app lock" else "Enable biometric app lock")
                }
                if(!LiveBiometricLock.available(context)&&!lockEnabled) Text("Requires enrolled strong biometrics on Android 11 or later.",style=MaterialTheme.typography.bodySmall)
                lockMessage?.let{Text(it,style=MaterialTheme.typography.bodySmall)}
            }}
            Card(Modifier.fillMaxWidth()){Column(Modifier.padding(14.dp)){PrimaryInstitutionSetting(s.token)}}
            var activityPoints by remember(s.token){mutableStateOf<Int?>(null)}
            LaunchedEffect(s.token){try{activityPoints=LiveTransport.request("/v1/auth/activity-points",token=s.token).getInt("balance")}catch(e:CancellationException){throw e}catch(_:Exception){activityPoints=null}}
            Text("Activity points: "+(activityPoints?.toString()?:"—"))
            Card(Modifier.fillMaxWidth()){Column(Modifier.padding(14.dp)){Text("About Schoolday",style=MaterialTheme.typography.titleMedium);TextButton(onClick={page="VersionUpdates"},modifier=Modifier.fillMaxWidth()){Text("Version",Modifier.weight(1f));Text(BuildConfig.VERSION_NAME+" ›")};HorizontalDivider();TextButton(onClick={page="Credits"},modifier=Modifier.fillMaxWidth()){Text("Credits",Modifier.weight(1f));Text("›")}}}
            }
            if(page=="Private"){
            if(capabilities?.optBoolean("privateSync")==true||(capabilities==null&&chat!=null&&accepted)){
            Text("Private chat",style=MaterialTheme.typography.titleLarge)
            Text("Only accepted friends can start a private chat. Share the pairing code privately; it contains the encryption key. Keep it to reopen this chat.",style=MaterialTheme.typography.bodySmall)
            OutlinedTextField(target,{target=it},label={Text("Recipient email")},singleLine=true,modifier=Modifier.fillMaxWidth())
            Button(onClick={act{
                val v=LiveTransport.request("/v1/chat/invite",JSONObject().put("email",target),s.token,s.id)
                if(session!==s)return@act
                val id=v.getString("conversationId");val key=LiveTransport.newKey()
                pairing=id+"."+LiveTransport.hex(key);enter(LiveChat(id,key))
            }},enabled=!busy&&target.isNotBlank()){Text("Create invitation")}
            OutlinedTextField(pairing,{pairing=it},label={Text("Pairing code")},modifier=Modifier.fillMaxWidth())
            PairingQrImport(enabled=!busy,onCode={pairing=it})
            OutlinedButton(onClick={val clip=context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager;clip.setPrimaryClip(ClipData.newPlainText("Private pairing code",pairing));status="Pairing code copied. Share privately."},enabled=pairing.isNotEmpty()){Text("Copy private pairing code")}
            Button(onClick={act{
                val p=pairing.trim().split(".");require(p.size==2){"Invalid pairing code"}
                val id=UUID.fromString(p[0]).toString();val key=LiveTransport.bytes(p[1]);require(key.size==32){"Invalid pairing key"}
                LiveTransport.request("/v1/chat/join",JSONObject().put("conversationId",id),s.token,s.id)
                if(session===s)enter(LiveChat(id,key))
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
                        LiveTransport.request("/v1/chat/"+c.id+"/messages",JSONObject().put("id",id).put("ciphertext",encrypted),s.token,s.id)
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
        if(s==null||page=="Profile"){
            if(s==null)Surface(shape=RoundedCornerShape(28.dp),color=MaterialTheme.colorScheme.surface,modifier=Modifier.fillMaxWidth()){
                Row(Modifier.padding(horizontal=8.dp,vertical=4.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(4.dp)){
                    Row(Modifier.weight(1f).heightIn(min=44.dp).clickable(enabled=!checking){scope.launch{refreshService()}}.semantics{contentDescription=dotLabel+". Check again"},verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(4.dp)){
                        Box(Modifier.size(8.dp).background(dotColor,CircleShape));Text(tr("Service status"),style=MaterialTheme.typography.labelSmall)
                    }
                    val help=androidx.compose.ui.platform.LocalUriHandler.current
                    TextButton(onClick={runCatching{help.openUri("mailto:cs@schoolday.my")}.onFailure{status="Contact cs@schoolday.my for assistance."}},contentPadding=PaddingValues(horizontal=4.dp)){Text("Report Issues",style=MaterialTheme.typography.labelMedium,fontWeight=FontWeight.Bold)}
                    Text("v"+BuildConfig.VERSION_NAME,style=MaterialTheme.typography.labelSmall,modifier=Modifier.weight(1f),textAlign=androidx.compose.ui.text.style.TextAlign.End)
                }
            }else Surface(shape=RoundedCornerShape(12.dp),color=MaterialTheme.colorScheme.surfaceVariant,modifier=Modifier.fillMaxWidth()){
                Row(Modifier.clickable(enabled=!checking){scope.launch{refreshService()}}.semantics{contentDescription=dotLabel+". Check again"}.padding(16.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(6.dp)){
                    Box(Modifier.size(8.dp).background(dotColor,CircleShape));Text(tr("Service status"),style=MaterialTheme.typography.labelSmall);Spacer(Modifier.weight(1f));Text("v"+BuildConfig.VERSION_NAME,style=MaterialTheme.typography.labelSmall)
                }
            }
            if(s!=null&&page=="Profile"){
                OutlinedButton(onClick={act{
                    try{LiveTransport.request("/v1/auth/logout",JSONObject(),s.token)}catch(e:LiveHttpError){if(e.status!=401)throw e}
                    if(session?.token==s.token)reset()
                }},enabled=!busy,modifier=Modifier.fillMaxWidth()){Text("Sign out",color=MaterialTheme.colorScheme.error)}
            }
        }else HorizontalDivider()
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
internal fun StartupQuiz(token:String?,embedded:Boolean=false,onDone:()->Unit={}) {
    var open by remember(token){mutableStateOf(true)}
    var question by remember(token){mutableStateOf<JSONObject?>(null)}
    var balance by remember(token){mutableStateOf<Int?>(null)}
    var result by remember(token){mutableStateOf<String?>(null)}
    var detail by remember(token){mutableStateOf("")}
    var error by remember(token){mutableStateOf("")}
    var busy by remember(token){mutableStateOf(false)}
    var selected by remember(token){mutableStateOf("")}
    var retry by remember(token){mutableStateOf(0)}
    val scope=rememberCoroutineScope()
    LaunchedEffect(token,retry){
        error="";question=null;selected="";result=null;detail=""
        try {
            if(token==null){
                val pack=LiveTransport.request("/v1/quiz/quick-practice").getJSONArray("questions")
                val valid=(0 until pack.length()).map{pack.getJSONObject(it)}.filter{q->
                    val choices=q.optJSONArray("options")
                    val ids=if(choices==null)emptyList() else (0 until choices.length()).map{choices.getJSONObject(it).optString("id")}
                    q.optString("id").isNotBlank()&&q.optString("prompt").isNotBlank()&&ids.size>=2&&ids.none{it.isBlank()}&&ids.toSet().size==ids.size&&q.optString("correctAnswer") in ids
                }
                question=valid.random()
            }else{
                val q=LiveTransport.request("/v1/auth/startup-quiz/v2",JSONObject(),token)
                require(q.has("slot")&&q.has("bankVersion")&&q.has("balance")&&q.has("settled")&&q.optJSONArray("options")!=null)
                question=q;balance=q.getInt("balance")
            }
        }catch(e:CancellationException){throw e}catch(_:Exception){error="Unable to download the quiz. Retry or skip."}
    }
    if(open&&balance!=null)Text("Activity points: "+balance)
    val quizContent:@Composable ()->Unit={
            Column(if(embedded)Modifier.fillMaxWidth() else Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(12.dp)){
                Text(if(token==null)"Practice mode · Sign in to earn points" else "Correct +1 · Incorrect −1 · Skip 0",style=MaterialTheme.typography.bodySmall)
                val q=question
                if(q==null&&error.isEmpty())CircularProgressIndicator(Modifier.size(28.dp))
                if(q!=null&&q.optBoolean("settled"))Text("Points already recorded for this interval. Try again in a few minutes.")
                if(q!=null&&!q.optBoolean("settled")){
                    Text(q.getString("subject"),style=MaterialTheme.typography.labelMedium)
                    Text(q.getString("prompt"),style=MaterialTheme.typography.titleLarge)
                    val image=q.optJSONObject("image")
                    if(image!=null){
                        val bitmap=remember(image.optString("data")){runCatching{
                            val data=image.getString("data");require(data.startsWith("data:image/png;base64,")&&data.length<=400000)
                            val bytes=android.util.Base64.decode(data.substringAfter(','),android.util.Base64.DEFAULT)
                            android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.size)?.asImageBitmap()
                        }.getOrNull()}
                        if(bitmap!=null) androidx.compose.foundation.Image(bitmap,contentDescription=image.optString("alt"),modifier=Modifier.fillMaxWidth().heightIn(max=180.dp),contentScale=androidx.compose.ui.layout.ContentScale.Fit)
                        else Text(image.optString("alt"),style=MaterialTheme.typography.bodySmall)
                    }
                    val choices=q.getJSONArray("options")
                    for(i in 0 until choices.length()){
                        val option=choices.getJSONObject(i);val id=option.getString("id")
                        val chosen=selected==id
                        OutlinedButton(onClick={selected=id},enabled=!busy&&result==null,modifier=Modifier.fillMaxWidth().heightIn(min=56.dp),
                            shape=androidx.compose.foundation.shape.RoundedCornerShape(12.dp),
                            colors=ButtonDefaults.outlinedButtonColors(containerColor=if(chosen)MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surface,contentColor=MaterialTheme.colorScheme.onSurface)){
                            Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){
                                Text(('A'+i).toString(),fontWeight=androidx.compose.ui.text.font.FontWeight.Bold)
                                Text(option.getString("text"),modifier=Modifier.weight(1f))
                                RadioButton(selected=chosen,onClick=null,enabled=!busy&&result==null)
                            }
                        }
                    }
                }
                result?.let{Text(it,style=MaterialTheme.typography.titleMedium);if(detail.isNotEmpty())Text(detail)}
                if(error.isNotEmpty())Text(error,color=MaterialTheme.colorScheme.error)
                if(error.isNotEmpty())TextButton(onClick={retry++},enabled=!busy){Text(if(q==null)"Retry download" else "Load question again")}
                if(q!=null&&!q.optBoolean("settled")&&result==null)Button(onClick={
                    if(!busy&&selected.isNotEmpty()){
                        busy=true;error=""
                        scope.launch{
                            try{
                                if(token==null){
                                    val answer=q.getString("correctAnswer");val choices=q.getJSONArray("options")
                                    val correctText=(0 until choices.length()).map{choices.getJSONObject(it)}.first{it.getString("id")==answer}.getString("text")
                                    result=if(selected==answer)"Correct!" else "Incorrect."
                                    detail="Correct answer: $correctText · "+q.getString("explanation")
                                }else{
                                    val r=LiveTransport.request("/v1/auth/startup-quiz/v2/answer",JSONObject().put("slot",q.getLong("slot")).put("bankVersion",q.getInt("bankVersion")).put("questionId",q.getString("id")).put("answer",selected),token)
                                    balance=r.getInt("balance")
                                    result=if(r.optBoolean("alreadySettled"))"Points already recorded." else if(r.getBoolean("correct"))"Correct! +1 point" else "Incorrect. −1 point"
                                    detail=if(r.optBoolean("alreadySettled"))"" else "Correct answer: "+r.getString("correctAnswer")+" · "+r.getString("explanation")
                                }
                            }catch(e:CancellationException){throw e}catch(e:LiveHttpError){if(e.status==400){question=null;selected="";error="This question is no longer valid. Load a new question; no new score was recorded."}else error="Score not confirmed. Retry the answer or reload the question to check its status."}catch(_:Exception){error="Score not confirmed. Retry the answer or reload the question to check its status."}finally{busy=false}
                        }
                    }
                },enabled=!busy&&selected.isNotEmpty(),modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(if(busy)"Checking…" else "Submit answer")}
            }
        }
    val closeButton:@Composable ()->Unit={TextButton(onClick={if(embedded)onDone() else open=false},enabled=!busy){Text(if(result==null&&!(question?.optBoolean("settled")?:false))"Skip" else "Continue")}}
    if(embedded){quizContent();closeButton()}else if(open)AlertDialog(onDismissRequest={if(!busy)open=false},title={Text("Quick quiz",style=MaterialTheme.typography.headlineSmall)},text=quizContent,confirmButton=closeButton)
}

@Composable
private fun LiveInstitutionDirectory(token:String,enabled:Boolean,onJoined:(String)->Unit,modifier:Modifier=Modifier){
    val scope=rememberCoroutineScope()
    val context=LocalContext.current.applicationContext
    var pendingJoins by remember(token){mutableStateOf(LiveJoinQueue.pending(context,token))}
    var joinError by remember{mutableStateOf("")}
    var joinedGroups by remember(token){mutableStateOf<List<JSONObject>>(emptyList())}
    var membershipError by remember(token){mutableStateOf("")}
    var pack by remember{mutableStateOf<JSONObject?>(null)}
    var search by remember{mutableStateOf("")}
    var retry by remember{mutableStateOf(0)}
    var error by remember{mutableStateOf("")}
    LaunchedEffect(retry){while(true){
        val cached=kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO){InstitutionDirectoryCache.read(context)}
        if(pack==null || (cached!=null && cached.pack.optString("coverage")!="featured-only"))
            pack=kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO){InstitutionDirectoryCache.forSearch(context,cached?.pack)}
        val age=System.currentTimeMillis()-(cached?.checkedAt?:0)
        if(cached==null||age<0||age>=InstitutionDirectoryCache.refreshMs){
            try{
                val response=LiveTransport.request("/v1/institutions/MY"+(cached?.let{"?version="+it.pack.getString("version")}?:""))
                val next=if(cached!=null&&response.optBoolean("unchanged")&&response.optString("version")==cached.pack.getString("version"))cached.pack else response
                require(InstitutionDirectoryCache.valid(next))
                require(cached==null||cached.pack.optString("coverage")=="featured-only"||next.optString("coverage")!="featured-only")
                val (accepted,saved)=kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO){InstitutionDirectoryCache.write(context,next,cached)}
                pack=kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO){InstitutionDirectoryCache.forSearch(context,accepted)}
                error=if(saved)"" else "Catalogue available for this session; local save failed."
            }
            catch(e:CancellationException){throw e}catch(_:Exception){error=if(pack==null)"Directory update unavailable." else ""}
        };delay(30000)
    }}
    LaunchedEffect(token,enabled,retry){while(true){pendingJoins=LiveJoinQueue.pending(context,token);membershipError="";if(enabled){try{val rows=LiveTransport.request("/v1/rooms/list",token=token).getJSONArray("rooms");joinedGroups=(0 until rows.length()).map{rows.getJSONObject(it)}}catch(e:CancellationException){throw e}catch(_:Exception){}}else{joinedGroups=emptyList();membershipError="Group service unavailable."};delay(10000)}}
    val data=pack
    val institutions=remember(data,search){
        val rows=data?.optJSONArray("institutions")
        val query=search.trim()
        if(rows==null||query.length<2)emptyList() else (0 until rows.length()).asSequence().map{rows.getJSONObject(it)}.filter{
            RegistrationInstitutionNames.matches(it.optString("id"),it.optString("name"),it.optString("canonicalName"),query) ||
                listOf("name","canonicalName","state","code").joinToString(" "){key->it.optString(key)}.contains(query,ignoreCase=true)
        }.take(250).toList()
    }
    Column(modifier.fillMaxWidth().padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
        Text("Community",style=MaterialTheme.typography.titleLarge)
        if(search.trim().length<2)Text("Enter at least 2 characters to find a group.",style=MaterialTheme.typography.bodySmall)
        Text("Join a school or university community chat. Membership does not verify affiliation.",style=MaterialTheme.typography.bodySmall)
        if(!enabled)Text("Group joining is unavailable. The API must enable institution rooms.")
        if(joinError.isNotEmpty())Text(joinError)
        OutlinedTextField(search,{search=it},label={Text("Search schools and universities")},singleLine=true,modifier=Modifier.fillMaxWidth())
        if(data==null&&error.isEmpty())CircularProgressIndicator()
        if(error.isNotEmpty())Text(error)
        if(data!=null)Text(if(data.optString("coverage")=="local")"Bundled directory" else "Imported directory · "+data.getJSONArray("institutions").length()+" institutions",style=MaterialTheme.typography.bodySmall)
        androidx.compose.foundation.lazy.LazyColumn(Modifier.weight(1f)){item{Text("My groups",style=MaterialTheme.typography.titleMedium);if(membershipError.isNotEmpty()){Text(membershipError);TextButton(onClick={retry++}){Text("Retry")}}else if(joinedGroups.isEmpty())Text("No joined groups yet.")};items(joinedGroups.size){i->val room=joinedGroups[i];TextButton(onClick={onJoined(room.getString("id"))}){Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)){GroupAvatar(liveInstitutionLogoChannel(room.optString("institutionId")),institutionDisplayName(room.optString("institutionName")),36.dp);Text((if(room.getString("id").startsWith("community-"))institutionDisplayName(room.getString("name")).uppercase() else room.getString("name"))+" · Open")}}};item{Text("Find a group",style=MaterialTheme.typography.titleMedium)};items(institutions.size){i->val item=institutions[i];Column(Modifier.fillMaxWidth().padding(vertical=12.dp)){Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){GroupAvatar(liveInstitutionLogoChannel(item.getString("id")),institutionDisplayName(item.getString("name")),40.dp);Column(Modifier.weight(1f)){Text(institutionDisplayName(item.getString("name")).uppercase(),style=MaterialTheme.typography.titleMedium);Text(item.getString("kind")+" "+item.optString("state"),style=MaterialTheme.typography.bodySmall)}};TextButton(enabled=enabled&&item.getString("id") !in pendingJoins,onClick={try{LiveJoinQueue.add(context,token,item.getString("id"));pendingJoins=LiveJoinQueue.pending(context,token);joinError=""}catch(_:Exception){joinError="Unable to save group request on this device."}}){Text(if(item.getString("id") in pendingJoins)"Requested" else "Join")}};HorizontalDivider()}}
    }
}


/** Outline icons share the live navigation's visual grammar. Selection uses Material 3’s indicator and icon weight. */
@Composable private fun LiveNavigationIcon(name:String,selected:Boolean){
    val data=when(name){
        "Connect"->"M4 4H14Q16 4 16 6V11Q16 13 14 13H8L4 17V13H3V6Q3 4 4 4ZM19 9H20Q22 9 22 11V17H20V21L16 17H12Q10 17 10 15"
        "Learn"->"M12 6Q7 3 3 4V18Q7 17 12 20Q17 17 21 18V4Q17 3 12 6V20"
        "Campus"->"M3 21H21M5 21V9L12 4L19 9V21M10 21V16H14V21"
        "RegistrationEmail"->"M3 5H21V19H3ZM3 6L12 13L21 6"
        "RegistrationId"->"M3 5H21V19H3ZM10 10A2 2 0 1 1 6 10A2 2 0 1 1 10 10ZM5 16Q8 12 11 16M14 10H18M14 14H18"
        "RegistrationSearch"->"M16 10A6 6 0 1 1 4 10A6 6 0 1 1 16 10ZM14.5 14.5L21 21"
        "RegistrationGlobe"->"M21 12A9 9 0 1 1 3 12A9 9 0 1 1 21 12ZM3 12H21M12 3Q4 12 12 21Q20 12 12 3"
        "RegistrationCalendar"->"M4 6H20V21H4ZM8 3V8M16 3V8M4 11H20"
        "RegistrationShield"->"M12 3L20 6V12Q20 18 12 21Q4 18 4 12V6ZM8 12L11 15L16 9"
        "RegistrationDocument"->"M6 3H15L19 7V21H6ZM15 3V8H19M9 12H16M9 16H16"
        "RegistrationSend"->"M3 4L21 12L3 20L6 12ZM6 12H21"
        "RegistrationCode"->"M9 3L6 21M18 3L15 21M3 9H21M2 15H20"
        "Achievements"->"M18 9A6 6 0 1 1 6 9A6 6 0 1 1 18 9ZM8 14L6 21L12 18L18 21L16 14"
        else->"M16 8A4 4 0 1 1 8 8A4 4 0 1 1 16 8ZM4 21V20A8 8 0 0 1 20 20V21"
    }
    val path=remember(data){PathParser().parsePathString(data).toPath()}
    val ink=LocalContentColor.current
    Canvas(Modifier.size(24.dp)){
        scale(size.width/24f,size.height/24f,pivot=Offset.Zero){
            drawPath(path,ink,style=Stroke(width=if(selected)2.6f else 1.6f,cap=StrokeCap.Round,join=StrokeJoin.Round))
        }
    }
}

@Composable private fun PrivateProfileControls(token:String){
 val scope=rememberCoroutineScope()
 var show by remember(token){mutableStateOf(false)}
 var nric by remember(token){mutableStateOf("")}
 var year by remember(token){mutableStateOf("")}
 var details by remember(token){mutableStateOf("")}
 var status by remember(token){mutableStateOf("")}
 var eligible by remember(token){mutableStateOf(false)}
 var enabled by remember(token){mutableStateOf(false)}
 var busy by remember(token){mutableStateOf(false)}
 var consent by remember(token){mutableStateOf(false)}
 val root="/v1/auth/awards/leaderboard"
 LaunchedEffect(token){try{val v=LiveTransport.request(root,token=token);eligible=v.optBoolean("publicProfileEligible");enabled=v.optBoolean("publicProfileEnabled")}catch(e:CancellationException){throw e}catch(_:Exception){}}
 Text("Public profile",style=MaterialTheme.typography.titleMedium)
 if(eligible){
  Row(verticalAlignment=Alignment.CenterVertically){Text("Show full name in rankings",modifier=Modifier.weight(1f));Switch(checked=enabled,onCheckedChange={next->if(next)consent=true else scope.launch{busy=true;try{LiveTransport.request(root+"/visibility",JSONObject().put("enabled",false),token);enabled=false}catch(e:CancellationException){throw e}catch(_:Exception){status="Unable to update visibility."}finally{busy=false}}},enabled=!busy)}
 }else Text("Public names require independently verified adult eligibility.")
 if(consent)AlertDialog(onDismissRequest={consent=false},title={Text("Public profile")},text={Text("Show your full name, ranking and selected primary institution to signed-in Schoolday members?")},confirmButton={TextButton(onClick={consent=false;scope.launch{busy=true;try{LiveTransport.request(root+"/visibility",JSONObject().put("enabled",true).put("confirmPublicName",true),token);enabled=true}catch(e:CancellationException){throw e}catch(_:Exception){status="Unable to update visibility."}finally{busy=false}}}){Text("Allow")}},dismissButton={TextButton(onClick={consent=false}){Text("Cancel")}})
 TextButton(onClick={show=!show;nric="";year="";details="";status=""}){Text("Private identity details")}
 if(show){
  Text("Only you can view these details. Confirm your full birth year.")
  OutlinedTextField(nric,{nric=it.take(14)},label={Text("Registration NRIC")},singleLine=true)
  OutlinedTextField(year,{year=it.filter(Char::isDigit).take(4)},label={Text("Full birth year")},singleLine=true)
  Button(enabled=!busy&&nric.isNotBlank()&&year.length==4,onClick={scope.launch{busy=true;details="";status="";try{val p=LiveTransport.request("/v1/auth/me/identity-preview",JSONObject().put("nric",nric).put("birthYear",year.toInt()),token).getJSONObject("profile");details="Age: "+p.getInt("age")+" · Birth state: "+p.getString("birthState")+" · NRIC recorded sex: "+p.getString("recordedSex")}catch(e:CancellationException){throw e}catch(_:Exception){status="Unable to verify private details."}finally{nric="";year="";busy=false}}}){Text("Verify private details")}
  if(details.isNotEmpty())Text(details)
 }
 if(status.isNotEmpty())Text(status)
}

@Composable private fun ProfileAvatar(token:String,initial:String){
    val context=LocalContext.current;val scope=rememberCoroutineScope();val path="/v1/auth/me/avatar"
    var value by remember(token){mutableStateOf<JSONObject?>(null)};var bitmap by remember(token){mutableStateOf<android.graphics.Bitmap?>(null)};var busy by remember(token){mutableStateOf(false)};var status by remember(token){mutableStateOf("")}
    var uploadProgress by remember(token){mutableStateOf<UploadWriteProgress?>(null)}
    var avatarActive by remember(token){mutableStateOf(true)}
    DisposableEffect(token){onDispose{avatarActive=false}}
    fun ensureAvatarScope(){if(!avatarActive)throw CancellationException("Avatar scope retired")}
    suspend fun load(){val v=LiveTransport.request(path,token=token);ensureAvatarScope();val image=v.optString("image","");bitmap=if(image.isEmpty()||image=="null")null else{val b=android.util.Base64.decode(image,android.util.Base64.DEFAULT);require(b.size<=262144);android.graphics.BitmapFactory.decodeByteArray(b,0,b.size)};value=v}
    val picker=androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.GetContent()){uri->
        if(uri!=null&&!busy&&avatarActive){busy=true;uploadProgress=null;scope.launch{try{
            val jpg=kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO){
                val bytes=context.contentResolver.openInputStream(uri)?.use{input->val out=java.io.ByteArrayOutputStream();val buf=ByteArray(16384);while(true){val n=input.read(buf);if(n<0)break;require(out.size()+n<=10485760);out.write(buf,0,n)};out.toByteArray()}?:error("Photo unavailable")
                val bounds=android.graphics.BitmapFactory.Options().apply{inJustDecodeBounds=true};android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.size,bounds);require(bounds.outWidth>0&&bounds.outHeight>0)
                var sample=1;while(maxOf(bounds.outWidth,bounds.outHeight)/sample>1024)sample*=2
                val src=android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.size,android.graphics.BitmapFactory.Options().apply{inSampleSize=sample})?:error("Unsupported photo")
                val side=minOf(src.width,src.height);val crop=android.graphics.Bitmap.createBitmap(src,(src.width-side)/2,(src.height-side)/2,side,side);val resized=android.graphics.Bitmap.createScaledBitmap(crop,384,384,true);val out=java.io.ByteArrayOutputStream();require(resized.compress(android.graphics.Bitmap.CompressFormat.JPEG,82,out));out.toByteArray().also{require(it.size<=262144)}
            }
            ensureAvatarScope()
            val id=LiveTransport.uploadAvatar(jpg,token){progress->ensureAvatarScope();uploadProgress=progress}
            ensureAvatarScope();uploadProgress=null
            LiveTransport.request(path,JSONObject().put("action","set").put("fileId",id),token);ensureAvatarScope();load();status=""
        }catch(e:CancellationException){throw e}catch(e:Exception){if(avatarActive)status=e.message?:"Unable to update photo"}finally{uploadProgress=null;busy=false}}}
    }
    LaunchedEffect(token){try{load()}catch(e:CancellationException){throw e}catch(_:Exception){status="Avatar unavailable."}}
    LaunchedEffect(token,value?.optString("state")){while(value?.optString("state")=="pending"){delay(4000);try{load()}catch(e:CancellationException){throw e}catch(_:Exception){break}}}
    Column(horizontalAlignment=Alignment.CenterHorizontally){
        Box(Modifier.size(108.dp).background(MaterialTheme.colorScheme.surfaceVariant,CircleShape).clickable(enabled=!busy&&value?.optBoolean("uploadEnabled")==true){picker.launch("image/*")},contentAlignment=Alignment.Center){val image=bitmap;if(image!=null)androidx.compose.foundation.Image(image.asImageBitmap(),"Your avatar",modifier=Modifier.fillMaxSize().clip(CircleShape),contentScale=androidx.compose.ui.layout.ContentScale.Crop)else Text(initial,style=MaterialTheme.typography.headlineLarge);if(busy||value?.optString("state")=="pending")CircularProgressIndicator(modifier=Modifier.fillMaxSize(),strokeWidth=3.dp)}
        uploadProgress?.takeIf{busy}?.let{progress->
            LinearProgressIndicator(progress={progress.fraction},modifier=Modifier.fillMaxWidth())
            Text(progress.label,style=MaterialTheme.typography.labelSmall)
        }
        TextButton(enabled=!busy&&value?.optBoolean("uploadEnabled")==true,onClick={picker.launch("image/*")}){Text("Change photo")}
        if(value?.optString("state")?.let{it!="none"}==true)TextButton(enabled=!busy,onClick={busy=true;scope.launch{try{LiveTransport.request(path,JSONObject().put("action","remove"),token);load();status="Photo removed."}catch(e:CancellationException){throw e}catch(_:Exception){status="Unable to remove photo"}finally{busy=false}}}){Text("Remove photo")}
        if(value?.optString("state")=="pending")Text("Awaiting security scan.")
        if(value?.optString("state")=="rejected")Text("Photo rejected. Choose another.")
        if(status.isNotEmpty())Text(status)
    }
}

private fun registrationNricError(raw:String,yearText:String):String?{
    if(!Regex("(?:[0-9]{12}|[0-9]{6}-[0-9]{2}-[0-9]{4})").matches(raw.trim()))return "Enter a valid 12-digit NRIC."
    val n=raw.trim().replace("-","")
    val month=n.substring(2,4).toInt();val day=n.substring(4,6).toInt()
    if(runCatching{java.time.LocalDate.of(2000,month,day)}.isFailure)return "Invalid NRIC birth date."
    if(n.substring(6,8) !in "01 02 03 04 05 06 07 08 09 10 11 12 13 14 15 16 21 22 23 24 25 26 27 28 29 30 31 32 33 34 35 36 37 38 39 40 41 42 43 44 45 46 47 48 49 50 51 52 53 54 55 56 57 58 59 60 61 62 63 64 65 66 67 68 71 72 74 75 76 77 78 79 82 83 84 85 86 87 88 89 90 91 92 93 98 99".split(" "))return "NRIC birthplace code is not recognized."
    if(!Regex("[0-9]{4}").matches(yearText))return "Confirm your four-digit birth year."
    val year=yearText.toInt()
    val today=java.time.LocalDate.now(java.time.ZoneId.of("Asia/Kuala_Lumpur"))
    val date=runCatching{java.time.LocalDate.of(year,n.substring(2,4).toInt(),n.substring(4,6).toInt())}.getOrNull()
    if(year<1900||year%100!=n.substring(0,2).toInt()||date==null||date.isAfter(today))return "NRIC birth date and year do not match."
    val age=java.time.Period.between(date,today).years
    return when{age>125->"Enter a valid birth year.";else->null}
}

@Composable private fun PrimaryInstitutionSetting(token:String){
 val scope=rememberCoroutineScope();val path="/v1/auth/awards/leaderboard/primary-institution"
 var schools by remember(token){mutableStateOf(emptyList<JSONObject>())};var selected by remember(token){mutableStateOf("")};var saved by remember(token){mutableStateOf("")};var query by remember(token){mutableStateOf("")};var menu by remember(token){mutableStateOf(false)};var ready by remember(token){mutableStateOf(false)};var busy by remember(token){mutableStateOf(false)};var status by remember(token){mutableStateOf("")}
 var retry by remember(token){mutableIntStateOf(0)};var loading by remember(token){mutableStateOf(true)}
 LaunchedEffect(token,retry){loading=true;ready=false;status="";try{saved=LiveTransport.request(path,token=token).optJSONObject("primaryInstitution")?.optString("id")?:"";selected=saved;val list=LiveTransport.request("/v1/institutions/MY").getJSONArray("institutions");schools=(0 until list.length()).map{list.getJSONObject(it)};if(schools.isEmpty())throw IllegalStateException("Empty institution directory");ready=true}catch(e:CancellationException){throw e}catch(_:Exception){status="Primary institution unavailable."}finally{loading=false}}
 Text("Primary institution",style=MaterialTheme.typography.titleMedium)
 if(loading)Text("Loading institutions…")
 if(!loading&&!ready)TextButton(onClick={retry++}){Text("Retry loading institutions")}
 if(ready){OutlinedTextField(query,{query=it},label={Text("Search institutions")},modifier=Modifier.fillMaxWidth(),singleLine=true)
 Box{OutlinedButton(onClick={menu=true},modifier=Modifier.fillMaxWidth()){Text(schools.firstOrNull{it.optString("id")==selected}?.optString("name")?:"Not selected")};DropdownMenu(expanded=menu,onDismissRequest={menu=false}){DropdownMenuItem(text={Text("Not selected")},onClick={selected="";menu=false});schools.filter{it.optString("name").contains(query,ignoreCase=true)}.take(100).forEach{item->DropdownMenuItem(text={Text(item.optString("name"))},onClick={selected=item.optString("id");menu=false})}}}
 Text("Shown in rankings according to your profile visibility settings. Self-declared affiliation.",style=MaterialTheme.typography.labelSmall)
 TextButton(enabled=!busy&&selected!=saved,onClick={busy=true;scope.launch{try{val v=LiveTransport.request(path,JSONObject().put("primaryInstitutionId",selected),token);saved=v.optJSONObject("primaryInstitution")?.optString("id")?:"";status="Primary institution saved."}catch(e:CancellationException){throw e}catch(_:Exception){status="Unable to save institution."}finally{busy=false}}}){Text("Save institution")}}
 if(status.isNotEmpty())Text(status)
}


internal interface WorldTestEndpoint {
    val pin: String
    suspend fun request(token: String, body: JSONObject): JSONObject
}

internal val LocalWorldEndpoint = staticCompositionLocalOf<WorldTestEndpoint?> { null }

@Composable
internal fun ColumnScope.GamesMenu(
    token: String = "",
    isCurrent: () -> Boolean = { false },
    staged: Boolean = BuildConfig.OFFLINE_WORLD_STAGED,
    legacy: @Composable ColumnScope.() -> Unit
) {
    val context = LocalContext.current
    val pinId = context.resources.getIdentifier("world_verification_key", "string", context.packageName)
    val fixture = if (BuildConfig.DEBUG) LocalWorldEndpoint.current else null
    val pin = fixture?.pin ?: if (pinId != 0) context.getString(pinId) else ""
    if (token.isNotEmpty() && pin.isNotEmpty() && (BuildConfig.SCHOOLDAY_WORLD_CUTOVER || BuildConfig.DEBUG) && BuildConfig.OFFLINE_WORLD_STAGED && staged) {
        val scope = rememberCoroutineScope()
        var busy by remember { mutableStateOf(false) }
        var denied by remember { mutableStateOf(false) }
        DisposableEffect(token) { onDispose { OfflineWorldActivity.revoke() } }
        Button(enabled = !busy, onClick = {
            busy = true
            scope.launch {
                try {
                    val challenge = WorldGrant()
                    val body = JSONObject().put("type","offline").put("challenge",challenge.challenge())
                    val reply = fixture?.request(token,body)
                        ?: LiveTransport.request("/v1/auth/institution-access/world",body,token)
                    kotlinx.coroutines.currentCoroutineContext().ensureActive()
                    val ttl = challenge.consume(pin,reply.getString("message"),reply.getString("signature"),System.currentTimeMillis())
                    check(ttl > 0)
                    val target = if (BuildConfig.SCHOOLDAY_WORLD_CUTOVER) "com.schoolday.app.OfflineWorldActivity" else "com.schoolday.app.WorldLabActivity"
                    check(isCurrent())
                    OfflineWorldActivity.authorize(ttl) { isCurrent() }
                    context.startActivity(android.content.Intent().setClassName(context, target))
                    denied = false
                } catch (cancel: CancellationException) { throw cancel }
                catch (_: Exception) { OfflineWorldActivity.revoke(); denied = true }
                finally { busy = false }
            }
        }) { Text("Play Schoolday World offline") }
        if (denied) Text("Verified student access required.")
        WorldControls(token,fixture)
    }
    legacy()
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun SignedInSubmenu(
    activeSession: LiveSession?,
    submenuCategory: String?,
    busy: Boolean,
    onCategory: (String?) -> Unit,
    onDestination: (String, String) -> Unit,
    isCurrent: () -> Boolean = { false },
    foreground: Boolean = true
) {
        if(activeSession!=null)submenuCategory?.let{category->
            var counts by remember(activeSession.token,activeSession.id,category,foreground){mutableStateOf<Map<String,Long>>(emptyMap())}
            val current by rememberUpdatedState(isCurrent)
            LaunchedEffect(activeSession.token,activeSession.id,category,foreground){
                if(category!="Connect"||!foreground||activeSession.expiresAt<=System.currentTimeMillis()||!current())return@LaunchedEffect
                while(current()&&activeSession.expiresAt>System.currentTimeMillis()){
                    try {
                        val data=LiveTransport.request("/v1/auth/notifications/menu-counts",token=activeSession.token,expectedAccount=activeSession.id)
                        ensureActive()
                        if(!current())return@LaunchedEffect
                        counts=if(data.optString("accountId")==activeSession.id&&activeSession.expiresAt>System.currentTimeMillis()){
                            val values=data.optJSONObject("counts")
                            MenuNotificationCounts.keys.mapNotNull{key->MenuNotificationCounts.count(values?.opt(key))?.let{key to it}}.toMap()
                        }else emptyMap()
                    }catch(e:CancellationException){throw e}catch(_:Exception){counts=emptyMap()}
                    delay(30000)
                }
                counts=emptyMap()
            }
            ModalBottomSheet(onDismissRequest={onCategory(null)},containerColor=MaterialTheme.colorScheme.surfaceContainerLow,contentColor=MaterialTheme.colorScheme.onSurface,contentWindowInsets={WindowInsets.safeDrawing}){
                val menuButtonColors=ButtonDefaults.textButtonColors(contentColor=MaterialTheme.colorScheme.onSurface)
                Column(Modifier.fillMaxWidth(),verticalArrangement=Arrangement.spacedBy(4.dp)){
                    Row(Modifier.padding(horizontal=20.dp),verticalAlignment=Alignment.CenterVertically){Text(ModuleNavigation.label(category,"en"),modifier=Modifier.weight(1f).semantics{heading()},style=MaterialTheme.typography.titleLarge,color=MaterialTheme.colorScheme.onSurface);TextButton(onClick={onCategory(null)},colors=menuButtonColors){Text("Close")}}
                    fun choose(destination:String){if(!LivePilotNavigation.allows(destination))return;onDestination(category,destination)}
                    val menuScroll = key(category) { rememberScrollState() }
                    Column(Modifier.weight(1f,fill=false).heightIn(max=440.dp).verticalScroll(menuScroll).padding(horizontal=20.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                        if(category=="Achievements")TextButton(onClick={choose("Rankings")},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp),colors=menuButtonColors){ModuleIcon("Achievements",LocalContentColor.current);Spacer(Modifier.width(12.dp));Text("Top 10 rankings",modifier=Modifier.weight(1f))}
                        SchoolModules.destinations(category,"",false,age=18).filter{category!="Connect"||it.id !in listOf("Institutions","Private")}.forEach{m->
                            val available=LivePilotNavigation.allows(m.id)
                            TextButton(onClick={choose(m.id)},enabled=available,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp),colors=menuButtonColors){
                                ModuleIcon(m.id,LocalContentColor.current);Spacer(Modifier.width(12.dp))
                                Text(ModuleNavigation.label(m.id,"en"),modifier=Modifier.weight(1f))
                                Spacer(Modifier.width(8.dp))
                                Text(if(available)mapOf("Chats" to "Conversations","Games" to "Play & earn","Calls" to "Meetings","Friends" to "Your contacts","Institutions" to "Find groups","Profile" to "Your account","Quiz" to "Practice","Rewards" to "Points balance","Security" to "Account settings","Support" to "Help center","Calendar" to "Upcoming dates","Courses" to "Study topics","Materials" to "Study resources","Assignments" to "Your tasks")[m.id]?:"Open" else "In development",style=MaterialTheme.typography.labelSmall,color=if(available)MaterialTheme.colorScheme.onSurfaceVariant else LocalContentColor.current,textAlign=androidx.compose.ui.text.style.TextAlign.End,modifier=Modifier.weight(1f))
                                if(category=="Connect"){
                                    val badge=if(available&&foreground&&current()&&activeSession.expiresAt>System.currentTimeMillis())MenuNotificationCounts.badge(counts[m.id])else null
                                    Box(Modifier.width(40.dp),contentAlignment=Alignment.CenterEnd){
                                        if(badge!=null)Badge(containerColor=Color(0xFFCC1020),contentColor=Color.White,modifier=Modifier.semantics{contentDescription=badge+" notifications"}){Text(badge)}
                                    }
                                }
                            }
                        }
                    }
                    HorizontalDivider(color=MaterialTheme.colorScheme.outlineVariant)
                    NavigationBar(containerColor=MaterialTheme.colorScheme.surfaceContainer,windowInsets=WindowInsets(0,0,0,0)){
                        SchoolModules.categories.forEach{name->
                            val selected=category==name
                            NavigationBarItem(selected=selected,onClick={if(!busy)onCategory(name)},icon={LiveNavigationIcon(name,selected)},label={Text(ModuleNavigation.label(name,"en"),maxLines=2,fontWeight=if(selected)FontWeight.SemiBold else FontWeight.Normal)},enabled=!busy)
                        }
                    }
                }
            }
        }
}

@Composable
internal fun ColumnScope.SignedInShell(
    activeSession: LiveSession?, page: String, menuCategory: String, submenuCategory: String?,
    busy: Boolean, groupThreadOpen: Boolean,
    onCategory: (String?) -> Unit, onDestination: (String, String) -> Unit,
    isCurrent: () -> Boolean = { false },
    staged: Boolean = BuildConfig.OFFLINE_WORLD_STAGED,
    menuForeground: Boolean = true,
    legacy: @Composable ColumnScope.(LiveSession) -> Unit,
    content: @Composable ColumnScope.() -> Unit
) {
    if (activeSession != null && page == "Games") {
        key(activeSession.token) { GamesMenu(activeSession.token, isCurrent, staged) { legacy(activeSession) } }
    } else {
        content()
    }
    SignedInSubmenu(activeSession, submenuCategory, busy, onCategory, onDestination, isCurrent, menuForeground)
    if(activeSession!=null&&!(page=="Chats"&&groupThreadOpen)){
        HorizontalDivider(color=MaterialTheme.colorScheme.outlineVariant)
        NavigationBar(containerColor=MaterialTheme.colorScheme.surfaceContainer,windowInsets=WindowInsets(0,0,0,0)){
            SchoolModules.categories.forEach{name->
                val selected=menuCategory==name
                NavigationBarItem(selected=selected,onClick={if(!busy){onCategory(name)}},icon={LiveNavigationIcon(name,selected)},label={Text(ModuleNavigation.label(name,"en"),maxLines=2,fontWeight=if(selected)FontWeight.SemiBold else FontWeight.Normal)},enabled=!busy)
            }
        }
    }
}

@Composable
private fun ColumnScope.WorldControls(token: String, fixture: WorldTestEndpoint?) {
    val scope = rememberCoroutineScope()
    var items by remember { mutableStateOf(org.json.JSONArray()) }
    var busy by remember { mutableStateOf(false) }
    var note by remember { mutableStateOf("") }
    fun load(action: JSONObject? = null) {
        busy = true
        scope.launch {
            try {
                val path = "/v1/auth/institution-access/world"
                suspend fun send(body: JSONObject) = fixture?.request(token,body) ?: LiveTransport.request(path,body,token)
                if (action != null) send(action)
                items = send(JSONObject().put("type","panel")).getJSONArray("items")
                note = if (action != null) "Recorded." else if (items.length()==0) "No active World seats." else ""
            } catch (cancel: CancellationException) { throw cancel }
            catch (_: Exception) { items=org.json.JSONArray(); note="World controls unavailable." }
            finally { busy=false }
        }
    }
    Button(enabled=!busy,onClick={load()}) { Text("Check my World controls") }
    if (note.isNotEmpty()) Text(note)
    for (i in 0 until items.length()) {
        val item=items.getJSONObject(i)
        val room=item.getString("room")
        val role=item.getString("role")
        val seat=item.getInt("seat")
        Text("Private room "+room.takeLast(8)+" · Seat "+(seat+1))
        @Composable fun control(label:String,action:String,extras:JSONObject.()->Unit={}) {
            TextButton(enabled=!busy,onClick={
                val payload=JSONObject().put("type",action).put("room",room)
                if (role!="student") payload.put("seat",seat)
                load(payload.apply(extras))
            }) { Text(label) }
        }
        when(role) {
            "guardian" -> if(item.getBoolean("granted")) {
                control("Withdraw World consent","revoke"){put("scope","world-private-v1")}
            } else {
                val until=item.getLong("until")
                control("Allow private World until "+java.util.Date(until),"grant"){put("scope","world-private-v1");put("until",until)}
            }
            "teacher" -> {
                if(item.getBoolean("paused")) control("Resume access","resume") else control("Pause access","pause")
                val reports=item.getJSONArray("reports")
                for(j in 0 until reports.length()){
                    val report=reports.getJSONObject(j)
                    Text("Report "+report.getString("report")+" · "+report.getString("reason"))
                    for(decision in listOf("upheld","dismissed")){
                        control(if(decision=="upheld") "Uphold" else "Dismiss","review"){
                            put("report",report.getString("report"));put("decision",decision)
                        }
                    }
                }
            }
            "student" -> {
                control("Block other player","block")
                control("Report safety concern","report"){put("reason","safety")}
            }
        }
    }
}
