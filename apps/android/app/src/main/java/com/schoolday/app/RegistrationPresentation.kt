package com.schoolday.app
import org.json.JSONArray
import org.json.JSONObject
internal object RegistrationPresentation {
 val languages=listOf("en" to "English","ms" to "Bahasa Malaysia","zh" to "中文","ta" to "தமிழ்")
 private val strings=mapOf("Institution" to listOf("Institusi","院校","நிறுவனம்"),"Search institution" to listOf("Cari institusi","搜索院校","நிறுவனத்தைத் தேடுக"),"Customer support" to listOf("Khidmat pelanggan","客户支持","வாடிக்கையாளர் ஆதரவு"),
"Sign in" to listOf("Log masuk","登录","உள்நுழை"),
"Login" to listOf("Log masuk","登录","உள்நுழை"),
"Register" to listOf("Daftar","注册","பதிவு"),
"Full name" to listOf("Nama penuh","全名","முழுப் பெயர்"),
"NRIC (12 digits)" to listOf("No. KP (12 digit)","身份证号码（12位）","அடையாள அட்டை எண் (12 இலக்கங்கள்)"),
"Confirm birth year" to listOf("Sahkan tahun lahir","确认出生年份","பிறந்த ஆண்டை உறுதிசெய்க"),
"Birth date" to listOf("Tarikh lahir","出生日期","பிறந்த தேதி"),
"Birth state" to listOf("Negeri kelahiran","出生州属","பிறந்த மாநிலம்"),
"NRIC sex indicator (estimated)" to listOf("Penunjuk jantina KP (anggaran)","身份证性别推测","அடையாள எண் பாலினக் குறிப்பு (மதிப்பீடு)"),
"Male" to listOf("Lelaki","男","ஆண்"),
"Female" to listOf("Perempuan","女","பெண்"),
"Unknown or outside Malaysia" to listOf("Tidak diketahui atau luar Malaysia","未知或马来西亚境外","தெரியவில்லை அல்லது மலேசியாவிற்கு வெளியே"),
"Search primary institution" to listOf("Cari institusi utama","搜索主要院校","முதன்மை நிறுவனத்தைத் தேடுக"),
"Primary institution (optional)" to listOf("Institusi utama (pilihan)","主要院校（选填）","முதன்மை நிறுவனம் (விருப்பம்)"),
"Not selected" to listOf("Belum dipilih","未选择","தேர்ந்தெடுக்கவில்லை"),
"Email" to listOf("E-mel","电子邮件","மின்னஞ்சல்"),
"I agree to registration data processing and the Terms of Service." to listOf("Saya bersetuju dengan pemprosesan data pendaftaran dan Terma Perkhidmatan.","我同意处理注册资料及服务条款。","பதிவுத் தரவுச் செயலாக்கத்திற்கும் சேவை விதிமுறைகளுக்கும் ஒப்புக்கொள்கிறேன்."),
"Privacy policy" to listOf("Dasar Privasi","隐私政策","தனியுரிமைக் கொள்கை"),
"Terms of Service" to listOf("Terma Perkhidmatan","服务条款","சேவை விதிமுறைகள்"),
"Send login code" to listOf("Hantar kod log masuk","发送登录验证码","உள்நுழைவு குறியீட்டை அனுப்பு"),
"Service status" to listOf("Status perkhidmatan","服务状态","சேவை நிலை"),
"Login code" to listOf("Kod log masuk","登录验证码","உள்நுழைவு குறியீடு"),
"Verify code" to listOf("Sahkan kod","验证验证码","குறியீட்டைச் சரிபார்"),
"Resend same code" to listOf("Hantar semula kod sama","重新发送相同验证码","அதே குறியீட்டை மீண்டும் அனுப்பு"),
"Check your email for the six-digit login code." to listOf("Semak e-mel anda untuk kod log masuk enam digit.","请查收电子邮件中的六位验证码。","ஆறு இலக்க உள்நுழைவு குறியீட்டிற்கு மின்னஞ்சலைச் சரிபார்க்கவும்."),
"Enter a valid 12-digit NRIC." to listOf("Masukkan nombor KP 12 digit yang sah.","请输入有效的12位身份证号码。","சரியான 12 இலக்க அடையாள எண்ணை உள்ளிடவும்."),
"Invalid NRIC birth date." to listOf("Tarikh lahir KP tidak sah.","身份证出生日期无效。","அடையாள எண்ணின் பிறந்த தேதி தவறானது."),
"NRIC birthplace code is not recognized." to listOf("Kod tempat lahir KP tidak dikenali.","身份证出生地代码无法识别。","பிறப்பிடக் குறியீடு அங்கீகரிக்கப்படவில்லை."),
"Confirm your four-digit birth year." to listOf("Sahkan tahun lahir empat digit.","请确认四位出生年份。","நான்கு இலக்க பிறந்த ஆண்டை உறுதிசெய்க."),
"NRIC birth date and year do not match." to listOf("Tarikh dan tahun lahir KP tidak sepadan.","身份证出生日期与年份不符。","பிறந்த தேதியும் ஆண்டும் பொருந்தவில்லை."),
"Enter a valid birth year." to listOf("Masukkan tahun lahir yang sah.","请输入有效出生年份。","சரியான பிறந்த ஆண்டை உள்ளிடவும்."),
"Language" to listOf("Bahasa","语言","மொழி"),
"Request code in" to listOf("Minta kod dalam","重新请求倒计时","குறியீடு கோர"),
"Resend in" to listOf("Hantar semula dalam","重发倒计时","மீண்டும் அனுப்ப"))
 fun institutionName(name:String):String{
  var value=name.trim()
  val rules=listOf("^(?:SEKOLAH\\s+JENIS\\s+KEBANGSAAN\\s*\\(\\s*(?:CINA|C)\\s*\\)|SJK\\s*\\(C\\)|SJKC)(?=\\s|$)" to "SJK(C)","^(?:SEKOLAH\\s+JENIS\\s+KEBANGSAAN\\s*\\(\\s*(?:TAMIL|T)\\s*\\)|SJK\\s*\\(T\\)|SJKT)(?=\\s|$)" to "SJK(T)","^(?:SEKOLAH\\s+MENENGAH\\s+KEBANGSAAN|SMK)(?=\\s|$)" to "SMK","^(?:SEKOLAH\\s+MENENG?GAH\\s+AGAMA|SMA)(?=\\s|$)" to "SMA","^(?:SEKOLAH\\s+BERASRAMA\\s+PENUH\\s+INTEGRASI|SBPI)(?=\\s|$)" to "SBPI","^(?:MAKTAB\\s+RENDAH\\s+SAINS\\s+MARA|MRSM)(?=\\s|$)" to "MRSM","^(?:SEKOLAH\\s+KEBANGSAAN|SK)(?=\\s|$)" to "SK")
  for((pattern,full) in rules)value=value.replace(Regex(pattern,RegexOption.IGNORE_CASE),full)
  if(Regex("^(universiti|university)\\b",RegexOption.IGNORE_CASE).containsMatchIn(value))value=value.replace(Regex("\\s+\\([A-Za-z0-9 /-]{2,18}\\)\\s*$"),"")
  return value
 }
 fun text(lang:String,key:String):String{val i=listOf("ms","zh","ta").indexOf(lang);return if(i<0)key else strings[key]?.get(i)?:key}
 private val states=mapOf("10" to "Selangor","11" to "Terengganu","12" to "Sabah","13" to "Sarawak","14" to "Kuala Lumpur","15" to "Labuan","16" to "Putrajaya","21" to "Johor","22" to "Johor","23" to "Johor","24" to "Johor","25" to "Kedah","26" to "Kedah","27" to "Kedah","28" to "Kelantan","29" to "Kelantan","30" to "Melaka","31" to "Negeri Sembilan","32" to "Pahang","33" to "Pahang","34" to "Pulau Pinang","35" to "Pulau Pinang","36" to "Perak","37" to "Perak","38" to "Perak","39" to "Perak","40" to "Perlis","41" to "Selangor","42" to "Selangor","43" to "Selangor","44" to "Selangor","45" to "Terengganu","46" to "Terengganu","47" to "Sabah","48" to "Sabah","49" to "Sabah","50" to "Sarawak","51" to "Sarawak","52" to "Sarawak","53" to "Sarawak","54" to "Kuala Lumpur","55" to "Kuala Lumpur","56" to "Kuala Lumpur","57" to "Kuala Lumpur","58" to "Labuan","59" to "Negeri Sembilan","01" to "Johor","02" to "Kedah","03" to "Kelantan","04" to "Melaka","05" to "Negeri Sembilan","06" to "Pahang","07" to "Pulau Pinang","08" to "Perak","09" to "Perlis")
 fun years(raw:String,valid:(String,String)->String?):List<String>{val n=raw.replace("-","");if(!n.matches(Regex("[0-9]{12}")))return emptyList();val yy=n.take(2).toInt();return listOf(1900+yy,2000+yy).map{it.toString()}.filter{valid(raw,it)==null}}
 fun preview(raw:String,year:String):Triple<String,String,String>{val n=raw.replace("-","");if(n.length!=12)return Triple("","","");return Triple(year+"-"+n.substring(2,4)+"-"+n.substring(4,6),states[n.substring(6,8)]?:"Unknown or outside Malaysia",if(n.last().digitToInt()%2==1)"Male" else "Female")}
 fun featured():List<JSONObject>{val a=JSONArray("[{\"id\":\"my-smk-cyberjaya\",\"name\":\"SMK Cyberjaya\",\"kind\":\"school\",\"level\":\"secondary\",\"featured\":true},{\"id\":\"my-sk-cyberjaya\",\"name\":\"SK Cyberjaya\",\"kind\":\"school\",\"level\":\"primary\",\"featured\":true},{\"id\":\"my-sk-jerantut\",\"name\":\"SK Jerantut\",\"kind\":\"school\",\"level\":\"primary\",\"featured\":true},{\"id\":\"my-um\",\"name\":\"Universiti Malaya\",\"kind\":\"university\",\"level\":\"higher\",\"featured\":true},{\"id\":\"my-unikl\",\"name\":\"Universiti Kuala Lumpur (UniKL)\",\"kind\":\"university\",\"level\":\"higher\",\"featured\":true},{\"id\":\"my-uia\",\"name\":\"Universiti Islam Antarabangsa Malaysia (UIA / UIAM)\",\"kind\":\"university\",\"level\":\"higher\",\"featured\":true},{\"id\":\"my-perdana\",\"name\":\"Perdana University\",\"kind\":\"university\",\"level\":\"higher\",\"featured\":true},{\"id\":\"my-upm\",\"name\":\"Universiti Putra Malaysia (UPM)\",\"kind\":\"university\",\"level\":\"higher\",\"featured\":true}]");return (0 until a.length()).map{a.getJSONObject(it)}}

