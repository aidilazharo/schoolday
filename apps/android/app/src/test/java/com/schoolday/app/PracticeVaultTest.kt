package com.schoolday.app

import org.json.JSONObject
import org.junit.Test
import org.junit.Assert.*
import java.security.KeyPairGenerator
import java.security.MessageDigest
import java.security.Signature
import java.util.Base64

class PracticeVaultTest {
    private val pair=KeyPairGenerator.getInstance("Ed25519").generateKeyPair()
    private val topic=PracticeVault.topics.first()
    private fun encode(data:ByteArray)=Base64.getEncoder().encodeToString(data)
    private val pin=encode(pair.public.encoded)
    private fun hash(data:ByteArray)=MessageDigest.getInstance("SHA-256").digest(data).joinToString(""){"%02x".format(it.toInt() and 255)}
    private fun fixture(v:Int):JSONObject {
        val fields=""""country":"MY","educationLevel":"kindergarten","grade":"age-5","subject":"counting","language":"ms-MY","quizId":"MY-age-5-counting-ms-MY","version":$v"""
        val data="""{$fields,"schemaVersion":1,"title":"Practice","ageRange":{"min":5,"max":6},"mode":"practice","rewardPoints":0,
            "questions":[{"type":"multiple_choice","id":"q","question":"1+1","options":[{"id":"a","text":"2"},{"id":"b","text":"3"}],"correctAnswer":"a","explanation":"One plus one is two."}]}""".toByteArray()
        val manifest="""{"schemaVersion":2,"policyVersion":1,"expiresAt":100,"signing":"Ed25519","entries":[{$fields,
            "path":"/v1/quizzes/MY/$topic/v$v.json","kind":"quiz","bytes":${data.size},"sha256":"${hash(data)}"}]}""".toByteArray()
        val signed=Signature.getInstance("Ed25519").run{initSign(pair.private);update(manifest);sign()}
        val envelope=JSONObject().put("algorithm","Ed25519").put("keyId",hash(pair.public.encoded)).put("signature",encode(signed))
        return JSONObject().put("manifest",encode(manifest)).put("signature",encode(envelope.toString().toByteArray())).put("artifact",encode(data))
    }
    @Test fun signedMigrationAndReopen(){
        val record=fixture(2)
        assertEquals("Practice",PracticeVault.verify(record,topic,pin,null,99).getString("title"))
        val mark=record.getJSONObject("mark")
        assertEquals(2,PracticeVault.verify(JSONObject(record.toString()),topic,pin,mark,99).getInt("version"))
        assertThrows(Exception::class.java){PracticeVault.verify(fixture(1),topic,pin,mark,99)}
        assertThrows(Exception::class.java){PracticeVault.verify(record,topic,pin,mark,100)}
        assertThrows(Exception::class.java){PracticeVault.verify(record,topic,"",mark,99)}
        assertThrows(Exception::class.java){PracticeVault.verify(record,PracticeVault.topics.last(),pin,mark,99)}
        assertThrows(Exception::class.java){PracticeVault.verify(record,topic,PracticeVaultTest().pin,mark,99)}
        assertThrows(Exception::class.java){PracticeVault.verify(record.put("artifact","e30="),topic,pin,mark,99)}
    }
}
