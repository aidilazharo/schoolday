package com.schoolday.app

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.util.UUID

private data class NativeLinkedDevice(val id:String,val expiresAt:Long,val state:String)
private fun readNativeLinkedDevices(value:JSONObject):List<NativeLinkedDevice>{
    val items=value.getJSONArray("devices");require(items.length()<=200)
    val devices=(0 until items.length()).map{index->
        val row=items.getJSONObject(index)
        val id=row.opt("id") as? String ?: error("Invalid device")
        val expiry=row.opt("expiresAt") as? Number ?: error("Invalid device")
        val state=row.opt("state") as? String ?: error("Invalid device")
        require(NativeDeviceLinkCode.valid(id)&&expiry.toDouble()==expiry.toLong().toDouble()&&expiry.toLong()>0&&state in listOf("approved","linked"))
        NativeLinkedDevice(id,expiry.toLong(),state)
    }
    require(devices.map{it.id}.toSet().size==devices.size)
    return devices
}

@Composable internal fun NativeDeviceLinks(session:LiveSession){
    val context=LocalContext.current;val scope=rememberCoroutineScope()
    var active by remember{mutableStateOf(true)}
    var available by remember{mutableStateOf(true)}
    var generation by remember{mutableStateOf(UUID.randomUUID())}
    var challenge by remember{mutableStateOf("")}
    var approving by remember{mutableStateOf(false)}
    var revokeId by remember{mutableStateOf<String?>(null)}
    var busy by remember{mutableStateOf(false)}
    var operation by remember{mutableStateOf<Job?>(null)}
    var pickerOpen by remember{mutableStateOf(false)}
    var pickerGeneration by remember{mutableStateOf<UUID?>(null)}
    var decoding by remember{mutableStateOf(false)}
    var devices by remember{mutableStateOf(emptyList<NativeLinkedDevice>())}
    var notice by remember{mutableStateOf("")}
    DisposableEffect(session.id,session.token){onDispose{
        active=false;generation=UUID.randomUUID();operation?.cancel();operation=null;pickerGeneration=null;challenge="";approving=false;revokeId=null;devices=emptyList()
    }}
    val lifecycle=generateSequence(context){current->
        (current as? android.content.ContextWrapper)?.baseContext?.takeIf{it!==current}
    }.filterIsInstance<androidx.lifecycle.LifecycleOwner>().firstOrNull()?.lifecycle
    DisposableEffect(lifecycle){
        val observer=androidx.lifecycle.LifecycleEventObserver{_,event->
            if(event==androidx.lifecycle.Lifecycle.Event.ON_STOP){
                challenge="";approving=false;revokeId=null;devices=emptyList();notice=""
                // An explicitly launched system camera/image picker may temporarily stop this activity.
                // Retain only its request ticket; otherwise invalidate every outstanding result.
                if(!pickerOpen){generation=UUID.randomUUID();operation?.cancel();operation=null;busy=false;decoding=false}
            }
        }
        lifecycle?.addObserver(observer)
        onDispose{lifecycle?.removeObserver(observer)}
    }
    fun decode(load:()->Bitmap?){
        val expected=pickerOpen&&pickerGeneration==generation;pickerOpen=false;pickerGeneration=null
        if(!expected||!active||!available||busy||decoding)return
        val ticket=generation;decoding=true
        scope.launch{
            try{
                val result=withContext(Dispatchers.IO){
                    load()?.let{bitmap->
                        try{
                            val w=bitmap.width;val h=bitmap.height
                            if(w<=0||h<=0||w.toLong()*h>4000000L)null
                            else{
                                val pixels=IntArray(w*h);bitmap.getPixels(pixels,0,w,0,0,w,h)
                                NativeDeviceLinkCode.decodePixels(w,h,pixels)
                            }
                        }finally{bitmap.recycle()}
                    }
                }
                if(!active||!available||generation!=ticket)return@launch
                if(result!=null){challenge=result;approving=false;notice="Code scanned. Review and confirm your own device."}
                else notice="No valid browser device-link QR found."
            }catch(e:CancellationException){throw e}catch(_:Exception){if(active&&generation==ticket)notice="No valid browser device-link QR found."}
            finally{if(active&&generation==ticket)decoding=false}
        }
    }
    val camera=rememberLauncherForActivityResult(ActivityResultContracts.TakePicturePreview()){bitmap->
        if(bitmap!=null)decode{bitmap}else{pickerOpen=false;pickerGeneration=null}
    }
    val photo=rememberLauncherForActivityResult(ActivityResultContracts.GetContent()){uri->
        if(uri!=null)decode{
            val resolver=context.contentResolver
            val bounds=BitmapFactory.Options().apply{inJustDecodeBounds=true}
            resolver.openInputStream(uri)?.use{BitmapFactory.decodeStream(it,null,bounds)}
            if(bounds.outWidth<=0||bounds.outHeight<=0)null else{
                var sample=1
                while(bounds.outWidth/sample>1800||bounds.outHeight/sample>1800)sample*=2
                resolver.openInputStream(uri)?.use{BitmapFactory.decodeStream(it,null,BitmapFactory.Options().apply{inSampleSize=sample;inPreferredConfig=Bitmap.Config.ARGB_8888})}
            }
        }else{pickerOpen=false;pickerGeneration=null}
    }
    fun startPicker(useCamera:Boolean){
        if(!active||!available||busy||decoding||pickerOpen)return
        challenge="";approving=false;notice="";pickerOpen=true;pickerGeneration=generation
        try{if(useCamera)camera.launch(null)else photo.launch("image/*")}
        catch(_:Exception){pickerOpen=false;pickerGeneration=null;notice="Scanner unavailable. Enter the one-time code instead."}
    }
    fun request(action:String,id:String=""){
        if(!active||!available||busy||decoding||pickerOpen)return
        val body=when(action){
            "approve"->{if(!NativeDeviceLinkCode.valid(challenge))return;JSONObject().put("challenge",challenge).put("confirm",true)}
            "revoke-device"->{if(!NativeDeviceLinkCode.valid(id)||devices.none{it.id==id})return;JSONObject().put("id",id).put("confirm",true)}
            "list"->JSONObject()
            else->return
        }
        approving=false;revokeId=null;challenge="";busy=true;notice=""
        val ticket=generation
        operation=scope.launch{
            fun valid()=active&&available&&ticket==generation
            try{
                val service=LiveTransport.request("/v1/auth/status")
                if(!valid())return@launch
                if(service.optJSONObject("capabilities")?.opt("deviceLink")!=true){
                    available=false;devices=emptyList();challenge="";return@launch
                }
                if(action!="list"){
                    val result=LiveTransport.request("/v1/auth/device-link/"+action,body,session.token,session.id)
                    require(result.opt(if(action=="approve")"approved" else "revoked")==true)
                    if(!valid())return@launch
                    notice=if(action=="approve")"Approval recorded. Complete sign-in on your other browser." else "Linked browser or pending approval revoked."
                }
                val result=LiveTransport.request("/v1/auth/device-link/list",JSONObject(),session.token,session.id)
                val rows=readNativeLinkedDevices(result)
                if(valid())devices=rows
            }catch(e:CancellationException){throw e}catch(_:Exception){
                if(valid()){devices=emptyList();notice=if(notice.isEmpty())"Unable to complete device linking. Refresh and try again." else notice+" Unable to refresh list."}
            }finally{if(active&&ticket==generation){busy=false;operation=null}}
        }
    }
    if(!available)return
    Text("Device linking",style=MaterialTheme.typography.titleMedium)
    Text("Use the code on your own signed-out browser. Approval grants access to your signed-in account.")
    val enabled=!busy&&!decoding&&!pickerOpen
    OutlinedButton(onClick={startPicker(true)},enabled=enabled){Text("Scan browser device-link QR")}
    OutlinedButton(onClick={startPicker(false)},enabled=enabled){Text("Select browser device-link QR image")}
    OutlinedTextField(challenge,{challenge=it.take(64);approving=false},label={Text("One-time device-link code")},singleLine=true,enabled=enabled,visualTransformation=PasswordVisualTransformation(),keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Password),modifier=Modifier.fillMaxWidth())
    TextButton(onClick={challenge="";approving=false},enabled=enabled&&challenge.isNotEmpty()){Text("Clear code")}
    Button(onClick={approving=true},enabled=enabled&&NativeDeviceLinkCode.valid(challenge)){Text("Review device approval")}
    if(approving)AlertDialog(onDismissRequest={approving=false;challenge=""},title={Text("Approve own browser?")},text={Text("You are signed in as "+session.email+". Approve only a browser you control.")},confirmButton={TextButton(onClick={request("approve")},enabled=enabled&&NativeDeviceLinkCode.valid(challenge)){Text("Approve my device")}},dismissButton={TextButton(onClick={approving=false;challenge=""}){Text("Cancel")}})
    OutlinedButton(onClick={request("list")},enabled=enabled){Text("Refresh linked devices")}
    for(device in devices){
        key(device.id){
            Text((if(device.state=="linked")"Linked browser" else "Pending approved browser")+" · expires "+java.text.DateFormat.getDateTimeInstance().format(java.util.Date(device.expiresAt)))
            TextButton(onClick={revokeId=device.id},enabled=enabled){Text("Revoke")}
        }
    }
    revokeId?.let{id->AlertDialog(onDismissRequest={revokeId=null},title={Text("Revoke this browser?")},text={Text("Only this pending approval or linked browser will be revoked.")},confirmButton={TextButton(onClick={request("revoke-device",id)},enabled=enabled){Text("Confirm revoke")}},dismissButton={TextButton(onClick={revokeId=null}){Text("Cancel")}})}
    if(busy||decoding)Text("Working…")
    if(notice.isNotEmpty())Text(notice)
}
