package com.schoolday.app

import android.util.AtomicFile
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.*
import org.json.JSONObject
import org.json.JSONArray
import java.io.File
import java.io.ByteArrayOutputStream
import java.net.URL
import java.security.MessageDigest
import java.util.Base64
import javax.net.ssl.HttpsURLConnection
import com.google.crypto.tink.subtle.Ed25519Verify

internal object PracticeVault {
    private val fields=listOf("country","educationLevel","grade","subject","language","quizId")
    val topics=listOf("kindergarten/age-5/counting/ms-MY","primary/year-5/mathematics/ms-MY",
        "secondary/form-3/mathematics/en-MY","university/general/research-methods/en-MY")
    private fun hash(data:ByteArray)=MessageDigest.getInstance("SHA-256").digest(data).joinToString(""){"%02x".format(it.toInt() and 255)}
    private fun JSONObject.number(k:String):Long {
        val n=get(k)
        require(n is Int || n is Long)
        return getLong(k).also{require(it in 1L..9007199254740991L)}
    }
    private fun JSONArray.rows()=(0 until length()).map{getJSONObject(it)}
    private fun JSONObject.text(k:String)=(get(k) as String).also{require(it.isNotBlank())}
    private fun parse(data:ByteArray)=JSONObject(data.decodeToString(throwOnInvalidSequence=true))
    private fun decode(s:String)=Base64.getDecoder().decode(s)
    private fun encode(data:ByteArray)=Base64.getEncoder().encodeToString(data)

    internal fun verify(record:JSONObject,topic:String,pin:String,previous:JSONObject?,now:Long):JSONObject {
        val spki=decode(pin)
        require(spki.size==44 && encode(spki.copyOf(12))=="MCowBQYDK2VwAyEA")
        val bytes=decode(record.text("manifest"))
        val envelope=parse(decode(record.text("signature")))
        require(envelope.get("algorithm")=="Ed25519" && envelope.get("keyId")==hash(spki))
        Ed25519Verify(spki.copyOfRange(12,44)).verify(decode(envelope.text("signature")),bytes)
        val index=parse(bytes)
        require(index.number("schemaVersion")==2L && index.get("signing")=="Ed25519")
        val policy=index.number("policyVersion")
        val expires=index.number("expiresAt")
        require(now>=0 && now<expires && expires<=8640000000000000L)
        val id="MY-"+topic.substringAfter('/').replace('/','-')
        val entry=index.getJSONArray("entries").rows().single{it.opt("quizId")==id}
        val version=entry.number("version")
        val path="/v1/quizzes/MY/$topic/v$version.json"
        val entries=index.getJSONArray("entries").rows()
        require(entry.get("path")==path && entry.get("kind")=="quiz" && entries.count{it.opt("path")==path}==1)
        val body=decode(record.text("artifact"))
        val digest=hash(body)
        require(body.size.toLong()==entry.number("bytes") && digest==entry.get("sha256"))
        val q=parse(body)
        val values=listOf("MY")+topic.split('/')+id
        fields.forEachIndexed{i,k->require(entry.get(k)==values[i] && q.get(k)==values[i])}
        require(q.number("version")==version && q.number("schemaVersion")==1L && q.get("mode")=="practice" && q.get("rewardPoints")==0)
        q.text("title")
        val age=q.getJSONObject("ageRange")
        require(age.number("min") in 3L..age.number("max") && age.number("max")<=120)
        val questions=q.getJSONArray("questions").rows()
        val valid=Regex("[A-Za-z0-9_-]+")
        require(questions.size in 1..500 && questions.map{it.text("id")}.distinct().size==questions.size)
        for(item in questions){
            require(item.get("type")=="multiple_choice" && valid.matches(item.text("id")))
            item.text("question");item.text("explanation")
            val choices=item.getJSONArray("options").rows().map{it.text("text");it.text("id")}
            require(choices.size in 2..6 && choices.distinct()==choices && choices.all{valid.matches(it)} && item.text("correctAnswer") in choices)
        }
        if(previous!=null){
            require(previous.get("topic")==topic && policy>=previous.number("policy") && version>=previous.number("version"))
            require(version!=previous.number("version") || digest==previous.get("digest"))
        }
        val mark=JSONObject().put("topic",topic).put("version",version).put("digest",digest).put("policy",policy)
        if(record.has("mark")){
            val saved=record.getJSONObject("mark")
            require(listOf("topic","digest","version","policy").all{saved.get(it).toString()==mark.get(it).toString()})
        }
        record.put("mark",mark)
        return q
    }

