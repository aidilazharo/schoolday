import SwiftUI
import CryptoKit
import Foundation

private final class PracticeRedirectGuard: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

actor PracticeVault {
    static let shared = PracticeVault()
    static let topics = ["kindergarten/age-5/counting/ms-MY","primary/year-5/mathematics/ms-MY",
                         "secondary/form-3/mathematics/en-MY","university/general/research-methods/en-MY"]
    struct Question: Decodable {
        struct Choice: Decodable { let id, text: String }
        let id, type, question, correctAnswer, explanation: String
        let options: [Choice]
    }
    struct Quiz: Decodable {
        struct Age: Decodable { let min, max: Int }
        let schemaVersion, version, rewardPoints: Int
        let title, mode, country, educationLevel, grade, subject, language, quizId: String
        let questions: [Question]
        let ageRange: Age
    }
    struct Mark: Codable, Equatable {
        let topic, digest: String
        let policy, version: Int
    }
    struct Evidence: Codable {
        let manifest, signature, artifact: Data
        var mark: Mark?
    }
    struct Index: Decodable {
        struct Entry: Decodable {
            let kind, path, sha256: String
            let bytes: Int
            let country, educationLevel, grade, subject, language, quizId: String?
            let version: Int?
        }
        let entries: [Entry]
        let schemaVersion, policyVersion, expiresAt: Int
        let signing: String
    }
    struct Envelope: Decodable {
        let keyId, algorithm: String
        let signature: Data
    }
    enum Failure: Error { case invalid }
    static func hash(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x",$0) }.joined()
    }
    static func identity(_ topic: String) -> String {
        "MY-" + topic.split(separator:"/").dropFirst().joined(separator:"-")
    }
    static func verify(_ record: Evidence, topic: String, pin: String, previous: Mark?, now: Int) throws -> (Quiz,Mark) {
        let decoder = JSONDecoder()
        let envelope = try decoder.decode(Envelope.self, from:record.signature)
        guard let spki = Data(base64Encoded:pin), spki.count == 44,
              spki.prefix(12).base64EncodedString() == "MCowBQYDK2VwAyEA",
              envelope.algorithm == "Ed25519", envelope.keyId == hash(spki) else { throw Failure.invalid }
        let key = try Curve25519.Signing.PublicKey(rawRepresentation:spki.suffix(32))
        guard key.isValidSignature(envelope.signature,for:record.manifest) else { throw Failure.invalid }
        let index = try decoder.decode(Index.self,from:record.manifest)
        let id = identity(topic)
        let matches = index.entries.filter { $0.quizId == id }
        guard index.schemaVersion == 2, index.signing == "Ed25519", index.policyVersion > 0,
              index.policyVersion <= 9007199254740991, now >= 0, now < index.expiresAt,
              index.expiresAt <= 8640000000000000, matches.count == 1, let entry = matches.first,
              let version = entry.version, version > 0, version <= 9007199254740991,
              entry.kind == "quiz", entry.path == "/v1/quizzes/MY/\(topic)/v\(version).json",
              index.entries.filter({$0.path == entry.path}).count == 1, entry.bytes == record.artifact.count,
              entry.sha256 == hash(record.artifact) else { throw Failure.invalid }
        let mark = Mark(topic:topic,digest:entry.sha256,policy:index.policyVersion,version:version)
        if let previous {
            guard previous.topic == topic, previous.policy <= mark.policy, previous.version <= version,
                  previous.version != version || previous.digest == mark.digest else { throw Failure.invalid }
        }
        if let saved = record.mark, saved != mark { throw Failure.invalid }
        let q = try decoder.decode(Quiz.self,from:record.artifact)
        let values = [q.educationLevel,q.grade,q.subject,q.language]
        guard q.country == "MY", values.joined(separator:"/") == topic, q.quizId == id,
              entry.country == q.country, entry.educationLevel == q.educationLevel, entry.grade == q.grade,
              entry.subject == q.subject, entry.language == q.language, q.version == version,
              q.schemaVersion == 1, q.mode == "practice", q.rewardPoints == 0, !q.title.isEmpty,
              q.ageRange.min >= 3, q.ageRange.min <= q.ageRange.max, q.ageRange.max <= 120,
              (1...500).contains(q.questions.count), Set(q.questions.map{$0.id}).count == q.questions.count
        else { throw Failure.invalid }
        func valid(_ id: String) -> Bool { id.range(of:"^[A-Za-z0-9_-]+$",options:.regularExpression) != nil }
        for item in q.questions {
            let ids = Set(item.options.map{$0.id})
            guard item.type == "multiple_choice", valid(item.id), !item.question.isEmpty, !item.explanation.isEmpty,
                  (2...6).contains(item.options.count), ids.count == item.options.count, ids.contains(item.correctAnswer),
                  item.options.allSatisfy({valid($0.id) && !$0.text.isEmpty}) else { throw Failure.invalid }
        }
        return (q,mark)
    }

    static var pin: String { Bundle.main.object(forInfoDictionaryKey:"SchooldayQuizPin") as? String ?? "" }
    func open(token: String, topic: String, online: Bool) async throws -> Quiz {
        guard !token.isEmpty, Self.topics.contains(topic), !Self.pin.isEmpty,
              let host = Bundle.main.object(forInfoDictionaryKey:"SchooldayAPIBaseURL") as? String,
              host.range(of:"^https://[A-Za-z0-9.-]+$",options:.regularExpression) != nil else { throw Failure.invalid }
        let manager = FileManager.default
        let root = try manager.url(for:.applicationSupportDirectory,in:.userDomainMask,appropriateFor:nil,create:true)
        let file = root.appendingPathComponent("practice-v2-"+Self.hash(Data((host+":"+token+":"+topic).utf8)))
        var candidate: Evidence?
        if online {
            let config = URLSessionConfiguration.ephemeral
            config.httpCookieStorage = nil
            config.urlCredentialStorage = nil
            config.urlCache = nil
            config.timeoutIntervalForResource = 20
            let session = URLSession(configuration:config,delegate:PracticeRedirectGuard(),delegateQueue:nil)
            defer { session.invalidateAndCancel() }
            func fetch(_ path: String, limit: Int = 2097152) async throws -> Data {
                guard let url = URL(string:host+path) else { throw Failure.invalid }
                let (bytes,response) = try await session.bytes(from:url)
                guard (response as? HTTPURLResponse)?.statusCode == 200, response.url == url else { throw Failure.invalid }
                var data = Data()
                for try await byte in bytes {
                    guard data.count < limit else { throw Failure.invalid }
                    data.append(byte)
                }
                return data
            }
            let manifest = try await fetch("/v1/manifest.json")
            let index = try JSONDecoder().decode(Index.self,from:manifest)
            guard let version = index.entries.first(where:{$0.quizId == Self.identity(topic)})?.version, version > 0 else {throw Failure.invalid}
            let signature = try await fetch("/v1/manifest.sig.json",limit:1024)
            let artifact = try await fetch("/v1/quizzes/MY/\(topic)/v\(version).json")
            candidate = Evidence(manifest:manifest,signature:signature,artifact:artifact,mark:nil)
        }
        try Task.checkCancellation()
        // No suspension from the previous high-water read through the atomic replacement.
        var old: Evidence?
        if manager.fileExists(atPath:file.path) {
            old = try JSONDecoder().decode(Evidence.self,from:Data(contentsOf:file))
            guard old?.mark != nil else { throw Failure.invalid }
        }
        guard var record = candidate ?? old else { throw Failure.invalid }
        let (quiz,mark) = try Self.verify(record,topic:topic,pin:Self.pin,previous:old?.mark,now:Int(Date().timeIntervalSince1970*1000))
        if online {
            record.mark = mark
            try JSONEncoder().encode(record).write(to:file,options:[.atomic,.completeFileProtection])
        }
        return quiz
    }
}

