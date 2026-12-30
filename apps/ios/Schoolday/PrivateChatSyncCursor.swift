import Foundation

/// In-memory cursor scoped to the currently open private conversation.
final class PrivateChatSyncCursor {
    final class Attempt {
        fileprivate let anchor:String?
        fileprivate init(_ anchor:String?){self.anchor=anchor}
        var suffix:String{anchor.map{"?after="+$0} ?? "?sync=1"}
    }
    private var after:String?
    private var pending:Attempt?
    private var conflicts=Set<String>()
    func begin()->Attempt? {
        guard pending == nil else{return nil}
        let attempt=Attempt(after);pending=attempt;return attempt
    }
    func current(_ attempt:Attempt)->Bool{pending === attempt}
    func accept(_ attempt:Attempt,accepted:Bool,next:String?,more:Bool)->Bool? {
        guard current(attempt) else{return nil}
        guard accepted else{after=nil;return false}
        if let next, next.range(of:#"\A(?:start|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.[0-9a-f]{64}\z"#,options:.regularExpression)==nil{
            after=nil;return nil
        }
        if more && (next==nil || next==attempt.anchor){after=nil;return nil}
        after=next;return more
    }
    func finish(_ attempt:Attempt){if current(attempt){pending=nil}}
    func mayRetry(_ id:String)->Bool{!conflicts.contains(id)}
    func retainConflict(_ id:String){conflicts.insert(id)}
    func reset(){after=nil;pending=nil;conflicts.removeAll()}
}
