package com.schoolday.app

import org.junit.Assert.*
import org.junit.Test

class RegistrationInstitutionNamesTest {
    @Test fun displaysCanonicalAbbreviationsAndKeepsAliasesSearchable() {
        val names = RegistrationInstitutionNames
        assertEquals("SMA MAJU",names.display("SEKOLAH MENENGAH AGAMA MAJU"))
        assertEquals("SBPI MAJU",names.display("SEKOLAH BERASRAMA PENUH INTEGRASI MAJU"))
        assertEquals("MRSM MAJU",names.display("MAKTAB RENDAH SAINS MARA MAJU"))
        assertEquals("SEKOLAH MENENGAH AGAMAX",names.display("SEKOLAH MENENGAH AGAMAX"))
        assertEquals("UNIVERSITI ISLAM ANTARABANGSA MALAYSIA",names.display("UNIVERSITI ISLAM ANTARABANGSA MALAYSIA (UIA / UIAM)"))
        for(query in listOf("sekolah   jenis","sjkc maju")) assertTrue(names.matches("test-school","SJK(C) MAJU","Sekolah Jenis Kebangsaan (Cina) Maju",query))
        assertTrue(names.matches("my-uia","UNIVERSITI ISLAM ANTARABANGSA MALAYSIA","","UIAM"))
        assertFalse(names.matches("other-university","Universiti Contoh","","UIAM"))
    }
    @Test fun liveCrestsUseExactIdsWithoutDemoAliases() {
        assertEquals("school", liveInstitutionLogoChannel("my-sk-cyberjaya"))
        assertEquals("secondary", liveInstitutionLogoChannel("my-smk-cyberjaya"))
        assertEquals("university", liveInstitutionLogoChannel("my-um"))
        assertEquals("my-uia", liveInstitutionLogoChannel("my-uia"))
        for(alias in listOf("sk", "smk", "um", "school", "university", "class", "support-um", "")) {
            assertEquals("", liveInstitutionLogoChannel(alias))
        }
    }

}
