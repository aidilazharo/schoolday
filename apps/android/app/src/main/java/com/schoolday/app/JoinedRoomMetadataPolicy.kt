package com.schoolday.app

import org.json.JSONArray
import org.json.JSONObject
import java.util.Collections
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

// Metadata only: deliberately not a live Room, membership or authorization.
internal data class JoinedMetadataOwner(val base:String,val account:String,val sessionExpiry:Long,val instance:String)
internal data class JoinedMetadataClock(val wall:Long,val mono:Long)
internal data class JoinedRoomMetadata(val id:String,val name:String,val kind:String,val institutionId:String,
    val institutionName:String,val institutionKind:String,val logoKey:String?)
internal data class JoinedMetadataEntry(val revision:String,val room:JoinedRoomMetadata)
internal class JoinedMetadataGrant internal constructor(val owner:JoinedMetadataOwner,val scope:String,val issuedAt:Long,
    val received:JoinedMetadataClock,val deadlineWall:Long,val deadlineMono:Long,val entries:List<JoinedMetadataEntry>)

internal object JoinedRoomMetadataPolicy {
    private const val maxAge=75_000L
    private const val maxSafe=9_007_199_254_740_991L
    private const val limit=200
    private const val tolerance=2000L
    private val revision=Regex("[a-f0-9]{64}")
    private val roomId=Regex("[A-Za-z0-9_-]{1,100}")
    private val institutionId=Regex("[A-Za-z0-9_-]{1,160}")
    private val kinds=setOf("wall","class","course","club","research","staff","administration","support","standard","form","subject","faculty","department","programme","teacher","parent","alumni")
    private val institutions=setOf("kindergarten","school","university","college")
    private val logos=setOf("sk","smk","um")
    private fun exact(value:JSONObject,vararg keys:String) {
        require(value.length()==keys.size && keys.all{value.has(it)})
    }
    private fun string(value:Any?):String=value as? String ?: error("invalid field")
    private fun epoch(value:Any?):Long {
        require(value is Int || value is Long)
        return (value as Number).toLong().also{require(it in 0..maxSafe)}
    }
    private fun text(value:Any?,max:Int):String=string(value).also{
        require(it.isNotBlank()&&it.length<=max&&!Regex("[\\p{Cc}\\p{Cf}]").containsMatchIn(it))
    }
    private fun revision(value:Any?):String=string(value).also{require(revision.matches(it))}
    private fun revisions(raw:JSONArray):List<String>{
        require(raw.length()<=limit)
        return List(raw.length()){revision(raw.get(it))}.also{require(it.distinct().size==it.size)}
    }
    private fun room(r:JSONObject):JoinedRoomMetadata {
        exact(r,"id","name","kind","institutionId","institutionName","institutionKind","logoKey")
        val id=string(r.get("id")).also{require(roomId.matches(it))}
        val school=string(r.get("institutionId")).also{require(institutionId.matches(it))}
        val kind=string(r.get("kind")).also{require(it in kinds)}
        val schoolKind=string(r.get("institutionKind")).also{require(it in institutions)}
        val logo=if(r.isNull("logoKey"))null else string(r.get("logoKey")).also{require(it in logos)}
        return JoinedRoomMetadata(id,text(r.get("name"),120),kind,school,text(r.get("institutionName"),160),schoolKind,logo)
    }
    private fun validOwner(o:JoinedMetadataOwner)=o.base.isNotBlank()&&o.account.isNotBlank()&&o.account.length<=160&&o.instance.isNotBlank()&&o.sessionExpiry in 0..maxSafe
    private fun validClock(c:JoinedMetadataClock)=c.wall in 0..maxSafe&&c.mono in 0..maxSafe
    private fun elapsed(start:JoinedMetadataClock,end:JoinedMetadataClock):Long? {
        if(!validClock(start)||!validClock(end)||end.wall<start.wall||end.mono<start.mono)return null
        val wall=end.wall-start.wall
        val mono=end.mono-start.mono
        return if(abs(wall-mono)<=tolerance)max(wall,mono) else null
    }
    fun usable(owner:JoinedMetadataOwner,grant:JoinedMetadataGrant?,now:JoinedMetadataClock):Boolean=
        grant!=null&&validOwner(owner)&&grant.owner==owner&&elapsed(grant.received,now)!=null&&
            now.wall<owner.sessionExpiry&&now.wall<grant.deadlineWall&&now.mono<grant.deadlineMono
    fun visible(owner:JoinedMetadataOwner,grant:JoinedMetadataGrant?,now:JoinedMetadataClock):List<JoinedRoomMetadata> =
        if(usable(owner,grant,now))grant!!.entries.map{it.room} else emptyList()
    fun known(owner:JoinedMetadataOwner,grant:JoinedMetadataGrant?,now:JoinedMetadataClock):List<String> =
        if(usable(owner,grant,now))grant!!.entries.map{it.revision} else emptyList()

    // A caller must also compare its current session and request generation before
    // installing a result. Invalid responses clear rather than extend old grants.
    fun apply(owner:JoinedMetadataOwner,prior:JoinedMetadataGrant?,wire:JSONObject,start:JoinedMetadataClock,
              end:JoinedMetadataClock):JoinedMetadataGrant?=runCatching{
        require(validOwner(owner)&&elapsed(start,end)!=null&&end.wall<owner.sessionExpiry)
        exact(wire,"schema","account","scope","issuedAt","serverTime","expiresAt","order","upserts","tombstones")
        require(epoch(wire.get("schema"))==1L&&wire.get("account")==owner.account)
        val scope=revision(wire.get("scope"))
        val issued=epoch(wire.get("issuedAt"));val server=epoch(wire.get("serverTime"));val expires=epoch(wire.get("expiresAt"))
        require(server>=issued&&expires>server&&expires-issued<=maxAge)
        val ttl=min(expires-issued,owner.sessionExpiry-start.wall)
        require(ttl>0&&start.wall<=maxSafe-ttl&&start.mono<=maxSafe-ttl)
        val wall=start.wall+ttl;val mono=start.mono+ttl
        require(end.wall<wall&&end.mono<mono)
        if(prior?.owner==owner)require(start.wall>=prior.received.wall&&start.mono>=prior.received.mono&&issued>prior.issuedAt)
        val previous=prior.takeIf{usable(owner,it,start)}
        val known=previous?.entries.orEmpty().associateBy{it.revision}
        val order=revisions(wire.getJSONArray("order"));val wanted=order.toSet()
        val tombstones=revisions(wire.getJSONArray("tombstones"))
        val items=wire.getJSONArray("upserts");require(items.length()<=limit)
        val new=mutableMapOf<String,JoinedMetadataEntry>()
        for(i in 0 until items.length()){
            val raw=items.getJSONObject(i);exact(raw,"revision","room")
            val rev=revision(raw.get("revision"));require(rev in wanted&&rev !in new&&rev !in known)
            new[rev]=JoinedMetadataEntry(rev,room(raw.getJSONObject("room")))
        }
        val sameScope=previous?.scope==scope
        require(sameScope||order.none{it in known})
        require(tombstones.toSet()==known.keys.filter{it !in wanted}.toSet())
        val ids=mutableSetOf<String>()
        val entries=order.map{rev->
            val entry=new[rev] ?: (if(sameScope)known[rev] else null) ?: error("missing revision")
            require(ids.add(entry.room.id));entry
        }
        JoinedMetadataGrant(owner,scope,issued,end,wall,mono,Collections.unmodifiableList(entries))
    }.getOrNull()
}
