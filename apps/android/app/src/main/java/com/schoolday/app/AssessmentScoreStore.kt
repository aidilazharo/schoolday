package com.schoolday.app

import android.content.Context
import org.json.JSONObject
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec

// Only private scores are stored here; the public question pack is separate.
internal class SessionAssessmentScores(private val storage: JoinStorage) {
    private val retired = mutableSetOf<String>()
    private fun hash(token:String) = MessageDigest.getInstance("SHA-256").digest(token.toByteArray())
        .joinToString("") { "%02x".format(it.toInt() and 255) }

    private inner class Record(token:String) {
        val scope=hash(token)
        val alias="schoolday-assessment-scores-v1-$scope"
        val name="$alias.bin"
        fun parse(bytes:ByteArray):JSONObject {
            require(bytes.size in 2..65508)
            val value=JSONObject(bytes.decodeToString(throwOnInvalidSequence=true))
            require(value.length()<=256)
            for (key in value.keys()) {
                require(key.matches(Regex("[0-9]{1,2}:[^\\p{Cntrl}]{1,100}")))
                val score=value.get(key)
                require(score is Int && score in 0..100)
            }
            return value
        }
        fun persist(value:JSONObject) {
            check(scope !in retired)
            val bytes=value.toString().toByteArray()
            parse(bytes)
            val cipher=Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE,checkNotNull(storage.key(alias,storage.read(name)==null)))
            check(cipher.iv.size==12)
            cipher.updateAAD(name.toByteArray())
            storage.write(name,cipher.iv+cipher.doFinal(bytes))
        }
        fun load(legacy:()->String?,removeLegacy:()->Boolean):JSONObject {
            check(scope !in retired)
            val bytes=storage.read(name)
            if(bytes==null) {
                val raw=legacy()?:return JSONObject()
                val scores=parse(raw.toByteArray())
                persist(scores)
                check(removeLegacy())
                return scores
            }
            require(bytes.size in 30..65536)
            val cipher=Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE,checkNotNull(storage.key(alias,false)),GCMParameterSpec(128,bytes,0,12))
            cipher.updateAAD(name.toByteArray())
            val value=parse(cipher.doFinal(bytes,12,bytes.size-12))
            if(legacy()!=null)check(removeLegacy())
            return value
        }
    }
    @Synchronized fun read(token:String,legacy:()->String?,removeLegacy:()->Boolean):JSONObject =
        Record(token).load(legacy,removeLegacy)

    @Synchronized fun save(token:String,label:String,score:Int,legacy:()->String?,removeLegacy:()->Boolean):JSONObject {
        val record=Record(token)
        val updated=record.load(legacy,removeLegacy).put(label,score)
        record.persist(updated)
        return updated
    }

    @Synchronized fun clear(token:String,removeLegacy:()->Boolean):Boolean {
        val record=Record(token)
        retired.add(record.scope)
        val keyRemoved=runCatching{storage.retire(record.alias)}.isSuccess
        val fileRemoved=runCatching{storage.delete(record.name)}.getOrDefault(false)
        val oldRemoved=runCatching{removeLegacy()}.getOrDefault(false)
        return keyRemoved&&fileRemoved&&oldRemoved
    }
}

internal object LiveAssessmentScores {
    private var instance:SessionAssessmentScores?=null
    @Synchronized private fun store(context:Context)=instance
        ?:SessionAssessmentScores(DeviceJoinStorage(context.noBackupFilesDir)).also{instance=it}
    private fun prefs(context:Context,token:String):android.content.SharedPreferences {
        val hash=MessageDigest.getInstance("SHA-256").digest(token.toByteArray())
            .joinToString(""){"%02x".format(it.toInt() and 255)}
        return context.getSharedPreferences("assessment-$hash",Context.MODE_PRIVATE)
    }
    fun read(context:Context,token:String):JSONObject {
        val old=prefs(context,token)
        return store(context).read(token,{old.getString("scores",null)},{old.edit().remove("scores").commit()})
    }
    fun save(context:Context,token:String,label:String,score:Int):JSONObject {
        val old=prefs(context,token)
        return store(context).save(token,label,score,{old.getString("scores",null)},{old.edit().remove("scores").commit()})
    }
    fun clear(context:Context,token:String):Boolean = runCatching {
        store(context).clear(token){prefs(context,token).edit().remove("scores").commit()}
    }.getOrDefault(false)
}
