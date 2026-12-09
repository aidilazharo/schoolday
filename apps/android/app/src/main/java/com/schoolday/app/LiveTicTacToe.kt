package com.schoolday.app
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.util.UUID
@Composable internal fun LiveTicTacToe(token:String,modifier:Modifier=Modifier){
 val root="/v1/auth/games/tic"
 val scope=rememberCoroutineScope()
 val context=LocalContext.current
 var games by remember(token){mutableStateOf(emptyList<JSONObject>())}
 var selected by remember(token){mutableStateOf("")}
 var code by remember(token){mutableStateOf("")}
 var pendingCreate by remember(token){mutableStateOf("")}
 var balance by remember(token){mutableStateOf<Int?>(null)}
 var busy by remember{mutableStateOf(false)}
 var error by remember{mutableStateOf("")}
 suspend fun refresh(){try{val r=LiveTransport.request(root+"/list",token=token);if(!busy){val a=r.getJSONArray("games");games=(0 until a.length()).map{a.getJSONObject(it)};balance=r.getInt("balance")}}catch(e:CancellationException){throw e}catch(e:Exception){error=e.message?:"Unable to load games"}}
 LaunchedEffect(token){while(true){if(!busy)refresh();delay(4000)}}
 fun act(action:String,id:String,index:Int?=null,revision:Int?=null){
   if(busy)return
   busy=true;error=""
   scope.launch{try{val payload=JSONObject().put("id",id);if(index!=null){payload.put("index",index);payload.put("revision",revision)}
     val r=LiveTransport.request(root+"/"+action,payload,token);val g=r.getJSONObject("game");games=listOf(g)+games.filter{it.getString("id")!=g.getString("id")};selected=g.getString("id");balance=r.getInt("balance");if(action=="create")pendingCreate=""
   }catch(e:CancellationException){throw e}catch(e:Exception){error=e.message?:"Game request failed"}finally{busy=false}}
 }
 val g=games.firstOrNull{it.optString("id")==selected}
 Column(modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
   Text("Tic-tac-toe",style=MaterialTheme.typography.headlineSmall)
   Text("Win +1 · Lose −1 · Draw 0 activity points. No purchased credits are used.")
   Text("Activity points: "+(balance?.toString()?:"—"))
   Button(enabled=!busy,onClick={if(pendingCreate.isEmpty())pendingCreate=UUID.randomUUID().toString();act("create",pendingCreate)}){Text("Create game")}
   OutlinedTextField(code,{code=it},label={Text("Invitation code")},singleLine=true,modifier=Modifier.fillMaxWidth())
   Button(enabled=!busy&&code.isNotBlank(),onClick={act("join",code.trim().lowercase())}){Text("Join game")}
   if(games.isNotEmpty())Text("My games")
   games.forEach{item->TextButton(onClick={selected=item.getString("id")}){Text((if(!item.isNull("result"))"Completed" else if(item.optBoolean("ready"))"In progress" else "Waiting")+" · "+item.getString("id").take(8))}}
   if(g!=null){
     val mark=g.getString("mark");val result=if(g.isNull("result"))null else g.getString("result")
     Text("You are "+mark)
     if(!g.optBoolean("ready")){Text("Share this invitation code with another registered player.");Text(g.getString("id"));TextButton(onClick={val clip=context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager;clip.setPrimaryClip(ClipData.newPlainText("Game code",g.getString("id")))}){Text("Copy code")}}
     else Text(when{result=="draw"->"Draw · 0 points";result==mark->"You won · +1 point";result!=null->"You lost · −1 point";g.getString("turn")==mark->"Your turn";else->"Opponent’s turn"})
     val board=g.getJSONArray("board")
     repeat(3){row->Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){repeat(3){col->val i=row*3+col;val v=board.getString(i);OutlinedButton(modifier=Modifier.weight(1f).height(72.dp),enabled=!busy&&v.isEmpty()&&g.optBoolean("ready")&&result==null&&g.getString("turn")==mark,onClick={act("move",g.getString("id"),i,g.getInt("revision"))}){Text(v.ifEmpty{" "},fontSize=28.sp)}}}}
   }
   if(error.isNotEmpty())Text(error,color=MaterialTheme.colorScheme.error)
 }
}
