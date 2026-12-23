import Foundation
enum NativeDeviceLinkCode {
    private static let prefix="schoolday-device-link:v1:"
    static func valid(_ value:String)->Bool {
        value.utf8.count==64 && value.utf8.allSatisfy{(48...57).contains($0)||(97...102).contains($0)}
    }
    static func scanned(_ value:String)->String? {
        guard value.hasPrefix(prefix) else{return nil}
        let challenge=String(value.dropFirst(prefix.count))
        return valid(challenge) ? challenge:nil
    }
}
