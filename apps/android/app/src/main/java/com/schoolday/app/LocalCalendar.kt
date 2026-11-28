package com.schoolday.app
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import java.time.LocalDateTime
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.UUID

@Composable fun LocalCalendar(db:LocalDatabase,user:Account,role:String,modifier:Modifier=Modifier){
 val format=remember{DateTimeFormatter.ofPattern("uuuu-MM-dd HH:mm").withResolverStyle(java.time.format.ResolverStyle.STRICT)}
 val zone=ZoneId.systemDefault()
 var title by remember{mutableStateOf("")};var details by remember{mutableStateOf("")};var channel by remember{mutableStateOf("")};var start by remember{mutableStateOf(LocalDateTime.now().format(format))};var end by remember{mutableStateOf(LocalDateTime.now().plusHours(1).format(format))};var feedback by remember{mutableStateOf("")};var revision by remember{mutableStateOf(0)}
 val scopes=remember(user.id,role){db.rows("SELECT s.channel_id,c.title FROM calendar_scope_access s JOIN channels c ON c.id=s.channel_id WHERE s.user_id=? AND s.role=? AND s.role IN ('Teacher','School Admin') ORDER BY c.position",user.id,role)}
 val events=remember(user.id,role,revision){db.rows("SELECT e.id,e.title,e.details,e.starts_at,e.ends_at,COALESCE(c.title,'Personal'),COALESCE(r.response,''),COALESCE(e.channel_id,'') FROM calendar_event_access a JOIN calendar_events e ON e.id=a.event_id LEFT JOIN channels c ON c.id=e.channel_id LEFT JOIN calendar_rsvps r ON r.event_id=e.id AND r.user_id=a.user_id WHERE a.user_id=? AND a.role=? ORDER BY e.starts_at,e.id",user.id,role)}
 fun create(){try{val a=LocalDateTime.parse(start,format).atZone(zone).toInstant().toEpochMilli();val b=LocalDateTime.parse(end,format).atZone(zone).toInstant().toEpochMilli();require(title.isNotBlank()&&a>0&&b>a);db.writableDatabase.execSQL("INSERT INTO calendar_events(id,owner_id,creator_role,channel_id,title,details,starts_at,ends_at) VALUES(?,?,?,NULLIF(?,''),?,?,?,?)",arrayOf(UUID.randomUUID().toString(),user.id,role,channel,title.trim(),details.trim(),a,b));title="";details="";revision++;feedback="Event saved locally."}catch(e:Exception){feedback="Enter a valid title and start/end time."}}
 fun respond(id:String,response:String){try{db.writableDatabase.execSQL("INSERT OR REPLACE INTO calendar_rsvps(event_id,user_id,role,response) VALUES(?,?,?,?)",arrayOf(id,user.id,role,response));revision++;feedback="Response saved locally."}catch(e:Exception){feedback="Unable to save response."}}
 fun date(value:String)=Instant.ofEpochMilli(value.toLong()).atZone(zone).format(format)
 Column(modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
 Text("Create event",style=MaterialTheme.typography.titleLarge);Text("Local calendar · Not synchronized")
 FeaturePicker("Calendar",listOf("" to "Personal")+scopes.map{it[0] to it[1]},channel,{channel=it})
 OutlinedTextField(title,{title=it.take(120)},label={Text("Title")},modifier=Modifier.fillMaxWidth());OutlinedTextField(start,{start=it},label={Text("Start (YYYY-MM-DD HH:mm)")},modifier=Modifier.fillMaxWidth());OutlinedTextField(end,{end=it},label={Text("End (YYYY-MM-DD HH:mm)")},modifier=Modifier.fillMaxWidth());OutlinedTextField(details,{details=it.take(2000)},label={Text("Details")},modifier=Modifier.fillMaxWidth());Button(onClick={create()},enabled=title.isNotBlank()){Text("Save event")};Text(feedback);HorizontalDivider();Text("Events",style=MaterialTheme.typography.titleLarge)
 if(events.isEmpty())Text("No events yet.")
 events.forEach{e->Text(e[1],style=MaterialTheme.typography.titleMedium);Text(e[5]+" · "+date(e[3])+" – "+date(e[4]));if(e[2].isNotEmpty())Text(e[2]);if(e[7].isNotEmpty())FeaturePicker("RSVP",listOf("going" to "Going","maybe" to "Maybe","declined" to "Declined"),e[6],{respond(e[0],it)});HorizontalDivider()}
 }
}
