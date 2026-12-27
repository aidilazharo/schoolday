package com.schoolday.app

import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class JoinedRoomMetadataSessionTest {
    private class Memory:JoinStorage {
        var bytes:ByteArray?=null
        var key:SecretKey?=null
        var failRetire=false
        override fun read(name:String)=bytes?.clone()
        override fun write(name:String,bytes:ByteArray){this.bytes=bytes.clone()}
        override fun delete(name:String):Boolean{bytes=null;return true}
        override fun key(alias:String,create:Boolean):SecretKey?{
            if(key==null&&create)key=KeyGenerator.getInstance("AES").apply{init(256)}.generateKey()
            return key
        }
        override fun retire(alias:String){check(!failRetire);key=null}
    }
    private val owner=JoinedMetadataOwner("https://example.invalid","test-account",500_000,"process-a")
    private fun clock(delta:Long)=JoinedMetadataClock(100_000+delta,10_000+delta)
    private val rev="a".repeat(64)
    private fun wire(issued:Long=100_000,account:String=owner.account)=JSONObject()
        .put("schema",1).put("account",account).put("scope","b".repeat(64)).put("issuedAt",issued)
        .put("serverTime",issued+1).put("expiresAt",issued+75_000).put("order",JSONArray(listOf(rev)))
        .put("tombstones",JSONArray()).put("upserts",JSONArray().put(JSONObject().put("revision",rev)
            .put("room",JSONObject().put("id","room-a").put("name","Private fixture room").put("kind","class")
                .put("institutionId","school-a").put("institutionName","Fixture school").put("institutionKind","school")
                .put("logoKey",JSONObject.NULL))))
    private fun seed(s:JoinedRoomMetadataSession) {
        assertTrue(s.accept(requireNotNull(s.begin(owner,clock(0))),wire(),owner,clock(1000)))
    }

    @Test fun ciphertextOnlyBoundToSessionAndRemovedOnColdRestart() {
        val m=Memory();val s=JoinedRoomMetadataSession(m);seed(s)
        assertNotNull(m.bytes);assertNotNull(m.key)
        assertFalse(requireNotNull(m.bytes).toString(Charsets.UTF_8).contains("Private fixture room"))
        assertEquals(listOf("room-a"),s.visible(owner,clock(2000)).map{it.id})
        val restarted=JoinedRoomMetadataSession(m)
        assertNull(m.bytes);assertNull(m.key)
        assertTrue(restarted.visible(owner.copy(instance="process-b"),clock(2000)).isEmpty())
    }

    @Test fun newerRequestLogoutExpiryAndTamperingCannotResurrect() {
        val m=Memory();val s=JoinedRoomMetadataSession(m);seed(s)
        val old=requireNotNull(s.begin(owner,clock(10000)))
        val newer=requireNotNull(s.begin(owner,clock(11000)))
        assertEquals(listOf(rev),newer.known)
        assertFalse(s.accept(old,wire(110000),owner,clock(12000)))
        assertTrue(s.transportFailure(newer,owner,clock(12000)))
        m.bytes!![m.bytes!!.lastIndex]=(m.bytes!!.last().toInt() xor 1).toByte()
        assertTrue(s.visible(owner,clock(13000)).isEmpty());assertNull(m.bytes);assertNull(m.key)
        val late=requireNotNull(s.begin(owner,clock(15000)));assertTrue(s.retire())
        assertFalse(s.accept(late,wire(115000),owner,clock(16000)))
        assertNull(m.key);assertNull(m.bytes)
        val fresh=requireNotNull(s.begin(owner,clock(20000)))
        assertTrue(s.accept(fresh,wire(120000),owner,clock(21000)))
        assertTrue(s.visible(owner,clock(95000)).isEmpty());assertNull(m.bytes);assertNull(m.key)
        val replay=requireNotNull(s.begin(owner,clock(96000)))
        assertFalse(s.accept(replay,wire(120000),owner,clock(97000)))
        assertNull(m.key);assertNull(m.bytes)
    }

    @Test fun failedCleanupDeniesNewRequestsAndAccountSwitchRetires() {
        val m=Memory();val s=JoinedRoomMetadataSession(m);seed(s)
        m.failRetire=true
        assertFalse(s.retire())
        assertNull(s.begin(owner,clock(10000)))
        assertTrue(s.visible(owner,clock(10000)).isEmpty())
        m.failRetire=false
        val request=requireNotNull(s.begin(owner,clock(10000)))
        assertTrue(s.accept(request,wire(110000),owner,clock(11000)))
        assertTrue(s.visible(owner.copy(account="other"),clock(12000)).isEmpty())
        assertNull(m.key);assertNull(m.bytes)
    }
}
