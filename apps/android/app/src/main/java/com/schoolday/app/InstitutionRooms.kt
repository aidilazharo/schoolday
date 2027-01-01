package com.schoolday.app

import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.heading
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.util.UUID

// Presentation only: IDs and original searchable names are retained.
internal fun institutionDisplayName(rawName:String):String {
    val name=RegistrationInstitutionNames.display(rawName)
    val suffix=Regex("""\s+\(([A-Za-z0-9]{2,12})\)\s*$""").find(name)?:return name
    val base=name.substring(0,suffix.range.first).trimEnd()
    val short=suffix.groupValues[1].uppercase(java.util.Locale.ROOT)
    val initials=base.split(Regex("""[^\p{L}\p{N}]+""")).filter{it.isNotEmpty()}.map{it.first()}.joinToString("").uppercase(java.util.Locale.ROOT)
    val known=setOf("UITM","UTEM","UNIMAP","UNISZA","UNIMAS","UMK","UPNM","UPSI","USIM","UUM","UMS","UTHM","UMT","UTAR","IIUM","UIAM","MMU")
    return if(short==initials||short in known)base else name
}
// Each known revision must be retained or explicitly removed. Each new one needs exactly one row.
internal fun <T:Any> reconcileSubgroups(
    known:Map<String,T>, order:List<String>, removed:List<String>, changes:List<Pair<String,T>>
):Map<String,T> {
    val wanted=order.toSet()
    require(order.size<=200 && wanted.size==order.size)
    require(removed.size==removed.toSet().size && removed.toSet()==known.keys-wanted)
    val updates=changes.toMap()
    require(updates.size==changes.size && updates.keys==wanted-known.keys)
    return order.associateWith { known[it] ?: updates.getValue(it) }
}

internal fun canDiscoverGroup(joined:Boolean, closed:Boolean, restricted:Boolean, invited:Boolean) =
    !joined && !closed && (!restricted || invited)

internal fun subgroupMatch(name:String,kind:String,session:String,query:String) =
    "$name $kind $session".contains(query.trim(),ignoreCase=true)

internal fun subgroupJoin(id:String) = mapOf("action" to "join","id" to id)

internal fun matchesSubgroupKind(id:String, kind:String, query:String):Boolean =
    id.startsWith("subgroup-") && query.isNotBlank() && kind.contains(query.trim(), ignoreCase=true)

