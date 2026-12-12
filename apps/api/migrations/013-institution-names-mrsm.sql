-- Rename only institution names and their community rooms; preserve IDs, membership and history.
WITH desired AS (
 SELECT id, name AS old_name, CASE
    WHEN kind='school' AND name ~* '^SEKOLAH[[:space:]]+JENIS[[:space:]]+KEBANGSAAN[[:space:]]*\([[:space:]]*(TAMIL|T)[[:space:]]*\)([[:space:]]+|$)' THEN rtrim(regexp_replace(name,'^SEKOLAH[[:space:]]+JENIS[[:space:]]+KEBANGSAAN[[:space:]]*\([[:space:]]*(TAMIL|T)[[:space:]]*\)([[:space:]]+|$)','SJK(T) ','i'))
    WHEN kind='school' AND name ~* '^SEKOLAH[[:space:]]+JENIS[[:space:]]+KEBANGSAAN[[:space:]]*\([[:space:]]*(CINA|C)[[:space:]]*\)([[:space:]]+|$)' THEN rtrim(regexp_replace(name,'^SEKOLAH[[:space:]]+JENIS[[:space:]]+KEBANGSAAN[[:space:]]*\([[:space:]]*(CINA|C)[[:space:]]*\)([[:space:]]+|$)','SJK(C) ','i'))
    WHEN kind='school' AND name ~* '^SEKOLAH[[:space:]]+MENENGAH[[:space:]]+KEBANGSAAN([[:space:]]+|$)' THEN rtrim(regexp_replace(name,'^SEKOLAH[[:space:]]+MENENGAH[[:space:]]+KEBANGSAAN([[:space:]]+|$)','SMK ','i'))
    WHEN kind='school' AND name ~* '^SEKOLAH[[:space:]]+MENENGAH[[:space:]]+AGAMA([[:space:]]+|$)' THEN rtrim(regexp_replace(name,'^SEKOLAH[[:space:]]+MENENGAH[[:space:]]+AGAMA([[:space:]]+|$)','SMA ','i'))
    WHEN kind='school' AND name ~* '^SEKOLAH[[:space:]]+BERASRAMA[[:space:]]+PENUH[[:space:]]+INTEGRASI([[:space:]]+|$)' THEN rtrim(regexp_replace(name,'^SEKOLAH[[:space:]]+BERASRAMA[[:space:]]+PENUH[[:space:]]+INTEGRASI([[:space:]]+|$)','SBPI ','i'))
    WHEN kind='school' AND name ~* '^SEKOLAH[[:space:]]+KEBANGSAAN([[:space:]]+|$)' THEN rtrim(regexp_replace(name,'^SEKOLAH[[:space:]]+KEBANGSAAN([[:space:]]+|$)','SK ','i'))
    WHEN kind='university' AND name ~* '^UNIVERSITI[[:space:]]+ISLAM[[:space:]]+ANTARABANGSA[[:space:]]+MALAYSIA[[:space:]]*\([[:space:]]*UIA[[:space:]]*/[[:space:]]*UIAM[[:space:]]*\)[[:space:]]*$' THEN 'UNIVERSITI ISLAM ANTARABANGSA MALAYSIA'
    ELSE name END AS new_name
 FROM institutions
), changed AS (
 UPDATE institutions i SET name=d.new_name FROM desired d
 WHERE i.id=d.id AND i.name IS DISTINCT FROM d.new_name
 RETURNING i.id,i.name
)
UPDATE institution_rooms r SET name=left(c.name,120)
FROM changed c WHERE r.institution_id=c.id AND r.community_group;

