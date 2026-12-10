package com.schoolday.app

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.util.UUID

private data class InstitutionRoom(val id:String,val name:String,val institutionId:String,val institutionName:String,val role:String,val canPost:Boolean,val logoKey:String,val lastMessage:RoomLine?=null){
    val logoChannel:String get()=when(logoKey){"sk"->"school";"smk"->"secondary";"um"->"university";else->liveInstitutionLogoChannel(institutionId)}
}
private data class RoomLine(val id:String,val own:Boolean,val sender:String,val text:String,val created:Long)
@Composable internal fun InstitutionRooms(token:String,enabled:Boolean,modifier:Modifier=Modifier,initialRoomId:String="",onMore:()->Unit={}){
    var rooms by remember(token){mutableStateOf(emptyList<InstitutionRoom>())}
    var selected by remember(token,initialRoomId){mutableStateOf(initialRoomId)}
    var filter by remember(token){mutableStateOf("")}
    var search by remember(token){mutableStateOf("")}
    var error by remember(token){mutableStateOf("")}
    var loading by remember(token){mutableStateOf(true)}
    var menu by remember{mutableStateOf(false)}
    val scope=rememberCoroutineScope()
    val focus=remember{FocusRequester()}
    var directory by remember{mutableStateOf<JSONObject?>(null)}
    var directoryError by remember{mutableStateOf("")}
    var joining by remember{mutableStateOf("")}
    var joinError by remember{mutableStateOf("")}
    var retry by remember{mutableStateOf(0)}
    var refresh by remember{mutableStateOf(0)}
    LaunchedEffect(retry){directoryError="";try{directory=LiveTransport.request("/v1/institutions/MY")}catch(e:CancellationException){throw e}catch(_:Exception){directoryError="Directory unavailable. Try again."}}
    val matches=remember(directory,search,rooms){
        val rows=directory?.optJSONArray("institutions")
        val joined=rooms.filter{it.id.startsWith("community-")}.map{it.institutionId}.toSet()
        if(rows==null||search.trim().length<2)emptyList() else (0 until rows.length()).asSequence().map{rows.getJSONObject(it)}.filter{
            val name=it.optString("name")
            val alias=name.lowercase().replace("sekolah menengah kebangsaan ","smk ").replace("sekolah kebangsaan ","sk ").replace("sekolah jenis kebangsaan (c) ","sjkc ").replace("sekolah jenis kebangsaan (t) ","sjkt ")
            it.optString("id") !in joined && (name+" "+alias+" "+it.optString("state")+" "+it.optString("code")).contains(search.trim(),ignoreCase=true)
        }.take(250).toList()
    }
    LaunchedEffect(token,enabled,refresh){
        if(!enabled){rooms=emptyList();selected="";loading=false;return@LaunchedEffect}
        while(true){
            try{
                val a=LiveTransport.request("/v1/rooms/list",token=token).getJSONArray("rooms")
                rooms=(0 until a.length()).map{n->val r=a.getJSONObject(n);InstitutionRoom(r.getString("id"),r.getString("name"),r.getString("institutionId"),r.getString("institutionName"),r.getString("role"),r.getBoolean("canPost"),r.optString("logoKey",""),r.optJSONObject("lastMessage")?.let{m->RoomLine(m.getString("id"),m.getBoolean("own"),m.getString("senderName"),m.getString("text"),m.getLong("created"))})}
                if(rooms.none{it.id==selected})selected=""
                if(rooms.none{it.institutionId==filter})filter=""
                error=""
            }catch(e:CancellationException){throw e}catch(_:Exception){rooms=emptyList();selected="";error="Unable to load institution rooms."}
            loading=false;delay(20000)
        }
    }
    val current=rooms.firstOrNull{it.id==selected}
    val visible=rooms.filter{(filter.isEmpty()||it.institutionId==filter)&&(it.name+" "+it.institutionName+" "+it.role).contains(search.trim(),ignoreCase=true)}
    BoxWithConstraints(modifier.fillMaxWidth()){
        val wide=maxWidth>=768.dp
        val sidebarWidth=(maxWidth*0.32f).coerceIn(250.dp,390.dp)
        androidx.activity.compose.BackHandler(enabled=!wide&&current!=null){selected=""}
        Row(Modifier.fillMaxSize()){
            if(wide||current==null){
                Column(if(wide)Modifier.width(sidebarWidth).fillMaxHeight() else Modifier.fillMaxSize()){
                    Row(Modifier.fillMaxWidth().padding(14.dp),verticalAlignment=Alignment.CenterVertically){TextButton(onClick=onMore){Text("More")};Spacer(Modifier.weight(1f));TextButton(onClick={filter="";focus.requestFocus()}){Text("+ Join group",color=Color(0xFF087A54))}}
                    if(rooms.isNotEmpty()){
                        Box(Modifier.fillMaxWidth().padding(horizontal=12.dp)){
                            OutlinedButton(onClick={menu=true},modifier=Modifier.fillMaxWidth()){Text((rooms.firstOrNull{it.institutionId==filter}?.institutionName?.uppercase()?:"All my institutions")+" ▾")}
                            DropdownMenu(expanded=menu,onDismissRequest={menu=false}){
                                DropdownMenuItem(text={Text("All my institutions")},onClick={filter="";selected="";menu=false})
                                rooms.distinctBy{it.institutionId}.forEach{r->DropdownMenuItem(text={Text(r.institutionName.uppercase())},onClick={filter=r.institutionId;selected="";menu=false})}
                            }
                        }
                    }
                    OutlinedTextField(search,{search=it},placeholder={Text("Search groups or institutions")},singleLine=true,modifier=Modifier.fillMaxWidth().padding(12.dp).focusRequester(focus),shape=RoundedCornerShape(12.dp))
                    if(!enabled)Text("Institution rooms are not currently enabled.",modifier=Modifier.padding(16.dp))
                    else if(loading)Text("Loading rooms…",modifier=Modifier.padding(16.dp))
                    else if(error.isNotEmpty())Text(error,modifier=Modifier.padding(16.dp))
                    else if(rooms.isEmpty())Text("No joined groups yet. Search for a school or university to join.",modifier=Modifier.padding(16.dp))
                    LazyColumn(Modifier.weight(1f)){
                        visible.groupBy{it.institutionId}.forEach{(_,list)->
                            val name=list.first().institutionName.uppercase()
                            item{Text(name,modifier=Modifier.fillMaxWidth().background(Color(0xFFF5F5F5)).padding(12.dp),style=MaterialTheme.typography.labelLarge)}
                            items(list,key={it.id}){r->
                                Surface(color=if(r.id==selected)Color(0xFFEAEAEA) else Color.White,modifier=Modifier.fillMaxWidth().padding(horizontal=8.dp,vertical=2.dp),shape=RoundedCornerShape(12.dp)){
                                    TextButton(onClick={selected=r.id},modifier=Modifier.fillMaxWidth().heightIn(min=68.dp)){
                                        GroupAvatar(r.logoChannel,r.institutionName,48.dp)
                                        Column(Modifier.weight(1f).padding(horizontal=10.dp)){Text(if(r.id.startsWith("community-"))r.name.uppercase() else r.name,fontWeight=FontWeight.Bold,maxLines=1,overflow=androidx.compose.ui.text.style.TextOverflow.Ellipsis);Text(r.lastMessage?.let{(if(it.own)"You" else it.sender)+": "+it.text} ?: (r.role+" · "+if(r.canPost)"Group room" else "Read only"),style=MaterialTheme.typography.labelSmall,maxLines=1,overflow=androidx.compose.ui.text.style.TextOverflow.Ellipsis)}
                                        r.lastMessage?.let{Text(java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.SHORT,java.text.DateFormat.SHORT).format(java.util.Date(it.created)),style=MaterialTheme.typography.labelSmall,maxLines=2)}
                                    }
                                }
                            }
                        }
                        if(search.trim().length>=2){
                            item{
                                Text("Find a group",modifier=Modifier.padding(12.dp),style=MaterialTheme.typography.titleSmall)
                                if(joinError.isNotEmpty())Text(joinError,modifier=Modifier.padding(12.dp))
                                if(directoryError.isNotEmpty()){Text(directoryError);TextButton(onClick={retry++}){Text("Retry")}}
                                else if(directory==null)CircularProgressIndicator()
                                else if(matches.isEmpty())Text("No new matching institutions.",modifier=Modifier.padding(12.dp))
                            }
                            items(matches,key={"directory-"+it.getString("id")}){item->
                                val id=item.getString("id")
                                TextButton(enabled=enabled&&joining.isEmpty(),onClick={
                                    joining=id;joinError=""
                                    scope.launch{try{
                                        val result=LiveTransport.request("/v1/rooms/community/join",JSONObject().put("institutionId",id),token)
                                        // The room list is refreshed before selecting the new room.
                                        val a=LiveTransport.request("/v1/rooms/list",token=token).getJSONArray("rooms")
                                        rooms=(0 until a.length()).map{n->val r=a.getJSONObject(n);InstitutionRoom(r.getString("id"),r.getString("name"),r.getString("institutionId"),r.getString("institutionName"),r.getString("role"),r.getBoolean("canPost"),r.optString("logoKey",""),r.optJSONObject("lastMessage")?.let{m->RoomLine(m.getString("id"),m.getBoolean("own"),m.getString("senderName"),m.getString("text"),m.getLong("created"))})}
                                        filter="";search="";selected=result.getString("roomId");refresh++
                                    }catch(e:CancellationException){throw e}catch(e:Exception){joinError=e.message?:"Unable to join group. Try again."}finally{joining=""}}
                                },modifier=Modifier.fillMaxWidth().padding(8.dp)){
                                    GroupAvatar(liveInstitutionLogoChannel(id),item.getString("name"),40.dp)
                                    Column(Modifier.weight(1f).padding(horizontal=8.dp)){Text(item.getString("name").uppercase());Text(item.optString("kind"),style=MaterialTheme.typography.labelSmall)}
                                    Text(if(joining==id)"Joining…" else "Join")
                                }
                            }
                            item{Text("Membership does not verify affiliation.",modifier=Modifier.padding(12.dp),style=MaterialTheme.typography.bodySmall)}
                        }
                    }
                }
            }
            if(wide)VerticalDivider()
            if(current!=null)key(current.id){RoomThread(current,token,Modifier.weight(1f).fillMaxHeight(),if(wide)null else { {selected=""} })}
            else if(wide)Box(Modifier.weight(1f).fillMaxHeight(),contentAlignment=Alignment.Center){Text("Select a school or university room")}
        }
    }
}
@Composable private fun RoomThread(room:InstitutionRoom,token:String,modifier:Modifier,onBack:(()->Unit)?){
    var messages by remember{mutableStateOf(emptyList<RoomLine>())}
    var draft by remember{mutableStateOf("")}
    var status by remember{mutableStateOf("")}
    var loaded by remember{mutableStateOf(false)}
    var busy by remember{mutableStateOf(false)}
    var retryId by remember{mutableStateOf("")}
    var retryText by remember{mutableStateOf("")}
    val scope=rememberCoroutineScope()
    var showMembers by remember{mutableStateOf(false)}
    if(showMembers)CommunityMembersDialog(room.id,token){showMembers=false}
    val path="/v1/rooms/"+room.id+"/messages"
    suspend fun refresh(){
        val a=LiveTransport.request(path,token=token).getJSONArray("messages")
        messages=(0 until a.length()).map{n->val m=a.getJSONObject(n);RoomLine(m.getString("id"),m.getBoolean("own"),m.getString("senderName"),m.getString("text"),m.optLong("created",0L))}
        loaded=true;status=""
    }
    LaunchedEffect(token,room.id){while(true){
        try{if(!busy)refresh()}catch(e:CancellationException){throw e}catch(_:Exception){messages=emptyList();loaded=false;status="Room unavailable. Check access or connection."}
        delay(8000)
    }}
    val listState=rememberLazyListState()
    var initialScroll by remember{mutableStateOf(true)}
    LaunchedEffect(messages.lastOrNull()?.id){if(messages.isNotEmpty()&&(initialScroll||messages.last().own)){listState.scrollToItem(messages.lastIndex+1);initialScroll=false}}
    Column(modifier.background(Color(0xFFF0EBE3))){
        Row(Modifier.fillMaxWidth().background(Color.White).padding(12.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
            if(onBack!=null)TextButton(onClick=onBack,contentPadding=PaddingValues(0.dp),modifier=Modifier.width(48.dp).semantics{contentDescription="Back"}){Text("‹",color=Color(0xFF087A54),style=MaterialTheme.typography.headlineMedium)}
            GroupAvatar(room.logoChannel,room.institutionName,40.dp)
            Column(Modifier.weight(1f)){Text(if(room.id.startsWith("community-"))room.name.uppercase() else room.name,fontWeight=FontWeight.Bold,maxLines=1,overflow=androidx.compose.ui.text.style.TextOverflow.Ellipsis);Text("Group chat",style=MaterialTheme.typography.labelSmall)}
            if(room.id.startsWith("community-"))TextButton(onClick={showMembers=true}){Text("Members",color=Color(0xFF087A54))}
        }
        HorizontalDivider()
        LazyColumn(Modifier.weight(1f).fillMaxWidth(),state=listState,contentPadding=PaddingValues(10.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            item{Surface(color=Color(0xFFFFF4D4),shape=RoundedCornerShape(10.dp),modifier=Modifier.fillMaxWidth()){Text("Institution room · Visible to authorized members and service administrators. Not end-to-end encrypted.",modifier=Modifier.padding(10.dp),style=MaterialTheme.typography.labelSmall,color=Color(0xFF333333))}}
            if(loaded&&messages.isEmpty())item{Text("No messages yet.")}
            items(messages,key={it.id}){m->Row(Modifier.fillMaxWidth(),horizontalArrangement=if(m.own)Arrangement.End else Arrangement.Start,verticalAlignment=Alignment.Bottom){
                if(!m.own){
                    Box(Modifier.size(30.dp).background(Color(0xFFE8D9FA),CircleShape),contentAlignment=Alignment.Center){Text(m.sender.trim().split(Regex("\\s+")).take(2).map{it.take(1)}.joinToString("").uppercase(),style=MaterialTheme.typography.labelSmall,color=Color(0xFF522680))}
                    Spacer(Modifier.width(6.dp))
                }
                Surface(color=if(m.own)Color(0xFFD9F7CA) else Color.White,contentColor=Color.Black,shape=RoundedCornerShape(12.dp),shadowElevation=1.dp,modifier=Modifier.widthIn(max=300.dp).weight(1f,fill=false)){
                    Column(Modifier.padding(horizontal=11.dp,vertical=7.dp)){
                        if(!m.own)Text(m.sender,style=MaterialTheme.typography.labelSmall,color=Color(0xFF572890),fontWeight=FontWeight.SemiBold)
                        Text(m.text)
                        if(m.created>0)Text(java.text.DateFormat.getTimeInstance(java.text.DateFormat.SHORT).format(java.util.Date(m.created)),style=MaterialTheme.typography.labelSmall,color=Color(0xFF595959),modifier=Modifier.align(Alignment.End))
                    }
                }
            }}
        }
        if(status.isNotEmpty())Text(status,modifier=Modifier.padding(8.dp),style=MaterialTheme.typography.labelSmall)
        if(room.canPost)Row(Modifier.fillMaxWidth().background(Color(0xFFF0EBE3)).padding(8.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
            OutlinedTextField(draft,{draft=it},placeholder={Text("Write a message…")},enabled=loaded&&!busy,modifier=Modifier.weight(1f),maxLines=4,shape=RoundedCornerShape(24.dp),colors=OutlinedTextFieldDefaults.colors(focusedContainerColor=Color.White,unfocusedContainerColor=Color.White))
            Button(enabled=loaded&&!busy&&draft.isNotBlank(),colors=ButtonDefaults.buttonColors(containerColor=Color(0xFF087A54)),shape=CircleShape,modifier=Modifier.size(48.dp).semantics{contentDescription="Send"},contentPadding=PaddingValues(0.dp),onClick={
                val text=draft.trim()
                if(text.toByteArray(Charsets.UTF_8).size>4096){status="Enter up to 4096 UTF-8 bytes.";return@Button}
                if(retryText!=text||retryId.isEmpty()){retryId=UUID.randomUUID().toString();retryText=text}
                busy=true
                scope.launch{try{
                    LiveTransport.request(path,JSONObject().put("id",retryId).put("text",text),token)
                    draft="";retryId="";retryText=""
                    try{refresh()}catch(e:CancellationException){throw e}catch(_:Exception){status="Message accepted by server. Refreshing conversation…"}
                }catch(e:CancellationException){throw e}catch(_:Exception){status="Delivery not confirmed. Retry the same message."}finally{busy=false}}
            }){Text("➤",style=MaterialTheme.typography.titleLarge)}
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
