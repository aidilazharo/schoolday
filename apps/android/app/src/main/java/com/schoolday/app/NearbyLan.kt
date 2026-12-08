package com.schoolday.app

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Handler
import android.os.Looper
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.InputStream
import android.os.SystemClock
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import kotlin.concurrent.thread

/** Foreground LAN transport for an already accepted, privately paired conversation.
 * Discovery is not authentication: every received frame and acknowledgement is authenticated.
 */
internal class NearbyLan(
    context: Context, private val chat: LiveChat, private val ownId: String,
    private val peerId: String, private val received: (LiveLine)->Unit,
    private val state: (String)->Unit
): AutoCloseable {
    private val nsd=context.getSystemService(Context.NSD_SERVICE) as NsdManager
    private val main=Handler(Looper.getMainLooper())
    private val running=AtomicBoolean(false)
    private val resolving=AtomicBoolean(false)
    private val uuid=Regex("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
    private val type="_schoolday._tcp."
    @Volatile private var endpoint: InetSocketAddress?=null
    @Volatile private var listener: ServerSocket?=null
    @Volatile private var registrationStarted=false
    @Volatile private var discoveryStarted=false
    private val seen=LinkedHashSet<String>()
    private fun mac(value:String):String {
        val m=Mac.getInstance("HmacSHA256")
        m.init(SecretKeySpec(chat.key,"HmacSHA256"))
        return LiveTransport.hex(m.doFinal(value.toByteArray(Charsets.UTF_8)))
    }
    private fun name(id:String)="sd-"+mac("schoolday-lan-v1|"+chat.id+"|"+id).take(32)
    private fun notify(text:String){main.post{if(running.get())state(text)}}
    private val registration=object:NsdManager.RegistrationListener{
        override fun onRegistrationFailed(serviceInfo:NsdServiceInfo,errorCode:Int){notify("Nearby advertising unavailable")}
        override fun onUnregistrationFailed(serviceInfo:NsdServiceInfo,errorCode:Int){}
        override fun onServiceRegistered(serviceInfo:NsdServiceInfo){}
        override fun onServiceUnregistered(serviceInfo:NsdServiceInfo){}
    }
    @Suppress("DEPRECATION")
    private val discovery=object:NsdManager.DiscoveryListener{
        override fun onStartDiscoveryFailed(serviceType:String,errorCode:Int){notify("Nearby discovery unavailable")}
        override fun onStopDiscoveryFailed(serviceType:String,errorCode:Int){}
        override fun onDiscoveryStarted(serviceType:String){}
        override fun onDiscoveryStopped(serviceType:String){}
        override fun onServiceLost(serviceInfo:NsdServiceInfo){if(serviceInfo.serviceName.startsWith(name(peerId))){endpoint=null;notify("Looking for paired contact…")}}
        override fun onServiceFound(info:NsdServiceInfo){
            if(!running.get()||!info.serviceName.startsWith(name(peerId))||!resolving.compareAndSet(false,true))return
            try{nsd.resolveService(info,object:NsdManager.ResolveListener{
                override fun onResolveFailed(serviceInfo:NsdServiceInfo,errorCode:Int){resolving.set(false)}
                override fun onServiceResolved(serviceInfo:NsdServiceInfo){
                    resolving.set(false)
                    if(!running.get())return
                    val host=serviceInfo.host?:return
                    if(host.isLoopbackAddress||host.isAnyLocalAddress||host.isMulticastAddress)return
                    endpoint=InetSocketAddress(host,serviceInfo.port);notify("Paired contact discovered")
                }
            })}catch(_:Exception){resolving.set(false)}
        }
    }
    fun start(){
        if(!running.compareAndSet(false,true))return
        thread(name="schoolday-lan",isDaemon=true){
            try {
                val server=ServerSocket(0);listener=server
                if(!running.get()){server.close();return@thread}
                main.post{
                    if(running.get())try{
                        nsd.registerService(NsdServiceInfo().apply{serviceName=name(ownId);serviceType=type;port=server.localPort},NsdManager.PROTOCOL_DNS_SD,registration)
                        registrationStarted=true
                        nsd.discoverServices(type,NsdManager.PROTOCOL_DNS_SD,discovery);discoveryStarted=true
                    }catch(_:Exception){notify("Local network permission or discovery unavailable")}
                }
                while(running.get()){
                    try{server.accept().use{socket->socket.soTimeout=3000;receive(socket)}}catch(_:Exception){if(!running.get())break}
                }
            }catch(_:Exception){notify("Nearby listener unavailable")}
            finally{runCatching{listener?.close()}}
        }
    }
    private fun read(input:InputStream):JSONObject{
        val out=ByteArrayOutputStream()
        val deadline=SystemClock.elapsedRealtime()+3000
        while(out.size()<10000&&SystemClock.elapsedRealtime()<deadline){val b=input.read();require(b>=0);if(b==10)return JSONObject(out.toString("UTF-8"));out.write(b)}
        throw IllegalArgumentException("Oversized frame")
    }
    private fun write(socket:Socket,value:JSONObject){socket.getOutputStream().apply{write((value.toString()+"\n").toByteArray(Charsets.UTF_8));flush()}}
    private fun decrypt(id:String,ciphertext:String):String{
        val raw=LiveTransport.bytes(ciphertext);require(raw.size in 29..4124)
        val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE,SecretKeySpec(chat.key,"AES"),GCMParameterSpec(128,raw.copyOfRange(0,12)))
        cipher.updateAAD((chat.id+"|"+id+"|"+peerId).toByteArray(Charsets.UTF_8))
        return String(cipher.doFinal(raw.copyOfRange(12,raw.size)),Charsets.UTF_8)
    }
    private fun ack(id:String,sender:String,ciphertext:String)=mac("schoolday-lan-ack-v1|"+chat.id+"|"+id+"|"+sender+"|"+ciphertext)
    private fun receive(socket:Socket){
        val v=read(socket.getInputStream());val id=v.getString("id");val ciphertext=v.getString("ciphertext")
        require(v.getInt("v")==1&&v.getString("conversation")==chat.id&&v.getString("sender")==peerId&&uuid.matches(id))
        val text=decrypt(id,ciphertext)
        // Deduplicate retries during this foreground session. No durable delivery claim.
        if(seen.add(id)){if(seen.size>2000)seen.remove(seen.first());main.post{if(running.get())received(LiveLine(id,false,text))}}
        write(socket,JSONObject().put("ack",ack(id,peerId,ciphertext)))
    }
    suspend fun send(id:String,ciphertext:String):Boolean=withContext(Dispatchers.IO){
        val address=endpoint?:return@withContext false
        try{Socket().use{socket->
            socket.connect(address,2500);socket.soTimeout=3500
            write(socket,JSONObject().put("v",1).put("conversation",chat.id).put("sender",ownId).put("id",id).put("ciphertext",ciphertext))
            val got=read(socket.getInputStream()).getString("ack")
            MessageDigest.isEqual(got.toByteArray(),ack(id,ownId,ciphertext).toByteArray())
        }}catch(_:Exception){false}
    }
    override fun close(){
        running.set(false);endpoint=null
        runCatching{listener?.close()}
        main.post{if(discoveryStarted)runCatching{nsd.stopServiceDiscovery(discovery)};if(registrationStarted)runCatching{nsd.unregisterService(registration)}}
    }
}
