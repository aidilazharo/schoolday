package com.schoolday.app

import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec

// Exactly one private metadata cache per process. The app must call retire on
// logout, account change, visibility loss, known membership change, or a server
// denial. A new process clears the old derived cache before accepting a grant.
// The cached metadata is not a bearer credential or a live Room.
internal class JoinedRoomMetadataSession(private val storage:JoinStorage,
    private val alias:String="schoolday-joined-room-metadata-v1") {
    internal class Request internal constructor(val owner:JoinedMetadataOwner,
        val started:JoinedMetadataClock,val known:List<String>)
    private val name="$alias.bin"
    private var owner:JoinedMetadataOwner?=null
    private var pending:Request?=null
    private var grant:JoinedMetadataGrant?=null
    private var storedRevision:String?=null
    private var clean=false
    private var lastOwner:JoinedMetadataOwner?=null
    private var lastIssued:Long?=null

    init { retire() }

    private fun encode(value:JoinedMetadataGrant):ByteArray {
        val o=value.owner
        val rows=JSONArray()
        value.entries.forEach { e ->
            val r=e.room
            rows.put(JSONObject().put("revision",e.revision).put("room",JSONObject()
                .put("id",r.id).put("name",r.name).put("kind",r.kind).put("institutionId",r.institutionId)
                .put("institutionName",r.institutionName).put("institutionKind",r.institutionKind)
                .put("logoKey",r.logoKey?:JSONObject.NULL)))
        }
        return JSONObject().put("owner",JSONObject().put("base",o.base).put("account",o.account)
            .put("sessionExpiry",o.sessionExpiry).put("instance",o.instance))
            .put("scope",value.scope).put("issuedAt",value.issuedAt).put("wall",value.received.wall)
            .put("mono",value.received.mono).put("deadlineWall",value.deadlineWall).put("deadlineMono",value.deadlineMono)
            .put("entries",rows).toString().toByteArray(Charsets.UTF_8).also{require(it.size<=262116)}
    }

    private fun aad(revision:String):ByteArray="$name:$revision".toByteArray(Charsets.UTF_8)

    private fun matchesDisk(value:JoinedMetadataGrant):Boolean=runCatching{
        val revision=checkNotNull(storedRevision)
        val bytes=checkNotNull(storage.read(name));require(bytes.size in 29..262144)
        val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE,checkNotNull(storage.key(alias,false)),GCMParameterSpec(128,bytes,0,12))
        cipher.updateAAD(aad(revision))
        MessageDigest.isEqual(encode(value),cipher.doFinal(bytes,12,bytes.size-12))
    }.getOrDefault(false)

    // Clear memory before touching I/O. If cleanup cannot be confirmed the
    // cache cannot accept a request until a later successful cleanup.
    @Synchronized fun retire():Boolean {
        pending=null;grant=null;owner=null;storedRevision=null
        val erased=runCatching{storage.retire(alias);storage.key(alias,false)==null}.getOrDefault(false)
        val removed=runCatching{storage.delete(name)}.getOrDefault(false)
        clean=erased&&removed
        return clean
    }

    @Synchronized fun begin(current:JoinedMetadataOwner,now:JoinedMetadataClock):Request? {
        if(owner!=current||!clean){
            if(!retire())return null
            owner=current
        }
        if(lastOwner!=current){lastOwner=current;lastIssued=null}
        val value=grant
        if(value!=null&&(!JoinedRoomMetadataPolicy.usable(current,value,now)||!matchesDisk(value))){
            if(!retire())return null
            owner=current
        }
        return Request(current,now,JoinedRoomMetadataPolicy.known(current,grant,now)).also{pending=it}
    }

    @Synchronized fun accept(request:Request,wire:JSONObject,current:JoinedMetadataOwner,now:JoinedMetadataClock):Boolean {
        if(pending!==request||owner!=current||request.owner!=current)return false
        pending=null
        if(!clean){retire();return false}
        val previous=grant
        if(previous!=null&&!matchesDisk(previous)){retire();return false}
        val next=JoinedRoomMetadataPolicy.apply(current,previous,wire,request.started,now)
        if(next==null||(lastOwner==current&&lastIssued?.let{next.issuedAt<=it}==true)){retire();return false}
        val result=runCatching{
            val revision=java.util.UUID.randomUUID().toString()
            val cipher=Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE,checkNotNull(storage.key(alias,previous==null)))
            require(cipher.iv.size==12)
            cipher.updateAAD(aad(revision))
            storage.write(name,cipher.iv+cipher.doFinal(encode(next)))
            storedRevision=revision;check(matchesDisk(next))
            grant=next;lastOwner=current;lastIssued=next.issuedAt;true
        }.getOrDefault(false)
        if(!result)retire()
        return result
    }

    // Only transport loss preserves a still-valid, locally authenticated cache.
    // HTTP, malformed response or known revocation must call retire instead.
    @Synchronized fun transportFailure(request:Request,current:JoinedMetadataOwner,now:JoinedMetadataClock):Boolean {
        if(pending!==request||owner!=current||request.owner!=current)return false
        pending=null
        val value=grant?:return false
        if(!JoinedRoomMetadataPolicy.usable(current,value,now)||!matchesDisk(value)){retire();return false}
        return true
    }

    @Synchronized fun visible(current:JoinedMetadataOwner,now:JoinedMetadataClock):List<JoinedRoomMetadata> {
        if(owner!=current){retire();return emptyList()}
        val value=grant?:return emptyList()
        if(!JoinedRoomMetadataPolicy.usable(current,value,now)||!matchesDisk(value)){retire();return emptyList()}
        return JoinedRoomMetadataPolicy.visible(current,value,now)
    }
}
