package com.schoolday.app

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class JoinedRoomMetadataTest {
    private val owner = JoinedMetadataOwner("https://example.invalid", "fixture", 500_000, "process-a")
    private fun clock(delta:Long) = JoinedMetadataClock(100_000+delta, 10_000+delta)
    private val a = "a".repeat(64)
    private val b = "b".repeat(64)
    private val scope = "c".repeat(64)
    private fun room(id:String="room-a") = JSONObject().put("id",id).put("name","Fixture room")
        .put("kind","class").put("institutionId","school-a").put("institutionName","Fixture school")
        .put("institutionKind","school").put("logoKey",JSONObject.NULL)
    private fun entry(rev:String=a,id:String="room-a")=JSONObject().put("revision",rev).put("room",room(id))
    private fun wire(issued:Long=100_000, order:List<String> = listOf(a), upserts:List<JSONObject> = listOf(entry()),
                     tombstones:List<String> = emptyList(), sessionScope:String=scope) = JSONObject()
        .put("schema",1).put("account",owner.account).put("scope",sessionScope).put("issuedAt",issued)
        .put("serverTime",issued+10).put("expiresAt",issued+75_000)
        .put("order",JSONArray(order)).put("upserts",JSONArray(upserts)).put("tombstones",JSONArray(tombstones))
    private fun first() = requireNotNull(JoinedRoomMetadataPolicy.apply(owner,null,wire(),clock(0),clock(1_000)))

    @Test fun grantIsBoundToProcessAccountAndBothClocks() {
        val first=first()
        assertEquals(listOf("room-a"), JoinedRoomMetadataPolicy.visible(owner,first,clock(2_000)).map{it.id})
        assertTrue(JoinedRoomMetadataPolicy.visible(owner.copy(instance="process-b"),first,clock(2_000)).isEmpty())
        assertTrue(JoinedRoomMetadataPolicy.visible(owner.copy(account="other"),first,clock(2_000)).isEmpty())
        assertTrue(JoinedRoomMetadataPolicy.visible(owner,first,clock(75_000)).isEmpty())
        assertTrue(JoinedRoomMetadataPolicy.visible(owner,first,JoinedMetadataClock(102_000,20_000)).isEmpty())
        assertTrue(JoinedRoomMetadataPolicy.visible(owner,first,clock(500)).isEmpty())
        val short=owner.copy(sessionExpiry=103_000)
        val bounded=requireNotNull(JoinedRoomMetadataPolicy.apply(short,null,wire(),clock(0),clock(1000)))
        assertTrue(JoinedRoomMetadataPolicy.visible(short,bounded,clock(3000)).isEmpty())
    }

    @Test fun deltasRequireExactTombstonesAndFreshScope() {
        val first=first()
        val next=wire(110_000,listOf(b),listOf(entry(b,"room-b")),listOf(a))
        val fresh=requireNotNull(JoinedRoomMetadataPolicy.apply(owner,first,next,clock(10_000),clock(11_000)))
        assertEquals(listOf("room-b"),JoinedRoomMetadataPolicy.visible(owner,fresh,clock(12_000)).map{it.id})
        assertNull(JoinedRoomMetadataPolicy.apply(owner,first,wire(110_000,listOf(b),listOf(entry(b,"room-b"))),clock(10000),clock(11000)))
        val retain=wire(110_000,listOf(a),emptyList(),emptyList(),"d".repeat(64))
        assertNull(JoinedRoomMetadataPolicy.apply(owner,first,retain,clock(10000),clock(11000)))
        val empty=wire(110_000,emptyList(),emptyList(),listOf(a))
        assertTrue(requireNotNull(JoinedRoomMetadataPolicy.apply(owner,first,empty,clock(10000),clock(11000))).entries.isEmpty())
    }

    @Test fun rejectsReplayDuplicateMalformedAndPrivateFields() {
        val first=first()
        assertNull(JoinedRoomMetadataPolicy.apply(owner,first,wire(),clock(10_000),clock(11_000)))
        val duplicate=wire(110_000,listOf(a,b),listOf(entry(b)),emptyList())
        assertNull(JoinedRoomMetadataPolicy.apply(owner,first,duplicate,clock(10_000),clock(11_000)))
        val private=wire().apply{getJSONArray("upserts").getJSONObject(0).getJSONObject("room").put("preview","private fixture")}
        assertNull(JoinedRoomMetadataPolicy.apply(owner,null,private,clock(0),clock(1000)))
        assertNull(JoinedRoomMetadataPolicy.apply(owner,null,wire().put("schema","1"),clock(0),clock(1000)))
        assertNull(JoinedRoomMetadataPolicy.apply(owner,null,wire().put("account","other"),clock(0),clock(1000)))
        assertNull(JoinedRoomMetadataPolicy.apply(owner,null,wire(),clock(0),clock(75_000)))
        assertNull(JoinedRoomMetadataPolicy.apply(owner,null,wire().put("expiresAt",180_000),clock(0),clock(1000)))
    }

    @Test fun knownRevisionsNeverLeakAcrossOwnersAndExpiredGrantCannotBeRetained() {
        val first=first()
        assertEquals(listOf(a),JoinedRoomMetadataPolicy.known(owner,first,clock(10_000)))
        assertTrue(JoinedRoomMetadataPolicy.known(owner.copy(account="another"),first,clock(10_000)).isEmpty())
        assertTrue(JoinedRoomMetadataPolicy.known(owner,first,clock(75_000)).isEmpty())
        val validDelta=wire(110_000,listOf(a,b),listOf(entry(b,"room-b")))
        val result=requireNotNull(JoinedRoomMetadataPolicy.apply(owner,first,validDelta,clock(10_000),clock(11_000)))
        assertEquals(listOf("room-a","room-b"),JoinedRoomMetadataPolicy.visible(owner,result,clock(12_000)).map{it.id})
        val expiredRetain=wire(180_000,listOf(a),emptyList())
        assertNull(JoinedRoomMetadataPolicy.apply(owner,first,expiredRetain,clock(80_000),clock(81_000)))
        val renew=wire(180_000)
        assertNotNull(JoinedRoomMetadataPolicy.apply(owner,first,renew,clock(80_000),clock(81_000)))
        val control=wire().apply{getJSONArray("upserts").getJSONObject(0).getJSONObject("room").put("name","Fixture\u200d")}
        assertNull(JoinedRoomMetadataPolicy.apply(owner,null,control,clock(0),clock(1000)))
    }
}
