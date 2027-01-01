package com.schoolday.app

import java.util.Locale

internal object RegistrationInstitutionNames {
    private val prefixes = listOf(
        """^SEKOLAH\s+JENIS\s+KEBANGSAAN\s*\(\s*(?:TAMIL|T)\s*\)(?=\s|$)""" to "SJK(T)",
        """^SEKOLAH\s+JENIS\s+KEBANGSAAN\s*\(\s*(?:CINA|C)\s*\)(?=\s|$)""" to "SJK(C)",
        """^SEKOLAH\s+MENENGAH\s+KEBANGSAAN(?=\s|$)""" to "SMK",
        """^SEKOLAH\s+MENENGAH\s+AGAMA(?=\s|$)""" to "SMA",
        """^SEKOLAH\s+BERASRAMA\s+PENUH\s+INTEGRASI(?=\s|$)""" to "SBPI",
        """^SEKOLAH\s+KEBANGSAAN(?=\s|$)""" to "SK",
        """^SEKOLAH\s+MENENGAH\s+SAINS(?=\s|$)""" to "SMS",
        """^SEKOLAH\s+AGAMA(?=\s|$)""" to "SA",
        """^SEKOLAH\s+MENENGAH\s+RENDAH\s+AGAMA(?=\s|$)""" to "SMRA",
        """^SEKOLAH\s+RENDAH\s+AGAMA\s+BERSEPADU(?=\s|$)""" to "SRAB",
        """^SEKOLAH\s+RENDAH\s+AGAMA(?=\s|$)""" to "SRA",
        """^KOLEJ\s+VOKASIONAL(?=\s|$)""" to "KV",
        """^MAKTAB\s+RENDAH\s+SAINS\s+MARA(?=\s|$)""" to "MRSM",
    ).map { (pattern,short) -> Regex(pattern,RegexOption.IGNORE_CASE) to short }
    private val uia = Regex("""^UNIVERSITI\s+ISLAM\s+ANTARABANGSA\s+MALAYSIA\s*\(\s*UIA\s*/\s*UIAM\s*\)$""",RegexOption.IGNORE_CASE)
    private val spaces = Regex("""\s+""")
    private val compact = Regex("""\(([CT])\)""",RegexOption.IGNORE_CASE)
    fun display(name: String): String {
        val trimmed = name.trim()
        if(uia.matches(trimmed)) return "UNIVERSITI ISLAM ANTARABANGSA MALAYSIA"
        for((prefix, short) in prefixes) if(prefix.containsMatchIn(trimmed)) return prefix.replaceFirst(trimmed,short).replace(spaces," ")
        return trimmed
    }
    fun matches(id: String, name: String, canonicalName: String, search: String): Boolean {
        val query = search.trim().replace(spaces," ").lowercase(Locale.ROOT)
        if(query.isEmpty()) return true
        val display = display(name)
        return listOf(name,canonicalName,display,display.replace(compact,"\$1"),if(id=="my-uia") "UIA UIAM IIUM" else "")
            .any { it.replace(spaces," ").lowercase(Locale.ROOT).contains(query) }
    }
}

// Keep live IDs out of the demo channel/legacy asset-key namespace.
internal fun liveInstitutionLogoChannel(id: String): String = when (id) {
    "my-sk-cyberjaya" -> "school"
    "my-smk-cyberjaya" -> "secondary"
    "my-um" -> "university"
    else -> if (id.startsWith("my-")) id else ""
}
