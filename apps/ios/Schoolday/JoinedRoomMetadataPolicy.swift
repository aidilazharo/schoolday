import Foundation
import CoreFoundation

// Deliberately not a live room, membership, permission or bearer credential.
struct JoinedMetadataOwner: Codable, Equatable {
    let base: String
    let account: String
    let sessionExpiry: Int64
    let instance: String
}

struct JoinedMetadataClock: Codable, Equatable {
    let wall: Int64
    let mono: Int64
    static func now() -> Self {
        Self(wall: Int64(Date().timeIntervalSince1970 * 1000),
             mono: Int64(ProcessInfo.processInfo.systemUptime * 1000))
    }
}

struct JoinedRoomMetadata: Codable, Equatable, Identifiable {
    let id: String
    let name: String
    let kind: String
    let institutionId: String
    let institutionName: String
    let institutionKind: String
    let logoKey: String?
}

struct JoinedMetadataEntry: Codable, Equatable {
    let revision: String
    let room: JoinedRoomMetadata
}

struct JoinedMetadataGrant: Codable, Equatable {
    let owner: JoinedMetadataOwner
    let scope: String
    let issuedAt: Int64
    let received: JoinedMetadataClock
    let deadlineWall: Int64
    let deadlineMono: Int64
    let entries: [JoinedMetadataEntry]
}

// HTTP status has already been received. A body that cannot be read or
// decoded is not a pre-response transport outage and must retire any grant.
enum JoinedMetadataBody {
    enum Invalid: Error { case response }
    static func decode<Bytes: AsyncSequence>(_ bytes: Bytes) async throws -> [String: Any] where Bytes.Element == UInt8 {
        var data = Data()
        do {
            for try await byte in bytes {
                try Task.checkCancellation()
                guard data.count < 512 * 1024 else { throw Invalid.response }
                data.append(byte)
            }
            try Task.checkCancellation()
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            // URLSession can emit URLError while reading an HTTP body.
            // Never let it be mistaken for offline authorization.
            throw Invalid.response
        }
        guard String(data: data, encoding: .utf8) != nil,
              let object = try JSONSerialization.jsonObject(with: data) as? [String: Any] else { throw Invalid.response }
        return object
    }
}

enum JoinedRoomMetadataPolicy {
    private static let maxAge: Int64 = 75_000
    private static let maxSafe: Int64 = 9_007_199_254_740_991
    private static let tolerance: Int64 = 2_000
    private static let limit = 200
    private static let kinds: Set<String> = ["wall", "class", "course", "club", "research", "staff", "administration", "support", "standard", "form", "subject", "faculty", "department", "programme", "teacher", "parent", "alumni"]
    private static let institutions: Set<String> = ["kindergarten", "school", "university", "college"]
    private static let logos: Set<String> = ["sk", "smk", "um"]
    private enum Invalid: Error { case value }

    private static func exact(_ raw: Any, _ keys: Set<String>) throws -> [String: Any] {
        guard let object = raw as? [String: Any], Set(object.keys) == keys else { throw Invalid.value }
        return object
    }

    private static func string(_ raw: Any?) throws -> String {
        guard let value = raw as? String else { throw Invalid.value }
        return value
    }

    private static func epoch(_ raw: Any?) throws -> Int64 {
        guard let number = raw as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID(),
              ["c", "s", "i", "l", "q", "C", "S", "I", "L", "Q"].contains(String(cString: number.objCType)),
              number.doubleValue >= 0, number.doubleValue <= Double(maxSafe) else { throw Invalid.value }
        return number.int64Value
    }

    private static func ascii(_ raw: Any?, max: Int, hex: Bool = false) throws -> String {
        let value = try string(raw)
        let bytes = value.utf8
        guard (hex ? bytes.count == 64 : (1...max).contains(bytes.count)),
              bytes.allSatisfy({ b in
                  if hex { return (48...57).contains(b) || (97...102).contains(b) }
                  return (48...57).contains(b) || (65...90).contains(b) || (97...122).contains(b) || b == 45 || b == 95
              }) else { throw Invalid.value }
        return value
    }

    private static func text(_ raw: Any?, max: Int) throws -> String {
        let value = try string(raw)
        guard !value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, value.utf16.count <= max,
              !value.unicodeScalars.contains(where: { $0.properties.generalCategory == .control || $0.properties.generalCategory == .format })
        else { throw Invalid.value }
        return value
    }

    private static func revision(_ raw: Any?) throws -> String { try ascii(raw, max: 64, hex: true) }
    private static func revisions(_ raw: Any?) throws -> [String] {
        guard let rows = raw as? [Any], rows.count <= limit else { throw Invalid.value }
        let values = try rows.map { try revision($0) }
        guard Set(values).count == values.count else { throw Invalid.value }
        return values
    }

    private static func room(_ raw: Any) throws -> JoinedRoomMetadata {
        let value = try exact(raw, ["id", "name", "kind", "institutionId", "institutionName", "institutionKind", "logoKey"])
        let kind = try string(value["kind"])
        let institutionKind = try string(value["institutionKind"])
        guard kinds.contains(kind), institutions.contains(institutionKind) else { throw Invalid.value }
        let logo: String?
        if value["logoKey"] is NSNull { logo = nil }
        else {
            let key = try string(value["logoKey"])
            guard logos.contains(key) else { throw Invalid.value }
            logo = key
        }
        return JoinedRoomMetadata(id: try ascii(value["id"], max: 100), name: try text(value["name"], max: 120),
            kind: kind, institutionId: try ascii(value["institutionId"], max: 160),
            institutionName: try text(value["institutionName"], max: 160), institutionKind: institutionKind, logoKey: logo)
    }

