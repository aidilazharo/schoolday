package com.schoolday.app
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.background
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class MainActivity:ComponentActivity(){
    internal var assistantRequest by mutableStateOf<AssistantRoutePolicy.Request?>(null)
        private set
    internal var assistantActive by mutableStateOf(false)
        private set
    internal fun clearAssistantRequest(expected:AssistantRoutePolicy.Request?=assistantRequest){
        if(assistantRequest===expected)assistantRequest=null
    }
    internal fun takeAssistantRequest(expected:AssistantRoutePolicy.Request):Boolean {
        if(!assistantActive||assistantRequest!==expected)return false
        assistantRequest=null
        return true
    }
    private fun acceptAssistantIntent(incoming:android.content.Intent?) {
        if(incoming?.action!=AssistantRoutePolicy.ACTION)return
        assistantRequest=runCatching {
            val scope=LiveSessionStore.load(this)?.let(LiveBiometricLock::scope)
            AssistantRoutePolicy.parse(incoming.action,incoming.getStringExtra(AssistantRoutePolicy.FEATURE),
                incoming.data!=null,scope,android.os.SystemClock.elapsedRealtime())
        }.getOrNull()
        // Never retain external extras or replay a consumed signal through recreation.
        setIntent(android.content.Intent(android.content.Intent.ACTION_MAIN))
    }
    override fun onNewIntent(intent:android.content.Intent){
        super.onNewIntent(intent)
        acceptAssistantIntent(intent)
    }
    override fun onPause(){
        assistantActive=false
        super.onPause()
    }
    private var updateCheckRunning=false
    private var lastUpdateCheck=0L
    private var notifiedVersion=0
    override fun onResume(){
        super.onResume()
        assistantActive=true
        val now=android.os.SystemClock.elapsedRealtime()
        if(updateCheckRunning || (lastUpdateCheck!=0L && now-lastUpdateCheck<60_000))return
        lastUpdateCheck=now
        updateCheckRunning=true
        try {
            com.google.android.play.core.appupdate.AppUpdateManagerFactory.create(this).appUpdateInfo
                .addOnSuccessListener(this){info->
                    updateCheckRunning=false
                    if(isFinishing || isDestroyed || !lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED))return@addOnSuccessListener
                    if(info.updateAvailability()==com.google.android.play.core.install.model.UpdateAvailability.UPDATE_AVAILABLE &&
                        info.availableVersionCode()>BuildConfig.VERSION_CODE && info.availableVersionCode()!=notifiedVersion){
                        notifiedVersion=info.availableVersionCode()
                        android.app.AlertDialog.Builder(this)
                            .setTitle("Schoolday update available")
                            .setMessage("A newer version is available for your Google Play account. Update to get the latest improvements.")
                            .setPositiveButton("Update now"){_,_->openPlayStore()}
                            .setNegativeButton("Later",null)
                            .show()
                    }
                }
                .addOnFailureListener(this){updateCheckRunning=false}
        }catch(_:Exception){updateCheckRunning=false}
    }
    override fun onStop(){
        clearAssistantRequest()
        updateCheckRunning=false
        super.onStop()
    }
    private fun openPlayStore(){
        val id=packageName
        try{startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW,android.net.Uri.parse("market://details?id="+id)))}
        catch(_:android.content.ActivityNotFoundException){
            try{startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW,android.net.Uri.parse("https://play.google.com/store/apps/details?id="+id)))}catch(_:android.content.ActivityNotFoundException){}
        }
    }
    override fun onCreate(savedInstanceState:Bundle?){
        super.onCreate(savedInstanceState)
        if(savedInstanceState==null)acceptAssistantIntent(intent)
        else if(intent?.action==AssistantRoutePolicy.ACTION)setIntent(android.content.Intent(android.content.Intent.ACTION_MAIN))
        if(LiveBiometricLock.hasLock(this)) window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)
        // Resolve phone/tablet orientation at runtime: Android manifest resources
        // cannot vary by screen-size qualifiers.
        val orientation=resources.getInteger(R.integer.schoolday_screen_orientation)
        if(requestedOrientation!=orientation)requestedOrientation=orientation
        enableEdgeToEdge()
        setContent{MaterialTheme(colorScheme=lightColorScheme(primary=Color(0xFF171717),background=Color.White,surface=Color.White,surfaceVariant=Color(0xFFF1F1F1),surfaceContainerHighest=Color(0xFFF3F3F3),surfaceContainerHigh=Color(0xFFF5F5F5),surfaceContainer=Color(0xFFF7F7F7))){LiveSchoolday()}}
    }
}
@Composable private fun Schoolday(db:LocalDatabase){
    val lang="ms"
    val sessionPrefs=LocalContext.current.getSharedPreferences("schoolday.session",0)
    fun t(key:String)=SchooldayLanguage.text(key,lang)
    var user by remember{mutableStateOf<Account?>(null)}
    var accounts by remember{mutableStateOf(emptyList<Account>())}
    var normal by remember{mutableStateOf(false)}
    var menu by remember{mutableStateOf(false)}
    var email by remember{mutableStateOf("")}
    var password by remember{mutableStateOf("")}
    var error by remember{mutableStateOf("")}
    var busy by remember{mutableStateOf(false)}
    val scope=rememberCoroutineScope()
    fun rememberAccount(account:Account){sessionPrefs.edit().putString("account",account.id).apply();user=account}
    LaunchedEffect(db){try{
        val id=sessionPrefs.getString("account",null)
        val result=withContext(Dispatchers.IO){db.samples() to id?.let{db.accountById(it)}}
        accounts=result.first;user=result.second
        if(id!=null&&result.second==null)sessionPrefs.edit().remove("account").apply()
    }catch(e:kotlinx.coroutines.CancellationException){throw e}catch(e:Exception){error="Unable to open local database."}}
    val current=user
    Surface(Modifier.fillMaxSize()){
        if(current!=null)key(current.id){Workspace(db,current){sessionPrefs.edit().remove("account").apply();user=null;normal=false;email="";password="";error=""}}
        else Box(Modifier.fillMaxSize().safeDrawingPadding().imePadding().padding(24.dp),contentAlignment=Alignment.Center){
            Column(Modifier.widthIn(max=420.dp).fillMaxWidth().verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(12.dp)){
                Text("schoolday",style=MaterialTheme.typography.headlineLarge,fontWeight=FontWeight.Bold,fontFamily=FontFamily.Serif,fontStyle=FontStyle.Italic)
                Text(t("Sign in"),style=MaterialTheme.typography.headlineSmall)
                Box{
                    OutlinedButton(onClick={menu=true},enabled=accounts.isNotEmpty()&&!busy,modifier=Modifier.fillMaxWidth()){Text(t("Select sample user")+" ▾")}
                    DropdownMenu(expanded=menu,onDismissRequest={menu=false}){accounts.forEach{account->DropdownMenuItem(text={Text(account.name+" — "+(if(account.id=="university")if(lang=="ms")"Pelajar universiti" else "University student" else SchooldayLanguage.roles(account.roles,lang)))},onClick={menu=false;error="";rememberAccount(account)})}}
                }
                Button(onClick={normal=!normal;error=""},modifier=Modifier.fillMaxWidth(),enabled=!busy){Text(t(if(normal)"Hide login form" else "Normal user login"))}
                if(normal){
                    OutlinedTextField(email,{email=it},label={Text(t("Email"))},singleLine=true,modifier=Modifier.fillMaxWidth())
                    OutlinedTextField(password,{password=it},label={Text(t("Password"))},singleLine=true,visualTransformation=PasswordVisualTransformation(),modifier=Modifier.fillMaxWidth())
                    Button(onClick={
                        busy=true;error=""
                        val enteredEmail=email;val enteredPassword=password
                        scope.launch{try{val account=withContext(Dispatchers.IO){db.login(enteredEmail,enteredPassword)};if(account!=null){rememberAccount(account);password=""}else error="Invalid email or password."}catch(e:Exception){error="Sign-in unavailable."}finally{busy=false}}
                    },enabled=!busy&&email.isNotBlank()&&password.isNotEmpty(),modifier=Modifier.fillMaxWidth()){Text(t("Login"))}
                }
                Text(t("Local test accounts only. Do not enter real credentials."),style=MaterialTheme.typography.bodySmall)
                Text("v"+BuildConfig.VERSION_NAME,style=MaterialTheme.typography.labelSmall)
                if(error.isNotEmpty())Text(t(error),color=MaterialTheme.colorScheme.error)
            }
        }
    }
}
@Composable private fun Workspace(db:LocalDatabase,user:Account,logout:()->Unit){
    val prefs=LocalContext.current.getSharedPreferences("schoolday.settings",0)
    var lang by remember(user.id){mutableStateOf(SchooldayLanguage.normalize(prefs.getString("language."+user.id,null)))}
    fun setLang(value:String){lang=value;prefs.edit().putString("language."+user.id,value).apply()}
    var country by remember(user.id){mutableStateOf(SchooldayCountry.normalize(prefs.getString("country."+user.id,null)))}
    fun setCountry(value:String){country=value;prefs.edit().putString("country."+user.id,value).apply()}
    var category by rememberSaveable(user.id){mutableStateOf("Connect")}
    var choosing by rememberSaveable(user.id){mutableStateOf(false)}
    var moduleId by rememberSaveable(user.id){mutableStateOf("Chats")}
    var record by rememberSaveable(user.id){mutableStateOf("")}
    var revision by remember{mutableStateOf(0)}
    val age=remember(user.id){runCatching{db.rows("SELECT age FROM demographics WHERE user_id=?",user.id).firstOrNull()?.firstOrNull()?.toIntOrNull()}.getOrNull()?:0}
    val minor=age<18
    val contexts=remember(user.id){runCatching{db.rows(EducationContext.query,user.id).filter{it[2] in user.roles.split(" + ")}}.getOrDefault(emptyList())}
    var contextIndex by rememberSaveable(user.id){mutableStateOf(0)}
    val context=contexts.getOrNull(contextIndex)?:listOf("personal","Personal","Member")
    val level=context[0];val institution=context[1];val activeRole=context[2]
    var contextMenu by remember{mutableStateOf(false)}

    val module=SchoolModules.visible(category,activeRole,minor,level,age).firstOrNull{it.id==moduleId}?:SchoolModules.visible(category,activeRole,minor,level,age).first()
    val tab=module.id
    val kind=when(tab){"QuizDraft"->"Quiz";"CertificateDraft"->"Certificates";"EventDraft"->"Calendar";else->null}
    val drafts=remember(kind,revision){if(kind!=null)runCatching{db.rows("SELECT id,title,details FROM workspace_drafts WHERE owner_id=? AND kind=? ORDER BY created_at DESC,id",user.id,kind)}.getOrDefault(emptyList()) else emptyList()}
    val staff=activeRole=="Teacher"||activeRole=="School Admin"
    val tabs=SchoolModules.categories
    var points by remember{mutableStateOf(0)}
    var displayName by remember{mutableStateOf(SchooldayNames.options(user.name).firstOrNull()?:user.name)}
    var nicknameMenu by remember{mutableStateOf(false)}
    fun t(key:String)=SchooldayLanguage.text(key,lang)
    var spaces by remember{mutableStateOf(emptyList<ChatSpace>())}
    var chatSearch by rememberSaveable(user.id){mutableStateOf("")}
    val searchLabel=mapOf("ms" to "Cari perbualan","en" to "Search chats","zh" to "搜索聊天","ta" to "அரட்டைகளைத் தேடு")[lang]?:"Search chats"
    var selected by rememberSaveable(user.id){mutableStateOf("")}
    var opened by rememberSaveable(user.id){mutableStateOf(false)}
    val previews=remember(spaces,selected,opened,revision){spaces.associate{space->space.id to (runCatching{db.rows("SELECT p.body,p.created_at FROM wall_posts p JOIN memberships m ON m.channel_id=p.channel_id AND m.user_id=? WHERE p.channel_id=? ORDER BY p.created_at DESC,p.id DESC LIMIT 1",user.id,space.id).firstOrNull()?.firstOrNull()}.getOrNull()?:"")}}
    val filteredSpaces=spaces.filter{space->GroupBrand.title(space.id,t(space.title)).contains(chatSearch.trim(),ignoreCase=true)||(previews[space.id]?:"").contains(chatSearch.trim(),ignoreCase=true)}
    var groupOpen by remember(selected,tab){mutableStateOf(false)}
    val chatState=rememberSaveableStateHolder()
    var error by remember{mutableStateOf(false)}
    var busy by remember{mutableStateOf(false)}
    val scope=rememberCoroutineScope()
    LaunchedEffect(user.id){try{displayName=withContext(Dispatchers.IO){db.nickname(user)};points=withContext(Dispatchers.IO){db.points(user)};spaces=withContext(Dispatchers.IO){db.spaces(user)};if(spaces.none{it.id==selected})selected=spaces.firstOrNull()?.id?:""}catch(e:Exception){error=true}}
    BoxWithConstraints(Modifier.fillMaxSize().safeDrawingPadding().imePadding()){
        val wide=maxWidth>=768.dp && LocalConfiguration.current.screenHeightDp>=480
        LaunchedEffect(wide){if(wide){opened=true;choosing=false}}
        val sidebarWidth=(maxWidth*0.30f).coerceIn(250.dp,390.dp)
        val menuRows=SchoolModules.destinations(category,activeRole,minor,level,age).size
        val pickerLimit=((maxHeight-126.dp).coerceAtLeast(0.dp)*(if(maxHeight<420.dp)0.80f else 0.72f)).coerceAtMost(440.dp)
        val pickerHeight=(48.dp+57.dp*menuRows).coerceAtMost(pickerLimit)
        BackHandler(enabled=groupOpen||(!wide&&(opened||choosing))){if(!busy){if(groupOpen)groupOpen=false else if(choosing)choosing=false else opened=false}}
        Row(Modifier.fillMaxSize()){
            if(wide||!opened){
                Column(if(wide)Modifier.width(sidebarWidth).fillMaxHeight() else Modifier.fillMaxSize()){
                    Row(Modifier.fillMaxWidth().height(66.dp).padding(horizontal=12.dp),verticalAlignment=Alignment.CenterVertically){Text("schoolday",modifier=Modifier.weight(1f),maxLines=1,style=MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.Bold,fontFamily=FontFamily.Serif,fontStyle=FontStyle.Italic);if(!wide)TextButton(onClick={choosing=!choosing},enabled=!busy,contentPadding=PaddingValues(2.dp)){Text(EducationContext.label(tab,level,lang,ModuleNavigation.label(tab,lang))+" ▾",style=MaterialTheme.typography.labelSmall)};TextButton(onClick={category="Me";moduleId="Profile";record="";choosing=false;opened=true},enabled=!busy,modifier=Modifier.semantics{contentDescription=t("Profile")}){ModuleIcon("Profile",Color(0xFF333333))}}
                    HorizontalDivider()
                    if(contexts.size>1)Box(Modifier.fillMaxWidth()){TextButton(onClick={contextMenu=true},enabled=!busy,modifier=Modifier.fillMaxWidth()){Text(institution+" · "+activeRole+" ▾",maxLines=2)};DropdownMenu(expanded=contextMenu,onDismissRequest={contextMenu=false}){contexts.forEachIndexed{n,r->DropdownMenuItem(text={Text(r[1]+" · "+r[2])},onClick={contextMenu=false;contextIndex=n;category="Connect";moduleId="Chats";record="";choosing=false;groupOpen=false})}}}else Text(institution+" · "+activeRole,style=MaterialTheme.typography.labelSmall,modifier=Modifier.padding(horizontal=12.dp,vertical=4.dp))
                    val related=SchoolModules.related(category,activeRole,minor,tab,level,age)
                    if(related.size>1)LazyRow(Modifier.fillMaxWidth()){items(related,key={it.id}){m->TextButton(onClick={moduleId=m.id;record=""},enabled=!busy){Column{if(m.status!="local")HorizontalDivider(Modifier.width(32.dp),thickness=2.dp,color=Color.Red);Text(m.title,fontWeight=if(tab==m.id)FontWeight.Bold else FontWeight.Normal)}}}}
                    LazyColumn(Modifier.weight(1f)){
                        if(tab!="Chats")item{Column(Modifier.fillMaxWidth()){Text(module.title,modifier=Modifier.padding(12.dp),fontWeight=FontWeight.Bold);if(module.status!="local")Text(if(module.status=="partial")"Partially implemented" else "Not implemented",modifier=Modifier.padding(horizontal=12.dp),color=androidx.compose.ui.graphics.Color.Red)}}
                        if(tab=="Chats"){item{Column(Modifier.fillMaxWidth().padding(horizontal=12.dp,vertical=8.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){Text(t("Chats")+"  "+spaces.size,style=MaterialTheme.typography.headlineMedium,fontWeight=FontWeight.Bold);OutlinedTextField(chatSearch,{chatSearch=it},placeholder={Text(searchLabel)},singleLine=true,modifier=Modifier.fillMaxWidth(),shape=RoundedCornerShape(12.dp),trailingIcon={if(chatSearch.isNotEmpty())TextButton(onClick={chatSearch=""}){Text("×")}})}};items(filteredSpaces,key={it.id}){space->Surface(modifier=Modifier.fillMaxWidth().padding(horizontal=8.dp,vertical=2.dp),shape=RoundedCornerShape(12.dp),color=if(selected==space.id)Color(0xFFEAEAEA) else Color.White){TextButton(onClick={selected=space.id;opened=true},enabled=!busy,modifier=Modifier.fillMaxWidth().heightIn(min=68.dp)){GroupAvatar(space.id,GroupBrand.title(space.id,t(space.title)),48.dp);Column(Modifier.weight(1f).padding(horizontal=10.dp)){Text(GroupBrand.title(space.id,t(space.title)),fontWeight=FontWeight.Bold);Text(previews[space.id]?.takeIf{it.isNotBlank()}?:t("No saved messages"),maxLines=1,style=MaterialTheme.typography.labelSmall,color=Color(0xFF595959))};Text("›")}}};if(filteredSpaces.isEmpty())item{Text(t("No records available."),modifier=Modifier.padding(12.dp))}}
                        else if(kind!=null&&staff){item{TextButton(onClick={record="";opened=true}){Text("+ "+t("Create draft"))}};if(drafts.isEmpty())item{Text(t("No drafts yet"),modifier=Modifier.padding(12.dp))};items(drafts,key={it[0]}){r->TextButton(onClick={record=r[0];opened=true},modifier=Modifier.fillMaxWidth()){Column(Modifier.weight(1f)){Text(r[1],fontWeight=FontWeight.Bold);Text(r[2],maxLines=2,style=MaterialTheme.typography.bodySmall);Text(t("Draft only · Not published"),style=MaterialTheme.typography.labelSmall)}}}}
                        else if(module.records.isNotEmpty()){items(module.records,key={it}){r->TextButton(onClick={record=r;opened=true},modifier=Modifier.fillMaxWidth()){Column(Modifier.weight(1f)){Text(r);Text("Sample preview",style=MaterialTheme.typography.labelSmall)}}}}
                        else item{TextButton(onClick={opened=true}){Text(module.title+" ›")}}
                    }
                    if(!wide&&choosing){HorizontalDivider();MobileModuleSheet(SchoolModules.destinations(category,activeRole,minor,level,age),category,moduleId,lang,busy,level,Modifier.heightIn(max=pickerHeight),{choosing=false}){m->moduleId=m.id;record="";choosing=false;opened=false}}
                    HorizontalDivider()
                    Row(Modifier.fillMaxWidth()){
                        tabs.forEachIndexed{j,name->TextButton(onClick={if(name==category&&!wide){choosing=!choosing}else{category=name;moduleId=SchoolModules.destinations(name,activeRole,minor,level,age).first().id;record="";choosing=!wide;opened=wide}},enabled=!busy,modifier=Modifier.weight(1f),contentPadding=PaddingValues(2.dp)){Column(Modifier.fillMaxWidth().background(if(category==name)Color(0xFF171717) else Color.Transparent,RoundedCornerShape(12.dp)).padding(vertical=6.dp),horizontalAlignment=Alignment.CenterHorizontally){Text(listOf("◉","▤","▦","☆","○")[j],style=MaterialTheme.typography.titleLarge,color=if(category==name)Color.White else Color(0xFF595959));Text(ModuleNavigation.label(name,lang),style=MaterialTheme.typography.labelSmall,color=if(category==name)Color.White else Color(0xFF595959),fontWeight=if(category==name)FontWeight.Bold else FontWeight.Normal,maxLines=2)}}}
                    }
                }
            }
            if(wide)VerticalDivider()
            if(wide||opened){
                Column(Modifier.weight(1f).fillMaxHeight()){
                    Row(Modifier.fillMaxWidth().heightIn(min=66.dp).then(if(wide)Modifier.height(66.dp) else Modifier).padding(horizontal=12.dp),verticalAlignment=Alignment.CenterVertically){
                        if(tab=="Chats"){GroupAvatar(selected,GroupBrand.title(selected,t(spaces.firstOrNull{it.id==selected}?.title?:"Chats")),36.dp);Spacer(Modifier.width(8.dp))}
                        Column(if(wide)Modifier.widthIn(min=80.dp,max=150.dp) else Modifier.weight(1f)){
                            Text(if(tab=="Chats")GroupBrand.title(selected,t(spaces.firstOrNull{it.id==selected}?.title?:"Chats")) else t(module.title),fontWeight=FontWeight.Bold,maxLines=2)
                            if(tab=="Chats")Text(t("Local only"),style=MaterialTheme.typography.bodySmall)
                        }
                        if(wide){Box(Modifier.weight(1f)){key(category){ModuleToolbar(SchoolModules.destinations(category,activeRole,minor,level,age),moduleId,lang,busy,level){m->moduleId=m.id;record="";choosing=false;opened=true}}}}
                        if(tab=="Chats"&&age>6)TextButton(onClick={groupOpen=!groupOpen},enabled=!busy&&selected.isNotEmpty(),modifier=Modifier.semantics{contentDescription=groupSettingsLabel(lang)},contentPadding=PaddingValues(4.dp)){ModuleIcon("Administration",Color(0xFF333333))}
                        if(!wide)TextButton(onClick={if(groupOpen)groupOpen=false else opened=false},enabled=!busy){Text(t("Back"))}
                    }
                    HorizontalDivider()
                    if(module.status!="local")Text(if(module.status=="partial")"Partially implemented" else "Not implemented",modifier=Modifier.padding(8.dp),color=Color(0xFFC62828))
                    if(tab=="Chats"){if(selected.isNotEmpty())key(selected){if(groupOpen)GroupSettings(db,user,selected,GroupBrand.title(selected,t(spaces.firstOrNull{it.id==selected}?.title?:"Chats")),lang,Modifier.weight(1f)){groupOpen=false}else chatState.SaveableStateProvider(selected){WallView(db,user,selected,lang,busy,{busy=it},Modifier.weight(1f))}}}
                    else if(kind!=null&&staff){val picked=drafts.firstOrNull{it[0]==record};if(picked!=null){Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(20.dp)){Text(picked[1],style=MaterialTheme.typography.headlineSmall);Text(picked[2]);Text(t("Draft only · Not published"));Button(onClick={record=""}){Text(t("Create draft"))}}}else key(tab){WorkspaceEditor(db,user,kind,lang,Modifier.weight(1f)){revision++}}}
                    else if(tab=="Profile")Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(20.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
                    Surface(shape=RoundedCornerShape(18.dp),color=Color(0xFF171717),contentColor=Color.White,modifier=Modifier.fillMaxWidth()){Row(Modifier.padding(16.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){Surface(shape=RoundedCornerShape(50),color=Color.White,contentColor=Color.Black){Box(Modifier.size(54.dp),contentAlignment=Alignment.Center){Text(displayName.split(" ").take(2).mapNotNull{it.firstOrNull()}.joinToString("").uppercase(),fontWeight=FontWeight.Bold)}};Column(Modifier.weight(1f)){Text(displayName,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold);Text(user.name,style=MaterialTheme.typography.bodySmall);Text(SchooldayLanguage.roles(user.roles,lang),style=MaterialTheme.typography.labelSmall)};Column(horizontalAlignment=Alignment.CenterHorizontally){Text(points.toString(),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold);Text(t("Points"),style=MaterialTheme.typography.labelSmall)}}}
                    Text(t("Full name"),style=MaterialTheme.typography.bodySmall)
                    Text(user.name,fontWeight=FontWeight.Bold)
                    Text(t("Nickname"),style=MaterialTheme.typography.bodySmall)
                    Box {
                        OutlinedButton(onClick={nicknameMenu=true},enabled=!busy,modifier=Modifier.fillMaxWidth()){Text(displayName+" ▾")}
                        DropdownMenu(expanded=nicknameMenu,onDismissRequest={nicknameMenu=false}){
                            SchooldayNames.options(user.name).forEach{option->
                                DropdownMenuItem(text={Text(option)},onClick={
                                    nicknameMenu=false;busy=true
                                    scope.launch{try{withContext(Dispatchers.IO){db.saveNickname(user,option)};displayName=option}catch(e:Exception){error=true}finally{busy=false}}
                                })
                            }
                        }
                    }
                    Text(t("Choose one or two parts of your full name."),style=MaterialTheme.typography.bodySmall)
                    Text(user.email)
                    Text(t("Points balance")+": "+points)
                    Text(SchooldayLanguage.roles(user.roles,lang))
                    LanguageMenu(lang,::setLang)
                    CountryMenu(country,lang,::setCountry)
                    FamilyFeatures(db,user,"Profile"){points=db.points(user)}
                    TextButton(onClick=logout,enabled=!busy){Text(t("Logout"))}
                    Text("v"+BuildConfig.VERSION_NAME,style=MaterialTheme.typography.labelSmall)

                    }
                    else if(tab=="FamilyControls")key(user.id,activeRole){Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(12.dp)){FamilyFeatures(db,user,"Family",guardianContext=activeRole=="Parent"){points=db.points(user)}}}
                    else if(tab=="Rewards"||(tab=="Quiz"&&activeRole=="Student"))key(tab){Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(20.dp)){FamilyFeatures(db,user,tab,guardianContext=activeRole=="Parent"){points=db.points(user)}}}
                    else if(tab=="Calendar")key(user.id,activeRole){LocalCalendar(db,user,activeRole,Modifier.weight(1f))}
                    else key(tab,record){ModulePreview(module,db,user,record,Modifier.weight(1f))}
                }
            }
        }
    }
    if(error)AlertDialog(onDismissRequest={error=false},title={Text(t("Local database unavailable"))},confirmButton={TextButton(onClick={error=false}){Text(t("OK"))}})
}