struct OfflinePractice: View {
    let token: String
    @State private var topic = PracticeVault.topics[0]
    @State private var quiz: PracticeVault.Quiz?
    @State private var index = 0
    @State private var busy = false
    @State private var message = ""
    @State private var job: Task<Void,Never>?
    private func load(_ online: Bool, answer: String? = nil) {
        guard !busy else { return }
        busy = true
        job = Task { @MainActor in
            defer { busy = false }
            do {
                let fresh = try await PracticeVault.shared.open(token:token,topic:topic,online:online)
                try Task.checkCancellation()
                message = ""
                if let answer, quiz?.version == fresh.version, fresh.questions.indices.contains(index) {
                    let item = fresh.questions[index]
                    let correct = item.correctAnswer == answer
                    message = (correct ? "Correct. " : "Try again. ") + item.explanation
                    if correct { index += 1 }
                } else { index = 0 }
                quiz = fresh
            } catch {
                quiz = nil
                message = "Verified quiz unavailable. Reconnect and download again."
            }
        }
    }
    var body: some View {
        if !PracticeVault.pin.isEmpty {
            Section("Offline practice · no points") {
                Picker("Practice topic",selection:$topic) {
                    ForEach(PracticeVault.topics,id:\.self) { t in
                        Text(t.split(separator:"/").dropFirst().joined(separator:" · ")).tag(t)
                    }
                }.onChange(of:topic) { _,_ in quiz = nil; message = "" }
                Button("Download quiz") { load(true) }
                Button("Open offline") { load(false) }
                if busy { ProgressView() } else if !message.isEmpty { Text(message) }
                if let quiz {
                    Text(quiz.title)
                    if quiz.questions.indices.contains(index) {
                        let item = quiz.questions[index]
                        Text(item.question)
                        ForEach(item.options,id:\.id) { option in
                            Button(option.text) { load(false,answer:option.id) }
                        }
                    } else { Text("Practice complete") }
                }
            }.disabled(busy).onDisappear { job?.cancel() }
        }
    }
}