    private static func validOwner(_ owner: JoinedMetadataOwner) -> Bool {
        !owner.base.isEmpty && !owner.account.isEmpty && owner.account.utf16.count <= 160 && !owner.instance.isEmpty &&
            (0...maxSafe).contains(owner.sessionExpiry)
    }
    private static func validClock(_ clock: JoinedMetadataClock) -> Bool {
        (0...maxSafe).contains(clock.wall) && (0...maxSafe).contains(clock.mono)
    }
    private static func elapsed(_ start: JoinedMetadataClock, _ end: JoinedMetadataClock) -> Int64? {
        guard validClock(start), validClock(end), end.wall >= start.wall, end.mono >= start.mono else { return nil }
        let wall = end.wall - start.wall
        let mono = end.mono - start.mono
        return abs(wall - mono) <= tolerance ? max(wall, mono) : nil
    }

    static func usable(_ owner: JoinedMetadataOwner, _ grant: JoinedMetadataGrant?, _ now: JoinedMetadataClock) -> Bool {
        guard let grant, validOwner(owner), grant.owner == owner, elapsed(grant.received, now) != nil else { return false }
        return now.wall < owner.sessionExpiry && now.wall < grant.deadlineWall && now.mono < grant.deadlineMono
    }
    static func visible(_ owner: JoinedMetadataOwner, _ grant: JoinedMetadataGrant?, _ now: JoinedMetadataClock) -> [JoinedRoomMetadata] {
        usable(owner, grant, now) ? (grant?.entries.map(\.room) ?? []) : []
    }
    static func known(_ owner: JoinedMetadataOwner, _ grant: JoinedMetadataGrant?, _ now: JoinedMetadataClock) -> [String] {
        usable(owner, grant, now) ? (grant?.entries.map(\.revision) ?? []) : []
    }

    // The caller must also verify current owner and latest request identity
    // before installing this grant. An invalid response never extends a lease.
    static func apply(_ owner: JoinedMetadataOwner, _ prior: JoinedMetadataGrant?, _ raw: Any,
                      _ start: JoinedMetadataClock, _ end: JoinedMetadataClock) -> JoinedMetadataGrant? {
        try? validate(owner, prior, raw, start, end)
    }
    private static func validate(_ owner: JoinedMetadataOwner, _ prior: JoinedMetadataGrant?, _ raw: Any,
                                 _ start: JoinedMetadataClock, _ end: JoinedMetadataClock) throws -> JoinedMetadataGrant {
        guard validOwner(owner), elapsed(start, end) != nil, end.wall < owner.sessionExpiry else { throw Invalid.value }
        let wire = try exact(raw, ["schema", "account", "scope", "issuedAt", "serverTime", "expiresAt", "order", "upserts", "tombstones"])
        guard try epoch(wire["schema"]) == 1, try string(wire["account"]) == owner.account else { throw Invalid.value }
        let scope = try revision(wire["scope"])
        let issued = try epoch(wire["issuedAt"]), server = try epoch(wire["serverTime"]), expires = try epoch(wire["expiresAt"])
        guard server >= issued, expires > server, expires - issued <= maxAge else { throw Invalid.value }
        let ttl = min(expires - issued, owner.sessionExpiry - start.wall)
        guard ttl > 0, start.wall <= maxSafe - ttl, start.mono <= maxSafe - ttl else { throw Invalid.value }
        let wall = start.wall + ttl, mono = start.mono + ttl
        guard end.wall < wall, end.mono < mono else { throw Invalid.value }
        if let prior, prior.owner == owner {
            guard start.wall >= prior.received.wall, start.mono >= prior.received.mono, issued > prior.issuedAt else { throw Invalid.value }
        }
        let previous = usable(owner, prior, start) ? prior : nil
        var known: [String: JoinedMetadataEntry] = [:]
        for entry in previous?.entries ?? [] {
            guard known.updateValue(entry, forKey: entry.revision) == nil else { throw Invalid.value }
        }
        let order = try revisions(wire["order"]), wanted = Set(order)
        let retired = try revisions(wire["tombstones"])
        guard let items = wire["upserts"] as? [Any], items.count <= limit else { throw Invalid.value }
        var updates: [String: JoinedMetadataEntry] = [:]
        for raw in items {
            let entry = try exact(raw, ["revision", "room"])
            let rev = try revision(entry["revision"])
            guard wanted.contains(rev), updates[rev] == nil, known[rev] == nil, let data = entry["room"] else { throw Invalid.value }
            updates[rev] = JoinedMetadataEntry(revision: rev, room: try room(data))
        }
        let sameScope = previous?.scope == scope
        guard sameScope || order.allSatisfy({ known[$0] == nil }),
              Set(retired) == Set(known.keys.filter { !wanted.contains($0) }) else { throw Invalid.value }
        var ids = Set<String>(), entries: [JoinedMetadataEntry] = []
        for rev in order {
            guard let entry = updates[rev] ?? (sameScope ? known[rev] : nil),
                  ids.insert(entry.room.id).inserted else { throw Invalid.value }
            entries.append(entry)
        }
        return JoinedMetadataGrant(owner: owner, scope: scope, issuedAt: issued, received: end,
            deadlineWall: wall, deadlineMono: mono, entries: entries)
    }
}
