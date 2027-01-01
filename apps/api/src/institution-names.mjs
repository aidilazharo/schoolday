// Keep institution IDs stable while shortening only the requested name prefixes.
const schoolPrefixes=[
 [/^SEKOLAH\s+JENIS\s+KEBANGSAAN\s*\(\s*(?:TAMIL|T)\s*\)(?=\s|$)/i,"SJK(T)"],
 [/^SEKOLAH\s+JENIS\s+KEBANGSAAN\s*\(\s*(?:CINA|C)\s*\)(?=\s|$)/i,"SJK(C)"],
 [/^SEKOLAH\s+MENENGAH\s+KEBANGSAAN(?=\s|$)/i,"SMK"],
 [/^SEKOLAH\s+MENENGAH\s+AGAMA(?=\s|$)/i,"SMA"],
 [/^SEKOLAH\s+BERASRAMA\s+PENUH\s+INTEGRASI(?=\s|$)/i,"SBPI"],
 [/^SEKOLAH\s+KEBANGSAAN(?=\s|$)/i,"SK"],
 [/^SEKOLAH\s+MENENGAH\s+SAINS(?=\s|$)/i,"SMS"],
 [/^SEKOLAH\s+AGAMA(?=\s|$)/i,"SA"],
 [/^SEKOLAH\s+MENENGAH\s+RENDAH\s+AGAMA(?=\s|$)/i,"SMRA"],
 [/^SEKOLAH\s+RENDAH\s+AGAMA\s+BERSEPADU(?=\s|$)/i,"SRAB"],
 [/^SEKOLAH\s+RENDAH\s+AGAMA(?=\s|$)/i,"SRA"],
 [/^KOLEJ\s+VOKASIONAL(?=\s|$)/i,"KV"],
 [/^MAKTAB\s+RENDAH\s+SAINS\s+MARA(?=\s|$)/i,"MRSM"]
];
export function normalizeInstitutionName(name,kind){
 const trimmed=name.trim();
 if(kind==='university'&&/^UNIVERSITI\s+ISLAM\s+ANTARABANGSA\s+MALAYSIA\s*\(\s*UIA\s*\/\s*UIAM\s*\)\s*$/i.test(trimmed))return 'UNIVERSITI ISLAM ANTARABANGSA MALAYSIA';
 if(kind==='college'&&/^KOLEJ\s+VOKASIONAL(?=\s|$)/i.test(trimmed))return trimmed.replace(/^KOLEJ\s+VOKASIONAL(?=\s|$)/i,'KV').replace(/\s+/g,' ');
 if(kind==='school')for(const [pattern,short] of schoolPrefixes){if(pattern.test(trimmed))return trimmed.replace(pattern,short).replace(/\s+/g,' ');}
 return trimmed;
}