private data class InstitutionRoom(val id:String,val name:String,val kind:String,val institutionId:String,val institutionName:String,val role:String,val canPost:Boolean,val lastMessage:RoomLine?=null){
    val logoChannel:String get()=liveInstitutionLogoChannel(institutionId)
}
private data class RoomReaction(val emoji:String,val count:Int,val mine:Boolean)
private data class RoomLine(val id:String,val own:Boolean,val sender:String,val text:String,val created:Long,val reactions:List<RoomReaction> = emptyList())
@OptIn(ExperimentalMaterial3Api::class)
@Composable internal fun InstitutionRooms(token:String,enabled:Boolean,modifier:Modifier=Modifier,initialRoomId:String="",onMore:()->Unit={},onThreadChanged:(Boolean)->Unit={},onChat:(String)->Unit={},metadataAccount:String="",metadataExpiry:Long=0L,metadataEnabled:Boolean=false){
    var rooms by remember(token){mutableStateOf(emptyList<InstitutionRoom>())}
    var groupQuery by remember(token,initialRoomId){mutableStateOf<String?>(null)}
    var selected by remember(token,initialRoomId){mutableStateOf(initialRoomId)}
    var search by remember(token){mutableStateOf("")}
    var error by remember(token){mutableStateOf("")}
    var loading by remember(token){mutableStateOf(true)}
    val scope=rememberCoroutineScope()
    val activityContext=LocalContext.current
    val context=activityContext.applicationContext
    val metadataLifecycle=remember(activityContext){generateSequence(activityContext){c->
        (c as? android.content.ContextWrapper)?.baseContext?.takeIf{it!==c}
    }.filterIsInstance<androidx.lifecycle.LifecycleOwner>().firstOrNull()?.lifecycle}
    val grantEnabled=enabled&&metadataEnabled
    val instance=remember(token,metadataAccount,metadataExpiry){UUID.randomUUID().toString()}
    val metadataOwner=remember(instance){JoinedMetadataOwner(BuildConfig.SCHOOLDAY_API_URL.trimEnd('/'),metadataAccount,metadataExpiry,instance)}
    val metadataCache=remember(grantEnabled,context){if(grantEnabled)JoinedRoomMetadataSession(DeviceJoinStorage(context.noBackupFilesDir)) else null}
    var metadataForeground by remember(metadataLifecycle){mutableStateOf(metadataLifecycle?.currentState?.isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED)==true)}
    var liveAvailable by remember(token,grantEnabled){mutableStateOf(!grantEnabled)}
    var metadataDenied by remember(token,grantEnabled){mutableStateOf(false)}
    var offlineRows by remember(token,instance,grantEnabled){mutableStateOf(emptyList<JoinedRoomMetadata>())}
    var liveIds by remember(token){mutableStateOf<Set<String>?>(null)}
    var grantRefresh by remember(token){mutableIntStateOf(0)}
    fun forgetMetadata(){metadataCache?.retire();offlineRows=emptyList();grantRefresh++}
    fun metadataClock()=JoinedMetadataClock(System.currentTimeMillis(),android.os.SystemClock.elapsedRealtime())
    DisposableEffect(metadataLifecycle,metadataCache,metadataOwner){
        val observer=androidx.lifecycle.LifecycleEventObserver{_,event->
            if(event==androidx.lifecycle.Lifecycle.Event.ON_PAUSE||event==androidx.lifecycle.Lifecycle.Event.ON_STOP){
                metadataForeground=false
                if(grantEnabled){forgetMetadata();rooms=emptyList();selected="";groupQuery=null;liveAvailable=false;liveIds=null}
            }else if(event==androidx.lifecycle.Lifecycle.Event.ON_RESUME)metadataForeground=true
        }
        metadataLifecycle?.addObserver(observer)
        onDispose{metadataLifecycle?.removeObserver(observer);metadataCache?.retire()}
    }
    // Recheck the encrypted grant separately from the live room model. A
    // rejected response or membership denial always revokes the local view.
    LaunchedEffect(metadataCache,metadataOwner,metadataForeground,metadataDenied,grantRefresh){
        val cache=metadataCache?:return@LaunchedEffect
        if(!metadataForeground||metadataDenied||metadataExpiry<=System.currentTimeMillis()||metadataAccount.isBlank()){
            cache.retire();offlineRows=emptyList();return@LaunchedEffect
        }
        while(metadataForeground&&!metadataDenied&&metadataExpiry>System.currentTimeMillis()){
            val request=withContext(Dispatchers.IO){cache.begin(metadataOwner,metadataClock())}
            if(request!=null)try{
                val body=JSONObject().put("known",org.json.JSONArray(request.known))
                val wire=LiveTransport.request("/v1/rooms/joined-metadata/sync",body,token,metadataAccount)
                if(!metadataForeground||metadataDenied){cache.retire();break}
                withContext(Dispatchers.IO){cache.accept(request,wire,metadataOwner,metadataClock())}
            }catch(e:CancellationException){throw e}
            catch(e:java.io.IOException){withContext(Dispatchers.IO){cache.transportFailure(request,metadataOwner,metadataClock())}}
            catch(e:LiveHttpError){cache.retire();offlineRows=emptyList();if(e.status in setOf(401,403,409)){metadataDenied=true;break}}
            catch(_:Exception){cache.retire();offlineRows=emptyList()}
            delay(45000)
        }
        cache.retire();offlineRows=emptyList()
    }
    LaunchedEffect(metadataCache,metadataOwner,metadataForeground,metadataDenied){
        val cache=metadataCache?:return@LaunchedEffect
        while(metadataForeground&&!metadataDenied){
            val rows=withContext(Dispatchers.IO){cache.visible(metadataOwner,metadataClock())}
            if(!metadataForeground||metadataDenied){offlineRows=emptyList();break}
            val ids=liveIds
            if(ids!=null&&rows.any{it.id !in ids}){forgetMetadata()}
            else offlineRows=rows
            delay(1000)
        }
    }
    val focus=remember{FocusRequester()}
    var directory by remember{mutableStateOf<JSONObject?>(null)}
    var directoryError by remember{mutableStateOf("")}
    var pendingJoins by remember(token){mutableStateOf(LiveJoinQueue.pending(context,token))}
    var joinError by remember{mutableStateOf("")}
    var retry by remember{mutableStateOf(0)}
    var refresh by remember{mutableStateOf(0)}
    var directoryRefreshing by remember{mutableStateOf(false)}
    fun metadataTransportLost(){
        if(grantEnabled){rooms=emptyList();selected="";groupQuery=null;liveAvailable=false}
    }
    fun metadataAccessLost(){
        if(grantEnabled){metadataDenied=true;forgetMetadata();rooms=emptyList();selected="";groupQuery=null;liveAvailable=false;refresh++}
    }
    fun refreshList(){if(loading||directoryRefreshing)return;directoryRefreshing=true;retry++;if(enabled){loading=true;refresh++}}
    LaunchedEffect(retry){
      while(true){
        directoryError=""
        val cache=withContext(Dispatchers.IO){InstitutionDirectoryCache.read(context)}
        if(directory==null || (cache!=null && cache.pack.optString("coverage")!="featured-only"))
            directory=withContext(Dispatchers.IO){InstitutionDirectoryCache.forSearch(context,cache?.pack)}
        val age=System.currentTimeMillis()-(cache?.checkedAt?:0)
        if(cache==null||directoryRefreshing||age<0||age>=InstitutionDirectoryCache.refreshMs){
            try{
                val response=LiveTransport.request("/v1/institutions/MY"+(cache?.let{"?version="+it.pack.getString("version")}?:""))
                val next=if(cache!=null&&response.optBoolean("unchanged")&&response.optString("version")==cache.pack.getString("version"))cache.pack else response
                require(InstitutionDirectoryCache.valid(next))
                require(cache==null||cache.pack.optString("coverage")=="featured-only"||next.optString("coverage")!="featured-only")
                val (accepted,saved)=withContext(Dispatchers.IO){InstitutionDirectoryCache.write(context,next,cache)}
                directory=withContext(Dispatchers.IO){InstitutionDirectoryCache.forSearch(context,accepted)}
                if(!saved)directoryError="Catalogue available for this session; local save failed."
            }catch(e:CancellationException){throw e}catch(_:Exception){directoryError=if(cache!=null)"" else "Directory update unavailable."}
        }
        directoryRefreshing=false;delay(30000)
      }
    }
    val matches=remember(directory,search,rooms){
        val rows=directory?.optJSONArray("institutions")
        val joined=rooms.filter{it.id.startsWith("community-")}.map{it.institutionId}.toSet()
        if(rows==null||search.trim().length<2)emptyList() else (0 until rows.length()).asSequence().map{rows.getJSONObject(it)}.filter{
            val name=it.optString("name")
            val query=search.trim()
            it.optString("id") !in joined && (RegistrationInstitutionNames.matches(it.optString("id"),name,it.optString("canonicalName"),query) ||
                (name+" "+it.optString("canonicalName")+" "+it.optString("state")+" "+it.optString("code")).contains(query,ignoreCase=true))
        }.take(250).toList()
    }
    LaunchedEffect(token,enabled,refresh,grantEnabled,if(grantEnabled)metadataForeground else true){
        if(!enabled||grantEnabled&&!metadataForeground){rooms=emptyList();selected="";loading=false;return@LaunchedEffect}
        while(true){
            pendingJoins=LiveJoinQueue.pending(context,token)
            try{
                val a=LiveTransport.request("/v1/rooms/list",token=token,expectedAccount=metadataAccount.takeIf{grantEnabled&&it.isNotBlank()}).getJSONArray("rooms")
                if(grantEnabled&&!metadataForeground)return@LaunchedEffect
                rooms=(0 until a.length()).map{n->val r=a.getJSONObject(n);InstitutionRoom(r.getString("id"),r.getString("name"),r.optString("kind"),r.getString("institutionId"),r.getString("institutionName"),r.getString("role"),r.getBoolean("canPost"),r.optJSONObject("lastMessage")?.let{m->RoomLine(m.getString("id"),m.getBoolean("own"),m.getString("senderName"),m.getString("text"),m.getLong("created"))})}
                if(grantEnabled){
                    val ids=rooms.map{it.id}.toSet()
                    if(liveIds?.any{it !in ids}==true||offlineRows.any{it.id !in ids})forgetMetadata()
                    liveIds=ids;metadataDenied=false;liveAvailable=true
                }
                if(rooms.none{it.id==selected})selected=""
                error=""
            }catch(e:CancellationException){throw e}catch(e:Exception){
                if(grantEnabled){
                    rooms=emptyList();selected="";groupQuery=null;liveAvailable=false
                    if(e !is java.io.IOException){metadataDenied=true;forgetMetadata()}
                }else if(e is LiveHttpError&&(e.status==401||e.status==403)){rooms=emptyList();selected=""}
                error=""
            }
            loading=false;delay(if(error.isNotEmpty())5000L else 20000L)
        }
    }
    val current=rooms.firstOrNull{it.id==selected}
    LaunchedEffect(current?.id){onThreadChanged(current!=null)}
    DisposableEffect(Unit){onDispose{onThreadChanged(false)}}
    if(grantEnabled&&(!metadataForeground||!liveAvailable)){
        key(instance){OfflineJoinedRooms(if(metadataForeground&&!metadataDenied)offlineRows else emptyList(),modifier)}
        return
    }
    val visible=rooms.filter{(it.name+" "+it.institutionName+" "+it.role).contains(search.trim(),ignoreCase=true)||matchesSubgroupKind(it.id,it.kind,search)||RegistrationInstitutionNames.matches(it.institutionId,it.institutionName,"",search)}.sortedWith(compareByDescending<InstitutionRoom>{it.lastMessage?.created?:0L}.thenBy{it.institutionName}.thenBy{it.name}.thenBy{it.id})
    BoxWithConstraints(modifier.fillMaxWidth()){
        val wide=maxWidth>=768.dp
        val sidebarWidth=(maxWidth*0.32f).coerceIn(250.dp,390.dp)
        androidx.activity.compose.BackHandler(enabled=!wide&&current!=null){selected=""}
        Row(Modifier.fillMaxSize()){
            if(wide||current==null){
                Column(if(wide)Modifier.width(sidebarWidth).fillMaxHeight() else Modifier.fillMaxSize()){
                    OutlinedTextField(search,{search=it},label={Text("Search groups or institutions")},singleLine=true,modifier=Modifier.fillMaxWidth().padding(12.dp).focusRequester(focus),shape=RoundedCornerShape(12.dp),trailingIcon={if(search.isNotEmpty())ChatTool("close","Clear search",onClick={search=""})})
                    if(!enabled)Text("Institution rooms are not currently enabled.",modifier=Modifier.padding(16.dp))
                    else if(loading)Text("Loading rooms…",modifier=Modifier.padding(16.dp))
                    else if(error.isNotEmpty())Text(error,modifier=Modifier.padding(16.dp))
                    else if(rooms.isEmpty())Text("No joined groups yet. Search for a school or university to join.",modifier=Modifier.padding(16.dp))
                    PullToRefreshBox(isRefreshing=loading||directoryRefreshing,onRefresh={refreshList()},modifier=Modifier.weight(1f).fillMaxWidth()){
                    LazyColumn(Modifier.fillMaxSize()){
                        items(visible,key={it.id}){r->
                                val isSelected=r.id==selected
                                Surface(color=if(r.id==selected)MaterialTheme.colorScheme.secondaryContainer else MaterialTheme.colorScheme.surface,modifier=Modifier.fillMaxWidth().padding(horizontal=8.dp,vertical=2.dp),shape=RoundedCornerShape(12.dp)){
                                    TextButton(onClick={groupQuery=null;selected=r.id},modifier=Modifier.fillMaxWidth().heightIn(min=68.dp).semantics{this.selected=isSelected}){
                                        GroupAvatar(r.logoChannel,institutionDisplayName(r.institutionName),48.dp)
                                        Column(Modifier.weight(1f).padding(horizontal=10.dp)){Text(if(r.id.startsWith("community-"))institutionDisplayName(r.name).uppercase() else r.name,fontWeight=FontWeight.Bold,maxLines=1,overflow=androidx.compose.ui.text.style.TextOverflow.Ellipsis);Text((if(!r.id.startsWith("community-")&&r.name!=r.institutionName)institutionDisplayName(r.institutionName)+" · " else "")+(r.lastMessage?.let{(if(it.own)"You" else it.sender)+": "+it.text} ?: (r.role+" · "+if(r.canPost)"Group room" else "Read only")),style=MaterialTheme.typography.labelSmall,maxLines=1,overflow=androidx.compose.ui.text.style.TextOverflow.Ellipsis)}
                                        r.lastMessage?.let{Text(java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.SHORT,java.text.DateFormat.SHORT).format(java.util.Date(it.created)),style=MaterialTheme.typography.labelSmall,maxLines=2)}
                                    }
                                }
                            HorizontalDivider(modifier=Modifier.padding(start=70.dp))
                        }
                        if(enabled && search.isNotBlank()){
                            items(rooms.filter{it.id.startsWith("community-")},key={"discover-"+it.id}){room->
                                TextButton(onClick={groupQuery=search.trim();selected=room.id}){
                                    Text("Search groups in "+room.institutionName)
                                }
                            }
                        }
                        if(search.trim().length>=2){
                            item{
                                Text("Find a group",modifier=Modifier.padding(12.dp).semantics{heading()},style=MaterialTheme.typography.titleSmall)
                                if(joinError.isNotEmpty())Text(joinError,modifier=Modifier.padding(12.dp))
                                if(directoryError.isNotEmpty())Text(directoryError)
                                else if(directory==null)CircularProgressIndicator()
                                else if(matches.isEmpty())Text("No new matching institutions.",modifier=Modifier.padding(12.dp))
                                
                            }
                            items(matches,key={"directory-"+it.getString("id")}){item->
                                val id=item.getString("id")
                                TextButton(enabled=enabled&&id !in pendingJoins,onClick={
                                    try{LiveJoinQueue.add(context,token,id);pendingJoins=LiveJoinQueue.pending(context,token);joinError=""}catch(_:Exception){joinError="Unable to save group request on this device."}
                                },modifier=Modifier.fillMaxWidth().padding(8.dp)){
                                    GroupAvatar(liveInstitutionLogoChannel(id),institutionDisplayName(item.getString("name")),40.dp)
                                    Column(Modifier.weight(1f).padding(horizontal=8.dp)){Text(institutionDisplayName(item.getString("name")).uppercase());Text(item.optString("kind"),style=MaterialTheme.typography.labelSmall)}
                                    Text(if(id in pendingJoins)"Requested" else "Join")
                                }
                            }
                            item{Text("Membership does not verify affiliation.",modifier=Modifier.padding(12.dp),style=MaterialTheme.typography.bodySmall)}
                        }
                    }
                    }
                }
            }
            if(wide)VerticalDivider()
            if(current!=null && current.id.startsWith("community-") && groupQuery!=null)key(current.id,token,groupQuery){
                InstitutionGroupsScreen(current.id,token,Modifier.weight(1f).fillMaxHeight(),groupQuery.orEmpty(),onAccessLost=::metadataAccessLost){groupQuery=null;selected=""}
            } else if(current!=null)key(current.id,token){RoomThread(current,token,Modifier.weight(1f).fillMaxHeight(),{selected=""},onChat,::metadataAccessLost,::metadataTransportLost)}
            else if(wide)Box(Modifier.weight(1f).fillMaxHeight(),contentAlignment=Alignment.Center){Text("Select a school or university room")}
        }
    }
}
@OptIn(ExperimentalMaterial3Api::class,ExperimentalFoundationApi::class)
@Composable private fun RoomThread(room:InstitutionRoom,token:String,modifier:Modifier,onBack:(()->Unit)?,onChat:(String)->Unit,onAccessLost:()->Unit={},onTransportLost:()->Unit={}){
    var messages by remember{mutableStateOf(emptyList<RoomLine>())}
    val historyFence=remember(room.id,token){RoomHistoryFence()}
    var messageSearch by remember{mutableStateOf("")};var showMessageSearch by remember{mutableStateOf(false)};var hidden by remember{mutableStateOf(setOf<String>())};var messageActions by remember{mutableStateOf<RoomLine?>(null)}
    var draft by remember{mutableStateOf("")}
    var status by remember{mutableStateOf("")}
    var loaded by remember{mutableStateOf(false)}
    var busy by remember{mutableStateOf(false)}
    var retryId by remember{mutableStateOf("")}
    var retryText by remember{mutableStateOf("")}
    val scope=rememberCoroutineScope()
    val pollsPath="/v1/rooms/"+room.id+"/polls"
    var polls by remember{mutableStateOf(emptyList<JSONObject>())}
    var pollsReady by remember{mutableStateOf(false)}
    var voting by remember{mutableStateOf(false)}
    suspend fun loadPolls(){try{val a=LiveTransport.request(pollsPath,token=token).getJSONArray("polls");polls=(0 until a.length()).map{a.getJSONObject(it)};pollsReady=true}catch(e:CancellationException){throw e}catch(_:Exception){polls=emptyList();pollsReady=false}}
    var showSubgroups by remember{mutableStateOf(false)}
    var showMembers by remember{mutableStateOf(false)}
    var chatMenu by remember{mutableStateOf(false)}
    var showRoomPrivacy by remember(room.id,token){mutableStateOf(false)}
    var attachments by remember{mutableStateOf(false)}
    var activityCreator by remember{mutableStateOf<String?>(null)}
    var unavailable by remember{mutableStateOf<String?>(null)}
    val attachmentContext=LocalContext.current
    var attachmentPreview by remember(room.id,token){mutableStateOf<Bitmap?>(null)}
    var attachmentLabel by remember(room.id,token){mutableStateOf("")}
    var attachmentError by remember(room.id,token){mutableStateOf("")}
    var attachmentBytes by remember(room.id,token){mutableStateOf<ByteArray?>(null)}
    var attachmentType by remember(room.id,token){mutableStateOf("")}
    var attachmentId by remember(room.id,token){mutableStateOf("")}
    var uploadId by remember(room.id,token){mutableStateOf("")}
    var attachmentCaption by remember(room.id,token){mutableStateOf("")}
    var attachmentRevision by remember(room.id,token){mutableStateOf(UUID.randomUUID())}
    var attachmentReading by remember(room.id,token){mutableStateOf(false)}
    var pickerOpen by remember(room.id,token){mutableStateOf(false)}
    var pickerRevision by remember(room.id,token){mutableStateOf<UUID?>(null)}
    var attachmentUploadProgress by remember(room.id,token){mutableStateOf<UploadWriteProgress?>(null)}
    var attachmentScopeActive by remember(room.id,token){mutableStateOf(true)}
    DisposableEffect(room.id,token){onDispose{historyFence.invalidate();attachmentScopeActive=false;attachmentRevision=UUID.randomUUID();pickerRevision=null}}
    val postingAllowed by rememberUpdatedState(room.canPost)
    val mediaPath="/v1/rooms/"+room.id+"/photos"
    var media by remember(room.id,token){mutableStateOf<Map<String,String>>(emptyMap())}
    suspend fun loadMedia(){try{val a=LiveTransport.request(mediaPath,token=token).getJSONArray("photos");media=(0 until a.length()).associate{val item=a.getJSONObject(it);item.getString("id") to item.getString("contentType")}}catch(e:CancellationException){throw e}catch(_:Exception){media=emptyMap()}}
    fun resetAttachment(){attachmentRevision=UUID.randomUUID();attachmentReading=false;attachmentUploadProgress=null;attachmentPreview=null;attachmentBytes=null;attachmentType="";attachmentId="";uploadId="";attachmentCaption="";attachmentLabel="";attachmentError=""}
    LaunchedEffect(room.canPost){if(!room.canPost){resetAttachment();pickerRevision=null}}
    fun jpeg(bitmap:Bitmap):ByteArray=java.io.ByteArrayOutputStream().use{out->require(bitmap.compress(Bitmap.CompressFormat.JPEG,85,out));out.toByteArray()}
    fun pick(uri:Uri?){
        val expected=pickerOpen&&pickerRevision==attachmentRevision;pickerOpen=false;pickerRevision=null
        if(!expected||uri==null||busy||!postingAllowed||!attachmentScopeActive)return
        val revision=UUID.randomUUID();attachmentRevision=revision;attachmentReading=true
        scope.launch{
            try{
                val result=withContext(Dispatchers.IO){
                    val resolver=attachmentContext.contentResolver
                    val type=resolver.getType(uri)?:throw IllegalArgumentException()
                    require(type.startsWith("image/")||type=="video/mp4"||type=="video/quicktime"||type=="application/pdf")
                    val sourceLimit=if(type.startsWith("image/"))32*1024*1024 else 10*1024*1024
                    val bytes=resolver.openInputStream(uri)?.use{input->
                        val out=java.io.ByteArrayOutputStream();val buf=ByteArray(16384)
                        while(true){val n=input.read(buf);if(n<0)break;require(out.size()+n<=sourceLimit);out.write(buf,0,n)}
                        out.toByteArray()
                    }?:throw IllegalArgumentException()
                    require(bytes.isNotEmpty())
                    if(!type.startsWith("image/"))require(RoomAttachmentValidation.valid(bytes,type))
                    val image=if(type.startsWith("image/")){
                        val bounds=BitmapFactory.Options().apply{inJustDecodeBounds=true}
                        BitmapFactory.decodeByteArray(bytes,0,bytes.size,bounds)
                        require(bounds.outWidth>0&&bounds.outHeight>0)
                        var sample=1;while(maxOf(bounds.outWidth,bounds.outHeight)/sample>1024)sample*=2
                        BitmapFactory.decodeByteArray(bytes,0,bytes.size,BitmapFactory.Options().apply{inSampleSize=sample})?:throw IllegalArgumentException()
                    }else null
                    val payload=if(image!=null)jpeg(image) else bytes
                    require(payload.isNotEmpty()&&payload.size<=10*1024*1024)
                    Triple(image,if(image!=null)"image/jpeg" else type,payload)
                }
                if(revision!=attachmentRevision||busy||!postingAllowed||!attachmentScopeActive)return@launch
                resetAttachment();attachmentPreview=result.first;attachmentType=result.second;attachmentBytes=result.third;attachmentLabel=(if(result.second.startsWith("image/"))"Photo" else if(result.second.startsWith("video/"))"Video" else "PDF document")+" · "+((result.third.size+1023)/1024)+" KB"
            }catch(e:CancellationException){throw e}catch(_:Exception){if(revision==attachmentRevision&&postingAllowed)attachmentError="Unable to preview this file. Select a supported photo up to 32 MB, or another file up to 10 MB."}finally{if(revision==attachmentRevision)attachmentReading=false}
        }
    }
    val galleryPicker=rememberLauncherForActivityResult(ActivityResultContracts.GetContent()){uri->pick(uri)}
    val documentPicker=rememberLauncherForActivityResult(ActivityResultContracts.GetContent()){uri->pick(uri)}
    val cameraPicker=rememberLauncherForActivityResult(ActivityResultContracts.TakePicturePreview()){bitmap->
        val expected=pickerOpen&&pickerRevision==attachmentRevision;pickerOpen=false;pickerRevision=null
        if(expected&&bitmap!=null&&!busy&&postingAllowed&&attachmentScopeActive){
            try{val bytes=jpeg(bitmap);require(bytes.isNotEmpty()&&bytes.size<=10*1024*1024)
                resetAttachment();attachmentPreview=bitmap;attachmentBytes=bytes;attachmentType="image/jpeg";attachmentLabel="Camera photo"
            }catch(_:Exception){attachmentError="Unable to preview camera photo."}
        }
    }
    fun chooseAttachment(feature:String){
        if(busy||attachmentReading||pickerOpen||!postingAllowed||!attachmentScopeActive)return
        attachments=false
        try{when(feature){
            "Photos"->{pickerOpen=true;pickerRevision=attachmentRevision;galleryPicker.launch("image/*")}
            "Videos"->{pickerOpen=true;pickerRevision=attachmentRevision;galleryPicker.launch("video/*")}
            "Documents"->{pickerOpen=true;pickerRevision=attachmentRevision;documentPicker.launch("application/pdf")}
            "Camera"->{pickerOpen=true;pickerRevision=attachmentRevision;cameraPicker.launch(null)}
            "Poll"->if(pollsReady)activityCreator=feature else attachmentError="Live polls unavailable. Refresh after service update."
            "Location"->{draft+=(if(draft.isBlank())"" else "\n\n")+"Location: ";attachmentError="Enter a place or map link, then send."}
            "Contact"->{draft+=(if(draft.isBlank())"" else "\n\n")+"Contact\nName: \nEmail or phone: ";attachmentError="Enter contact details with permission, then send."}
            "Event"->activityCreator=feature
            "Quiz"->if(pollsReady)activityCreator=feature else attachmentError="Live quizzes unavailable. Refresh after service update."
            else->unavailable=feature
        }}catch(_:Exception){pickerOpen=false;pickerRevision=null;attachmentError="No compatible picker or camera is available."}
    }

    unavailable?.let{feature->AlertDialog(onDismissRequest={unavailable=null},title={Text(feature)},text={Text("This feature is not available yet.")},confirmButton={TextButton(onClick={unavailable=null}){Text("OK")}})}
    if(attachments)ModalBottomSheet(onDismissRequest={attachments=false}){
        Column(Modifier.fillMaxWidth().padding(12.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            listOf(listOf("Photos","Camera","Location","Contact"),listOf("Documents","Poll","Event","Quiz"),listOf("Videos")).forEach{group->
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(4.dp)){
                    group.forEach{feature->
                        TextButton(onClick={chooseAttachment(feature)},modifier=Modifier.weight(1f),contentPadding=PaddingValues(2.dp)){
                            Column(horizontalAlignment=Alignment.CenterHorizontally){
                                Surface(shape=CircleShape,color=MaterialTheme.colorScheme.surface,modifier=Modifier.size(48.dp)){
                                    Box(contentAlignment=Alignment.Center){Text(when(feature){"Photos"->"▧";"Camera"->"◉";"Location"->"⌖";"Contact"->"●";"Documents"->"▤";"Poll"->"☰";"Event"->"▦";"Quiz"->"?";else->"▶"},color=when(feature){"Poll","Location"->MaterialTheme.colorScheme.tertiary;"Event"->MaterialTheme.colorScheme.error;else->MaterialTheme.colorScheme.primary},style=MaterialTheme.typography.headlineSmall)}
                                }
                                Text(if(feature=="Documents")"Document" else feature,style=MaterialTheme.typography.labelMedium)
                                Text(if(feature in listOf("Photos","Camera","Videos"))"Points" else "Free",style=MaterialTheme.typography.labelSmall)
                            }
                        }
                    }
                    repeat(4-group.size){Spacer(Modifier.weight(1f))}
                }
            }
            TextButton(onClick={attachments=false},modifier=Modifier.align(Alignment.CenterHorizontally)){Text("Close")}
            Spacer(Modifier.height(12.dp))
        }
    }
    activityCreator?.let{kind->if(kind=="Quiz")RoomQuizCreatorDialog(token,pollsPath,onClose={activityCreator=null},onPublish={payload->LiveTransport.request(pollsPath,payload,token);activityCreator=null;loadPolls()})else ChatActivityCreatorDialog(kind,onPoll={payload->LiveTransport.request(pollsPath,payload,token);activityCreator=null;loadPolls()},onClose={activityCreator=null},onDraft={value->draft=if(draft.isBlank())value else draft+"\n\n"+value;activityCreator=null;attachmentError="Event draft added. RSVP is not available yet."})}
    if(showMembers)CommunityMembersDialog(room.id,token){showMembers=false}
    if(showRoomPrivacy)AlertDialog(onDismissRequest={showRoomPrivacy=false},title={Text("Room privacy")},text={Text("Institution room · Visible to authorized members and service administrators. Not end-to-end encrypted.")},confirmButton={TextButton(onClick={showRoomPrivacy=false}){Text("Close")}})
    val path="/v1/rooms/"+room.id+"/messages"
    var profileMessage by remember(room.id,token){mutableStateOf<String?>(null)}
    var actionsReady by remember(room.id,token){mutableStateOf(false)}
    var confirmDelete by remember(room.id,token){mutableStateOf<RoomLine?>(null)}
    fun acknowledgeText(id:String){
        if(id.isEmpty()||id!=retryId)return
        if(draft.trim()==retryText)draft=""
        retryId="";retryText=""
    }
    suspend fun refresh(){
        val read=historyFence.begin()
        val result=try{LiveTransport.request(path,token=token)}catch(e:CancellationException){throw e}catch(e:LiveHttpError){
            if(!historyFence.accepts(read))return
            if(e.status in setOf(401,403,404,409))onAccessLost()
            throw e
        }catch(e:java.io.IOException){if(!historyFence.accepts(read))return;onTransportLost();throw e}catch(e:Exception){if(!historyFence.accepts(read))return;throw e}
        if(!historyFence.accepts(read))return
        actionsReady=result.optBoolean("messageActions")
        val a=result.getJSONArray("messages")
        messages=(0 until a.length()).map{n->val m=a.getJSONObject(n);val rs=m.optJSONArray("reactions");RoomLine(m.getString("id"),m.getBoolean("own"),m.getString("senderName"),m.getString("text"),m.optLong("created",0L),(0 until (rs?.length()?:0)).mapNotNull{rs?.optJSONObject(it)?.let{r->RoomReaction(r.getString("emoji"),r.getInt("count"),r.optBoolean("mine"))}})}
        // A POST response can be lost after the server commits it. Only the
        // authenticated room history may confirm the same own client ID.
        if(retryId.isNotEmpty()&&messages.any{it.own&&it.id==retryId&&it.text==retryText})acknowledgeText(retryId)
        loaded=true;status="";loadPolls();loadMedia()
    }
    fun action(m:RoomLine,kind:String,emoji:String?=null){
        if(busy||!actionsReady)return
        val write=historyFence.begin();busy=true;messageActions=null
        scope.launch{try{
            val payload=JSONObject().put("action",kind)
            if(kind=="react")payload.put("emoji",emoji?:JSONObject.NULL)
            LiveTransport.request(path+"/"+m.id+"/actions",payload,token)
            if(!historyFence.accepts(write))return@launch
            if(kind.startsWith("delete"))messages=messages.filter{it.id!=m.id}
            try{refresh()}catch(e:CancellationException){throw e}catch(_:Exception){status="Message action accepted. Refreshing conversation…"}
        }catch(e:CancellationException){throw e}catch(e:Exception){if(historyFence.accepts(write))status=e.message?:"Message action not confirmed. Retry."}finally{busy=false}}
    }
    LaunchedEffect(token,room.id){while(true){
        try{if(!busy)refresh()}catch(e:CancellationException){throw e}catch(_:Exception){messages=emptyList();loaded=false;status="Room unavailable. Check access or connection."}
        delay(8000)
    }}
    val visibleMessages=messages.filter{it.id !in hidden && (messageSearch.isBlank()||(it.sender+" "+it.text).contains(messageSearch.trim(),ignoreCase=true))}
    var safetyOpen by remember(room.id,token,room.role,loaded){mutableStateOf(false)}
    if(safetyOpen)RoomSafety(room,token,visibleMessages){safetyOpen=false}
    val listState=rememberLazyListState()
    var initialScroll by remember{mutableStateOf(true)}
    LaunchedEffect(messages.lastOrNull()?.id,profileMessage,showSubgroups){if(profileMessage==null&&!showSubgroups&&visibleMessages.isNotEmpty()&&messageSearch.isBlank()&&(initialScroll||visibleMessages.last().own)){listState.scrollToItem(visibleMessages.lastIndex);initialScroll=false}}
    val viewedMessage=profileMessage
    if(viewedMessage!=null){
        androidx.activity.compose.BackHandler{profileMessage=null}
        RoomPublicProfileScreen(path+"/"+viewedMessage+"/profile",token,modifier,onBack={profileMessage=null},onChat=onChat)
        return
    }
    if(showSubgroups){androidx.activity.compose.BackHandler{showSubgroups=false};androidx.compose.runtime.key(room.id,token){InstitutionGroupsScreen(room.id,token,modifier,onAccessLost=onAccessLost){showSubgroups=false}};return}
    Column(modifier.background(MaterialTheme.colorScheme.surfaceContainerLow)){
        Row(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface).padding(horizontal=4.dp,vertical=6.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(2.dp)){
            if(onBack!=null)TextButton(onClick=onBack,contentPadding=PaddingValues(0.dp),modifier=Modifier.size(48.dp).semantics{contentDescription="Back to chats"}){Text("‹",color=MaterialTheme.colorScheme.primary,style=MaterialTheme.typography.headlineMedium)}
            GroupAvatar(room.logoChannel,institutionDisplayName(room.institutionName),36.dp)
            Column(Modifier.weight(1f)){
                Text(
                    if(room.id.startsWith("community-")) institutionDisplayName(room.name).uppercase() else room.name,
                    modifier=Modifier.semantics { heading() },
                    fontWeight=FontWeight.Bold
                )
                Text("Group chat",style=MaterialTheme.typography.labelSmall)
            }
            ChatTool("phone","Voice call",onClick={unavailable="Voice calls"})
            ChatTool("video","Video call",onClick={unavailable="Video calls"})
            Box{
                ChatTool("more","Chat menu",onClick={chatMenu=true})
                DropdownMenu(expanded=chatMenu,onDismissRequest={chatMenu=false}){
                    if(room.id.startsWith("community-"))DropdownMenuItem(text={Text("Groups")},onClick={chatMenu=false;showSubgroups=true})
                    if(room.id.startsWith("community-"))DropdownMenuItem(text={Text("Members & admins")},onClick={chatMenu=false;showMembers=true})
                    if(loaded&&!room.id.startsWith("community-"))DropdownMenuItem(text={Text("Room safety")},onClick={chatMenu=false;safetyOpen=true})
                    DropdownMenuItem(text={Text("Room privacy")},onClick={chatMenu=false;showRoomPrivacy=true})
                    DropdownMenuItem(text={Text("Search messages")},onClick={chatMenu=false;showMessageSearch=!showMessageSearch;if(!showMessageSearch)messageSearch=""})
                    DropdownMenuItem(text={Text("Mute notifications")},onClick={chatMenu=false;unavailable="Mute notifications"})
                }
            }
        }
        HorizontalDivider()
        if(showMessageSearch)OutlinedTextField(messageSearch,{messageSearch=it},label={Text("Search recent messages")},singleLine=true,modifier=Modifier.fillMaxWidth().padding(8.dp),trailingIcon={ChatTool("close","Close search",onClick={showMessageSearch=false;messageSearch=""})})
        if(hidden.isNotEmpty())TextButton(onClick={hidden=emptySet()}){Text("Restore hidden messages")}
        LazyColumn(Modifier.weight(1f).fillMaxWidth(),state=listState,contentPadding=PaddingValues(10.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            if(loaded&&messages.isEmpty())item{Text("No messages yet.")}
            items(visibleMessages,key={it.id}){m->Column{val index=visibleMessages.indexOf(m);val format=java.text.DateFormat.getDateInstance(java.text.DateFormat.MEDIUM);val day=format.format(java.util.Date(m.created));if(index==0||day!=format.format(java.util.Date(visibleMessages[index-1].created))){Box(Modifier.fillMaxWidth().padding(vertical=4.dp),contentAlignment=Alignment.Center){Surface(color=MaterialTheme.colorScheme.surface,shape=RoundedCornerShape(12.dp)){Text(day,modifier=Modifier.padding(horizontal=12.dp,vertical=5.dp),style=MaterialTheme.typography.labelSmall)}}};Row(Modifier.fillMaxWidth(),horizontalArrangement=if(m.own)Arrangement.End else Arrangement.Start,verticalAlignment=Alignment.Bottom){
                if(!m.own){
                    RoomVoterAvatar(token,path+"/"+m.id+"/avatar",m.sender,size=30)
                    Spacer(Modifier.width(6.dp))
                }
                val imageMessage=media[m.id]?.startsWith("image/")==true
                Surface(color=if(imageMessage)Color.Transparent else if(m.own)MaterialTheme.colorScheme.secondaryContainer else MaterialTheme.colorScheme.surface,contentColor=if(imageMessage)MaterialTheme.colorScheme.onSurface else if(m.own)MaterialTheme.colorScheme.onSecondaryContainer else MaterialTheme.colorScheme.onSurface,shape=RoundedCornerShape(12.dp),shadowElevation=if(imageMessage)0.dp else 1.dp,modifier=Modifier.widthIn(max=300.dp).weight(1f,fill=false).combinedClickable(onClick={messageActions=m},onLongClick={messageActions=m},onClickLabel="Message actions")){
                    Column(if(imageMessage)Modifier else Modifier.padding(horizontal=11.dp,vertical=7.dp)){
                        if(!m.own)Text(m.sender,modifier=Modifier.clickable(onClickLabel="Open public profile"){profileMessage=m.id},style=MaterialTheme.typography.labelSmall,color=LocalContentColor.current,fontWeight=FontWeight.SemiBold)
                        val poll=polls.firstOrNull{it.optString("id")==m.id}
                        media[m.id]?.let{type->RoomSharedMedia(token,mediaPath+"/"+m.id,type)}
                        if(poll==null){if(!imageMessage||m.text.trim().isNotEmpty()&&!m.text.trim().equals("Photo",ignoreCase=true))Text(m.text)}else{
                            Text(poll.getString("question"),fontWeight=FontWeight.Bold)
                            val quiz=poll.optString("kind")=="quiz";val anonymous=poll.optBoolean("anonymous",true)
                            Text((if(quiz)"Quiz · One answer" else if(anonymous)"Anonymous poll" else "Poll · Voters visible")+(if(poll.optBoolean("closed"))" · Closed" else ""))
                            if(!quiz&&!anonymous)Text("Your name and avatar are visible when you vote.",style=MaterialTheme.typography.bodySmall)
                            val opts=poll.getJSONArray("options");val counts=poll.getJSONArray("counts");val selected=poll.getJSONArray("selected");val mine=(0 until selected.length()).map{selected.getInt(it)}
                            for(n in 0 until opts.length()){
                                Row(verticalAlignment=Alignment.CenterVertically){
                                    TextButton(modifier=Modifier.weight(1f),enabled=!voting&&room.canPost&&!poll.optBoolean("closed")&&(!quiz||mine.isEmpty()),onClick={voting=true;scope.launch{try{val choices=if(quiz)listOf(n) else if(n in mine)mine.filter{it!=n}else if(poll.optBoolean("multiple"))mine+n else listOf(n);LiveTransport.request(pollsPath+"/"+m.id+"/vote",JSONObject().put("choices",org.json.JSONArray(choices)).put("quiz",quiz).put("visible",!anonymous),token);loadPolls()}catch(e:CancellationException){throw e}catch(_:Exception){status="Vote not confirmed. Retry."}finally{voting=false}}}){Text((if(n in mine)"✓ " else "")+opts.getString(n)+(if(quiz){if(poll.optInt("correctChoice",-1)==n)" · Correct answer" else ""}else " · "+counts.optInt(n)))}
                                    if(!quiz&&!anonymous){val voters=poll.optJSONArray("voters")?.optJSONArray(n);for(j in 0 until (voters?.length()?:0)){val voter=voters?.optJSONObject(j)?:continue;RoomVoterAvatar(token,pollsPath+"/"+m.id+"/avatar/"+voter.optString("id"),voter.optString("name"))};val remaining=counts.optInt(n)-(voters?.length()?:0);if(remaining>0)Text("+"+remaining,style=MaterialTheme.typography.labelSmall)}
                                }
                            }
                            Text(poll.optInt("totalVotes").toString()+(if(quiz)" participants" else " total voters"),style=MaterialTheme.typography.bodySmall)
                            if(quiz&&mine.isNotEmpty()){Text(if(mine[0]==poll.optInt("correctChoice",-1))"Correct!" else "Incorrect.",fontWeight=FontWeight.Bold);if(!poll.isNull("explanation"))Text(poll.optString("explanation"),style=MaterialTheme.typography.bodySmall)}
                        }
                        if(m.reactions.isNotEmpty())Row(horizontalArrangement=Arrangement.spacedBy(3.dp)){m.reactions.take(6).forEach{r->TextButton(enabled=actionsReady&&!busy&&room.canPost,onClick={action(m,"react",if(r.mine)null else r.emoji)},contentPadding=PaddingValues(2.dp)){Text(r.emoji+" "+r.count)}}}
                        if(m.created>0)Text(java.text.DateFormat.getTimeInstance(java.text.DateFormat.SHORT).format(java.util.Date(m.created)),style=MaterialTheme.typography.labelSmall,color=LocalContentColor.current.copy(alpha=.85f),modifier=Modifier.align(Alignment.End))
                    }
                }
            }}}
        }
        messageActions?.let{m->AlertDialog(onDismissRequest={messageActions=null},title={Text("Message actions")},text={Column{Text(m.text.take(200),style=MaterialTheme.typography.bodySmall);if(actionsReady&&room.canPost){listOf("👍","❤️","😂","😮","😢","🙏","🔥","🎉","😍","👏","😡","💯").chunked(6).forEach{row->Row{row.forEach{e->TextButton(modifier=Modifier.weight(1f),contentPadding=PaddingValues(0.dp),onClick={action(m,"react",if(m.reactions.any{it.mine&&it.emoji==e})null else e)}){Text(e)}}}}};if(room.canPost)TextButton(onClick={draft="> "+m.sender.take(100)+": "+m.text.take(350).replace("\n"," ")+"\n\n"+draft;messageActions=null}){Text("↩ Reply with quote")};TextButton(onClick={val clip=attachmentContext.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager;clip.setPrimaryClip(android.content.ClipData.newPlainText("Schoolday message",m.text));messageActions=null}){Text("Copy text")};if(media[m.id]==null&&polls.none{it.optString("id")==m.id})TextButton(onClick={messageActions=null;val intent=android.content.Intent(android.content.Intent.ACTION_SEND).setType("text/plain").putExtra(android.content.Intent.EXTRA_TEXT,m.text);try{attachmentContext.startActivity(android.content.Intent.createChooser(intent,"Share text"))}catch(_:Exception){status="Sharing unavailable."}}){Text("Share text")};if(actionsReady){TextButton(onClick={action(m,"deleteForMe")}){Text("Delete for me")};if(m.own)TextButton(onClick={messageActions=null;confirmDelete=m}){Text("Delete for everyone",color=MaterialTheme.colorScheme.error)}}else TextButton(onClick={hidden=hidden+m.id;messageActions=null}){Text("Hide in this view")}}},confirmButton={TextButton(onClick={messageActions=null}){Text("Cancel")}})}
        confirmDelete?.let{m->AlertDialog(onDismissRequest={confirmDelete=null},title={Text("Delete for everyone?")},text={Text("This message will be removed from the group chat.")},confirmButton={TextButton(onClick={confirmDelete=null;action(m,"deleteForEveryone")}){Text("Delete")}},dismissButton={TextButton(onClick={confirmDelete=null}){Text("Cancel")}})}
        if(status.isNotEmpty())Text(status,modifier=Modifier.padding(8.dp),style=MaterialTheme.typography.labelSmall)
        if(room.canPost&&attachmentLabel.isNotEmpty()){
            Column(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceContainerLow).padding(8.dp)){
                
                attachmentPreview?.let{Image(bitmap=it.asImageBitmap(),contentDescription="Selected photo",modifier=Modifier.heightIn(max=160.dp).fillMaxWidth())}
                if(attachmentPreview==null)Text(if(attachmentType=="application/pdf")"PDF" else "Video")
                Button(enabled=loaded&&!busy&&!attachmentReading&&!pickerOpen&&attachmentBytes!=null,onClick={
                    if(attachmentReading||pickerOpen||!postingAllowed)return@Button
                    val bytes=attachmentBytes?:return@Button;val type=attachmentType;val caption=draft.trim()
                    if(caption.toByteArray(Charsets.UTF_8).size>4000){attachmentError="Caption is too long.";return@Button}
                    if(attachmentId.isEmpty()){attachmentId=UUID.randomUUID().toString();attachmentCaption=caption}
                    val revision=attachmentRevision
                    fun ensureAttachmentScope(){if(!attachmentScopeActive||!postingAllowed||revision!=attachmentRevision)throw CancellationException("Attachment scope retired")}
                    historyFence.invalidate();busy=true;attachmentError="";attachmentUploadProgress=null;scope.launch{try{
                        ensureAttachmentScope()
                        val ready=LiveTransport.request(mediaPath,token=token);ensureAttachmentScope();require(ready.optBoolean("testSendEnabled")){when(ready.optString("reason")){"storage_unavailable"->"Private photo storage is unavailable. Retry later.";"uploads_disabled"->"Photo uploads are paused.";"read_only"->"You do not have permission to post in this group.";"photo_delivery_disabled"->"Photo delivery is not enabled for this group.";else->"Attachment delivery is unavailable. Retry later."}}
                        require(!type.startsWith("video/")||ready.optBoolean("videoSendEnabled")){"Video delivery is unavailable."}
                        if(uploadId.isEmpty()){
                            val uploaded=LiveTransport.uploadRoomMedia(bytes,type,token){progress->ensureAttachmentScope();attachmentUploadProgress=progress}
                            ensureAttachmentScope();uploadId=uploaded;attachmentUploadProgress=null
                        }
                        val scan=LiveTransport.request("/v1/storage/files/"+uploadId,token=token)
                        ensureAttachmentScope()
                        require(scan.optString("scanStatus")!="rejected"){"Attachment rejected by security validation. Select another file."}
                        require(scan.optString("state") !in setOf("failed","deleting","deleted")){"Stored attachment unavailable. Cancel and select the photo again."}
                        require(scan.optString("state")=="quarantined"&&scan.optString("scanStatus")=="clean"){"Awaiting security scan. Retry this attachment later."}
                        LiveTransport.request(mediaPath,JSONObject().put("id",attachmentId).put("fileId",uploadId).put("text",attachmentCaption),token)
                        ensureAttachmentScope();if(draft.trim()==attachmentCaption)draft="";resetAttachment();refresh()
                    }catch(e:CancellationException){throw e}catch(e:Exception){if(attachmentScopeActive&&postingAllowed&&revision==attachmentRevision)attachmentError=e.message?:"Delivery not confirmed. Retry."}finally{attachmentUploadProgress=null;busy=false}}
                }){Text(if(busy)"Sending…" else "Send attachment")}
                attachmentUploadProgress?.takeIf{busy}?.let{progress->
                    LinearProgressIndicator(progress={progress.fraction},modifier=Modifier.fillMaxWidth())
                    Text(progress.label,style=MaterialTheme.typography.labelSmall)
                }
                TextButton(enabled=!busy,onClick={resetAttachment()},modifier=Modifier.semantics{contentDescription="Cancel attachment"}){Text("×")}
            }
        }
        if(attachmentError.isNotEmpty())Text(attachmentError,modifier=Modifier.padding(8.dp))
        if(room.canPost)Row(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceContainerLow).padding(8.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(3.dp)){
            Box{
                ChatTool("plus","Add attachment",onClick={attachments=true})
            }
            OutlinedTextField(draft,{draft=it},placeholder={Text("Write a message…")},enabled=loaded&&!busy,modifier=Modifier.weight(1f).semantics{contentDescription="Room message"},maxLines=4,shape=RoundedCornerShape(24.dp),trailingIcon={ChatTool("sticker","Stickers",onClick={unavailable="Stickers"})},colors=OutlinedTextFieldDefaults.colors(focusedContainerColor=MaterialTheme.colorScheme.surface,unfocusedContainerColor=MaterialTheme.colorScheme.surface))
            ChatTool("camera","Camera",onClick={chooseAttachment("Camera")})
            if(draft.isBlank())ChatTool("mic","Voice message",primary=true,onClick={unavailable="Voice messages"})
            else Button(enabled=loaded&&!busy&&!attachmentReading&&!pickerOpen&&draft.isNotBlank(),shape=CircleShape,modifier=Modifier.size(48.dp).semantics{contentDescription="Send"},contentPadding=PaddingValues(0.dp),onClick={
                val text=draft.trim()
                if(text.toByteArray(Charsets.UTF_8).size>4096){status="Enter up to 4096 UTF-8 bytes.";return@Button}
                if(retryText!=text||retryId.isEmpty()){retryId=UUID.randomUUID().toString();retryText=text}
                val id=retryId
                val write=historyFence.begin();busy=true
                scope.launch{try{
                    val response=LiveTransport.request(path,JSONObject().put("id",id).put("text",text),token)
                    if(!historyFence.accepts(write))return@launch
                    check(response.optBoolean("ok"))
                    acknowledgeText(id)
                    try{refresh()}catch(e:CancellationException){throw e}catch(_:Exception){status="Message accepted by server. Refreshing conversation…"}
                }catch(e:CancellationException){throw e}catch(_:Exception){if(historyFence.accepts(write)&&retryId==id)status="Delivery not confirmed. Retry the same message."}finally{busy=false}}
            }){ChatToolGlyph("send",LocalContentColor.current)}
        }else Text("Read-only room",modifier=Modifier.padding(12.dp))
    }
}

