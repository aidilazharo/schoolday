import Foundation

enum RegistrationInstitutionNames {
    private static let prefixes = [
        (#"^SEKOLAH\s+JENIS\s+KEBANGSAAN\s*\(\s*(?:TAMIL|T)\s*\)(?=\s|$)"#,"SJK(T)"),
        (#"^SEKOLAH\s+JENIS\s+KEBANGSAAN\s*\(\s*(?:CINA|C)\s*\)(?=\s|$)"#,"SJK(C)"),
        (#"^SEKOLAH\s+MENENGAH\s+KEBANGSAAN(?=\s|$)"#,"SMK"),
        (#"^SEKOLAH\s+MENENGAH\s+AGAMA(?=\s|$)"#,"SMA"),
        (#"^SEKOLAH\s+BERASRAMA\s+PENUH\s+INTEGRASI(?=\s|$)"#,"SBPI"),
        (#"^SEKOLAH\s+KEBANGSAAN(?=\s|$)"#,"SK"),
        (#"^SEKOLAH\s+MENENGAH\s+SAINS(?=\s|$)"#,"SMS"),
        (#"^SEKOLAH\s+AGAMA(?=\s|$)"#,"SA"),
        (#"^SEKOLAH\s+MENENGAH\s+RENDAH\s+AGAMA(?=\s|$)"#,"SMRA"),
        (#"^SEKOLAH\s+RENDAH\s+AGAMA\s+BERSEPADU(?=\s|$)"#,"SRAB"),
        (#"^SEKOLAH\s+RENDAH\s+AGAMA(?=\s|$)"#,"SRA"),
        (#"^KOLEJ\s+VOKASIONAL(?=\s|$)"#,"KV"),
        (#"^MAKTAB\s+RENDAH\s+SAINS\s+MARA(?=\s|$)"#,"MRSM"),
    ]
    private static func collapse(_ value: String) -> String {
        value.replacingOccurrences(of:#"\s+"#,with:" ",options:.regularExpression)
    }
    static func display(_ name: String) -> String {
        let trimmed = name.trimmingCharacters(in:.whitespacesAndNewlines)
        let uia = #"^UNIVERSITI\s+ISLAM\s+ANTARABANGSA\s+MALAYSIA\s*\(\s*UIA\s*/\s*UIAM\s*\)$"#
        if trimmed.range(of:uia,options:[.regularExpression,.caseInsensitive]) != nil { return "UNIVERSITI ISLAM ANTARABANGSA MALAYSIA" }
        for (prefix,short) in prefixes {
            if let match = trimmed.range(of:prefix,options:[.regularExpression,.caseInsensitive]) {
                return collapse(short + String(trimmed[match.upperBound...]))
            }
        }
        return trimmed
    }
    static func matches(id: String, name: String, canonicalName: String?, search: String) -> Bool {
        let query = collapse(search.trimmingCharacters(in:.whitespacesAndNewlines)).lowercased()
        if query.isEmpty { return true }
        let shown = display(name)
        let compact = shown.replacingOccurrences(of:#"\(([CT])\)"#,with:"$1",options:[.regularExpression,.caseInsensitive])
        return [name,canonicalName ?? "",shown,compact,id=="my-uia" ? "UIA UIAM IIUM":""].contains {
            collapse($0).lowercased().contains(query)
        }
    }
}

// Keep live IDs out of the demo channel/legacy asset-key namespace.
func liveInstitutionLogoChannel(_ id: String) -> String {
    switch id {
    case "my-sk-cyberjaya": return "school"
    case "my-smk-cyberjaya": return "secondary"
    case "my-um": return "university"
    default: return id.hasPrefix("my-") ? id : ""
    }
}