    private fun fetch(url:String,limit:Int=2097152):ByteArray {
        val conn=URL(url).openConnection() as HttpsURLConnection
        try {
            conn.instanceFollowRedirects=false
            conn.useCaches=false
            conn.connectTimeout=10000
            conn.readTimeout=15000
            require(conn.responseCode==200 && conn.url.toString()==url)
            return conn.inputStream.use{stream->
                val out=ByteArrayOutputStream()
                val buffer=ByteArray(8192)
                while(true){
                    val size=stream.read(buffer)
                    if(size<0)break
                    require(out.size()+size<=limit)
                    out.write(buffer,0,size)
                }
                out.toByteArray()
            }
        } finally {conn.disconnect()}
    }

    fun open(dir:File,session:String,topic:String,online:Boolean):JSONObject {
        val host=BuildConfig.SCHOOLDAY_API_URL
        val pin=BuildConfig.QUIZ_SPKI
        require(host.matches(Regex("https://[a-zA-Z0-9.-]+")) && session.isNotBlank() && pin.isNotBlank() && topic in topics)
        val file=AtomicFile(File(dir,"practice-v2-"+hash("$host:$session:$topic".toByteArray())))
        val candidate=if(online){
            val manifest=fetch("$host/v1/manifest.json")
            val id="MY-"+topic.substringAfter('/').replace('/','-')
            val version=parse(manifest).getJSONArray("entries").rows().single{it.opt("quizId")==id}.number("version")
            JSONObject().put("manifest",encode(manifest)).put("signature",encode(fetch("$host/v1/manifest.sig.json",1024)))
                .put("artifact",encode(fetch("$host/v1/quizzes/MY/$topic/v$version.json")))
        }else null
        return synchronized(this){
            val old=if(file.baseFile.exists() || File(file.baseFile.path+".bak").exists())parse(file.readFully()) else null
            val previous=old?.getJSONObject("mark")
            val quiz=verify(candidate?:requireNotNull(old),topic,pin,previous,System.currentTimeMillis())
            if(candidate!=null){
                val output=file.startWrite()
                try{output.write(candidate.toString().toByteArray());file.finishWrite(output)}
                catch(e:Exception){file.failWrite(output);throw e}
                require(parse(file.readFully()).getJSONObject("mark").toString()==candidate.getJSONObject("mark").toString())
            }
            quiz
        }
    }
}

@Composable internal fun OfflinePractice(session:String) {
    if(BuildConfig.QUIZ_SPKI.isBlank())return
    key(session){
        val scope=rememberCoroutineScope()
        val dir=LocalContext.current.noBackupFilesDir
        var topic by remember{mutableStateOf(PracticeVault.topics.first())}
        var quiz by remember{mutableStateOf<JSONObject?>(null)}
        var busy by remember{mutableStateOf(false)}
        var message by remember{mutableStateOf("")}
        var index by remember{mutableIntStateOf(0)}
        fun load(online:Boolean,answer:String?=null){
            if(busy)return
            busy=true
            scope.launch{
                try{
                    val fresh=withContext(Dispatchers.IO){PracticeVault.open(dir,session,topic,online)}
                    message=""
                    if(answer!=null && quiz?.getLong("version")==fresh.getLong("version")){
                        val item=fresh.getJSONArray("questions").getJSONObject(index)
                        val correct=answer==item.getString("correctAnswer")
                        message=(if(correct)"Correct. " else "Try again. ")+item.getString("explanation")
                        if(correct)index++
                    }else index=0
                    quiz=fresh
                }catch(e:CancellationException){throw e}
                catch(_:Exception){quiz=null;message="Verified quiz unavailable. Reconnect and download again."}
                finally{busy=false}
            }
        }
        Text("Offline practice · no points")
        PracticeVault.topics.forEach{t->
            TextButton(enabled=!busy,onClick={topic=t;quiz=null;message=""}){Text((if(t==topic)"✓ " else "")+t.substringAfter('/').replace("/"," · "))}
        }
        Button(enabled=!busy,onClick={load(true)}){Text("Download quiz")}
        OutlinedButton(enabled=!busy,onClick={load(false)}){Text("Open offline")}
        Text(if(busy)"Verifying…" else message)
        quiz?.let{q->
            Text(q.getString("title"))
            val item=q.getJSONArray("questions").optJSONObject(index)
            if(item==null)Text("Practice complete") else {
                Text(item.getString("question"))
                val options=item.getJSONArray("options")
                for(i in 0 until options.length()){
                    val choice=options.getJSONObject(i)
                    Button(enabled=!busy,onClick={load(false,choice.getString("id"))}){Text(choice.getString("text"))}
                }
            }
        }
    }
}
