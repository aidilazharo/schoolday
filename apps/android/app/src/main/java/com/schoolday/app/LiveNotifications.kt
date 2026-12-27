package com.schoolday.app
import android.Manifest
import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import androidx.compose.runtime.rememberUpdatedState
import kotlinx.coroutines.suspendCancellableCoroutine
import org.json.JSONObject
import java.util.Date
import java.text.DateFormat
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

private const val root="/v1/auth/notifications"
private const val channel="schoolday_messages"
private fun prefs(c:Context)=c.getSharedPreferences("schoolday.push",Context.MODE_PRIVATE)
private fun permitted(c:Context)=Build.VERSION.SDK_INT<33||c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)==PackageManager.PERMISSION_GRANTED
private fun configured(c:Context)=FirebaseApp.getApps(c).isNotEmpty()
private fun notificationsAllowed(c:Context)=permitted(c)&&c.getSystemService(NotificationManager::class.java).areNotificationsEnabled()
private fun Context.activity():Activity?=
 generateSequence(this){(it as? ContextWrapper)?.baseContext?.takeIf{base->base!==it}}.filterIsInstance<Activity>().firstOrNull()
private fun notificationManagement(c:Context):NotificationPermissionPolicy.Management {
 val previouslyDenied=Build.VERSION.SDK_INT>=33 &&
     c.activity()?.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)==true
 return NotificationPermissionPolicy.management(
  runtimePermission=Build.VERSION.SDK_INT>=33,alreadyGranted=permitted(c),
  requestedBefore=prefs(c).getBoolean("permissionAsked",false)||previouslyDenied
 )
}
private fun makeChannel(c:Context){c.getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(channel,"Schoolday notifications",NotificationManager.IMPORTANCE_DEFAULT))}
internal fun clearSchooldayPush(c:Context){prefs(c).edit().remove("session").remove("disabled").apply();c.getSystemService(NotificationManager::class.java).cancel(141);if(configured(c))FirebaseMessaging.getInstance().isAutoInitEnabled=false}
private suspend fun fcmToken():String=suspendCancellableCoroutine{continuation->FirebaseMessaging.getInstance().token.addOnSuccessListener{if(continuation.isActive)continuation.resume(it)}.addOnFailureListener{if(continuation.isActive)continuation.resumeWithException(it)}}
private fun sessionKey(token:String)=java.security.MessageDigest.getInstance("SHA-256").digest(token.toByteArray()).joinToString(""){"%02x".format(it.toInt() and 255)}
private val pushRegistrationMutex=Mutex()
internal suspend fun refreshSchooldayPush(c:Context,token:String,isCurrent:()->Boolean){
 pushRegistrationMutex.withLock{
  val key=sessionKey(token)
  fun disabled()=prefs(c).getString("disabled",null)==key
  fun mayRefresh()=NotificationPermissionPolicy.mayRefresh(isCurrent(),notificationsAllowed(c),disabled())
  if(!isCurrent()||!configured(c)||disabled())return@withLock
  if(!notificationsAllowed(c)){
   if(prefs(c).getString("session",null)==key){
    LiveTransport.request(root+"/disable",JSONObject(),token)
    if(isCurrent()&&!disabled()&&prefs(c).getString("session",null)==key)clearSchooldayPush(c)
   }
   return@withLock
  }
  makeChannel(c)
  val value=fcmToken()
  if(!mayRefresh())return@withLock
  LiveTransport.request(root+"/register",JSONObject().put("platform","android").put("token",value).put("institutionNamesDefault",true),token)
  if(!isCurrent())return@withLock
  if(!mayRefresh()){
   // An explicit disable or revocation that arrived during registration wins.
   LiveTransport.request(root+"/disable",JSONObject(),token)
   return@withLock
  }
  prefs(c).edit().putString("session",key).apply();FirebaseMessaging.getInstance().isAutoInitEnabled=true
 }
}
// Render the existing launcher artwork, not a generic system icon.
private fun schooldayNotificationLogo(c:Context):Bitmap?=runCatching{
 val icon=c.getDrawable(R.mipmap.schoolday_launcher)?:return@runCatching null
 val bitmap=Bitmap.createBitmap(96,96,Bitmap.Config.ARGB_8888)
 icon.setBounds(0,0,bitmap.width,bitmap.height)
 icon.draw(Canvas(bitmap));bitmap
}.getOrNull()
class SchooldayMessagingService:FirebaseMessagingService(){
 override fun onMessageReceived(message:RemoteMessage){
  if(!notificationsAllowed(this)||!NotificationPermissionPolicy.mayPresent(prefs(this).getString("session",null),prefs(this).getString("disabled",null)))return
  makeChannel(this)
  val target=PendingIntent.getActivity(this,0,Intent(this,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  val title=message.data["title"]?.takeIf{it.isNotBlank()&&it.length<=120&&it.none{c->c.isISOControl()}}?:"Schoolday"
  val key=message.data["logoKey"]
  val builder=Notification.Builder(this,channel).setSmallIcon(R.drawable.schoolday_notification).setContentTitle(title).setContentText("You have a new notification.").setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true).setContentIntent(target)
  val fallback=schooldayNotificationLogo(this)
  val institutionLogo=if(key!=null && key in setOf("sk","smk","um"))InstitutionLogoData.images[key]?.asAndroidBitmap() else null
  (institutionLogo?:fallback)?.let{builder.setLargeIcon(it)}
  val publicBuilder=Notification.Builder(this,channel).setSmallIcon(R.drawable.schoolday_notification).setContentTitle("Schoolday").setContentText("You have a new notification.")
  fallback?.let{publicBuilder.setLargeIcon(it)}
  builder.setPublicVersion(publicBuilder.build())
  val n=builder.build()
  getSystemService(NotificationManager::class.java).notify(141,n)
 }
 override fun onNewToken(token:String){/* Re-register on the next authenticated foreground refresh. Never store a session token here. */}
}
@Composable internal fun NotificationEntry(token:String,onOpen:()->Unit){
 var unread by remember(token){mutableIntStateOf(0)}
 LaunchedEffect(token){while(true){try{unread=LiveTransport.request(root,token=token).getInt("unread")}catch(e:CancellationException){throw e}catch(_:Exception){};kotlinx.coroutines.delay(30000)}}
 TextButton(onClick=onOpen){Text(if(unread>0)"Notifications ($unread)" else "Notifications & permissions")}
}
@Composable internal fun LiveNotifications(token:String,modifier:Modifier=Modifier,isCurrentSession:()->Boolean,onBack:()->Unit){
 val c=LocalContext.current;val scope=rememberCoroutineScope()
 val currentSession by rememberUpdatedState(isCurrentSession)
 var data by remember(token){mutableStateOf<JSONObject?>(null)}
 var busy by remember{mutableStateOf(false)}
 var notice by remember{mutableStateOf("")}
 var deviceAllows by remember(c){mutableStateOf(notificationsAllowed(c))}
 val lifecycle=(c.activity() as? LifecycleOwner)?.lifecycle
 DisposableEffect(c,lifecycle){
  val observer=LifecycleEventObserver{_,event->
   if(event==Lifecycle.Event.ON_RESUME)deviceAllows=notificationsAllowed(c)
  }
  lifecycle?.addObserver(observer)
  onDispose{lifecycle?.removeObserver(observer)}
 }
 suspend fun load(){if(!currentSession())return;val next=LiveTransport.request(root,token=token);if(currentSession())data=next}
 fun run(action:suspend ()->Unit){if(busy||!currentSession())return;busy=true;notice="";scope.launch{try{action();load()}catch(e:CancellationException){throw e}catch(e:Exception){if(currentSession())notice=e.message?:"Notification request failed"}finally{busy=false}}}
 fun enable(){run{
  pushRegistrationMutex.withLock{
   if(!currentSession())return@withLock
   if(!configured(c))error("Firebase Android configuration missing from this build")
   if(!notificationsAllowed(c))error("Enable notifications in Android settings")
   makeChannel(c)
   val value=fcmToken()
   if(!currentSession())return@withLock
   if(!notificationsAllowed(c)){
    deviceAllows=false
    error("Enable notifications in Android settings")
   }
   LiveTransport.request(root+"/register",JSONObject().put("platform","android").put("token",value).put("institutionNamesDefault",true),token)
   if(!currentSession())return@withLock
   if(!notificationsAllowed(c)){
    deviceAllows=false
    LiveTransport.request(root+"/disable",JSONObject(),token)
    return@withLock
   }
   prefs(c).edit().remove("disabled").putString("session",sessionKey(token)).apply();FirebaseMessaging.getInstance().isAutoInitEnabled=true
   notice="Registered. Send a test notification to verify delivery."
  }
 }}
 val permission=rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()){granted->
  if(currentSession()){
  deviceAllows=notificationsAllowed(c)
  notice=if(granted && deviceAllows)"Device permission allowed. Register push when the service is ready." else "Notification permission not granted. You can change it in Android settings."
  }
 }
 LaunchedEffect(token){while(true){try{load()}catch(e:CancellationException){throw e}catch(e:Exception){notice=e.message?:"Notifications unavailable"};kotlinx.coroutines.delay(20000)}}
 Column(modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
  TextButton(onClick=onBack){Text("Back to Profile")}
  Text("Notifications",modifier=Modifier.semantics{heading()},style=MaterialTheme.typography.headlineSmall)
  Text("Group alerts show institution names by default on new registrations. Alerts never include message text or sender names.")
  if(notice.isNotEmpty())Text(notice,modifier=Modifier.semantics{liveRegion=LiveRegionMode.Polite})
  Text("Device permissions",modifier=Modifier.semantics{heading()},style=MaterialTheme.typography.titleMedium)
  Text("Notifications: "+if(deviceAllows)"Allowed" else "Not allowed")
  Button(enabled=!busy,onClick={
   when(notificationManagement(c)){
    NotificationPermissionPolicy.Management.RequestOnce->{
     prefs(c).edit().putBoolean("permissionAsked",true).apply()
     permission.launch(Manifest.permission.POST_NOTIFICATIONS)
    }
    NotificationPermissionPolicy.Management.OpenSettings->
     c.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE,c.packageName))
   }
  }){Text("Allow / manage notifications")}
  TextButton(onClick={c.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+c.packageName)))}){Text("Open Android app settings")}
  Text(NotificationPermissionPolicy.cameraLabel(c.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)))
  Text("Photos, videos and documents: the system picker grants access only to selected files. No broad storage permission is requested.")
  Text("Nearby Wi-Fi: enable it in an accepted private chat with both devices on the same network. No Bluetooth or location permission is requested here.")
  Text("Microphone: native voice/video capture is not enabled in this build. Contact and location details can be entered manually.",style=MaterialTheme.typography.bodySmall)
  data?.let{d->
   Text(d.getInt("unread").toString()+" unread")
   Text(if(!configured(c))"Firebase build configuration missing" else if(!d.getJSONObject("providers").getBoolean("android"))"FCM server not configured" else if(d.getInt("devices")>0)"Push registered for this session" else "Push not registered")
   Button(enabled=!busy&&NotificationPermissionPolicy.canRegister(deviceAllows,configured(c),d.getJSONObject("providers").getBoolean("android")),onClick={enable()}){Text("Register / refresh push")}
   if(d.optBoolean("institutionBranding")&&d.getInt("devices")>0){
    var privacyExpanded by remember(token){mutableStateOf(!d.optBoolean("showInstitution"))}
    TextButton(onClick={privacyExpanded=!privacyExpanded}){Text("Notification privacy")}
    if(privacyExpanded){
     Text("Institution names may reveal membership on your lock screen. Existing privacy choices are retained.",style=MaterialTheme.typography.bodySmall)
     TextButton(enabled=!busy,onClick={run{LiveTransport.request(root+"/branding",JSONObject().put("showInstitution",!d.optBoolean("showInstitution")),token)}}){Text(if(d.optBoolean("showInstitution"))"Use generic alerts" else "Use institution names")}
    }
   }
   TextButton(enabled=!busy,onClick={run{
    // Persist explicit consent withdrawal before waiting for an automatic refresh.
    val key=sessionKey(token)
    prefs(c).edit().putString("disabled",key).apply()
    pushRegistrationMutex.withLock{
     if(!currentSession())return@withLock
     clearSchooldayPush(c);prefs(c).edit().putString("disabled",key).apply()
     LiveTransport.request(root+"/disable",JSONObject(),token)
     if(currentSession())notice="Push disabled"
    }
   }}){Text("Disable push")}
   TextButton(enabled=!busy&&d.getInt("devices")>0,onClick={run{LiveTransport.request(root+"/test",JSONObject(),token);notice="Test queued; check device"}}){Text("Send test notification")}
   TextButton(enabled=!busy&&d.getInt("unread")>0,onClick={run{LiveTransport.request(root+"/read",JSONObject(),token)}}){Text("Mark all read")}
   val items=d.getJSONArray("items")
   if(items.length()==0)Text("No notifications yet.")
   for(i in 0 until items.length()){
    val n=items.getJSONObject(i)
    val title=n.optString("title","Schoolday")
    val label=when(n.getString("kind")){"group"->title.takeIf{it.isNotBlank()&&it!="Schoolday"}?:"New group message";"private"->"New private message";else->"Test notification"}
    Row(horizontalArrangement=Arrangement.spacedBy(12.dp),verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){
     // The visible label carries the meaning; the logo or fallback initial is decorative.
     Box(Modifier.clearAndSetSemantics{}){
      GroupAvatar(channel=n.optString("logoKey","schoolday"),title=title,size=40.dp)
     }
     Column(Modifier.weight(1f)){
      Text(label,style=MaterialTheme.typography.titleSmall)
      Text((if(n.getBoolean("read"))"Read" else "Unread")+" · "+DateFormat.getDateTimeInstance().format(Date(n.getLong("created"))),style=MaterialTheme.typography.bodySmall)
     }
    }
    HorizontalDivider()
   }
  }
  TextButton(enabled=!busy,onClick={run{load()}}){Text("Refresh")}
 }
}

// Prompt once automatically; subsequent denials are respected. Settings remain accessible.
@Composable internal fun PushPermissionOnboarding(token:String,isCurrentSession:()->Boolean){
 val c=LocalContext.current
 val currentSession by rememberUpdatedState(isCurrentSession)
 // Sign-in may refresh an existing grant. Only the Settings button may prompt.
 LaunchedEffect(token){
  try{refreshSchooldayPush(c,token){currentSession()}}catch(e:CancellationException){throw e}catch(_:Exception){}
 }
}
