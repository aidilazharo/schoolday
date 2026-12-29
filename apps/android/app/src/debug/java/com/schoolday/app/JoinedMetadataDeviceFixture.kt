package com.schoolday.app

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

// Debug-only, private synthetic fixture. A unique cache/key namespace means
// instrumentation can never retire the ordinary application's metadata.
object JoinedMetadataDeviceFixture {
    @JvmStatic fun exercise(context: Context) {
        exercisePreferenceMigration(context)
        val synthetic="assessment-"+UUID.randomUUID().toString()
        val isolated=LegacyAssessmentArchive(DeviceJoinStorage(context.noBackupFilesDir))
        try {
            val payload=isolated.seal(synthetic,"synthetic subject")
            check(!payload.decodeToString().contains("synthetic subject"))
            check(LegacyAssessmentArchive(DeviceJoinStorage(context.noBackupFilesDir)).open(synthetic,payload)=="synthetic subject")
            isolated.retire(synthetic)
            check(runCatching{isolated.open(synthetic,payload)}.isFailure)
        } finally { isolated.retire(synthetic) }
        val suffix = UUID.randomUUID().toString()
        val alias = "schoolday-fixture-joined-metadata-$suffix"
        val name = "$alias.bin"
        val folder = File(context.cacheDir, alias)
        check(folder.mkdirs())
        val storage = DeviceJoinStorage(folder)
        exerciseAssessmentRetirement(storage,suffix)
        val session = JoinedRoomMetadataSession(storage, alias)
        val owner = JoinedMetadataOwner("https://example.invalid", "fixture", 500_000, "fixture-process")
        fun clock(delta: Long) = JoinedMetadataClock(100_000 + delta, 10_000 + delta)
        val revision = "a".repeat(64)
        fun wire(issued: Long = 100_000): JSONObject = JSONObject()
            .put("schema", 1).put("account", owner.account).put("scope", "b".repeat(64))
            .put("issuedAt", issued).put("serverTime", issued + 1).put("expiresAt", issued + 75_000)
            .put("order", JSONArray(listOf(revision))).put("tombstones", JSONArray())
            .put("upserts", JSONArray().put(JSONObject().put("revision", revision)
                .put("room", JSONObject().put("id", "room-a").put("name", "Private fixture room")
                    .put("kind", "class").put("institutionId", "school-a")
                    .put("institutionName", "Fixture school").put("institutionKind", "school")
                    .put("logoKey", JSONObject.NULL))))
        try {
            check(session.accept(checkNotNull(session.begin(owner, clock(0))), wire(), owner, clock(1000)))
            val ciphertext = checkNotNull(storage.read(name))
            check(!ciphertext.toString(Charsets.UTF_8).contains("Private fixture room"))
            check(storage.key(alias, false) != null)
            check(session.visible(owner, clock(2000)).map { it.id } == listOf("room-a"))
            val old = checkNotNull(session.begin(owner, clock(3000)))
            val restarted = JoinedRoomMetadataSession(storage, alias)
            check(storage.key(alias, false) == null && storage.read(name) == null)
            check(restarted.visible(owner.copy(instance = "new-process"), clock(4000)).isEmpty())
            // Retired ciphertext cannot be authenticated, even by an old process object.
            check(!session.accept(old, wire(103000), owner, clock(4000)))
            check(storage.key(alias, false) == null && storage.read(name) == null)
            val fresh = checkNotNull(restarted.begin(owner, clock(5000)))
            check(restarted.accept(fresh, wire(105000), owner, clock(6000)))
            val tampered = checkNotNull(storage.read(name))
            tampered[tampered.lastIndex] = (tampered.last().toInt() xor 1).toByte()
            storage.write(name, tampered)
            check(restarted.visible(owner, clock(7000)).isEmpty())
            check(storage.key(alias, false) == null && storage.read(name) == null)
        } finally {
            storage.retire(alias)
            check(storage.delete(name))
            // Only synthetic revocation markers may remain in this unique directory.
            for(file in checkNotNull(folder.listFiles())){
                check(file.name.endsWith(".retired") && file.readBytes().contentEquals(byteArrayOf(1)))
                check(file.delete())
            }
            check(folder.delete())
        }
    }

