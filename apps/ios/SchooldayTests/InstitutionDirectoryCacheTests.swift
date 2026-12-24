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
}
