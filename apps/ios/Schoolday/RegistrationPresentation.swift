import Foundation
enum RegistrationPresentation {
 static let languages=[("en","English"),("ms","Bahasa Malaysia"),("zh","中文"),("ta","தமிழ்")]
 private static let strings:[String:[String]]=["Institution":["Institusi","院校","நிறுவனம்"],"Search institution":["Cari institusi","搜索院校","நிறுவனத்தைத் தேடுக"],"Customer support":["Khidmat pelanggan","客户支持","வாடிக்கையாளர் ஆதரவு"],
"Sign in":["Log masuk","登录","உள்நுழை"],
"Login":["Log masuk","登录","உள்நுழை"],
"Register":["Daftar","注册","பதிவு"],
"Full name":["Nama penuh","全名","முழுப் பெயர்"],
"NRIC (12 digits)":["No. KP (12 digit)","身份证号码（12位）","அடையாள அட்டை எண் (12 இலக்கங்கள்)"],
"Confirm birth year":["Sahkan tahun lahir","确认出生年份","பிறந்த ஆண்டை உறுதிசெய்க"],
"Birth date":["Tarikh lahir","出生日期","பிறந்த தேதி"],
"Birth state":["Negeri kelahiran","出生州属","பிறந்த மாநிலம்"],
"NRIC sex indicator (estimated)":["Penunjuk jantina KP (anggaran)","身份证性别推测","அடையாள எண் பாலினக் குறிப்பு (மதிப்பீடு)"],
"Male":["Lelaki","男","ஆண்"],
"Female":["Perempuan","女","பெண்"],
"Unknown or outside Malaysia":["Tidak diketahui atau luar Malaysia","未知或马来西亚境外","தெரியவில்லை அல்லது மலேசியாவிற்கு வெளியே"],
"Search primary institution":["Cari institusi utama","搜索主要院校","முதன்மை நிறுவனத்தைத் தேடுக"],
"Primary institution (optional)":["Institusi utama (pilihan)","主要院校（选填）","முதன்மை நிறுவனம் (விருப்பம்)"],
"Not selected":["Belum dipilih","未选择","தேர்ந்தெடுக்கவில்லை"],
"Email":["E-mel","电子邮件","மின்னஞ்சல்"],
"I agree to registration data processing and the Terms of Service.":["Saya bersetuju dengan pemprosesan data pendaftaran dan Terma Perkhidmatan.","我同意处理注册资料及服务条款。","பதிவுத் தரவுச் செயலாக்கத்திற்கும் சேவை விதிமுறைகளுக்கும் ஒப்புக்கொள்கிறேன்."],
"Privacy policy":["Dasar Privasi","隐私政策","தனியுரிமைக் கொள்கை"],
"Terms of Service":["Terma Perkhidmatan","服务条款","சேவை விதிமுறைகள்"],
"Send login code":["Hantar kod log masuk","发送登录验证码","உள்நுழைவு குறியீட்டை அனுப்பு"],
"Service status":["Status perkhidmatan","服务状态","சேவை நிலை"],
"Login code":["Kod log masuk","登录验证码","உள்நுழைவு குறியீடு"],
"Verify code":["Sahkan kod","验证验证码","குறியீட்டைச் சரிபார்"],
"Resend same code":["Hantar semula kod sama","重新发送相同验证码","அதே குறியீட்டை மீண்டும் அனுப்பு"],
"Check your email for the six-digit login code.":["Semak e-mel anda untuk kod log masuk enam digit.","请查收电子邮件中的六位验证码。","ஆறு இலக்க உள்நுழைவு குறியீட்டிற்கு மின்னஞ்சலைச் சரிபார்க்கவும்."],
"Enter a valid 12-digit NRIC.":["Masukkan nombor KP 12 digit yang sah.","请输入有效的12位身份证号码。","சரியான 12 இலக்க அடையாள எண்ணை உள்ளிடவும்."],
"Invalid NRIC birth date.":["Tarikh lahir KP tidak sah.","身份证出生日期无效。","அடையாள எண்ணின் பிறந்த தேதி தவறானது."],
"NRIC birthplace code is not recognized.":["Kod tempat lahir KP tidak dikenali.","身份证出生地代码无法识别。","பிறப்பிடக் குறியீடு அங்கீகரிக்கப்படவில்லை."],
"Confirm your four-digit birth year.":["Sahkan tahun lahir empat digit.","请确认四位出生年份。","நான்கு இலக்க பிறந்த ஆண்டை உறுதிசெய்க."],
"NRIC birth date and year do not match.":["Tarikh dan tahun lahir KP tidak sepadan.","身份证出生日期与年份不符。","பிறந்த தேதியும் ஆண்டும் பொருந்தவில்லை."],
"Enter a valid birth year.":["Masukkan tahun lahir yang sah.","请输入有效出生年份。","சரியான பிறந்த ஆண்டை உள்ளிடவும்."],
"Language":["Bahasa","语言","மொழி"],
"Request code in":["Minta kod dalam","重新请求倒计时","குறியீடு கோர"],
"Resend in":["Hantar semula dalam","重发倒计时","மீண்டும் அனுப்ப"]]
 static func institutionName(_ name:String)->String{
  var value=name.trimmingCharacters(in:.whitespacesAndNewlines)
  let rules:[(String,String)]=[("^(?:SEKOLAH\\s+JENIS\\s+KEBANGSAAN\\s*\\(\\s*(?:CINA|C)\\s*\\)|SJK\\s*\\(C\\)|SJKC)(?=\\s|$)","SJK(C)"),("^(?:SEKOLAH\\s+JENIS\\s+KEBANGSAAN\\s*\\(\\s*(?:TAMIL|T)\\s*\\)|SJK\\s*\\(T\\)|SJKT)(?=\\s|$)","SJK(T)"),("^(?:SEKOLAH\\s+MENENGAH\\s+KEBANGSAAN|SMK)(?=\\s|$)","SMK"),("^(?:SEKOLAH\\s+MENENG?GAH\\s+AGAMA|SMA)(?=\\s|$)","SMA"),("^(?:SEKOLAH\\s+BERASRAMA\\s+PENUH\\s+INTEGRASI|SBPI)(?=\\s|$)","SBPI"),("^(?:MAKTAB\\s+RENDAH\\s+SAINS\\s+MARA|MRSM)(?=\\s|$)","MRSM"),("^(?:SEKOLAH\\s+KEBANGSAAN|SK)(?=\\s|$)","SK")]
  for (pattern,full) in rules{value=value.replacingOccurrences(of:pattern,with:full,options:[.regularExpression,.caseInsensitive])}
  if value.range(of:"^(universiti|university)\\b",options:[.regularExpression,.caseInsensitive]) != nil{value=value.replacingOccurrences(of:"\\s+\\([A-Za-z0-9 /-]{2,18}\\)\\s*$",with:"",options:.regularExpression)}
  return value
 }
 static func text(_ lang:String,_ key:String)->String{guard let i=["ms","zh","ta"].firstIndex(of:lang) else{return key};return strings[key]?[i] ?? key}
 private static let states:[String:String]=["10":"Selangor","11":"Terengganu","12":"Sabah","13":"Sarawak","14":"Kuala Lumpur","15":"Labuan","16":"Putrajaya","21":"Johor","22":"Johor","23":"Johor","24":"Johor","25":"Kedah","26":"Kedah","27":"Kedah","28":"Kelantan","29":"Kelantan","30":"Melaka","31":"Negeri Sembilan","32":"Pahang","33":"Pahang","34":"Pulau Pinang","35":"Pulau Pinang","36":"Perak","37":"Perak","38":"Perak","39":"Perak","40":"Perlis","41":"Selangor","42":"Selangor","43":"Selangor","44":"Selangor","45":"Terengganu","46":"Terengganu","47":"Sabah","48":"Sabah","49":"Sabah","50":"Sarawak","51":"Sarawak","52":"Sarawak","53":"Sarawak","54":"Kuala Lumpur","55":"Kuala Lumpur","56":"Kuala Lumpur","57":"Kuala Lumpur","58":"Labuan","59":"Negeri Sembilan","01":"Johor","02":"Kedah","03":"Kelantan","04":"Melaka","05":"Negeri Sembilan","06":"Pahang","07":"Pulau Pinang","08":"Perak","09":"Perlis"]
 static func years(_ raw:String,valid:(String,String)->String?)->[String]{let n=raw.replacingOccurrences(of:"-",with:"");guard n.range(of:"^[0-9]{12}$",options:.regularExpression) != nil,let yy=Int(n.prefix(2)) else{return []};return [1900+yy,2000+yy].map{String($0)}.filter{valid(raw,$0)==nil}}
 static func preview(_ raw:String,_ year:String)->(date:String,state:String,sex:String){let n=Array(raw.replacingOccurrences(of:"-",with:""));guard n.count==12 else{return ("","","")};return (year+"-"+String(n[2..<4])+"-"+String(n[4..<6]),states[String(n[6..<8])] ?? "Unknown or outside Malaysia",(Int(String(n[11])) ?? 0)%2==1 ? "Male":"Female")}
 static let featuredJSON=Data("[{\"id\":\"my-smk-cyberjaya\",\"name\":\"SMK Cyberjaya\",\"kind\":\"school\",\"level\":\"secondary\",\"featured\":true},{\"id\":\"my-sk-cyberjaya\",\"name\":\"SK Cyberjaya\",\"kind\":\"school\",\"level\":\"primary\",\"featured\":true},{\"id\":\"my-sk-jerantut\",\"name\":\"SK Jerantut\",\"kind\":\"school\",\"level\":\"primary\",\"featured\":true},{\"id\":\"my-um\",\"name\":\"Universiti Malaya\",\"kind\":\"university\",\"level\":\"higher\",\"featured\":true},{\"id\":\"my-unikl\",\"name\":\"Universiti Kuala Lumpur (UniKL)\",\"kind\":\"university\",\"level\":\"higher\",\"featured\":true},{\"id\":\"my-uia\",\"name\":\"Universiti Islam Antarabangsa Malaysia (UIA / UIAM)\",\"kind\":\"university\",\"level\":\"higher\",\"featured\":true},{\"id\":\"my-perdana\",\"name\":\"Perdana University\",\"kind\":\"university\",\"level\":\"higher\",\"featured\":true},{\"id\":\"my-upm\",\"name\":\"Universiti Putra Malaysia (UPM)\",\"kind\":\"university\",\"level\":\"higher\",\"featured\":true}]".utf8)

