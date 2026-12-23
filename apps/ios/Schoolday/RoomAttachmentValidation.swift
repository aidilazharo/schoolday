import Foundation

enum RoomAttachmentValidation {
    // Match the server's bounded header checks; actual server-side decoding and scanning remain required.
    static func valid(_ bytes:Data,type:String)->Bool {
        guard !bytes.isEmpty,bytes.count<=10*1024*1024 else{return false}
        if type=="application/pdf"{return bytes.prefix(5).elementsEqual(Data("%PDF-".utf8))}
        return ["video/mp4","video/quicktime"].contains(type) && bytes.count>=12 && bytes.dropFirst(4).prefix(4).elementsEqual(Data("ftyp".utf8))
    }
}
