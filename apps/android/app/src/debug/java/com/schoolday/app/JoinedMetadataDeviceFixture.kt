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
        val suffix = UUID.randomUUID().toString()
        val alias = "schoolday-fixture-joined-metadata-$suffix"
        val name = "$alias.bin"
        val folder = File(context.cacheDir, alias)
        check(folder.mkdirs())
        val storage = DeviceJoinStorage(folder)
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
            check(folder.delete())
        }
    }
}
