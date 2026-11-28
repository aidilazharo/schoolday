import SwiftUI
enum GroupBrand{
 static let images:[String:String]=["school":"sk","class":"sk","staff":"sk","admin":"sk","secondary":"smk","university":"um","uni-course":"um","research-group":"um","science-club":"sk","support-sk":"sk","support-smk":"smk","support-um":"um"]
 static let names:[String:String]=["school":"SK Cyberjaya","secondary":"SMK Cyberjaya","university":"Universiti Malaya"]
 static func title(_ id:String,_ fallback:String)->String{names[id] ?? fallback}
}
struct GroupAvatar:View{
 let channel:String;let title:String;var size:CGFloat=44
 var body:some View{
  ZStack{
   if let key=GroupBrand.images[channel],let image=InstitutionLogoData.images[key]{Image(uiImage:image).resizable().scaledToFit().padding(2)}
   else {RoundedRectangle(cornerRadius:size*0.22).fill(Color.primary.opacity(0.06))}
   if GroupBrand.images[channel].flatMap({InstitutionLogoData.images[$0]})==nil{Text(String(title.prefix(1)).uppercased()).font(.system(size:size*0.40,weight:.semibold))}
  }.frame(width:size,height:size).clipShape(RoundedRectangle(cornerRadius:size*0.22)).accessibilityHidden(true)
 }
}
