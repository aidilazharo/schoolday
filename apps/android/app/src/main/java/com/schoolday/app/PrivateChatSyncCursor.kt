package com.schoolday.app

/** In-memory cursor for one open account/session/conversation. */
internal class PrivateChatSyncCursor {
    internal class Attempt internal constructor(internal val anchor:String?) {
        val suffix:String = anchor?.let { "?after="+it } ?: "?sync=1"
    }
    private var after:String? = null
    private var pending:Attempt? = null
    private val conflicts=mutableSetOf<String>()
    private val cursor = Regex("(?:start|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\\.[0-9a-f]{64}")

    fun begin():Attempt? {
        if(pending!=null)return null
        return Attempt(after).also{pending=it}
    }
    fun current(attempt:Attempt)=pending===attempt
    /** Null rejects a malformed or retired response; true requests bounded catch-up. */
    fun accept(attempt:Attempt,accepted:Boolean,next:String?,more:Boolean):Boolean? {
        if(!current(attempt))return null
        if(!accepted){after=null;return false}
        if((next!=null&&!cursor.matches(next))||(more&&(next==null||next==attempt.anchor))){
            after=null;return null
        }
        after=next
        return more
    }
    fun finish(attempt:Attempt){if(current(attempt))pending=null}
    fun mayRetry(id:String)=id !in conflicts
    fun retainConflict(id:String){conflicts.add(id)}
    fun reset(){after=null;pending=null;conflicts.clear()}
}
