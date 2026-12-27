import Foundation
import CryptoKit
import Security

// Separate derived-cache slot; never stored with the live room model or token.
protocol JoinedMetadataStorage: AnyObject {
    func read() throws -> Data?
    func write(_ bytes: Data) throws
    func delete() throws
    func key(create: Bool) throws -> SymmetricKey?
    func retireKey() throws
}

final class DeviceJoinedMetadataStorage: JoinedMetadataStorage {
    private enum Failure: Error { case keychain(OSStatus), invalidRecord, cleanup }
    private let service: String
    private let folderName: String
    init(fixtureNamespace: UUID? = nil) {
        let suffix = fixtureNamespace.map { ".fixture-" + $0.uuidString } ?? ""
        service = "schoolday.joined-metadata.v1" + suffix
        folderName = "schoolday-joined-metadata" + suffix
    }
    private let name = "authorized-metadata.bin"
    private func folder() throws -> URL {
        var url = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
            .appendingPathComponent(folderName, isDirectory: true)
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        var options = URLResourceValues(); options.isExcludedFromBackup = true
        try url.setResourceValues(options)
        return url
    }
    private func file() throws -> URL { try folder().appendingPathComponent(name) }
    private var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
         kSecAttrAccount as String: "current-grant"]
    }
    func read() throws -> Data? {
        let url = try file()
        guard FileManager.default.fileExists(atPath: url.path) else { return nil }
        let info = try FileManager.default.attributesOfItem(atPath: url.path)
        guard let size = info[.size] as? NSNumber, (29...262_144).contains(size.intValue) else { throw Failure.invalidRecord }
        let data = try Data(contentsOf: url)
        guard (29...262_144).contains(data.count) else { throw Failure.invalidRecord }
        return data
    }
    func write(_ bytes: Data) throws {
        guard (29...262_144).contains(bytes.count) else { throw Failure.invalidRecord }
        try bytes.write(to: file(), options: [.atomic, .completeFileProtection])
        guard try read() == bytes else { throw Failure.invalidRecord }
    }
    func delete() throws {
        let url = try file()
        if FileManager.default.fileExists(atPath: url.path) { try FileManager.default.removeItem(at: url) }
        guard !FileManager.default.fileExists(atPath: url.path) else { throw Failure.cleanup }
    }
    func key(create: Bool) throws -> SymmetricKey? {
        var query = self.query
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecSuccess {
            guard let data = result as? Data, data.count == 32 else { throw Failure.invalidRecord }
            return SymmetricKey(data: data)
        }
        guard status == errSecItemNotFound else { throw Failure.keychain(status) }
        if !create { return nil }
        let value = SymmetricKey(size: .bits256)
        var item = self.query
        item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        item[kSecValueData as String] = value.withUnsafeBytes { Data($0) }
        let add = SecItemAdd(item as CFDictionary, nil)
        guard add == errSecSuccess else { throw Failure.keychain(add) }
        return value
    }
    func retireKey() throws {
        let status = SecItemDelete(query as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw Failure.keychain(status) }
        guard try key(create: false) == nil else { throw Failure.cleanup }
    }
}

// Main-actor serialization guards late transport responses and account changes.
// No disk grant is restored in a new process; startup retires the derived slot.
@MainActor final class JoinedRoomMetadataSession {
    final class Request {
        let owner: JoinedMetadataOwner
        let started: JoinedMetadataClock
        let known: [String]
        fileprivate init(owner: JoinedMetadataOwner, started: JoinedMetadataClock, known: [String]) {
            self.owner = owner; self.started = started; self.known = known
        }
    }

    private enum Failure: Error { case invalidRecord }
    private let storage: JoinedMetadataStorage
    private var owner: JoinedMetadataOwner?
    private var pending: Request?
    private var grant: JoinedMetadataGrant?
    private var storedRevision: String?
    private var clean = false
    private var lastOwner: JoinedMetadataOwner?
    private var lastIssued: Int64?

