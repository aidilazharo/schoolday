// Original, curriculum-informed practice items. Not official KPM examination questions.
// Levels: 1–6 = Tahun 1–6; 7–11 = Tingkatan 1–5. Students choose their actual school year.
const g=[
['Malaysia','What is the capital city of Malaysia?','Kuala Lumpur','Putrajaya','Ipoh','Shah Alam','Kuala Lumpur is the national capital; Putrajaya is the federal administrative centre.'],
['Malaysia','What is Malaysia’s national flower?','Hibiscus','Orchid','Jasmine','Lotus','The bunga raya (hibiscus) is the national flower.'],
['Malaysia','How many states does Malaysia have?','13','11','14','16','Malaysia has 13 states and three federal territories.'],
['Malaysia','Which Malaysian state is Mount Kinabalu in?','Sabah','Sarawak','Pahang','Perak','Mount Kinabalu is in Sabah.'],
['Malaysia','Which sea separates Peninsular Malaysia from Sabah and Sarawak?','South China Sea','Andaman Sea','Java Sea','Sulu Sea','The South China Sea separates the two regions.'],
['Malaysia','What is Malaysia’s currency?','Ringgit','Baht','Rupiah','Peso','The Malaysian ringgit uses the code MYR.'],
['Malaysia','On which date is Malaysia Day celebrated?','16 September','31 August','1 May','25 December','Malaysia was formed on 16 September 1963.'],
['Malaysia','Which state is George Town located in?','Penang','Johor','Kedah','Melaka','George Town is the capital of Penang.'],
['Malaysia','Which state is the largest by land area?','Sarawak','Sabah','Pahang','Johor','Sarawak is Malaysia’s largest state by land area.'],
['Malaysia','What is the national language of Malaysia?','Bahasa Melayu','English','Mandarin','Tamil','Bahasa Melayu is the national language.'],
['Malaysia','Which river flows through Kuala Lumpur and meets the Gombak River?','Klang River','Pahang River','Perak River','Rajang River','The Klang and Gombak rivers meet in Kuala Lumpur.'],
['Malaysia','Which island is shared by Malaysia, Indonesia and Brunei?','Borneo','Sumatra','Java','Luzon','Sabah and Sarawak are on Borneo.'],
['World','Which ocean is the largest?','Pacific Ocean','Atlantic Ocean','Indian Ocean','Arctic Ocean','The Pacific covers the largest ocean area.'],
['World','Which planet is known as the Red Planet?','Mars','Venus','Jupiter','Mercury','Iron oxides on Mars give it a reddish appearance.'],
['World','Which continent contains the Sahara Desert?','Africa','Asia','Europe','Australia','The Sahara is in northern Africa.'],
['World','What is the capital of Japan?','Tokyo','Kyoto','Osaka','Nagoya','Tokyo is Japan’s capital.'],
['World','Which gas makes up most of Earth’s atmosphere?','Nitrogen','Oxygen','Carbon dioxide','Argon','Nitrogen makes up about 78% of the atmosphere.'],
['World','Which animal is the largest living land animal?','African savanna elephant','White rhinoceros','Giraffe','Hippopotamus','The African savanna elephant is the largest living land animal.'],
['World','Which country is home to the city of Cairo?','Egypt','Morocco','Kenya','Jordan','Cairo is the capital of Egypt.'],
['World','Which natural satellite orbits Earth?','Moon','Europa','Titan','Phobos','The Moon is Earth’s natural satellite.'],
['World','What is the largest continent by land area?','Asia','Africa','Europe','South America','Asia has the largest land area.'],
['World','Which instrument measures temperature?','Thermometer','Barometer','Anemometer','Hygrometer','A thermometer measures temperature.'],
['World','Which ocean lies between Africa and Australia?','Indian Ocean','Pacific Ocean','Atlantic Ocean','Arctic Ocean','The Indian Ocean lies between Africa and Australia.'],
['World','Which country is home to the Taj Mahal?','India','Pakistan','Nepal','Bangladesh','The Taj Mahal is in Agra, India.']
];
const rows=[
// lower primary: basic literacy, numeracy, science, arts, health, values and optional languages
[1,3,'Bahasa Melayu','Pilih kata nama am.','buku','Ali','Malaysia','Kuala Lumpur','Buku ialah kata nama am.'],
[1,3,'Bahasa Melayu','Pilih kata kerja dalam ayat “Aina membaca buku.”','membaca','Aina','buku','ayat','Membaca ialah perbuatan.'],
[1,3,'English','Choose the plural of “cat”.','cats','cat','cates','caties','Most regular nouns add -s.'],
[1,3,'English','Complete: “I ___ a pupil.”','am','is','are','be','The subject I takes am in the present tense.'],
[1,3,'Sains','Apakah deria yang digunakan untuk mendengar?','Pendengaran','Penglihatan','Sentuhan','Rasa','Telinga digunakan untuk mendengar.'],
[1,3,'Sains','Bahagian tumbuhan manakah menyerap air daripada tanah?','Akar','Bunga','Buah','Daun','Akar menyerap air daripada tanah.'],
[1,3,'Pendidikan Moral','Apakah tindakan jujur apabila menjumpai pensel rakan?','Pulangkan kepada pemilik','Sembunyikan','Buang','Dakwa milik sendiri','Memulangkan barang menunjukkan kejujuran.'],
[1,3,'Pendidikan Islam','Berapakah bilangan rukun Islam?','Lima','Tiga','Empat','Enam','Rukun Islam ada lima.'],
[1,3,'Pendidikan Seni Visual','Warna primer yang manakah digunakan dalam model cat tradisional?','Merah','Hijau','Jingga','Ungu','Merah, kuning dan biru ialah warna primer tradisional.'],
[1,3,'Pendidikan Muzik','Apakah yang digunakan untuk menunjukkan detik tetap dalam muzik?','Denyut','Warna','Bentuk','Bayang','Denyut ialah detik tetap dalam muzik.'],
[1,3,'Pendidikan Jasmani dan Kesihatan','Bilakah tangan patut dibasuh dengan sabun?','Sebelum makan','Hanya selepas tidur','Hanya sebelum bermain','Hanya apabila basah','Membasuh tangan sebelum makan membantu mengurangkan kuman.'],
[1,6,'Bahasa Cina','Which Chinese character means water?','水','火','山','木','水 means water.'],
[1,6,'Bahasa Tamil','Which Tamil word means water?','நீர்','மரம்','மலை','பூ','நீர் means water.'],
[1,6,'Bahasa Arab','Which Arabic word means book?','كتاب','قلم','باب','بيت','كتاب means book.'],
[4,6,'Bahasa Melayu','Pilih penjodoh bilangan bagi sebatang pensel.','batang','helai','ekor','biji','Batang digunakan untuk benda panjang seperti pensel.'],
[4,6,'Bahasa Melayu','Apakah antonim bagi “rajin”?','malas','tekun','gigih','cergas','Malas ialah lawan kata rajin.'],
[4,6,'English','Choose the correct past tense: “She ___ to school yesterday.”','went','go','goes','going','Went is the simple past of go.'],
[4,6,'English','Choose the comparative form of “heavy”.','heavier','heaviest','more heavy than all','heavy','Heavier compares two things.'],
[4,6,'Sains','Proses perubahan wap air menjadi air ialah apa?','Kondensasi','Penyejatan','Peleburan','Pembekuan','Kondensasi menukarkan gas kepada cecair.'],
[4,6,'Sains','Apakah sumber tenaga utama bagi fotosintesis?','Cahaya matahari','Angin','Bunyi','Tanah','Tumbuhan menggunakan tenaga cahaya untuk fotosintesis.'],
[4,6,'Sejarah','Pada tahun berapakah Persekutuan Tanah Melayu mencapai kemerdekaan?','1957','1963','1945','1948','Kemerdekaan Persekutuan Tanah Melayu dicapai pada 31 Ogos 1957.'],
[4,6,'Sejarah','Apakah nama bendera kebangsaan Malaysia?','Jalur Gemilang','Bintang Gemilang','Bunga Raya','Harimau Malaya','Jalur Gemilang ialah nama bendera kebangsaan.'],
[4,6,'Reka Bentuk dan Teknologi','Apakah langkah awal sebelum membina produk?','Kenal pasti masalah','Cat produk','Jual produk','Buang lakaran','Proses reka bentuk bermula dengan memahami masalah.'],
[4,6,'Pendidikan Moral','Apakah cara menghormati perbezaan pendapat?','Dengar dengan sopan','Ejek rakan','Paksa bersetuju','Sebar khabar angin','Mendengar dengan sopan menunjukkan hormat.'],
[4,6,'Pendidikan Islam','Berapakah bilangan rukun iman?','Enam','Lima','Empat','Tujuh','Rukun iman ada enam.'],
[4,6,'Pendidikan Seni Visual','Apakah warna sekunder yang terhasil daripada campuran cat merah dan kuning?','Jingga','Ungu','Hijau','Biru','Merah dan kuning menghasilkan jingga dalam model cat tradisional.'],
[4,6,'Pendidikan Muzik','Istilah tempo merujuk kepada apa?','Kelajuan muzik','Warna alat','Ketinggian pentas','Saiz not','Tempo ialah kelajuan muzik.'],
[4,6,'Pendidikan Jasmani dan Kesihatan','Mengapakah pemanasan badan dilakukan sebelum bersukan?','Menyediakan badan untuk aktiviti','Menggantikan air minuman','Menghentikan pernafasan','Mengelakkan semua peluh','Pemanasan membantu menyediakan otot dan badan untuk aktiviti.'],
[7,9,'Bahasa Melayu','Pilih kata hubung yang menunjukkan sebab.','kerana','dan','atau','tetapi','Kerana menghubungkan sebab dengan sesuatu peristiwa.'],
[7,9,'Bahasa Melayu','Apakah maksud peribahasa “bagai aur dengan tebing”?','Saling membantu','Saling bersaing','Berjalan sendirian','Bersikap boros','Peribahasa ini menggambarkan kerjasama.'],
[7,9,'English','Complete: “If it rains, we ___ indoors.”','will stay','stayed','stays','staying','A first conditional uses the present tense in the if clause and will in the result clause.'],
[7,9,'English','Which sentence uses the passive voice?','The letter was written by Ali.','Ali wrote the letter.','Ali writes letters.','Ali is writing a letter.','The receiver of the action is the subject in the passive sentence.'],
[7,9,'Sains','Apakah unit SI bagi daya?','Newton','Joule','Watt','Pascal','Daya diukur dalam newton.'],
[7,9,'Sains','Organel manakah mengawal kebanyakan aktiviti sel haiwan?','Nukleus','Vakuol','Membran sel','Ribosom','Nukleus mengandungi maklumat genetik dan mengawal aktiviti sel.'],
[7,9,'Sejarah','Apakah kegunaan utama sumber primer dalam kajian sejarah?','Bukti langsung daripada zaman yang dikaji','Ramalan masa depan','Cerita rekaan','Ringkasan tanpa sumber','Sumber primer berasal daripada tempoh atau peristiwa yang dikaji.'],
[7,9,'Sejarah','Selat manakah penting kepada perdagangan Kesultanan Melayu Melaka?','Selat Melaka','Selat Sunda','Selat Lombok','Selat Taiwan','Melaka terletak di laluan perdagangan Selat Melaka.'],
[7,9,'Geografi','Garisan latitud 0° dikenali sebagai apa?','Garisan Khatulistiwa','Garisan Greenwich','Tropik Kanser','Bulatan Artik','Khatulistiwa ialah latitud sifar.'],
[7,9,'Geografi','Apakah yang ditunjukkan oleh garisan kontur pada peta topografi?','Ketinggian yang sama','Suhu yang sama','Hujan yang sama','Tekanan udara yang sama','Garisan kontur menghubungkan titik berketinggian sama.'],
[7,9,'Reka Bentuk dan Teknologi','Apakah tujuan prototaip?','Menguji dan menilai reka bentuk','Menghapuskan keperluan ujian','Menetapkan harga sahaja','Menggantikan semua lakaran','Prototaip membantu menilai fungsi dan reka bentuk.'],
[7,9,'Asas Sains Komputer','Apakah algoritma?','Urutan langkah menyelesaikan masalah','Jenis skrin','Kabel komputer','Nama fail sahaja','Algoritma menerangkan langkah penyelesaian.'],
[7,9,'Asas Sains Komputer','Which binary number equals decimal 5?','101','100','110','111','101 in binary equals 4 + 0 + 1.'],
[7,11,'Pendidikan Moral','Apakah tindakan bertanggungjawab sebelum berkongsi berita?','Semak kesahihan sumber','Kongsi segera','Ubah tajuk sesuka hati','Abaikan bukti','Semakan sumber mengurangkan penyebaran maklumat palsu.'],
[7,11,'Pendidikan Islam','Apakah nama bulan umat Islam berpuasa wajib?','Ramadan','Syawal','Muharam','Rejab','Puasa Ramadan ialah salah satu rukun Islam.'],
[7,11,'Pendidikan Jasmani dan Kesihatan','Apakah fungsi utama jantung ketika bersenam?','Mengepam darah','Menghasilkan udara','Mencerna makanan','Menyimpan air','Jantung mengepam darah untuk membekalkan oksigen.'],
[7,11,'Pendidikan Seni Visual','Apakah fungsi perspektif dalam lukisan?','Menggambarkan kedalaman ruang','Mengukur suhu','Menghasilkan bunyi','Mengira tempo','Perspektif mencipta ilusi kedalaman.'],
[7,11,'Pendidikan Muzik','Apakah dinamik dalam muzik?','Kuat atau lembut bunyi','Kelajuan sahaja','Warna alat muzik','Bilangan penonton','Dinamik menerangkan kelantangan bunyi.'],
[10,11,'Bahasa Melayu','Pilih ayat pasif yang gramatis.','Buku itu dibaca oleh Amin.','Amin membaca buku itu.','Amin sedang membaca.','Buku itu tebal.','Ayat pasif mengutamakan objek yang menerima perbuatan.'],
[10,11,'English','Which connector signals contrast?','However','Therefore','Moreover','Consequently','However introduces a contrast.'],
[10,11,'Sains','Apakah yang berlaku kepada kadar tindak balas apabila suhu meningkat, jika faktor lain tetap?','Biasanya meningkat','Sentiasa sifar','Sentiasa menurun','Tidak pernah berubah','Zarah bergerak lebih pantas dan lebih banyak perlanggaran berkesan berlaku.'],
[10,11,'Sejarah','Bilakah Malaysia dibentuk?','16 September 1963','31 Ogos 1957','1 Januari 1960','9 Ogos 1965','Malaysia dibentuk pada 16 September 1963.'],
[10,11,'Geografi','Apakah maksud urbanisasi?','Pertambahan penduduk bandar dan perkembangan kawasan bandar','Pengurangan semua bandar','Pembentukan gunung','Perubahan pasang surut','Urbanisasi ialah proses pertumbuhan dan perkembangan bandar.'],
[10,11,'Fizik','Jika daya 12 N bertindak pada jisim 3 kg, berapakah pecutannya?','4 m/s²','36 m/s²','9 m/s²','15 m/s²','F=ma, maka a=12/3=4 m/s².'],
[10,11,'Fizik','Apakah unit SI bagi tenaga?','Joule','Watt','Newton','Ampere','Tenaga diukur dalam joule.'],
[10,11,'Kimia','Larutan berair dengan pH 3 pada 25°C adalah apa?','Berasid','Neutral','Beralkali','Tidak boleh dikelaskan','pH di bawah 7 menunjukkan larutan berasid pada 25°C.'],
[10,11,'Kimia','Apakah zarah subatom yang bercas negatif?','Elektron','Proton','Neutron','Nukleus','Elektron membawa cas negatif.'],
[10,11,'Biologi','Apakah fungsi utama eritrosit?','Mengangkut oksigen','Menghasilkan antibodi','Mencerna protein','Menghasilkan hempedu','Sel darah merah mengangkut oksigen melalui hemoglobin.'],
[10,11,'Biologi','Proses manakah menghasilkan gamet dengan separuh bilangan kromosom?','Meiosis','Mitosis','Osmosis','Difusi','Meiosis mengurangkan bilangan kromosom kepada separuh.'],
[10,11,'Matematik Tambahan','Apakah pembezaan x³ terhadap x?','3x²','x²','3x','x⁴/4','Gunakan petua kuasa: d(x³)/dx=3x².'],
[10,11,'Matematik Tambahan','Jika log₁₀(x)=2, apakah x?','100','20','10','1000','x=10²=100.'],
[10,11,'Prinsip Perakaunan','Apakah persamaan asas perakaunan?','Aset = Liabiliti + Ekuiti','Aset = Hasil − Belanja','Liabiliti = Aset + Ekuiti','Ekuiti = Aset + Liabiliti','Aset dibiayai oleh liabiliti dan ekuiti.'],
[10,11,'Ekonomi','Apakah kos lepas?','Pilihan terbaik yang dilepaskan','Semua kos wang','Jumlah hasil','Harga jualan sahaja','Kos lepas ialah nilai alternatif terbaik yang dikorbankan.'],
[10,11,'Perniagaan','Apakah maksud untung apabila hasil melebihi kos?','Lebihan hasil selepas kos','Jumlah kos sahaja','Jumlah hutang','Modal awal sahaja','Untung ialah lebihan hasil berbanding kos.'],
[10,11,'Sains Komputer','Which structure repeats instructions while a condition is true?','Loop','Variable','Constant','Comment','A loop repeats instructions based on a condition.'],
[10,11,'Sains Komputer','Apakah kekunci primer dalam pangkalan data?','Medan yang mengenal pasti rekod secara unik','Medan yang mesti berulang','Nama jadual sahaja','Warna borang','Kekunci primer mengenal pasti setiap rekod secara unik.'],
[7,11,'Bahasa Cina','Which Chinese phrase means “thank you”?','谢谢','你好','再见','早上好','谢谢 means thank you.'],
[7,11,'Bahasa Tamil','Which Tamil word means school?','பள்ளி','மரம்','கடல்','மலை','பள்ளி means school.'],
[7,11,'Bahasa Arab','Which Arabic word means school?','مدرسة','مطار','سوق','حديقة','مدرسة means school.']
];
function item(id,subject,prompt,correct,wrong1,wrong2,wrong3,explanation,offset=0){
 const choices=[correct,wrong1,wrong2,wrong3];
 // Rotate correct position deterministically; IDs stable for a given bank version.
 const options=Array.from({length:4},(_,i)=>({id:String(i+1),text:choices[(i+offset)%4]}));
 return {id,subject,prompt,options,correctAnswer:options.find(o=>o.text===correct).id,explanation};
}
export const generalScored=g.map((r,i)=>item('g2-'+(i+1),...r,i%4));
export const generalPractice=g.map((r,i)=>item('gp2-'+(i+1),...r,(i+1)%4));
export const subjectBank=rows.map(([minLevel,maxLevel,...r],i)=>({...item('my1-'+(i+1),...r,i%4),minLevel,maxLevel}));
// Per-year arithmetic/algebra practice. The formulas and options use exact integer answers.
for(let level=1;level<=11;level++){
 for(let n=1;n<=12;n++){
  let prompt,correct,explanation;
  if(level<=3){const a=level*10+n,b=n+level;correct=a+b;prompt=a+' + '+b+' = ?';explanation=a+' + '+b+' = '+correct+'.'}
  else if(level<=6){const a=level+n,b=level+2;correct=a*b;prompt='Berapakah '+a+' × '+b+'?';explanation=a+' × '+b+' = '+correct+'.'}
  else{const a=level-5,b=n+level,x=n+2;correct=x;prompt='Cari x: '+a+'x + '+b+' = '+(a*x+b);explanation='Tolak '+b+' dan bahagikan dengan '+a+' untuk memperoleh x = '+x+'.'}
  subjectBank.push({...item('my1-m-'+level+'-'+n,'Matematik',prompt,String(correct),String(correct+1),String(correct+2),String(correct-1),explanation,n%4),minLevel:level,maxLevel:level});
 }
}
export const levels=Array.from({length:11},(_,i)=>({id:i+1,label:i<6?'Tahun '+(i+1):'Tingkatan '+(i-5),typicalAge:i+7}));
