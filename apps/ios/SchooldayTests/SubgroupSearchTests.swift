import XCTest
@testable import Schoolday

final class SubgroupSearchTests: XCTestCase {
    func testChatsQueryThroughInvitationJoinAndRevocation() throws {
        let query=" ReSea ", id="subgroup-a"
        let snapshot=try reconcileSubgroups(known:[:],order:["invite"],removed:[],changes:[("invite",id)])
        let group=try XCTUnwrap(snapshot.values.first{_ in subgroupMatch("Lab","research","2027",query) &&
            canDiscoverGroup(joined:false,closed:false,restricted:true,invited:true)})
        let request=subgroupJoin(group)
        XCTAssertEqual(request,["action":"join","id":id])
        let joined=try reconcileSubgroups(known:snapshot,order:["member"],removed:["invite"],changes:[("member",try XCTUnwrap(request["id"]))])
        XCTAssertTrue(matchesSubgroupKind(id:try XCTUnwrap(joined.values.first),kind:"research",query:query))
        XCTAssertTrue(try reconcileSubgroups(known:joined,order:[],removed:["member"],changes:[]).isEmpty)
    }

    func testSessionBoundsIncludeTransportAndRejectStaleResponses() throws {
        XCTAssertEqual(try subgroupLifetime(remaining:101,elapsed:100),1)
        XCTAssertEqual(try subgroupLifetime(remaining:90000,elapsed:1),75000)
        XCTAssertThrowsError(try subgroupLifetime(remaining:100,elapsed:100))
        XCTAssertThrowsError(try subgroupLifetime(remaining:0,elapsed:1))
    }

    func testDiscoveryRequiresOpenPublicGroupOrInvitation() {
        XCTAssertTrue(canDiscoverGroup(joined:false, closed:false, restricted:false, invited:false))
        XCTAssertTrue(canDiscoverGroup(joined:false, closed:false, restricted:true, invited:true))
        XCTAssertFalse(canDiscoverGroup(joined:false, closed:false, restricted:true, invited:false))
        XCTAssertFalse(canDiscoverGroup(joined:true, closed:false, restricted:false, invited:false))
        XCTAssertFalse(canDiscoverGroup(joined:false, closed:true, restricted:true, invited:true))
    }

    func testCategoryOnlyMatchesSubgroupRows() {
        XCTAssertTrue(matchesSubgroupKind(id:"subgroup-a", kind:"research", query:" ReSea "))
        XCTAssertFalse(matchesSubgroupKind(id:"community-a", kind:"research", query:"research"))
        XCTAssertFalse(matchesSubgroupKind(id:"subgroup-b", kind:"class", query:"research"))
        XCTAssertFalse(matchesSubgroupKind(id:"subgroup-a", kind:"research", query:" "))
    }

    func testDeltaRetainsAndRevokesRows() throws {
        let next = try reconcileSubgroups(known:["a":"old","b":"kept"], order:["c","b"],
                                          removed:["a"], changes:[("c","new")])
        XCTAssertEqual(next, ["c":"new","b":"kept"])
        XCTAssertTrue(try reconcileSubgroups(known:next, order:[], removed:["b","c"], changes:[]).isEmpty)
    }

    func testContradictoryDeltasFailClosed() {
        func rejects(_ order:[String], _ removed:[String], _ changes:[(String,String)]) {
            XCTAssertThrowsError(try reconcileSubgroups(known:["a":"old"], order:order,
                                                        removed:removed, changes:changes))
        }
        rejects(["a"], [], [("a","changed")])
        rejects(["a"], ["a"], [])
        rejects(["a","b"], [], [])
        rejects([], [], [])
        rejects(["a","a"], [], [])
        rejects(["b"], ["a"], [("b","first"),("b","second")])
    }
}
