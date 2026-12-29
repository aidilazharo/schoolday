package com.schoolday.app

import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import org.junit.Assert.*
import org.junit.Test

class SessionAssessmentScoresTest {
    private val files=mutableMapOf<String,ByteArray>()
    private val keys=mutableMapOf<String,SecretKey>()
    private val legacy=mutableMapOf<String,String>()
    private var failWrite=false
    private val storage=object:JoinStorage {
        override fun read(name:String)=files[name]
        override fun write(name:String,bytes:ByteArray){check(!failWrite);files[name]=bytes}
        override fun delete(name:String):Boolean {files.remove(name);return true}
        override fun key(alias:String,create:Boolean)=if(create)keys.getOrPut(alias){KeyGenerator.getInstance("AES").apply{init(256)}.generateKey()}else keys[alias]
        override fun retire(alias:String){keys.remove(alias)}
    }
    private val store=SessionAssessmentScores(storage)
    private fun remove(token:String):Boolean {legacy.remove(token);return true}
    private fun read(token:String,source:SessionAssessmentScores=store)=source.read(token,{legacy[token]},{remove(token)})
    private fun save(token:String,key:String,score:Int)=store.save(token,key,score,{legacy[token]},{remove(token)})

    @Test fun encryptMigrateIsolateLogoutAndLateWrite(){
        legacy["a"]="{\"1:Private subject\":80}"
        failWrite=true
        assertTrue(runCatching{read("a")}.isFailure)
        assertTrue(legacy.containsKey("a"))
        failWrite=false
        assertEquals(80,read("a").getInt("1:Private subject"))
        assertFalse(legacy.containsKey("a"))
        save("a","2:Math",20)
        save("b","2:Math",60)
        assertTrue(files.values.none{it.decodeToString().contains("Private subject")})
        val restarted=SessionAssessmentScores(storage)
        assertEquals(20,read("a",restarted).getInt("2:Math"))
        assertEquals(60,read("b",restarted).getInt("2:Math"))
        assertTrue(store.clear("a"){remove("a")})
        assertEquals(1,keys.size)
        assertTrue(runCatching{save("a","2:Math",99)}.isFailure)
        assertEquals(0,read("a",SessionAssessmentScores(storage)).length())
        assertEquals(60,read("b").getInt("2:Math"))
    }
    @Test fun tamperAndMissingKeyFailClosed(){
        save("a","1:Math",10)
        val original=files.values.single().copyOf()
        files.values.single()[17]=files.values.single()[17].inc()
        assertTrue(runCatching{read("a")}.isFailure)
        assertTrue(runCatching{save("a","1:Math",99)}.isFailure)
        original.copyInto(files.values.single())
        keys.clear()
        assertTrue(runCatching{read("a")}.isFailure)
        assertTrue(runCatching{save("a","1:Math",99)}.isFailure)
        assertTrue(keys.isEmpty())
        assertArrayEquals(original,files.values.single())
    }
    @Test fun failedKeyAccessRecoversOriginalAndRetirementSurvivesProcessRestart(){
        save("a","1:Math",57)
        val original=files.values.single().copyOf()
        val deviceKeys=keys.toMap()
        keys.clear()
        assertTrue(runCatching{save("a","1:Math",0)}.isFailure)
        assertTrue(keys.isEmpty())
        assertArrayEquals(original,files.values.single())
        keys.putAll(deviceKeys)
        assertEquals(57,read("a",SessionAssessmentScores(storage)).getInt("1:Math"))
        assertTrue(store.clear("a"){true})
        val restarted=SessionAssessmentScores(storage)
        var replayed=false
        assertTrue(runCatching{restarted.save("a","1:Math",100,{replayed=true;null},{true})}.isFailure)
        assertFalse(replayed)
        assertTrue(keys.isEmpty())
        assertEquals(87,restarted.save("replacement","1:Math",87,{null},{true}).getInt("1:Math"))
    }
    @Test fun legacyArchiveBindsSurvivesRestartAndRetiresOnlyChosenKey(){
        val archive=LegacyAssessmentArchive(storage)
        val a=archive.seal("a","fictional subject")
        val b=archive.seal("b","other subject")
        assertFalse(a.decodeToString().contains("fictional"))
        assertTrue(runCatching{archive.open("b",a)}.isFailure)
        assertEquals("fictional subject",LegacyAssessmentArchive(storage).open("a",a))
        archive.retire("a")
        assertTrue(runCatching{archive.open("a",a)}.isFailure)
        assertEquals("other subject",archive.open("b",b))
        b[14]=b[14].inc()
        assertTrue(runCatching{archive.open("b",b)}.isFailure)
    }
}
