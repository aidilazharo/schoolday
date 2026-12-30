import XCTest
@testable import Schoolday

final class PrivateChatSyncCursorTests:XCTestCase {
    let anchor="start."+String(repeating:"a",count:64)
    let next="81a271ac-7070-4841-955c-000000000001."+String(repeating:"b",count:64)
    func testLegacyAndCurrentSnapshots() throws {
        let s=PrivateChatSyncCursor()
        let a=try XCTUnwrap(s.begin());XCTAssertEqual(a.suffix,"?sync=1");XCTAssertNil(s.begin())
        XCTAssertEqual(s.accept(a,accepted:true,next:nil,more:false),false);s.finish(a)
        let b=try XCTUnwrap(s.begin());XCTAssertEqual(b.suffix,"?sync=1")
        XCTAssertEqual(s.accept(b,accepted:true,next:anchor,more:false),false);s.finish(b)
        let c=try XCTUnwrap(s.begin());XCTAssertEqual(c.suffix,"?after="+anchor)
        XCTAssertEqual(s.accept(c,accepted:true,next:next,more:true),true);s.finish(c)
        XCTAssertEqual(s.begin()?.suffix,"?after="+next)
    }
    func testRetiredMalformedAndNonAdvancingCursors() throws {
        let s=PrivateChatSyncCursor(),old=try XCTUnwrap(s.begin());s.reset()
        XCTAssertNil(s.accept(old,accepted:true,next:anchor,more:false))
        let a=try XCTUnwrap(s.begin());XCTAssertEqual(s.accept(a,accepted:true,next:anchor,more:false),false);s.finish(a)
        let b=try XCTUnwrap(s.begin());XCTAssertNil(s.accept(b,accepted:true,next:anchor,more:true));s.finish(b)
        let c=try XCTUnwrap(s.begin());XCTAssertEqual(c.suffix,"?sync=1")
        XCTAssertNil(s.accept(c,accepted:true,next:"bad",more:false));s.finish(c)
        let d=try XCTUnwrap(s.begin());XCTAssertEqual(s.accept(d,accepted:false,next:nil,more:false),false);s.finish(d)
        XCTAssertEqual(s.begin()?.suffix,"?sync=1")
    }
    func testConflictDoesNotBlockOtherIdsAndResetsOnReopen(){
        let s=PrivateChatSyncCursor()
        s.retainConflict("one")
        XCTAssertFalse(s.mayRetry("one"));XCTAssertTrue(s.mayRetry("two"))
        s.reset();XCTAssertTrue(s.mayRetry("one"))
    }
}