 fun bundled(context:android.content.Context):List<JSONObject>{
  val merged=featured().associateBy{it.getString("id")}.toMutableMap()
  fun normalize(name:String)=name.replace(Regex("^SEKOLAH JENIS KEBANGSAAN\\s*\\(\\s*(?:TAMIL|T)\\s*\\)",RegexOption.IGNORE_CASE),"SJK(T)").replace(Regex("^SEKOLAH JENIS KEBANGSAAN\\s*\\(\\s*(?:CINA|C)\\s*\\)",RegexOption.IGNORE_CASE),"SJK(C)").replace(Regex("^SEKOLAH MENENGAH KEBANGSAAN\\b",RegexOption.IGNORE_CASE),"SMK").replace(Regex("^SEKOLAH KEBANGSAAN\\b",RegexOption.IGNORE_CASE),"SK")
  fun add(id:String,name:String,kind:String,level:String,state:String?=null,code:String?=null){val r=JSONObject().put("id",id).put("name",name).put("kind",kind).put("level",level).put("featured",merged.containsKey(id));if(state!=null)r.put("state",state);if(code!=null)r.put("code",code);merged[id]=r}
  try{val p=JSONObject(context.assets.open("malaysia-institutions.json").bufferedReader().use{it.readText()});val schools=p.getJSONArray("schools");for(i in 0 until schools.length()){val row=schools.getJSONArray(i);add(row.getString(0),normalize(row.getString(1)),"school",row.getString(3),row.getString(4),row.getString(2))};val universities=p.getJSONArray("universities");for(i in 0 until universities.length()){val row=universities.getJSONArray(i);add(row.getString(0),row.getString(1),row.getString(2),"higher")}}catch(_:Exception){}
  try{val existing=merged.values.map{it.getString("name").uppercase()}.toSet();val p=JSONObject(context.assets.open("malaysia-mrsm.json").bufferedReader().use{it.readText()}).getJSONArray("schools");for(i in 0 until p.length()){val row=p.getJSONArray(i);if(!merged.containsKey(row.getString(0))&&row.getString(1).uppercase() !in existing)add(row.getString(0),row.getString(1),"school","secondary",row.getString(2))}}catch(_:Exception){}
  return merged.values.sortedWith(compareByDescending<JSONObject>{it.optBoolean("featured")}.thenBy{it.optString("name")})
 }
}