    init(storage: JoinedMetadataStorage) {
        self.storage = storage; _ = retire()
    }

    private func encode(_ value: JoinedMetadataGrant) throws -> Data {
        let encoder = JSONEncoder(); encoder.outputFormatting = [.sortedKeys]
        let bytes = try encoder.encode(value)
        guard !bytes.isEmpty, bytes.count <= 262_116 else { throw Failure.invalidRecord }
        return bytes
    }
    private func aad(_ revision: String) -> Data { Data("schoolday-joined-metadata-v1:\(revision)".utf8) }
    private func matchesDisk(_ value: JoinedMetadataGrant) -> Bool {
        do {
            guard let revision = storedRevision, let bytes = try storage.read(),
                  (29...262_144).contains(bytes.count), let key = try storage.key(create: false) else { return false }
            let opened = try AES.GCM.open(AES.GCM.SealedBox(combined: bytes), using: key, authenticating: aad(revision))
            return try opened == encode(value)
        } catch { return false }
    }

    @discardableResult func retire() -> Bool {
        pending = nil; grant = nil; owner = nil; storedRevision = nil
        var keyRemoved = false, fileRemoved = false
        do { try storage.retireKey(); keyRemoved = try storage.key(create: false) == nil } catch { }
        do { try storage.delete(); fileRemoved = try storage.read() == nil } catch { }
        clean = keyRemoved && fileRemoved
        return clean
    }

    func begin(_ current: JoinedMetadataOwner, _ now: JoinedMetadataClock) -> Request? {
        if owner != current || !clean {
            guard retire() else { return nil }
            owner = current
        }
        if lastOwner != current { lastOwner = current; lastIssued = nil }
        if let value = grant, !JoinedRoomMetadataPolicy.usable(current, value, now) || !matchesDisk(value) {
            guard retire() else { return nil }
            owner = current
        }
        let request = Request(owner: current, started: now, known: JoinedRoomMetadataPolicy.known(current, grant, now))
        pending = request
        return request
    }

    @discardableResult func accept(_ request: Request, _ wire: Any, _ current: JoinedMetadataOwner, _ now: JoinedMetadataClock) -> Bool {
        guard pending === request, owner == current, request.owner == current else { return false }
        pending = nil
        guard clean else { retire(); return false }
        if let value = grant, !matchesDisk(value) { retire(); return false }
        guard let next = JoinedRoomMetadataPolicy.apply(current, grant, wire, request.started, now),
              lastOwner != current || lastIssued.map({ next.issuedAt > $0 }) != false else { retire(); return false }
        do {
            let revision = UUID().uuidString
            guard let key = try storage.key(create: grant == nil) else { throw Failure.invalidRecord }
            let box = try AES.GCM.seal(encode(next), using: key, authenticating: aad(revision))
            guard let bytes = box.combined else { throw Failure.invalidRecord }
            try storage.write(bytes)
            storedRevision = revision
            guard matchesDisk(next) else { throw Failure.invalidRecord }
            grant = next; lastOwner = current; lastIssued = next.issuedAt
            return true
        } catch { retire(); return false }
    }

    @discardableResult func transportFailure(_ request: Request, _ current: JoinedMetadataOwner, _ now: JoinedMetadataClock) -> Bool {
        guard pending === request, owner == current, request.owner == current else { return false }
        pending = nil
        guard let value = grant else { return false }
        guard JoinedRoomMetadataPolicy.usable(current, value, now), matchesDisk(value) else { retire(); return false }
        return true
    }

    func visible(_ current: JoinedMetadataOwner, _ now: JoinedMetadataClock) -> [JoinedRoomMetadata] {
        guard owner == current else { retire(); return [] }
        guard let value = grant else { return [] }
        guard JoinedRoomMetadataPolicy.usable(current, value, now), matchesDisk(value) else { retire(); return [] }
        return JoinedRoomMetadataPolicy.visible(current, value, now)
    }
}
