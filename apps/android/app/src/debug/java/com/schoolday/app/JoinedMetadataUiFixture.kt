package com.schoolday.app

import org.json.JSONArray
import org.json.JSONObject

/** A pure synthetic controller, separate from Android UI for JVM regression tests. */
internal class JoinedMetadataUiFixture(private val storage: JoinStorage, private val alias: String) {
    private val cache = JoinedRoomMetadataSession(storage, alias)
    private var owner = JoinedMetadataOwner("https://example.invalid", "fixture-alpha", 1_000_000, "fixture-process")
    private var delta = 0L
    private val name get() = if (owner.account == "fixture-alpha") "Synthetic fixture alpha" else "Synthetic fixture beta"
    private fun clock() = JoinedMetadataClock(100_000L + delta, 10_000L + delta)
    private fun assertErased() {
        check(storage.key(alias, false) == null)
        check(storage.read("$alias.bin") == null)
    }

    private fun wire(o: JoinedMetadataOwner, now: Long, roomName: String): JSONObject {
        val revision = "a".repeat(64)
        return JSONObject().put("schema", 1).put("account", o.account).put("scope", "b".repeat(64))
            .put("issuedAt", now).put("serverTime", now).put("expiresAt", now + 75_000)
            .put("order", JSONArray(listOf(revision))).put("tombstones", JSONArray())
            .put("upserts", JSONArray().put(JSONObject().put("revision", revision)
                .put("room", JSONObject().put("id", "room-a").put("name", roomName)
                    .put("kind", "class").put("institutionId", "school-a")
                    .put("institutionName", "Synthetic fixture school").put("institutionKind", "school")
                    .put("logoKey", JSONObject.NULL))))
    }

    fun seed(): List<JoinedRoomMetadata> {
        delta += 1_000
        val start = clock()
        val request = checkNotNull(cache.begin(owner, start))
        check(request.known.isEmpty())
        delta += 100
        check(cache.accept(request, wire(owner, start.wall, name), owner, clock()))
        return cache.visible(owner, clock()).also { check(it.single().name == name) }
    }

    fun expire(): List<JoinedRoomMetadata> {
        delta += 75_000
        return cache.visible(owner, clock()).also { check(it.isEmpty()); assertErased() }
    }

    fun switchAccount(): List<JoinedRoomMetadata> {
        val old = owner
        val oldName = name
        val pending = checkNotNull(cache.begin(old, clock()))
        owner = old.copy(account = "fixture-beta", instance = "fixture-process-beta")
        delta += 1_000
        val empty = cache.visible(owner, clock())
        check(empty.isEmpty())
        check(!cache.accept(pending, wire(old, clock().wall, oldName), owner, clock()))
        assertErased()
        return empty
    }

    fun revoke(): List<JoinedRoomMetadata> {
        check(cache.retire())
        assertErased()
        return cache.visible(owner, clock()).also { check(it.isEmpty()) }
    }
}
