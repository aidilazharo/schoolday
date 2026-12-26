import XCTest
@testable import Schoolday

final class InstitutionDirectoryCacheTests: XCTestCase {
    func testRegistrationSearchAfterOfflineReopen() throws {
        let bundled = InstitutionDirectoryCache.searchable(nil)
        let school = try XCTUnwrap(bundled.first { $0.code == "JBA0001" })
        let fixture = PublicInstitution(id:"fixture", name:"Fixture", kind:"school", level:"primary",
                                        featured:true, state:nil, code:nil, canonicalName:nil)
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at:url) }
        for coverage in ["featured-only", "imported-snapshot"] {
            let pack = PublicInstitutionPack(schemaVersion:1, country:"MY", version:"0123456789abcdef",
                                             institutions:[fixture], coverage:coverage)
            let snapshot = InstitutionDirectorySnapshot(pack:pack, checkedAt:Date())
            try JSONEncoder().encode(snapshot).write(to:url, options:.atomic)
            let restored = try XCTUnwrap(InstitutionDirectoryCache.read(from:url))
            XCTAssertEqual(restored.pack.institutions.count,1)
            let rows = InstitutionDirectoryCache.searchable(restored.pack)
            XCTAssertEqual(rows.first?.id,fixture.id)
            XCTAssertEqual(rows.contains { $0.id == school.id },coverage == "featured-only")
        }
        try Data().write(to:url)
        XCTAssertNil(InstitutionDirectoryCache.read(from:url))
    }
    func testPublicProjectionAndColdReadScrubPreserveRevision() throws {
        let url=FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer{try? FileManager.default.removeItem(at:url)}
        let raw="""
        {"checkedAt":42,"secret":"synthetic","pack":{"schemaVersion":1,"country":"MY","version":"0123456789abcdef","coverage":"imported-snapshot","privateAccount":{"token":"fixture"},"institutions":[{"id":"fixture","name":"Fixture","kind":"school","level":"primary","featured":true,"members":["fixture"]}]}}
        """
        try Data(raw.utf8).write(to:url)
        let restored=try XCTUnwrap(InstitutionDirectoryCache.read(from:url))
        XCTAssertEqual(restored.checkedAt,Date(timeIntervalSinceReferenceDate:42))
        XCTAssertNil(restored.commitId)
        let scrubbed=String(decoding:try Data(contentsOf:url),as:UTF8.self)
        XCTAssertFalse(scrubbed.contains("privateAccount"));XCTAssertFalse(scrubbed.contains("members"));XCTAssertFalse(scrubbed.contains("secret"))
        XCTAssertEqual(InstitutionDirectoryCache.read(from:url)?.pack.version,restored.pack.version)
    }
    func testStaleRefreshDowngradeAndClockCorrection() throws {
        let url=FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer{try? FileManager.default.removeItem(at:url)}
        let fixture=PublicInstitution(id:"fixture",name:"Fixture",kind:"school",level:"primary",featured:true,state:nil,code:nil,canonicalName:nil)
        func pack(_ version:String,_ coverage:String="imported-snapshot")->PublicInstitutionPack {PublicInstitutionPack(schemaVersion:1,country:"MY",version:version,institutions:[fixture],coverage:coverage)}
        let t=Date(timeIntervalSinceReferenceDate:42)
        let first=pack("0123456789abcdef")
        XCTAssertTrue(try InstitutionDirectoryCache.commit(first,observed:nil,to:url,now:t).1)
        let old=try XCTUnwrap(InstitutionDirectoryCache.read(from:url))
        XCTAssertTrue(try InstitutionDirectoryCache.commit(first,observed:old,to:url,now:t).1)
        let corrected=try XCTUnwrap(InstitutionDirectoryCache.read(from:url))
        XCTAssertNotEqual(old.commitId,corrected.commitId)
        XCTAssertEqual(try InstitutionDirectoryCache.commit(pack("2222222222222222"),observed:old,to:url).0.version,first.version)
        XCTAssertEqual(try InstitutionDirectoryCache.commit(pack("3333333333333333","featured-only"),observed:corrected,to:url).0.version,first.version)
        XCTAssertEqual(try InstitutionDirectoryCache.commit(pack("4444444444444444"),observed:corrected,to:url).0.version,"4444444444444444")
        XCTAssertEqual(InstitutionDirectoryCache.read(from:url)?.pack.version,"4444444444444444")
    }
}
