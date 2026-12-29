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
        val marker="$alias.retired"
        fun revoked()=storage.read(marker)!=null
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
            check(scope !in retired && !revoked())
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
            if(revoked())return JSONObject()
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
            // Only finish an interrupted promotion when the old values match.
            legacy()?.let { raw ->
                val old=parse(raw.toByteArray())
                if(old.length()==value.length() && old.keys().asSequence().all{value.opt(it)==old.get(it)})
                    check(removeLegacy())
            }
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
        val marked=runCatching{storage.write(record.marker,byteArrayOf(1))}.isSuccess
        val keyRemoved=runCatching{storage.retire(record.alias)}.isSuccess
        val fileRemoved=runCatching{storage.delete(record.name)}.getOrDefault(false)
        val oldRemoved=runCatching{removeLegacy()}.getOrDefault(false)
        return marked&&keyRemoved&&fileRemoved&&oldRemoved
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
    private const val sealed="legacy-assessment-v1"
    private fun scope(token:String)="assessment-"+MessageDigest.getInstance("SHA-256").digest(token.toByteArray())
        .joinToString(""){"%02x".format(it.toInt() and 255)}
    private fun archive(context:Context)=LegacyAssessmentArchive(DeviceJoinStorage(context.noBackupFilesDir))
    private fun protect(context:Context,name:String) {
        val prefs=context.getSharedPreferences(name,Context.MODE_PRIVATE)
        val raw=prefs.getString("scores",null)?:return
        val vault=archive(context)
        val encoded=prefs.getString(sealed,null)?:android.util.Base64.encodeToString(vault.seal(name,raw),android.util.Base64.NO_WRAP)
        check(vault.open(name,android.util.Base64.decode(encoded,android.util.Base64.NO_WRAP))==raw)
        // One AtomicFile preference commit replaces the representation, keeping the public pack.
        check(prefs.edit().putString(sealed,encoded).remove("scores").commit())
    }
    private fun names(context:Context):Set<String> {
        val directory=java.io.File(context.applicationInfo.dataDir,"shared_prefs")
        if(!directory.exists())return emptySet()
        return checkNotNull(directory.list()).map{it.removeSuffix(".bak").removeSuffix(".xml")}
            .filter{it.matches(Regex("assessment-[a-f0-9]{64}"))}.toSet()
    }
    @Synchronized fun protectAll(context:Context) {
        val outcomes=names(context).map{runCatching{protect(context,it)}}
        outcomes.forEach{it.getOrThrow()}
    }
    @Synchronized fun removeUnassigned(context:Context,token:String) {
        protectAll(context)
        for(name in names(context)-scope(token)){
            val prefs=context.getSharedPreferences(name,Context.MODE_PRIVATE)
            if(!prefs.contains(sealed))continue
            archive(context).retire(name)
            check(prefs.edit().remove(sealed).commit())
        }
    }
    private fun source(context:Context,token:String):String? {
        val name=scope(token)
        protect(context,name)
        val encoded=prefs(context,token).getString(sealed,null)?:return null
        return archive(context).open(name,android.util.Base64.decode(encoded,android.util.Base64.NO_WRAP))
    }
    private fun migrated(context:Context,token:String):Boolean {
        val result=prefs(context,token).edit().remove(sealed).commit()
        if(result)archive(context).retire(scope(token))
        return result
    }
    @Synchronized fun read(context:Context,token:String):JSONObject =
        store(context).read(token,{source(context,token)},{migrated(context,token)})
    @Synchronized fun save(context:Context,token:String,label:String,score:Int):JSONObject =
        store(context).save(token,label,score,{source(context,token)},{migrated(context,token)})
    @Synchronized fun clear(context:Context,token:String):Boolean = runCatching {
        store(context).clear(token){protect(context,scope(token));true}
    }.getOrDefault(false)
}

// No API accepts a legacy account ID as an active score. Only the exact token
// digest can promote a quarantined value into a working session.
internal class LegacyAssessmentArchive(private val storage:JoinStorage) {
    private fun alias(name:String)="schoolday-legacy-$name"
    fun seal(name:String,raw:String):ByteArray {
        val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE,checkNotNull(storage.key(alias(name),true)))
        require(cipher.iv.size==12)
        cipher.updateAAD(name.toByteArray())
        return cipher.iv+cipher.doFinal(raw.toByteArray())
    }
    fun open(name:String,bytes:ByteArray):String {
        require(bytes.size>=28)
        val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE,checkNotNull(storage.key(alias(name),false)),GCMParameterSpec(128,bytes,0,12))
        cipher.updateAAD(name.toByteArray())
        return cipher.doFinal(bytes,12,bytes.size-12).decodeToString(throwOnInvalidSequence=true)
    }
    fun retire(name:String)=storage.retire(alias(name))
}
