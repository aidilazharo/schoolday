package com.schoolday.app
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.URL
import java.net.URI
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import javax.net.ssl.HttpsURLConnection

internal data class LiveSession(val token:String,val id:String,val name:String,val email:String,val expiresAt:Long=0L)
internal fun parseLiveSession(v:JSONObject):LiveSession {
    val u=v.getJSONObject("user")
    return LiveSession(v.getString("token"),u.getString("id"),u.getString("fullName"),u.getString("email"),JoinedMetadataTransport.sessionExpiry(v.opt("expiresAt")))
}
internal object LiveSessionStore {
    private const val alias="schoolday-login-session-v1"
    private fun file(context:android.content.Context)=android.util.AtomicFile(java.io.File(context.noBackupFilesDir,"login-session-v1"))
    private fun keyStore()=java.security.KeyStore.getInstance("AndroidKeyStore").apply{load(null)}
    private fun key(create:Boolean):javax.crypto.SecretKey? {
        val store=keyStore()
        (store.getKey(alias,null) as? javax.crypto.SecretKey)?.let{return it}
        if(!create)return null
        val gen=javax.crypto.KeyGenerator.getInstance("AES","AndroidKeyStore")
        gen.init(android.security.keystore.KeyGenParameterSpec.Builder(alias,android.security.keystore.KeyProperties.PURPOSE_ENCRYPT or android.security.keystore.KeyProperties.PURPOSE_DECRYPT).setKeySize(256).setBlockModes("GCM").setEncryptionPaddings("NoPadding").build())
        return gen.generateKey()
    }
    @Synchronized
    fun save(context:android.content.Context,token:String){
        require(token.matches(Regex("[0-9a-f]{64}")))
        val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE,checkNotNull(key(create=true)))
        val value=cipher.iv+cipher.doFinal(token.toByteArray(Charsets.UTF_8))
        val target=file(context);val out=target.startWrite()
        try{out.write(value);target.finishWrite(out)}catch(e:Exception){target.failWrite(out);throw e}
    }
    @Synchronized
    fun read(context:android.content.Context):SavedSessionRead = readSavedSession{
        val target=file(context)
        // AtomicFile may recover its backup after a process dies mid-write.
        val b=try{target.readFully()}catch(e:java.io.FileNotFoundException){
            if(!target.baseFile.exists() && !java.io.File(target.baseFile.path+".bak").exists())return@readSavedSession null
            throw e
        }
        require(b.size==92)
        val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE,checkNotNull(key(create=false)),GCMParameterSpec(128,b.copyOfRange(0,12)))
        String(cipher.doFinal(b.copyOfRange(12,b.size)),Charsets.UTF_8)
    }
    // Read-only compatibility for authenticated assistant navigation. A
    // missing, malformed or temporarily unavailable envelope cannot bind a
    // route, and this accessor never erases the saved credential.
    @Synchronized
    fun load(context:android.content.Context):String? =
        (read(context) as? SavedSessionRead.Saved)?.token

    @Synchronized
    fun clear(context:android.content.Context):Boolean {
        // Retire the key as well as the envelope. A later sign-in uses a new key.
        val keyRetired=runCatching{keyStore().deleteEntry(alias)}.isSuccess
        val target=file(context)
        target.delete()
        return keyRetired && !target.baseFile.exists()
    }
}
internal data class LiveChat(val id:String,val key:ByteArray)
internal data class LiveLine(val id:String,val own:Boolean,val text:String)
internal object LiveTransport {
    private val base=BuildConfig.SCHOOLDAY_API_URL.trimEnd('/')
    fun configured():Boolean=runCatching {
        val u=URI(base);u.scheme=="https"&&u.host!=null&&u.userInfo==null&&u.query==null&&u.fragment==null
    }.getOrDefault(false)
    fun hex(b:ByteArray)=b.joinToString(""){"%02x".format(it.toInt() and 255)}
    fun bytes(s:String):ByteArray {
        require(s.matches(Regex("(?:[0-9a-fA-F]{2})+"))){"Invalid pairing or ciphertext"}
        return s.chunked(2).map{it.toInt(16).toByte()}.toByteArray()
    }
    fun newKey()=ByteArray(32).also{SecureRandom().nextBytes(it)}
    suspend fun request(path:String,body:JSONObject?=null,token:String?=null,expectedAccount:String?=null):JSONObject=withContext(Dispatchers.IO){
        require(configured()){"Account service is not configured."}
        val con=URL(base+path).openConnection() as HttpsURLConnection
        try {
            con.connectTimeout=20000;con.readTimeout=20000;con.instanceFollowRedirects=false;con.useCaches=false
            con.requestMethod=if(body==null)"GET" else "POST"
            if(token!=null)con.setRequestProperty("Authorization","Bearer "+token)
            if(expectedAccount!=null)con.setRequestProperty("X-Schoolday-Expected-Account",expectedAccount)
            if(body!=null){con.doOutput=true;con.setRequestProperty("Content-Type","application/json");con.outputStream.use{it.write(body.toString().toByteArray(Charsets.UTF_8))}}
            val status=con.responseCode
            // Once an authenticated metadata/list response has an HTTP status,
            // even an unreadable error body must not look like transport loss.
            val metadata=path=="/v1/rooms/joined-metadata/sync"
            if((metadata||expectedAccount!=null&&path=="/v1/rooms/list")&&status !in 200..299)throw LiveHttpError(status,"Room access unavailable")
            val v=if(metadata)JoinedMetadataTransport.readGrant { con.inputStream }
            else {
                val stream=if(status in 200..299)con.inputStream else con.errorStream
                JSONObject(stream?.bufferedReader(Charsets.UTF_8)?.use{it.readText()} ?: "{}")
            }
            if(status !in 200..299)throw LiveHttpError(status,v.optString("error","Request failed"))
            v
        }finally{con.disconnect()}
    }
    suspend fun uploadAvatar(bytes:ByteArray,token:String,onProgress:suspend (UploadWriteProgress)->Unit):String=withContext(Dispatchers.IO){
        require(configured()&&bytes.size in 1..262144)
        val con=URL(base+"/v1/storage/upload").openConnection() as HttpsURLConnection
        try{con.connectTimeout=20000;con.readTimeout=45000;con.instanceFollowRedirects=false;con.useCaches=false;con.requestMethod="POST";con.doOutput=true;con.setRequestProperty("Authorization","Bearer "+token);con.setRequestProperty("Content-Type","image/jpeg");con.setRequestProperty("X-Schoolday-Filename","avatar.jpg");con.setFixedLengthStreamingMode(bytes.size);con.outputStream.use{out->writeUploadBytes(bytes,out){progress->withContext(Dispatchers.Main.immediate){onProgress(progress)}}}
            val code=con.responseCode;val stream=if(code in 200..299)con.inputStream else con.errorStream;val result=JSONObject(stream?.bufferedReader(Charsets.UTF_8)?.use{it.readText()}?:"{}");if(code !in 200..299)throw LiveHttpError(code,result.optString("error","Upload failed"));result.getString("id")
        }finally{con.disconnect()}
    }
    suspend fun uploadRoomMedia(bytes:ByteArray,type:String,token:String,onProgress:suspend (UploadWriteProgress)->Unit):String=withContext(Dispatchers.IO){
        val names=mapOf("image/jpeg" to "photo.jpg","image/png" to "photo.png","video/mp4" to "video.mp4","video/quicktime" to "video.mov","application/pdf" to "document.pdf")
        val name=names[type]?:throw IllegalArgumentException("Unsupported attachment")
        require(configured()&&bytes.size in 1..10*1024*1024)
        val con=URL(base+"/v1/storage/upload").openConnection() as HttpsURLConnection
        try{con.connectTimeout=20000;con.readTimeout=90000;con.instanceFollowRedirects=false;con.useCaches=false;con.requestMethod="POST";con.doOutput=true;con.setRequestProperty("Authorization","Bearer "+token);con.setRequestProperty("Content-Type",type);con.setRequestProperty("X-Schoolday-Filename",name);con.setFixedLengthStreamingMode(bytes.size);con.outputStream.use{out->writeUploadBytes(bytes,out){progress->withContext(Dispatchers.Main.immediate){onProgress(progress)}}}
            val code=con.responseCode;val stream=if(code in 200..299)con.inputStream else con.errorStream;val result=JSONObject(stream?.bufferedReader(Charsets.UTF_8)?.use{it.readText()}?:"{}");if(code !in 200..299)throw LiveHttpError(code,result.optString("error","Upload failed"));result.getString("id")
        }finally{con.disconnect()}
    }
    fun seal(chat:LiveChat,id:String,sender:String,text:String):String {
        val nonce=ByteArray(12);SecureRandom().nextBytes(nonce)
        val c=Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE,SecretKeySpec(chat.key,"AES"),GCMParameterSpec(128,nonce))
        c.updateAAD((chat.id+"|"+id+"|"+sender).toByteArray(Charsets.UTF_8))
        return hex(nonce+c.doFinal(text.toByteArray(Charsets.UTF_8)))
    }
    fun open(chat:LiveChat,id:String,sender:String,encrypted:String):String=try{
        val b=bytes(encrypted);require(b.size>=29)
        val c=Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.DECRYPT_MODE,SecretKeySpec(chat.key,"AES"),GCMParameterSpec(128,b.copyOfRange(0,12)))
        c.updateAAD((chat.id+"|"+id+"|"+sender).toByteArray(Charsets.UTF_8))
        String(c.doFinal(b.copyOfRange(12,b.size)),Charsets.UTF_8)
    }catch(e:Exception){"Unable to verify or decrypt message"}
}