@Composable private fun CommunityMembersDialog(roomId:String,token:String,onDismiss:()->Unit){
    val scope=rememberCoroutineScope()
    var roster by remember{mutableStateOf<JSONObject?>(null)}
    var status by remember{mutableStateOf("")}
    var busy by remember{mutableStateOf(false)}
    var target by remember{mutableStateOf<JSONObject?>(null)}
    val path="/v1/rooms/"+roomId+"/community"
    suspend fun refresh(){try{roster=LiveTransport.request(path,token=token)}catch(e:CancellationException){throw e}catch(_:Exception){roster=null;status="Unable to load group members."}}
    LaunchedEffect(roomId,token){refresh()}
    val data=roster
    val own=data?.optString("ownId")?:""
    val rows=data?.optJSONArray("members")
    val members=if(rows==null)emptyList() else (0 until rows.length()).map{rows.getJSONObject(it)}
    val admin=members.any{it.optString("id")==own&&it.optString("role")=="administrator"}
    AlertDialog(onDismissRequest=onDismiss,title={Text("Members & admins")},text={
        Column{
            if(status.isNotEmpty())Text(status)
            LazyColumn(Modifier.heightIn(max=320.dp)){items(members,key={it.getString("id")}){m->
                Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                    Column(Modifier.weight(1f)){Text(m.getString("name"));Text((if(m.getString("role")=="administrator")"Admin" else "Member")+(if(m.getString("id")==own)" · You" else ""),style=MaterialTheme.typography.labelSmall)}
                    if(admin&&m.getString("role")=="administrator")TextButton(enabled=!busy,onClick={target=m}){Text(if(m.getString("id")==own)"Resign" else "Vote to remove")}
                }
            }}
        }
    },confirmButton={TextButton(onClick=onDismiss){Text("Done")}},dismissButton={TextButton(enabled=!busy,onClick={scope.launch{refresh()}}){Text("Refresh")}})
    target?.let{m->AlertDialog(onDismissRequest={target=null},title={Text("Confirm administrator action")},text={Text(if(m.getString("id")==own)"Resign as administrator?" else "Vote to remove this administrator?")},confirmButton={TextButton(enabled=!busy,onClick={target=null;busy=true;scope.launch{try{val v=LiveTransport.request(path,JSONObject().put("action",if(m.getString("id")==own)"resign" else "removeVote").put("targetId",m.getString("id")),token);status=if(v.optBoolean("removed"))"Administrator role updated." else "Removal votes: "+v.optInt("votes")+"/4";refresh()}catch(e:CancellationException){throw e}catch(_:Exception){status="Action unavailable. Refresh members and try again."}finally{busy=false}}}){Text("Confirm")}},dismissButton={TextButton(onClick={target=null}){Text("Cancel")}})}
}

