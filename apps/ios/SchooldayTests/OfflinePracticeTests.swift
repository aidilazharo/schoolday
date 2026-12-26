import XCTest
import CryptoKit
@testable import Schoolday

final class OfflinePracticeTests: XCTestCase {
    func testSignedUpgradeReopenAndRejections() throws {
        let key = Curve25519.Signing.PrivateKey()
        let publicBytes = try XCTUnwrap(Data(base64Encoded:"MCowBQYDK2VwAyEA")) + key.publicKey.rawRepresentation
        let pin = publicBytes.base64EncodedString()
        let topic = PracticeVault.topics[0]
        func fixture(_ version: Int) throws -> PracticeVault.Evidence {
            let fields: [String:Any] = ["country":"MY","educationLevel":"kindergarten","grade":"age-5","subject":"counting",
                                       "language":"ms-MY","quizId":"MY-age-5-counting-ms-MY","version":version]
            var q = fields
            q["schemaVersion"] = 1
            q["title"] = "Practice"
            q["ageRange"] = ["min":5,"max":6]
            q["mode"] = "practice"
            q["rewardPoints"] = 0
            let item: [String:Any] = ["id":"q","type":"multiple_choice","question":"1+1","options":[["id":"a","text":"2"],["id":"b","text":"3"]],
                                     "correctAnswer":"a","explanation":"One plus one is two."]
            q["questions"] = [item]
            let data = try JSONSerialization.data(withJSONObject:q)
            var entry = fields
            entry["path"] = "/v1/quizzes/MY/\(topic)/v\(version).json"
            entry["bytes"] = data.count
            entry["sha256"] = PracticeVault.hash(data)
            entry["kind"] = "quiz"
            let index: [String:Any] = ["schemaVersion":2,"policyVersion":1,"signing":"Ed25519","expiresAt":100,"entries":[entry]]
            let manifest = try JSONSerialization.data(withJSONObject:index)
            let signature = try key.signature(for:manifest)
            let envelope = try JSONSerialization.data(withJSONObject:["algorithm":"Ed25519","keyId":PracticeVault.hash(publicBytes),"signature":signature.base64EncodedString()])
            return .init(manifest:manifest,signature:envelope,artifact:data,mark:nil)
        }
        var record = try fixture(2)
        let (quiz,mark) = try PracticeVault.verify(record,topic:topic,pin:pin,previous:nil,now:99)
        XCTAssertEqual(quiz.title,"Practice")
        record.mark = mark
        let stored = try JSONEncoder().encode(record)
        let copy = try JSONDecoder().decode(PracticeVault.Evidence.self,from:stored)
        XCTAssertEqual(try PracticeVault.verify(copy,topic:topic,pin:pin,previous:mark,now:99).0.version,2)
        XCTAssertThrowsError(try PracticeVault.verify(fixture(1),topic:topic,pin:pin,previous:mark,now:99))
        XCTAssertThrowsError(try PracticeVault.verify(copy,topic:topic,pin:pin,previous:mark,now:100))
        XCTAssertThrowsError(try PracticeVault.verify(copy,topic:topic,pin:"",previous:mark,now:99))
        XCTAssertThrowsError(try PracticeVault.verify(copy,topic:PracticeVault.topics[1],pin:pin,previous:mark,now:99))
        let corrupt = PracticeVault.Evidence(manifest:record.manifest,signature:record.signature,artifact:Data(),mark:mark)
        XCTAssertThrowsError(try PracticeVault.verify(corrupt,topic:topic,pin:pin,previous:mark,now:99))
    }
}