    // Only per-run synthetic scopes in the debug fixture directory.
    private fun exerciseAssessmentRetirement(storage:JoinStorage,suffix:String) {
        val a="fixture-a-$suffix"
        val b="fixture-b-$suffix"
        val scores=SessionAssessmentScores(storage)
        val joins=SessionJoins(storage)
        try {
            scores.save(a,"1:Synthetic",37,{null},{true})
            scores.save(b,"1:Synthetic",64,{null},{true})
            joins.add(a,"fixture-join")
            joins.add(b,"separate-join")
            val reopened=SessionAssessmentScores(storage)
            check(reopened.read(a,{null},{true}).getInt("1:Synthetic")==37)
            check(scores.clear(a){true} && joins.clear(a))
            check(runCatching{reopened.save(a,"1:Synthetic",88,{null},{true})}.isFailure)
            check(runCatching{SessionJoins(storage).add(a,"stale")}.isFailure)
            check(SessionJoins(storage).pending(b)==listOf("separate-join"))
            check(reopened.read(b,{null},{true}).getInt("1:Synthetic")==64)
        } finally {
            for (token in listOf(a,b)) {
                scores.clear(token){true}
                joins.clear(token)
            }
        }
    }

    // Limit enumeration and preferences to two disposable namespaces. The
    // production migration/confirmation path can never see ordinary records.
    private fun exercisePreferenceMigration(context:Context) {
        val run=UUID.randomUUID().toString()
        val root=File(context.cacheDir,"assessment-test-$run")
        val prefsDir=File(root,"shared_prefs")
        check(prefsDir.mkdirs())
        fun name(token:String)="assessment-"+java.security.MessageDigest.getInstance("SHA-256")
            .digest(token.toByteArray()).joinToString(""){"%02x".format(it.toInt() and 255)}
        val active="active-$run"
        val old="old-$run"
        val allowed=setOf(name(active),name(old))
        val isolated=object:android.content.ContextWrapper(context){
            override fun getApplicationInfo()=android.content.pm.ApplicationInfo(context.applicationInfo).also{it.dataDir=root.path}
            override fun getSharedPreferences(key:String,mode:Int):android.content.SharedPreferences {
                check(key in allowed)
                return context.getSharedPreferences("fixture-$run-$key",mode)
            }
        }
        fun prefs(token:String)=isolated.getSharedPreferences(name(token),Context.MODE_PRIVATE)
        try {
            for(token in listOf(active,old)){
                check(File(prefsDir,name(token)+".xml").createNewFile())
                val score=if(token==active)72 else 19
                check(prefs(token).edit().putString("scores",JSONObject().put("1:Synthetic",score).toString())
                    .putString("pack","fixture pack").commit())
            }
            LiveAssessmentScores.protectAll(isolated)
            for(token in listOf(active,old)){
                check(!prefs(token).contains("scores"))
                check(!prefs(token).all.toString().contains("Synthetic"))
                check(prefs(token).contains("legacy-assessment-v1"))
            }
            // Simulate only the confirmed action, inside this synthetic context.
            LiveAssessmentScores.removeUnassigned(isolated,active)
            check(!prefs(old).contains("legacy-assessment-v1"))
            check(prefs(old).getString("pack",null)=="fixture pack")
            check(prefs(active).contains("legacy-assessment-v1"))
            check(LiveAssessmentScores.read(isolated,active).getInt("1:Synthetic")==72)
            check(!prefs(active).contains("legacy-assessment-v1"))
            check(LiveAssessmentScores.clear(isolated,active))
            check(runCatching{LiveAssessmentScores.save(isolated,active,"1:Synthetic",99)}.isFailure)
        }finally{
            val device=DeviceJoinStorage(context.noBackupFilesDir)
            for(token in listOf(active,old)){
                LegacyAssessmentArchive(device).retire(name(token))
                check(prefs(token).edit().clear().commit())
                File(prefsDir,name(token)+".xml").delete()
            }
            val alias="schoolday-assessment-scores-v1-"+name(active).removePrefix("assessment-")
            device.retire(alias)
            check(device.delete("$alias.bin") && device.delete("$alias.retired"))
            check(prefsDir.delete() && root.delete())
        }
    }
}
