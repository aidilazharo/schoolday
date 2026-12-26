package com.schoolday.app
import android.content.Context
import android.util.AtomicFile
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest

// Public catalogue only. Never store membership, chat content or credentials here.
internal object InstitutionDirectoryCache {
    // Display only. Never use the bundle as a negotiated version or a cache write.
    fun forSearch(context:Context, pack:JSONObject?):JSONObject =
        searchPack(pack) { RegistrationPresentation.bundled(context) }

    fun registrationRows(context:Context, pack:JSONObject?):List<JSONObject> {
        val rows=forSearch(context,pack).getJSONArray("institutions")
        return (0 until rows.length()).map { rows.getJSONObject(it) }
    }

    internal fun searchPack(pack:JSONObject?, bundle:()->List<JSONObject>):JSONObject {
        if(pack != null && pack.optString("coverage") != "featured-only") return pack
        val rows=linkedMapOf<String,JSONObject>()
        pack?.getJSONArray("institutions")?.let { featured ->
            for(i in 0 until featured.length()){
                val item=featured.getJSONObject(i)
                rows[item.getString("id")]=item
            }
        }
        for(item in bundle()) rows.getOrPut(item.getString("id")){item}
        return JSONObject().put("coverage","local").put("institutions",org.json.JSONArray(rows.values))
    }

    const val refreshMs=86400000L
    private const val maxBytes=20*1024*1024
    data class Snapshot(val pack:JSONObject,val checkedAt:Long,val commitId:String?=null)
    data class Revision(val version:String,val checkedAt:Long,val commitId:String?)
    fun revision(value:Snapshot?):Revision?=value?.let{Revision(it.pack.getString("version"),it.checkedAt,it.commitId)}
    private fun file(context:Context):AtomicFile {
        val scope=MessageDigest.getInstance("SHA-256").digest(BuildConfig.SCHOOLDAY_API_URL.toByteArray()).take(8).joinToString(""){"%02x".format(it.toInt() and 255)}
        return AtomicFile(File(context.noBackupFilesDir,"institutions-my-"+scope+".json"))
    }
    // JSONObject getString/getInt can coerce values. Require actual types and
    // return only the documented public display fields, never raw extras.
    internal fun project(p:JSONObject):JSONObject?=runCatching{
        require(p.opt("schemaVersion") is Number && (p.get("schemaVersion") as Number).toDouble()==1.0 && p.opt("country")=="MY")
        val version=p.opt("version") as? String ?: error("version")
        val coverage=p.opt("coverage") as? String ?: error("coverage")
        require(version.matches(Regex("[a-f0-9]{16}"))&&coverage in setOf("featured-only","bundled-snapshot","imported-snapshot"))
        val rows=p.getJSONArray("institutions");require(rows.length() in 1..31000)
        val ids=HashSet<String>();val clean=org.json.JSONArray()
        for(i in 0 until rows.length()){
            val r=rows.getJSONObject(i)
            val id=r.opt("id") as? String ?: error("id")
            val name=r.opt("name") as? String ?: error("name")
            val kind=r.opt("kind") as? String ?: error("kind")
            val level=r.opt("level") as? String ?: error("level")
            val featured=r.opt("featured") as? Boolean ?: error("featured")
            require(id.matches(Regex("[a-zA-Z0-9_-]{1,100}"))&&ids.add(id)&&name.isNotBlank()&&name.length<=160&&kind in setOf("school","university","college","kindergarten")&&level in setOf("primary","secondary","higher","preschool","other"))
            val item=JSONObject().put("id",id).put("name",name).put("kind",kind).put("level",level).put("featured",featured)
            for(key in listOf("state","code","canonicalName"))if(r.has(key)){
                val v=r.opt(key) as? String ?: error(key);require(v.length<=160);item.put(key,v)
            }
            clean.put(item)
        }
        JSONObject().put("schemaVersion",1).put("country","MY").put("version",version).put("coverage",coverage).put("institutions",clean)
    }.getOrNull()
    fun valid(p:JSONObject):Boolean=project(p)!=null
    internal fun decode(raw:ByteArray):Snapshot?=runCatching{
        require(raw.size<=maxBytes)
        val data=JSONObject(String(raw,Charsets.UTF_8));val pack=requireNotNull(project(data.getJSONObject("pack")))
        val timestamp=data.get("checkedAt");require(timestamp is Int || timestamp is Long)
        val checkedAt=(timestamp as Number).toLong();require(checkedAt>=0)
        val commitId=if(data.has("commitId"))data.opt("commitId") as? String ?: error("commit ID") else null
        require(commitId==null || commitId.matches(Regex("[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}")))
        Snapshot(pack,checkedAt,commitId)
    }.getOrNull()
    private fun encode(snapshot:Snapshot):ByteArray = JSONObject().put("pack",snapshot.pack).put("checkedAt",snapshot.checkedAt).apply{
        snapshot.commitId?.let{put("commitId",it)}
    }.toString().toByteArray(Charsets.UTF_8).also{require(it.size<=maxBytes)}
    private fun persist(target:AtomicFile, data:ByteArray){
        val stream=target.startWrite()
        try{stream.write(data);target.finishWrite(stream)}catch(e:Exception){target.failWrite(stream);throw e}
    }
    @Synchronized fun read(context:Context):Snapshot?{
        val target=file(context)
        val raw=runCatching{target.readFully()}.getOrNull() ?: return null
        val snapshot=decode(raw)
        if(snapshot==null){runCatching{target.delete()};return null}
        // Rewrite the existing public cache, preserving the revision and time.
        // If a scrub cannot be committed, remove only this derived public cache.
        runCatching{val clean=encode(snapshot);if(!raw.contentEquals(clean))persist(target,clean)}.onFailure{runCatching{target.delete()}}
        return snapshot
    }
    internal fun accept(current:Snapshot?,observed:Revision?,next:JSONObject):Boolean{
        val stale=revision(current)!=observed
        val downgrade=current!=null&&current.pack.optString("coverage")!="featured-only"&&next.optString("coverage")=="featured-only"
        val promotion=current?.pack?.optString("coverage")=="featured-only"&&next.optString("coverage")!="featured-only"
        return !downgrade&&(!stale||promotion)
    }
    // Return the winning sanitized pack, not a late response rejected by the cache.
    @Synchronized fun write(context:Context,pack:JSONObject,observed:Snapshot?):Pair<JSONObject,Boolean>{
        val clean=requireNotNull(project(pack))
        val current=read(context)
        if(!accept(current,revision(observed),clean))return (current?.pack ?: clean) to (current!=null)
        val snapshot=Snapshot(clean,System.currentTimeMillis(),java.util.UUID.randomUUID().toString())
        return clean to runCatching{persist(file(context),encode(snapshot));true}.getOrDefault(false)
    }
}