@Composable private fun ModuleToolbar(modules:List<SchoolModule>,moduleId:String,lang:String,busy:Boolean,level:String,onSelect:(SchoolModule)->Unit){
    LazyRow(Modifier.fillMaxWidth(),contentPadding=PaddingValues(horizontal=4.dp),horizontalArrangement=Arrangement.spacedBy(4.dp)){
        items(modules,key={it.id}){m->ModuleTool(m,moduleId,lang,busy,Modifier.width(76.dp),level){onSelect(m)}}
    }
}
@Composable private fun ModuleTool(m:SchoolModule,moduleId:String,lang:String,busy:Boolean,modifier:Modifier=Modifier,level:String="personal",onSelect:()->Unit){
    val active=SchoolModules.parentID(moduleId)==m.id
    TextButton(onClick=onSelect,enabled=!busy,modifier=modifier.heightIn(min=62.dp).background(if(active)Color(0xFFEDEDED) else Color.Transparent,RoundedCornerShape(5.dp)).semantics{selected=active;contentDescription=m.title+if(m.status=="local")"" else if(m.status=="partial")" · Partially implemented" else " · Not implemented"},contentPadding=PaddingValues(2.dp)){
        Column(horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(3.dp)){
            if(m.status!="local")HorizontalDivider(thickness=3.dp,color=Color(0xFFC62828))else Spacer(Modifier.height(3.dp))
            ModuleIcon(m.id,if(active)Color(0xFF171717) else Color(0xFF666666))
            Text(EducationContext.label(m.id,level,lang,ModuleNavigation.label(m.id,lang)),style=MaterialTheme.typography.labelSmall,maxLines=2,fontWeight=if(active)FontWeight.Bold else FontWeight.Normal,textAlign=androidx.compose.ui.text.style.TextAlign.Center)
        }
    }
}

