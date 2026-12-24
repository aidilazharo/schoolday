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
}