@Composable private fun ChatToolGlyph(name:String,ink:Color){
    val data=when(name){
        "phone"->"M5 3H9L11 8L8 10Q10 14 14 16L16 13L21 15V19Q21 22 17 21Q6 18 3 7Q2 3 5 3Z"
        "video"->"M3 5H15Q17 5 17 7V17Q17 19 15 19H3Q1 19 1 17V7Q1 5 3 5ZM17 9L23 5V19L17 15"
        "plus"->"M12 4V20M4 12H20"
        "close"->"M6 6L18 18M18 6L6 18"
        "camera"->"M3 6H7L9 3H15L17 6H21V21H3ZM16 13A4 4 0 1 1 8 13A4 4 0 0 1 16 13"
        "sticker"->"M6 3H18Q21 3 21 6V14L14 21H6Q3 21 3 18V6Q3 3 6 3ZM14 21V16Q14 14 16 14H21"
        "mic"->"M9 5A3 3 0 0 1 15 5V12A3 3 0 0 1 9 12ZM5 11V12A7 7 0 0 0 19 12V11M12 19V22M8 22H16"
        "send"->"M3 3L22 12L3 21L6 12L3 3ZM6 12H22"
        else->"M12 4H12.01M12 12H12.01M12 20H12.01"
    }
    val path=remember(data){PathParser().parsePathString(data).toPath()}
    Canvas(Modifier.size(22.dp)){
        scale(size.width/24f,size.height/24f,pivot=Offset.Zero){
            drawPath(path,ink,style=Stroke(width=if(name=="more")3.5f else 1.8f,cap=StrokeCap.Round,join=StrokeJoin.Round))
        }
    }
}
@Composable private fun ChatTool(name:String,label:String,primary:Boolean=false,onClick:()->Unit){
    IconButton(onClick=onClick,modifier=Modifier.size(48.dp).semantics{contentDescription=label}){
        if(primary)Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.primary,CircleShape),contentAlignment=Alignment.Center){ChatToolGlyph(name,MaterialTheme.colorScheme.onPrimary)}
        else ChatToolGlyph(name,LocalContentColor.current)
    }
}

