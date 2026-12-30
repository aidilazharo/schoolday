package com.schoolday.app
import org.junit.Assert.*
import org.junit.Test

class PrivateChatSyncCursorTest {
    private val cursor="start."+"a".repeat(64)
    private val next="81a271ac-7070-4841-955c-000000000001."+"b".repeat(64)
    @Test fun legacyAndCurrentSnapshotsPreserveCursorContract(){
        val state=PrivateChatSyncCursor()
        val a=state.begin()!!;assertEquals("?sync=1",a.suffix)
        assertNull(state.begin())
        assertEquals(false,state.accept(a,true,null,false));state.finish(a)
        val b=state.begin()!!;assertEquals("?sync=1",b.suffix)
        assertEquals(false,state.accept(b,true,cursor,false));state.finish(b)
        val c=state.begin()!!;assertEquals("?after="+cursor,c.suffix)
        assertEquals(true,state.accept(c,true,next,true));state.finish(c)
        assertEquals("?after="+next,state.begin()!!.suffix)
    }
    @Test fun rejectsStaleMalformedAndNonAdvancingResponses(){
        val state=PrivateChatSyncCursor()
        val old=state.begin()!!;state.reset()
        assertNull(state.accept(old,true,cursor,false))
        val a=state.begin()!!;assertEquals(false,state.accept(a,true,cursor,false));state.finish(a)
        val b=state.begin()!!;assertNull(state.accept(b,true,cursor,true));state.finish(b)
        val c=state.begin()!!;assertEquals("?sync=1",c.suffix)
        assertNull(state.accept(c,true,"bad",false));state.finish(c)
        val d=state.begin()!!;assertEquals(false,state.accept(d,false,null,false));state.finish(d)
        assertEquals("?sync=1",state.begin()!!.suffix)
    }
    @Test fun conflictDoesNotBlockOtherIdsAndResetsOnReopen(){
        val state=PrivateChatSyncCursor()
        state.retainConflict("one")
        assertFalse(state.mayRetry("one"));assertTrue(state.mayRetry("two"))
        state.reset();assertTrue(state.mayRetry("one"))
    }
}
