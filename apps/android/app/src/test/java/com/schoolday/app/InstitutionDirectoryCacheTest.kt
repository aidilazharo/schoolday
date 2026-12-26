package com.schoolday.app

import java.io.File
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class InstitutionDirectoryCacheTest {
    private fun item(id:String,name:String) = JSONObject().put("id",id).put("name",name)
        .put("kind","school").put("level","primary").put("featured",true)

    @Test fun coldStartAndOfflineRegistrationKeepBundledSchoolsUntilFullSync() {
        val bundled = listOf(item("a","Original"),item("b","Fixture Lubok"))
        val cache = InstitutionDirectoryCache
        assertEquals(2,cache.searchPack(null){bundled}.getJSONArray("institutions").length())
        val pack = JSONObject().put("schemaVersion",1).put("country","MY")
            .put("version","0123456789abcdef").put("coverage","featured-only")
            .put("institutions",JSONArray().put(item("a","Updated")))
        val file = File.createTempFile("catalogue",".json")
        try {
            file.writeText(JSONObject().put("pack",pack).put("checkedAt",42L).toString())
            val restored = requireNotNull(cache.decode(file.readBytes()))
            val rows = cache.searchPack(restored.pack){bundled}.getJSONArray("institutions")
            assertEquals(2,rows.length())
            assertEquals("Updated",rows.getJSONObject(0).getString("name"))
            assertEquals("b",rows.getJSONObject(1).getString("id"))
            assertEquals(1,restored.pack.getJSONArray("institutions").length())
            assertNull(cache.decode(byteArrayOf()))
            pack.put("coverage","imported-snapshot")
            assertSame(pack,cache.searchPack(pack){error("Full pack must replace bundle")})
        } finally { file.delete() }
    }
    private fun pack(version:String="0123456789abcdef", coverage:String="imported-snapshot") = JSONObject()
        .put("schemaVersion",1).put("country","MY").put("version",version).put("coverage",coverage)
        .put("institutions",JSONArray().put(item("a","Fixture")))

    @Test fun projectionRejectsCoercedValuesAndRemovesPrivateExtras() {
        val raw=pack().put("privateAccount",JSONObject().put("token","synthetic"))
        raw.getJSONArray("institutions").getJSONObject(0).put("members",JSONArray().put("fixture"))
        val data=JSONObject().put("pack",raw).put("checkedAt",42L).put("secret","fixture").toString().toByteArray()
        val restored=requireNotNull(InstitutionDirectoryCache.decode(data))
        assertFalse(restored.pack.has("privateAccount"))
        assertFalse(restored.pack.getJSONArray("institutions").getJSONObject(0).has("members"))
        assertEquals(42L,restored.checkedAt)
        assertFalse(InstitutionDirectoryCache.valid(pack().put("schemaVersion","1")))
        assertFalse(InstitutionDirectoryCache.valid(pack().apply{getJSONArray("institutions").getJSONObject(0).put("name",123)}))
        assertFalse(InstitutionDirectoryCache.valid(pack().apply{getJSONArray("institutions").getJSONObject(0).put("code","x".repeat(161))}))
    }

    @Test fun staleAndDowngradeCannotReplaceNewerFullPackEvenAfterClockCorrection() {
        val cache=InstitutionDirectoryCache
        val old=InstitutionDirectoryCache.Snapshot(pack(),42L,"00000000-0000-0000-0000-000000000001")
        val corrected=InstitutionDirectoryCache.Snapshot(pack(),42L,"00000000-0000-0000-0000-000000000002")
        assertFalse(cache.accept(corrected,cache.revision(old),pack("1111111111111111")))
        assertFalse(cache.accept(corrected,cache.revision(corrected),pack("1111111111111111","featured-only")))
        assertTrue(cache.accept(corrected,cache.revision(corrected),pack("1111111111111111")))
        val featured=InstitutionDirectoryCache.Snapshot(pack(coverage="featured-only"),99L)
        assertTrue(cache.accept(featured,null,pack()))
        assertFalse(cache.accept(null,cache.revision(old),pack()))
    }
}