@Composable private fun ChatActivityCreatorDialog(kind:String,onClose:()->Unit,onDraft:(String)->Unit,onPoll:suspend (JSONObject)->Unit){
    val scope=rememberCoroutineScope();val pollId=remember{java.util.UUID.randomUUID().toString()};var sending by remember{mutableStateOf(false)};var sendError by remember{mutableStateOf("")}
    val context=LocalContext.current
    var title by remember{mutableStateOf("")}
    var options by remember{mutableStateOf(listOf("",""))}
    var multiple by remember{mutableStateOf(true)}
    var addOptions by remember{mutableStateOf(false)}
    var hideNames by remember{mutableStateOf(false)}
    var includeEnd by remember{mutableStateOf(false)}
    var start by remember{mutableStateOf(System.currentTimeMillis()+3600000)}
    var end by remember{mutableStateOf(System.currentTimeMillis()+7200000)}
    var description by remember{mutableStateOf("")}
    var location by remember{mutableStateOf("")}
    val reminders=listOf("None","At event time","15 minutes before","1 hour before","1 day before")
    var reminder by remember{mutableStateOf("1 day before")}
    var reminderOpen by remember{mutableStateOf(false)}
    val clean=options.map{it.trim()}.filter{it.isNotEmpty()}
    val valid=title.isNotBlank()&&(if(kind=="Poll")clean.size>=2&&clean.map{it.lowercase(java.util.Locale.ROOT)}.distinct().size==clean.size&&(!includeEnd||end>System.currentTimeMillis()) else start>System.currentTimeMillis()&&(!includeEnd||end>start))
    fun format(value:Long)=java.text.DateFormat.getDateTimeInstance().format(java.util.Date(value))+" ("+java.util.TimeZone.getDefault().id+")"
    fun pickDate(value:Long,apply:(Long)->Unit){
        val c=java.util.Calendar.getInstance().apply{timeInMillis=value}
        android.app.DatePickerDialog(context,{_,y,m,d->
            c.set(y,m,d)
            android.app.TimePickerDialog(context,{_,hour,minute->c.set(java.util.Calendar.HOUR_OF_DAY,hour);c.set(java.util.Calendar.MINUTE,minute);c.set(java.util.Calendar.SECOND,0);c.set(java.util.Calendar.MILLISECOND,0);apply(c.timeInMillis)},c.get(java.util.Calendar.HOUR_OF_DAY),c.get(java.util.Calendar.MINUTE),false).show()
        },c.get(java.util.Calendar.YEAR),c.get(java.util.Calendar.MONTH),c.get(java.util.Calendar.DAY_OF_MONTH)).show()
    }
    Dialog(onDismissRequest=onClose,properties=DialogProperties(usePlatformDefaultWidth=false)){
        Surface(Modifier.fillMaxWidth().fillMaxHeight(.90f).padding(horizontal=8.dp),shape=RoundedCornerShape(28.dp),color=MaterialTheme.colorScheme.surfaceContainer){
            Column(Modifier.padding(16.dp)){
                Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                    TextButton(onClick=onClose){Text("×",style=MaterialTheme.typography.titleLarge)}
                    Text("Create "+kind.lowercase(),modifier=Modifier.weight(1f),fontWeight=FontWeight.Bold)
                    TextButton(enabled=valid&&!sending,onClick={
                        if(kind=="Poll"){sending=true;sendError="";scope.launch{try{val payload=JSONObject().put("id",pollId).put("question",title.trim()).put("options",org.json.JSONArray(clean)).put("multiple",multiple).put("anonymous",hideNames);if(includeEnd)payload.put("ends",end);onPoll(payload)}catch(e:CancellationException){throw e}catch(_:Exception){sendError="Poll not confirmed. Retry."}finally{sending=false}};return@TextButton}
                        val value=if(kind=="Poll")buildList{add("Poll: "+title.trim());clean.forEachIndexed{n,v->add((n+1).toString()+". "+v)};add("Requested settings (not enforced in text mode): "+(if(multiple)"Multiple answers" else "Single answer")+"; "+(if(addOptions)"Others may add options" else "Fixed options")+"; "+(if(hideNames)"Hide voter names" else "Show voter names"));if(includeEnd)add("Ends: "+format(end))}.joinToString("\n") else listOf("Event: "+title.trim(),description.trim(),"Starts: "+format(start),if(includeEnd)"Ends: "+format(end) else "",if(location.isNotBlank())"Location: "+location.trim() else "","Requested reminder (not scheduled): "+reminder).filter{it.isNotEmpty()}.joinToString("\n")
                        if(value.toByteArray(Charsets.UTF_8).size<=4096)onDraft(value)
                    }){Text(if(kind=="Poll")"Publish poll" else "Add draft")}
                }
                Column(Modifier.weight(1f).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(14.dp)){
                    Text(if(kind=="Poll")"Free · Options are fixed after publishing." else "Event text draft only. RSVP and reminders are not active.",style=MaterialTheme.typography.bodySmall);if(sendError.isNotEmpty())Text(sendError,color=MaterialTheme.colorScheme.error)
                    if(kind=="Poll"){
                        Text("Question",fontWeight=FontWeight.Medium)
                        OutlinedTextField(title,{title=it.take(200)},placeholder={Text("Ask question")},modifier=Modifier.fillMaxWidth(),shape=RoundedCornerShape(22.dp))
                        Text("Options",fontWeight=FontWeight.Medium)
                        Card(shape=RoundedCornerShape(22.dp)){Column(Modifier.padding(12.dp)){
                            options.forEachIndexed{n,value->Row(verticalAlignment=Alignment.CenterVertically){OutlinedTextField(value,{v->options=options.mapIndexed{j,x->if(n==j)v.take(100) else x}},placeholder={Text("Add")},modifier=Modifier.weight(1f));if(options.size>2)TextButton(onClick={options=options.filterIndexed{j,_->j!=n}}){Text("×")}}}
                            TextButton(enabled=options.size<12,onClick={options=options+""}){Text("+ Add option")}
                        }}
                        Card(shape=RoundedCornerShape(22.dp)){Column(Modifier.padding(12.dp)){CreatorToggle("Allow multiple answers",multiple){multiple=it};CreatorToggle("Anonymous voting",hideNames){hideNames=it};Text(if(hideNames)"Voter names and avatars stay private." else "Voter names and avatars are visible to room members.")}}
                        Card(shape=RoundedCornerShape(22.dp)){Column(Modifier.padding(12.dp)){CreatorToggle("Set end time",includeEnd){includeEnd=it};if(includeEnd)TextButton(onClick={pickDate(end){end=it}}){Text(format(end))}}}
                    }else{
                        Surface(shape=RoundedCornerShape(22.dp),color=MaterialTheme.colorScheme.tertiaryContainer,modifier=Modifier.fillMaxWidth().height(110.dp)){Box(contentAlignment=Alignment.Center){Text("▦",style=MaterialTheme.typography.displayMedium,color=MaterialTheme.colorScheme.onTertiaryContainer)}}
                        Card(shape=RoundedCornerShape(22.dp)){Column(Modifier.padding(12.dp)){OutlinedTextField(title,{title=it.take(160)},placeholder={Text("Event name")},modifier=Modifier.fillMaxWidth());OutlinedTextField(description,{description=it.take(800)},placeholder={Text("Add description (optional)")},modifier=Modifier.fillMaxWidth())}}
                        Card(shape=RoundedCornerShape(22.dp)){Column(Modifier.padding(12.dp)){TextButton(onClick={pickDate(start){start=it}}){Text("Starts · "+format(start))};CreatorToggle("Include end time",includeEnd){includeEnd=it};if(includeEnd)TextButton(onClick={pickDate(end){end=it}}){Text("Ends · "+format(end))}}}
                        Card(shape=RoundedCornerShape(22.dp)){Column(Modifier.padding(12.dp)){OutlinedTextField(location,{location=it.take(200)},placeholder={Text("Add location (optional)")},modifier=Modifier.fillMaxWidth());Row(verticalAlignment=Alignment.CenterVertically){Text("Schoolday call link",Modifier.weight(1f));Switch(checked=false,onCheckedChange=null,enabled=false)};Text("Calls are not available yet.",style=MaterialTheme.typography.bodySmall)}}
                        Card(shape=RoundedCornerShape(22.dp)){Column(Modifier.padding(12.dp)){Box{TextButton(onClick={reminderOpen=true}){Text("Reminder · "+reminder)};DropdownMenu(expanded=reminderOpen,onDismissRequest={reminderOpen=false}){reminders.forEach{v->DropdownMenuItem(text={Text(v)},onClick={reminder=v;reminderOpen=false})}}};Text("Preference only; no reminder scheduled.",style=MaterialTheme.typography.bodySmall)}}
                        Text("Host · You")
                    }
                }
            }
        }
    }
}
@Composable private fun CreatorToggle(label:String,value:Boolean,onChange:(Boolean)->Unit){
    Row(Modifier.fillMaxWidth().padding(vertical=4.dp),verticalAlignment=Alignment.CenterVertically){Text(label,Modifier.weight(1f));Switch(checked=value,onCheckedChange=onChange)}
}