 private struct BundledDirectory:Decodable{let schools:[[String]];let universities:[[String]]}
 private struct BundledMRSM:Decodable{let schools:[[String]]}
 static func bundledInstitutions()->[PublicInstitution]{
    var merged=Dictionary(uniqueKeysWithValues:((try? JSONDecoder().decode([PublicInstitution].self,from:featuredJSON)) ?? []).map{($0.id,$0)})
    func normalize(_ name:String)->String{
      let rules=[("^SEKOLAH JENIS KEBANGSAAN\\s*\\(\\s*(?:TAMIL|T)\\s*\\)","SJK(T)"),("^SEKOLAH JENIS KEBANGSAAN\\s*\\(\\s*(?:CINA|C)\\s*\\)","SJK(C)"),("^SEKOLAH MENENGAH KEBANGSAAN\\b","SMK"),("^SEKOLAH KEBANGSAAN\\b","SK")]
      return rules.reduce(name){value,rule in value.replacingOccurrences(of:rule.0,with:rule.1,options:[.regularExpression,.caseInsensitive])}
    }
    if let url=Bundle.main.url(forResource:"malaysia-institutions",withExtension:"json"),let data=try? Data(contentsOf:url),let pack=try? JSONDecoder().decode(BundledDirectory.self,from:data){
       for row in pack.schools where row.count>=5{let id=row[0];merged[id]=PublicInstitution(id:id,name:normalize(row[1]),kind:"school",level:row[3],featured:merged[id] != nil,state:row[4],code:row[2],canonicalName:row[1])}
       for row in pack.universities where row.count>=3{let id=row[0];merged[id]=PublicInstitution(id:id,name:row[1],kind:row[2],level:"higher",featured:merged[id] != nil,state:nil,code:nil,canonicalName:nil)}
    }
    if let url=Bundle.main.url(forResource:"malaysia-mrsm",withExtension:"json"),let data=try? Data(contentsOf:url),let pack=try? JSONDecoder().decode(BundledMRSM.self,from:data){
       let existing=Set(merged.values.map{$0.name.uppercased()})
       for row in pack.schools where row.count>=3 && merged[row[0]]==nil && !existing.contains(row[1].uppercased()){merged[row[0]]=PublicInstitution(id:row[0],name:row[1],kind:"school",level:"secondary",featured:false,state:row[2],code:nil,canonicalName:nil)}
    }
    return merged.values.sorted{a,b in a.featured != b.featured ? a.featured : a.name.localizedCaseInsensitiveCompare(b.name) == .orderedAscending}
 }
}