-- MARA institution records only. Community rooms and administrators are still created on first join.
INSERT INTO institutions(id,name,kind) VALUES
 ('my-mrsm-beseri','MRSM BESERI','school'),
 ('my-mrsm-arau','MRSM ARAU','school'),
 ('my-mrsm-pdrm-kulim','MRSM PDRM KULIM','school'),
 ('my-mrsm-langkawi','MRSM LANGKAWI','school'),
 ('my-mrsm-pendang','MRSM PENDANG','school'),
 ('my-mrsm-kubang-pasu','MRSM KUBANG PASU','school'),
 ('my-mrsm-merbok','MRSM MERBOK','school'),
 ('my-mrsm-baling','MRSM BALING','school'),
 ('my-mrsm-balik-pulau','MRSM BALIK PULAU','school'),
 ('my-mrsm-transkrian','MRSM TRANSKRIAN','school'),
 ('my-mrsm-kepala-batas','MRSM KEPALA BATAS','school'),
 ('my-mrsm-bagan-datuk','MRSM BAGAN DATUK','school'),
 ('my-mrsm-taiping','MRSM TAIPING','school'),
 ('my-mrsm-gerik','MRSM GERIK','school'),
 ('my-mrsm-lenggong','MRSM LENGGONG','school'),
 ('my-mrsm-pasir-salak','MRSM PASIR SALAK','school'),
 ('my-mrsm-felda-trolak','MRSM FELDA (TROLAK)','school'),
 ('my-mrsm-pengkalan-hulu','MRSM PENGKALAN HULU','school'),
 ('my-mrsm-parit','MRSM PARIT','school'),
 ('my-mrsm-sultan-azlan-shah','MRSM SULTAN AZLAN SHAH','school'),
 ('my-mrsm-pengkalan-chepa','MRSM PENGKALAN CHEPA','school'),
 ('my-mrsm-pasir-tumboh','MRSM PASIR TUMBOH','school'),
 ('my-mrsm-jeli','MRSM JELI','school'),
 ('my-mrsm-kuala-krai','MRSM KUALA KRAI','school'),
 ('my-mrsm-tumpat','MRSM TUMPAT','school'),
 ('my-mrsm-kuala-terengganu','MRSM KUALA TERENGGANU','school'),
 ('my-mrsm-kuala-berang','MRSM KUALA BERANG','school'),
 ('my-mrsm-kota-putra','MRSM KOTA PUTRA','school'),
 ('my-mrsm-besut','MRSM BESUT','school'),
 ('my-mrsm-dungun','MRSM DUNGUN','school'),
 ('my-mrsm-atm-bera','MRSM ATM BERA','school'),
 ('my-mrsm-kuantan','MRSM KUANTAN','school'),
 ('my-mrsm-muadzam-shah','MRSM MUADZAM SHAH','school'),
 ('my-mrsm-tun-ghazali-shafie','MRSM TUN GHAZALI SHAFIE','school'),
 ('my-mrsm-bentong','MRSM BENTONG','school'),
 ('my-mrsm-tun-abdul-razak','MRSM TUN ABDUL RAZAK','school'),
 ('my-mrsm-kuala-kubu-bharu','MRSM KUALA KUBU BHARU','school'),
 ('my-mrsm-sungai-besar','MRSM SUNGAI BESAR','school'),
 ('my-mrsm-tun-ghafar-baba','MRSM TUN GHAFAR BABA','school'),
 ('my-mrsm-terendak','MRSM TERENDAK','school'),
 ('my-mrsm-alor-gajah','MRSM ALOR GAJAH','school'),
 ('my-mrsm-kuala-klawang','MRSM KUALA KLAWANG','school'),
 ('my-mrsm-serting','MRSM SERTING','school'),
 ('my-mrsm-gemencheh','MRSM GEMENCHEH','school'),
 ('my-mrsm-muar','MRSM MUAR','school'),
 ('my-mrsm-mersing','MRSM MERSING','school'),
 ('my-mrsm-tun-dr-ismail','MRSM TUN DR ISMAIL','school'),
 ('my-mrsm-batu-pahat','MRSM BATU PAHAT','school'),
 ('my-mrsm-johor-bahru','MRSM JOHOR BAHRU','school'),
 ('my-mrsm-kota-kinabalu','MRSM KOTA KINABALU','school'),
 ('my-mrsm-tun-mustapha','MRSM TUN MUSTAPHA','school'),
 ('my-mrsm-tun-mohammad-fuad-stephens','MRSM TUN MOHAMMAD FUAD STEPHENS','school'),
 ('my-mrsm-semporna','MRSM SEMPORNA','school'),
 ('my-mrsm-ranau','MRSM RANAU','school'),
 ('my-mrsm-kuching','MRSM KUCHING','school'),
 ('my-mrsm-betong','MRSM BETONG','school'),
 ('my-mrsm-mukah','MRSM MUKAH','school'),
 ('my-mrsm-bintulu','MRSM BINTULU','school')
ON CONFLICT (id) DO NOTHING;