internal fun subgroupLifetime(remaining:Long,elapsed:Long):Long{
    require(elapsed>=0 && remaining>elapsed)
    return minOf(75000L,remaining-elapsed)
}

@Composable private fun InstitutionGroupsScreen(roomId:String,token:String,modifier:Modifier=Modifier,initialSearch:String="",onAccessLost:()->Unit={},onBack:()->Unit){
    val scope=rememberCoroutineScope();val path="/v1/rooms/"+roomId+"/subgroups"
    var search by remember{mutableStateOf(initialSearch)};var rows by remember{mutableStateOf(emptyList<JSONObject>())};var canCreate by remember{mutableStateOf(false)};var canCreatePrivate by remember{mutableStateOf(false)}
    var activities by remember{mutableStateOf(emptyList<JSONObject>())};var activityCategory by remember{mutableStateOf("Sports & games")};var activitySearch by remember{mutableStateOf("")};var activity by remember{mutableStateOf("")};var activityMenu by remember{mutableStateOf(false)}
    var name by remember{mutableStateOf("")};var kind by remember{mutableStateOf("class")};var session by remember{mutableStateOf("")};var privateGroup by remember{mutableStateOf(false)}
    var status by remember{mutableStateOf("")};var busy by remember{mutableStateOf(false)};var manage by remember{mutableStateOf<String?>(null)};var email by remember{mutableStateOf("")};var confirm by remember{mutableStateOf<JSONObject?>(null)}
    val catalogue=remember{linkedMapOf<String,JSONObject>()}
    val network=LocalContext.current.getSystemService(android.net.ConnectivityManager::class.java)
    val lifecycle=(androidx.activity.compose.LocalActivity.current as androidx.lifecycle.LifecycleOwner).lifecycle
    var resumed by remember{mutableStateOf(false)}
    var connected by remember{mutableStateOf(false)}
    var generation by remember{mutableIntStateOf(0)}
    var expiry by remember{mutableStateOf<kotlinx.coroutines.Job?>(null)}
    fun clearGroups(){
        generation++;expiry?.cancel();expiry=null
        catalogue.clear();rows=emptyList();activities=emptyList();manage=null;confirm=null
        canCreate=false;canCreatePrivate=false;privateGroup=false
    }
    suspend fun load(background:Boolean=false){
        if(!resumed || !connected){clearGroups();return}
        val current=++generation
        val start=android.os.SystemClock.elapsedRealtime()
        try{
        if(!background){manage=null;confirm=null;rows=emptyList()}
        val payload=JSONObject().put("action","sync").put("known",org.json.JSONArray(catalogue.keys.toList()))
        val result=LiveTransport.request(path,payload,token)
        if(current!=generation)return
        val ttl=subgroupLifetime(result.getLong("sessionRemainingMs"),android.os.SystemClock.elapsedRealtime()-start)
        val order=result.getJSONArray("order")
        require(result.getInt("schema")==1 && order.length()<=200)
        val removed=result.getJSONArray("tombstones")
        val changes=result.getJSONArray("upserts")
        val next=reconcileSubgroups(catalogue,List(order.length()){order.getString(it)},
            List(removed.length()){removed.getString(it)},List(changes.length()){
                val item=changes.getJSONObject(it)
                item.getString("revision") to item.getJSONObject("group")
            })
        catalogue.clear()
        expiry?.cancel()
        expiry=scope.launch{delay(ttl);clearGroups();status="Groups unavailable."}
        if(next.values.none{it.optString("id")==manage && it.optBoolean("manage") && !it.optBoolean("closed")})manage=null
        confirm=null
        if(status=="Groups unavailable.")status=""
        catalogue.putAll(next)
        rows=catalogue.values.toList()
        val list=result.optJSONArray("availableActivities");activities=(0 until (list?.length()?:0)).mapNotNull{list?.optJSONObject(it)};canCreate=result.getBoolean("canCreate");canCreatePrivate=result.optBoolean("canCreatePrivate");if(!canCreatePrivate)privateGroup=false}catch(e:CancellationException){throw e}catch(e:Exception){if(current==generation){clearGroups();status="Groups unavailable.";if(e is LiveHttpError&&e.status in setOf(401,403,404))onAccessLost()}}}
    fun act(payload:JSONObject){if(busy)return;busy=true;scope.launch{try{LiveTransport.request(path,payload,token);name="";activity="";email="";status="Request saved. Refresh Connect to see joined groups.";load()}catch(e:CancellationException){throw e}catch(e:Exception){clearGroups();status=e.message?:"Action unavailable."}finally{busy=false}}}
    DisposableEffect(lifecycle,network){
        val observer=androidx.lifecycle.LifecycleEventObserver{_,_->
            resumed=lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED)
            if(!resumed)clearGroups()
        }
        lifecycle.addObserver(observer)
        val callback=object:android.net.ConnectivityManager.NetworkCallback(){
            override fun onCapabilitiesChanged(n:android.net.Network,c:android.net.NetworkCapabilities){
                scope.launch{
                    connected=c.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_VALIDATED)
                    if(!connected)clearGroups()
                }
            }
            override fun onLost(n:android.net.Network){scope.launch{connected=false;clearGroups()}}
        }
        val registered=runCatching{network?.registerDefaultNetworkCallback(callback)}.isSuccess
        onDispose{
            lifecycle.removeObserver(observer)
            if(registered)runCatching{network?.unregisterNetworkCallback(callback)}
        }
    }
    LaunchedEffect(roomId,token,resumed,connected){
        if(resumed && connected){
            load()
            while(true){delay(60000);if(!busy)load(true)}
        }
    }
    val ranked=rows.sortedWith(compareByDescending<JSONObject>{it.optInt("memberCount")}.thenBy{it.optString("name").lowercase()}.thenBy{it.optString("id")})
    val top=ranked.filter{it.optBoolean("joined")}.take(5)
    val matches=if(search.isBlank()) ranked.filter{canDiscoverGroup(it.getBoolean("joined"),it.optBoolean("closed"),it.optBoolean("private"),it.optBoolean("invited"))} else ranked.filter{subgroupMatch(it.optString("name"),it.optString("kind"),it.optString("session"),search)}
    Column(modifier.fillMaxSize().background(MaterialTheme.colorScheme.surfaceContainer)){
      Row(Modifier.fillMaxWidth().padding(8.dp),verticalAlignment=Alignment.CenterVertically){TextButton(onClick=onBack){Text("‹ Back")};Text("Groups",style=MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.Bold)}
      Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
        Text("Open and invitation-only groups. Membership does not verify enrollment.")
        OutlinedTextField(search,{search=it},label={Text("Search groups")},modifier=Modifier.fillMaxWidth(),singleLine=true)
        Text("Top groups",style=MaterialTheme.typography.titleMedium)
        Text("Your top 5 groups by members.",style=MaterialTheme.typography.bodySmall)
        if(top.isEmpty())Text("No joined groups yet.")
        (top.mapIndexed{index,g->Pair(index+1,g)}+matches.map{Pair(0,it)}).forEachIndexed{index,pair->val (rank,g)=pair;val id=g.getString("id");if(index==top.size)Text(if(search.isBlank())"Groups to join" else "Search results",style=MaterialTheme.typography.titleMedium);Card(Modifier.fillMaxWidth(),shape=RoundedCornerShape(16.dp)){Column(Modifier.padding(12.dp)){
            Row(verticalAlignment=Alignment.CenterVertically){Text((if(rank>0)"$rank. " else "")+g.getString("name")+" · "+(if(g.optBoolean("joined")&&!g.isNull("memberCount"))g.optInt("memberCount").toString()+" members · " else "")+g.getString("kind")+(if(g.optString("session").isNotEmpty())" · "+g.optString("session") else "")+(if(g.optBoolean("private"))" · Private" else ""),modifier=Modifier.weight(1f));if(g.optBoolean("closed"))Text("Closed")else if(g.optBoolean("joined"))Text("Joined")else TextButton(enabled=!busy,onClick={act(JSONObject(subgroupJoin(id)))}){Text(if(g.optBoolean("invited"))"Accept invitation" else "Join")}}
            if(g.optBoolean("manage")&&!g.optBoolean("closed")){
                TextButton(onClick={manage=if(manage==id)null else id;email=""}){Text("Manage session")}
                if(manage==id){
                    if(g.optBoolean("private")){
                        OutlinedTextField(email,{email=it.take(254)},label={Text("Institution member email")},singleLine=true)
                        TextButton(enabled=!busy&&email.contains("@"),onClick={act(JSONObject().put("action","invite").put("id",id).put("email",email))}){Text("Invite")}
                        TextButton(enabled=!busy&&email.contains("@"),onClick={confirm=JSONObject().put("action","remove").put("id",id).put("email",email)}){Text("Remove access")}
                    }
                    TextButton(enabled=!busy,onClick={confirm=JSONObject().put("action","close").put("id",id)}){Text("Close academic session")}
                    Text("New sessions do not inherit previous messages or members.",style=MaterialTheme.typography.bodySmall)
                }
            }
        }}}
        if(search.isNotBlank()&&matches.isEmpty())Text("No matching groups.")
        if(canCreate){
            Text("Add school activity",style=MaterialTheme.typography.titleMedium)
            listOf("Sports & games","Uniformed units","Clubs & societies").forEach{k->Row(verticalAlignment=Alignment.CenterVertically){RadioButton(selected=activityCategory==k,onClick={activityCategory=k;activity=""});Text(k)}}
            OutlinedTextField(activitySearch,{activitySearch=it;activity=""},label={Text("Search activities")},modifier=Modifier.fillMaxWidth())
            val available=activities.filter{it.optString("category")==activityCategory&&it.optString("name").contains(activitySearch,ignoreCase=true)}
            Box{OutlinedButton(onClick={activityMenu=true}){Text(activity.ifEmpty{"Select activity"})};DropdownMenu(expanded=activityMenu,onDismissRequest={activityMenu=false}){available.forEach{item->val label=item.getString("name");DropdownMenuItem(text={Text(label)},onClick={activity=label;activityMenu=false})}}}
            Button(enabled=!busy&&available.any{it.optString("name")==activity},onClick={act(JSONObject().put("action","create").put("activity",activity))}){Text("Add activity")}
            Text("Create group",style=MaterialTheme.typography.titleMedium)
            OutlinedTextField(name,{name=it.take(100)},label={Text("Group name")});listOf("class","course","club","research","support","standard","form","subject","faculty","department","programme","teacher","parent","alumni").forEach{k->Row(verticalAlignment=Alignment.CenterVertically){RadioButton(selected=kind==k,onClick={kind=k});Text(k)}}
            OutlinedTextField(session,{session=it.take(40)},label={Text("Academic session")},placeholder={Text("2027 / Semester 1")})
            if(canCreatePrivate)Row(verticalAlignment=Alignment.CenterVertically){Switch(privateGroup,{privateGroup=it});Text("Private · invite only")}
            Button(enabled=!busy&&name.trim().length>=2,onClick={act(JSONObject().put("action","create").put("name",name).put("kind",kind).put("session",session).put("private",privateGroup))}){Text("Create group")}
        }
        if(status.isNotEmpty())Text(status)
      }
    }
    confirm?.let{payload->AlertDialog(onDismissRequest={confirm=null},title={Text("Confirm action")},text={Text(if(payload.optString("action")=="close")"Close the session permanently and make its chat read-only?" else "Remove this member’s access?")},confirmButton={TextButton(onClick={confirm=null;act(payload)}){Text("Confirm")}},dismissButton={TextButton(onClick={confirm=null}){Text("Cancel")}})}
}

