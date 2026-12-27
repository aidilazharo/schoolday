package com.schoolday.app

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

// No live Room, roles, previews, join/discovery, composer or request callbacks.
// The caller supplies only current, locally authenticated metadata.
@Composable internal fun OfflineJoinedRooms(rows:List<JoinedRoomMetadata>,modifier:Modifier=Modifier){
    var selection by remember{mutableStateOf<String?>(null)}
    var query by remember{mutableStateOf("")}
    val current=rows.firstOrNull{it.id==selection}
    LaunchedEffect(current?.id){if(current==null)selection=null}
    androidx.activity.compose.BackHandler(enabled=current!=null){selection=null}
    Column(modifier.fillMaxWidth().padding(16.dp)){
        Text("Offline joined groups",style=MaterialTheme.typography.titleLarge)
        Text("Saved room information only. Reconnect to access messages and group actions.")
        if(current!=null){
            TextButton(onClick={selection=null}){Text("Back to saved groups")}
            Text(current.name,style=MaterialTheme.typography.titleMedium)
            Text(current.institutionName)
            Text(current.kind)
        }else{
            OutlinedTextField(query,{query=it},label={Text("Search saved groups")},singleLine=true,modifier=Modifier.fillMaxWidth())
            val matches=rows.filter{(it.name+" "+it.institutionName+" "+it.kind).contains(query.trim(),ignoreCase=true)}
            if(matches.isEmpty())Text("No currently authorized saved groups.")
            LazyColumn(Modifier.fillMaxWidth()){
                items(matches,key={it.id}){room->
                    TextButton(onClick={selection=room.id},modifier=Modifier.fillMaxWidth()){
                        Column{Text(room.name);Text(room.institutionName,style=MaterialTheme.typography.labelSmall)}
                    }
                }
            }
        }
    }
}
