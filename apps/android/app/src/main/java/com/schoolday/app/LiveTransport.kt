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

internal data class LiveSession(val token:String,val id:String,val name:String,val email:String)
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
    suspend fun request(path:String,body:JSONObject?=null,token:String?=null):JSONObject=withContext(Dispatchers.IO){
        require(configured()){"Account service is not configured."}
        val con=URL(base+path).openConnection() as HttpsURLConnection
        try {
            con.connectTimeout=20000;con.readTimeout=20000;con.instanceFollowRedirects=false;con.useCaches=false
            con.requestMethod=if(body==null)"GET" else "POST"
            if(token!=null)con.setRequestProperty("Authorization","Bearer "+token)
            if(body!=null){con.doOutput=true;con.setRequestProperty("Content-Type","application/json");con.outputStream.use{it.write(body.toString().toByteArray(Charsets.UTF_8))}}
            val status=con.responseCode
            val stream=if(status in 200..299)con.inputStream else con.errorStream
            val raw=stream?.bufferedReader(Charsets.UTF_8)?.use{it.readText()} ?: "{}"
            val v=JSONObject(raw)
            if(status !in 200..299)throw IllegalStateException(v.optString("error","Request failed"))
            v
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