@Composable private fun RoomVoterAvatar(token:String,path:String,name:String,size:Int=24){
    var bitmap by remember(token,path){mutableStateOf<Bitmap?>(null)}
    LaunchedEffect(token,path){try{val r=LiveTransport.request(path,token=token);val encoded=if(r.isNull("image"))"" else r.optString("image");if(encoded.length in 1..350000){bitmap=withContext(Dispatchers.Default){val bytes=android.util.Base64.decode(encoded,android.util.Base64.DEFAULT);BitmapFactory.decodeByteArray(bytes,0,bytes.size)}}}catch(e:CancellationException){throw e}catch(_:Exception){}}
    Surface(shape=CircleShape,color=MaterialTheme.colorScheme.secondaryContainer,modifier=Modifier.size(size.dp).semantics{contentDescription=name}){
        Box(contentAlignment=Alignment.Center){val photo=bitmap;if(photo!=null)Image(photo.asImageBitmap(),contentDescription=name,modifier=Modifier.fillMaxSize(),contentScale=androidx.compose.ui.layout.ContentScale.Crop)else Text(name.trim().split(Regex("\\s+")).take(2).mapNotNull{it.firstOrNull()}.joinToString("").uppercase(),style=MaterialTheme.typography.labelSmall,color=MaterialTheme.colorScheme.onSecondaryContainer)}
    }
}
@Composable private fun RoomQuizCreatorDialog(token:String,path:String,onClose:()->Unit,onPublish:suspend(JSONObject)->Unit){
    val scope=rememberCoroutineScope();val id=remember{UUID.randomUUID().toString()}
    var custom by remember{mutableStateOf(false)};var bank by remember{mutableStateOf(emptyList<JSONObject>())};var search by remember{mutableStateOf("")};var picked by remember{mutableStateOf("")}
    var question by remember{mutableStateOf("")};var options by remember{mutableStateOf(listOf("","","",""))};var correct by remember{mutableStateOf(-1)};var explanation by remember{mutableStateOf("")};var loading by remember{mutableStateOf(true)};var busy by remember{mutableStateOf(false)};var error by remember{mutableStateOf("")}
    LaunchedEffect(token,path){try{val a=LiveTransport.request(path+"/bank",token=token).getJSONArray("questions");bank=(0 until a.length()).map{a.getJSONObject(it)}}catch(e:CancellationException){throw e}catch(_:Exception){error="Quiz library unavailable. You can create a new quiz."}finally{loading=false}}
    val clean=options.map{it.trim()};val valid=if(custom)question.isNotBlank()&&clean.all{it.isNotEmpty()}&&clean.map{it.lowercase(java.util.Locale.ROOT)}.distinct().size==4&&correct>=0 else bank.any{it.optString("id")==picked}
    Dialog(onDismissRequest=onClose,properties=DialogProperties(usePlatformDefaultWidth=false)){
        Surface(Modifier.fillMaxWidth().fillMaxHeight(.90f).padding(8.dp),shape=RoundedCornerShape(28.dp)){
            Column(Modifier.padding(16.dp)){
                Row(verticalAlignment=Alignment.CenterVertically){TextButton(onClick=onClose){Text("×")};Text("Create quiz",Modifier.weight(1f),fontWeight=FontWeight.Bold);TextButton(enabled=valid&&!busy,onClick={busy=true;error="";scope.launch{try{val b=JSONObject().put("id",id).put("kind","quiz");if(custom)b.put("question",question.trim()).put("options",org.json.JSONArray(clean)).put("correctChoice",correct).put("explanation",explanation.trim())else b.put("bankId",picked);onPublish(b)}catch(e:CancellationException){throw e}catch(_:Exception){error="Quiz not confirmed. Retry."}finally{busy=false}}}){Text("Publish")}}
                Text("One answer per member. Results are private. No wallet points.",style=MaterialTheme.typography.bodySmall)
                Row{FilterChip(selected=!custom,onClick={custom=false},label={Text("Existing quiz")});Spacer(Modifier.width(8.dp));FilterChip(selected=custom,onClick={custom=true},label={Text("Create new")})}
                if(error.isNotEmpty())Text(error,color=MaterialTheme.colorScheme.error)
                if(custom)Column(Modifier.weight(1f).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
                    OutlinedTextField(question,{question=it.take(200)},label={Text("Question")},modifier=Modifier.fillMaxWidth())
                    Text("Select the correct answer")
                    options.forEachIndexed{n,v->Row(verticalAlignment=Alignment.CenterVertically){RadioButton(selected=correct==n,onClick={correct=n});OutlinedTextField(v,{x->options=options.mapIndexed{j,a->if(n==j)x.take(100)else a}},label={Text("Answer "+('A'+n))},modifier=Modifier.weight(1f))}}
                    OutlinedTextField(explanation,{explanation=it.take(1000)},label={Text("Explanation (optional)")},modifier=Modifier.fillMaxWidth())
                }else{
                    OutlinedTextField(search,{search=it},label={Text("Search quizzes or subjects")},modifier=Modifier.fillMaxWidth())
                    if(loading)Text("Loading quiz library…")
                    LazyColumn(Modifier.weight(1f)){items(bank.filter{(it.optString("subject")+" "+it.optString("question")).contains(search.trim(),ignoreCase=true)},key={it.optString("id")}){q->Row(Modifier.fillMaxWidth().clickable{picked=q.optString("id")}.padding(vertical=6.dp),verticalAlignment=Alignment.CenterVertically){RadioButton(selected=picked==q.optString("id"),onClick={picked=q.optString("id")});Column{Text(q.optString("question"));Text(q.optString("subject"),style=MaterialTheme.typography.bodySmall)}}}}
                }
            }
        }
    }
}