@Composable private fun MobileModuleSheet(modules:List<SchoolModule>,category:String,moduleId:String,lang:String,busy:Boolean,level:String,modifier:Modifier,onClose:()->Unit,onSelect:(SchoolModule)->Unit){
        Column(modifier.fillMaxWidth().background(Color.White).padding(horizontal=12.dp)){
            Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){Text(ModuleNavigation.label(category,lang),modifier=Modifier.weight(1f),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold);TextButton(onClick=onClose){Text("×",style=MaterialTheme.typography.titleLarge)}}
            LazyColumn(Modifier.fillMaxWidth().weight(1f,fill=false),contentPadding=PaddingValues(0.dp)){
                items(modules,key={it.id}){m->
                    val active=SchoolModules.parentID(moduleId)==m.id
                    TextButton(onClick={onSelect(m)},enabled=!busy,modifier=Modifier.fillMaxWidth().heightIn(min=52.dp).background(if(active)Color(0xFFF0F0F0) else Color.White,RoundedCornerShape(8.dp)).semantics{selected=active;contentDescription=m.title+if(m.status=="local")"" else if(m.status=="partial")" · Partially implemented" else " · Not implemented"},contentPadding=PaddingValues(horizontal=12.dp,vertical=6.dp)){
                        Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){
                            Column(horizontalAlignment=Alignment.CenterHorizontally){if(m.status!="local")HorizontalDivider(Modifier.width(22.dp),thickness=2.dp,color=Color(0xFFC62828))else Spacer(Modifier.height(2.dp));Spacer(Modifier.height(3.dp));ModuleIcon(m.id,Color(0xFF333333))}
                            Text(EducationContext.label(m.id,level,lang,ModuleNavigation.label(m.id,lang)),modifier=Modifier.weight(1f),fontWeight=if(active)FontWeight.Bold else FontWeight.Normal)
                            Text(if(active)"✓" else "›",color=Color(0xFF555555))
                        }
                    }
                    HorizontalDivider(color=Color(0xFFF1F1F1))
                }
            }
        }
}
