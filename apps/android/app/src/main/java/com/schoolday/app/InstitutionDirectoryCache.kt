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
    data class Snapshot(val pack:JSONObject,val checkedAt:Long)
    private fun file(context:Context):AtomicFile {
        val scope=MessageDigest.getInstance("SHA-256").digest(BuildConfig.SCHOOLDAY_API_URL.toByteArray()).take(8).joinToString(""){"%02x".format(it.toInt() and 255)}
        return AtomicFile(File(context.noBackupFilesDir,"institutions-my-"+scope+".json"))
    }
    fun valid(p:JSONObject):Boolean=runCatching{
        require(p.getInt("schemaVersion")==1&&p.getString("country")=="MY"&&p.getString("version").matches(Regex("[a-f0-9]{16}"))&&p.getString("coverage") in setOf("featured-only","bundled-snapshot","imported-snapshot"))
        val rows=p.getJSONArray("institutions");require(rows.length() in 1..31000)
        val ids=HashSet<String>()
        for(i in 0 until rows.length()){
            val r=rows.getJSONObject(i);val id=r.getString("id");val name=r.getString("name")
            require(id.matches(Regex("[a-zA-Z0-9_-]{1,100}"))&&ids.add(id)&&name.isNotBlank()&&name.length<=160&&r.getString("kind") in setOf("school","university","college","kindergarten")&&r.getString("level") in setOf("primary","secondary","higher","preschool","other")&&r.get("featured") is Boolean)
        };true
    }.getOrDefault(false)
    fun read(context:Context):Snapshot?=runCatching{
        decode(file(context).readFully())
    }.getOrNull()
    internal fun decode(raw:ByteArray):Snapshot?=runCatching{
        require(raw.size<=maxBytes)
        val data=JSONObject(String(raw,Charsets.UTF_8));val pack=data.getJSONObject("pack");require(valid(pack))
        Snapshot(pack,data.getLong("checkedAt"))
    }.getOrNull()
    fun write(context:Context,pack:JSONObject):Boolean=runCatching{
        require(valid(pack));val data=JSONObject().put("pack",pack).put("checkedAt",System.currentTimeMillis()).toString().toByteArray(Charsets.UTF_8);require(data.size<=maxBytes)
        val target=file(context);val stream=target.startWrite()
        try{stream.write(data);target.finishWrite(stream)}catch(e:Exception){target.failWrite(stream);throw e};true
    }.getOrDefault(false)
}