@Composable internal fun SchooldayPublicProfileContent(name:String,rank:Int?,points:Long?,visible:Boolean,friendActions:@Composable ()->Unit={}){
    val initials=name.trim().split(Regex("\\s+")).take(2).mapNotNull{it.firstOrNull()}.joinToString("").uppercase()
    Column(Modifier.fillMaxWidth().padding(bottom=24.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
        Box(Modifier.fillMaxWidth().height(216.dp)){
            Surface(Modifier.fillMaxWidth().height(164.dp),shape=RoundedCornerShape(12.dp),color=MaterialTheme.colorScheme.surfaceVariant){}
            Surface(Modifier.align(Alignment.BottomStart).padding(start=16.dp).size(112.dp),shape=CircleShape,color=MaterialTheme.colorScheme.surface){
                Box(Modifier.padding(5.dp).fillMaxSize().background(MaterialTheme.colorScheme.surfaceVariant,CircleShape),contentAlignment=Alignment.Center){Text(initials,style=MaterialTheme.typography.headlineLarge,fontWeight=FontWeight.Bold)}
            }
        }
        Column(Modifier.padding(horizontal=16.dp)){Text(name,style=MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.Bold);Text("Schoolday member",style=MaterialTheme.typography.bodyMedium)}
        friendActions()
        HorizontalDivider()
        Column(Modifier.padding(horizontal=16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
            Text("Details",style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
            if(visible&&rank!=null&&points!=null){Text("Rank "+rank);Text(points.toString()+" activity points")}else Text("Other profile details are private.")
        }
        HorizontalDivider()
    }
}
@Composable private fun RoomPublicProfileScreen(path:String,token:String,modifier:Modifier=Modifier,onBack:()->Unit,onChat:(String)->Unit){
    val scope=rememberCoroutineScope();val friendPath=path.removeSuffix("/profile")+"/friend"
    var friend by remember(path,token){mutableStateOf<JSONObject?>(null)};var friendBusy by remember(path,token){mutableStateOf(false)};var friendError by remember(path,token){mutableStateOf("")}
    fun action(op:String?=null){if(friendBusy)return;friendBusy=true;scope.launch{try{val r=LiveTransport.request(friendPath,op?.let{JSONObject().put("action",it)},token);friend=r;friendError=if(r.optBoolean("reported"))"Safety report submitted." else "";if(r.has("conversationId"))onChat(r.getString("conversationId"))}catch(e:CancellationException){throw e}catch(e:Exception){friendError=e.message?:"Friend action unavailable."}finally{friendBusy=false}}}
    LaunchedEffect(path,token){action()}
    var profile by remember(path,token){mutableStateOf<JSONObject?>(null)}
    var status by remember(path,token){mutableStateOf("Loading profile…")}
    LaunchedEffect(path,token){try{profile=LiveTransport.request(path,token=token).getJSONObject("profile");status=""}catch(e:CancellationException){throw e}catch(_:Exception){status="Public profile unavailable."}}
    Column(modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface)){
        Row(Modifier.fillMaxWidth().padding(8.dp),verticalAlignment=Alignment.CenterVertically){TextButton(onClick=onBack,colors=ButtonDefaults.textButtonColors(contentColor=MaterialTheme.colorScheme.onSurface)){Text("‹ Back")};Text("Public profile",style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)}
        HorizontalDivider()
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState())){
            profile?.let{p->SchooldayPublicProfileContent(p.getString("fullName"),if(p.has("rank"))p.optInt("rank")else null,if(p.has("points"))p.optLong("points")else null,p.optBoolean("publicProfile"),friendActions={Column(Modifier.padding(horizontal=16.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
                when(friend?.optString("state")){
                    "none"->Button(onClick={action("add")},enabled=!friendBusy){Text("Add friend")}
                    "incoming"->Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){Button(onClick={action("accept")},enabled=!friendBusy){Text("Accept friend")};TextButton(onClick={action("decline")},enabled=!friendBusy){Text("Decline")}}
                    "outgoing"->Row{Text("Friend request sent");TextButton(onClick={action("remove")},enabled=!friendBusy){Text("Cancel")}}
                    "accepted"->Column{Text("Friends");Button(onClick={action("chat")},enabled=!friendBusy&&friend?.optBoolean("chatEnabled")==true){Text("Message")};Row{TextButton(onClick={action("remove")},enabled=!friendBusy){Text("Remove friend")};TextButton(onClick={action("block")},enabled=!friendBusy){Text("Block")}}}
                    "unavailable"->Text("Friend requests unavailable for this account.")
                };if(friend!=null)Row{TextButton(onClick={action("report")},enabled=!friendBusy){Text("Report")};if(friend?.optString("state")!="accepted")TextButton(onClick={action("block")},enabled=!friendBusy){Text("Block")}};if(friendError.isNotEmpty())Text(friendError);TextButton(onClick={action()},enabled=!friendBusy){Text("Refresh friend status")}
            }})}
            if(status.isNotEmpty())Text(status,Modifier.padding(16.dp))
        }
    }
}

@Composable private fun RoomSharedMedia(token:String,path:String,type:String){
 val context=LocalContext.current;val scope=rememberCoroutineScope();var bitmap by remember(path,token){mutableStateOf<Bitmap?>(null)};var busy by remember(path,token){mutableStateOf(false)};var notice by remember(path,token){mutableStateOf("")}
 suspend fun load(){busy=true;notice="";try{val raw=LiveTransport.request(path,token=token).getString("url");val url=java.net.URI(raw);require(url.scheme=="https"&&url.host?.endsWith(".digitaloceanspaces.com")==true&&url.userInfo==null)
  if(type.startsWith("image/")){bitmap=withContext(Dispatchers.IO){val con=url.toURL().openConnection() as javax.net.ssl.HttpsURLConnection;try{con.instanceFollowRedirects=false;con.connectTimeout=15000;con.readTimeout=30000;require(con.responseCode==200);val bytes=con.inputStream.use{input->val out=java.io.ByteArrayOutputStream();val buffer=ByteArray(16384);while(true){val n=input.read(buffer);if(n<0)break;require(out.size()+n<=10*1024*1024);out.write(buffer,0,n)};out.toByteArray()};val bounds=BitmapFactory.Options().apply{inJustDecodeBounds=true};BitmapFactory.decodeByteArray(bytes,0,bytes.size,bounds);require(bounds.outWidth>0&&bounds.outHeight>0);var sample=1;while(maxOf(bounds.outWidth,bounds.outHeight)/sample>1024)sample*=2;BitmapFactory.decodeByteArray(bytes,0,bytes.size,BitmapFactory.Options().apply{inSampleSize=sample})?:throw IllegalArgumentException()}finally{con.disconnect()}}}else{context.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW,Uri.parse(raw)))}
 }catch(e:CancellationException){throw e}catch(_:Exception){notice="Attachment unavailable. Retry."}finally{busy=false}}
 LaunchedEffect(path,token,type){if(type.startsWith("image/"))load()}
 val photo=bitmap;if(photo!=null){Image(bitmap=photo.asImageBitmap(),contentDescription="Shared photo",modifier=Modifier.widthIn(max=300.dp).heightIn(max=300.dp).aspectRatio(photo.width.toFloat()/photo.height.coerceAtLeast(1),matchHeightConstraintsFirst=true).clip(RoundedCornerShape(10.dp)),contentScale=androidx.compose.ui.layout.ContentScale.Fit)}else{TextButton(enabled=!busy,onClick={scope.launch{load()}}){Text(if(busy)"Loading…" else if(type=="application/pdf")"Open document" else if(type=="video/mp4")"Play video" else "Load photo")}}
 if(notice.isNotEmpty())Text(notice,style=MaterialTheme.typography.labelSmall)
}

private data class SafetyAction(val path:String,val body:JSONObject,val ack:String,val title:String)

@Composable private fun RoomSafety(room:InstitutionRoom,token:String,messages:List<RoomLine>,close:()->Unit){
    val scope=rememberCoroutineScope()
    val root="/v1/rooms/"+room.id
    var queue by remember{mutableStateOf("")}
    var rows by remember{mutableStateOf(emptyList<JSONObject>())}
    var busy by remember{mutableStateOf(false)}
    var notice by remember{mutableStateOf("")}
    var reason by remember{mutableStateOf("safety")}
    var appeal by remember{mutableStateOf("incorrect_disposition")}
    var pending by remember{mutableStateOf<SafetyAction?>(null)}
    fun load(name:String){
        if(busy)return
        queue=name;rows=emptyList();notice=""
        if(name.isEmpty())return
        busy=true
        scope.launch{
            try{
                val result=LiveTransport.request("$root/moderation/$name",token=token)
                val items=result.getJSONArray(if(name=="appeals")"appeals" else "reports")
                rows=(0 until items.length()).map{items.getJSONObject(it)}
                if(rows.isEmpty())notice="No records."
            }catch(e:CancellationException){throw e}
            catch(_:Exception){notice="Queue unavailable. Check access and retry."}
            finally{busy=false}
        }
    }
    fun submit(action:SafetyAction){
        if(busy)return
        busy=true;pending=null;rows=emptyList()
        scope.launch{
            try{
                check(LiveTransport.request(root+action.path,action.body,token).optBoolean(action.ack))
                notice="Recorded. Open the queue to refresh."
            }catch(e:CancellationException){throw e}
            catch(_:Exception){notice="Could not confirm. Refresh before retrying."}
            finally{busy=false}
        }
    }
    AlertDialog(onDismissRequest=close,title={Text("Room safety")},confirmButton={TextButton(onClick=close){Text("Close")}},text={
        Column(Modifier.verticalScroll(rememberScrollState())){
            Text("Reports are private. Decisions do not remove messages. To block a contact, open their profile.")
            TextButton(enabled=!busy,onClick={load("")}){Text("Report a message")}
            TextButton(enabled=!busy,onClick={load("my-reports")}){Text("My reports")}
            if(room.role=="administrator"){
                TextButton(enabled=!busy,onClick={load("reports")}){Text("Review reports")}
                TextButton(enabled=!busy,onClick={load("appeals")}){Text("Review appeals")}
            }
            Text(if(busy)"Working…" else notice)
            if(queue.isEmpty()||queue=="my-reports"){
                val reporting=queue.isEmpty()
                Text(if(reporting)"Report reason" else "Appeal reason")
                val choices=if(reporting)listOf("safety","harassment","spam","other") else listOf("incorrect_disposition","safety_context","other")
                choices.forEach{choice->
                    FilterChip(selected=(if(reporting)reason else appeal)==choice,
                        onClick={if(reporting)reason=choice else appeal=choice},label={Text(choice.replace('_',' '))})
                }
            }
            if(queue.isEmpty()){
                Text("Other members’ messages in the current view")
                messages.filterNot{it.own}.forEach{m->
                    Text(m.sender+" · "+m.text)
                    TextButton(enabled=!busy,onClick={pending=SafetyAction("/messages/"+m.id+"/report",JSONObject().put("reason",reason),"reported","Report this message for "+reason+"?")}){Text("Report message")}
                }
            }
            rows.forEach{row->
                val id=row.getString(if(queue=="appeals")"reportId" else "id")
                val path="/moderation/$queue/$id"
                val outcome=if(row.isNull("outcome"))"pending" else row.getString("outcome")
                Text(java.util.Date(row.getLong("created")).toString()+" · "+row.optString("reportReason")+" "+row.getString("reason").replace('_',' ')+" · "+outcome)
                if(!row.isNull("text"))Text(row.getString("text"))
                if(queue=="my-reports"){
                    if(row.optBoolean("appealed"))Text("Appeal: "+if(row.isNull("appealOutcome"))"pending" else row.getString("appealOutcome"))
                    else if(outcome=="dismissed")TextButton(enabled=!busy,onClick={pending=SafetyAction(path+"/appeal",JSONObject().put("reason",appeal),"appealed","Appeal this decision?")}){Text("Appeal decision")}
                }else if(outcome=="pending"){
                    listOf("upheld","dismissed").forEach{decision->
                        TextButton(enabled=!busy,onClick={pending=SafetyAction(path+"/decision",JSONObject().put("outcome",decision),"recorded","Record "+decision+"?")}){Text(if(decision=="upheld")"Uphold" else "Dismiss")}
                    }
                }
            }
        }
    })
    pending?.let{action->
        AlertDialog(onDismissRequest={pending=null},title={Text(action.title)},text={Text("This action will be recorded.")},
            confirmButton={TextButton(onClick={submit(action)}){Text("Confirm")}},
            dismissButton={TextButton(onClick={pending=null}){Text("Cancel")}})
    }
}
