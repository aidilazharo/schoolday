package com.schoolday.app

import org.junit.Assert.*
import org.junit.Test

class SubgroupSearchTest {
    @Test fun chatsQueryThroughInvitationJoinAndRevocation() {
        val query=" ReSea "
        val id="subgroup-a"
        val snapshot=reconcileSubgroups(emptyMap(),listOf("invite"),emptyList(),listOf("invite" to id))
        val group=snapshot.values.single{ subgroupMatch("Lab","research","2027",query) && canDiscoverGroup(false,false,true,true) }
        val request=subgroupJoin(group)
        assertEquals(mapOf("action" to "join","id" to id),request)
        val joined=reconcileSubgroups(snapshot,listOf("member"),listOf("invite"),listOf("member" to request.getValue("id")))
        assertTrue(matchesSubgroupKind(joined.values.single(),"research",query))
        assertTrue(reconcileSubgroups(joined,emptyList(),listOf("member"),emptyList()).isEmpty())
    }

    @Test fun sessionBoundsIncludeTransportAndRejectStaleResponses() {
        assertEquals(1L,subgroupLifetime(101,100))
        assertEquals(75000L,subgroupLifetime(90000,1))
        assertTrue(runCatching{subgroupLifetime(100,100)}.isFailure)
        assertTrue(runCatching{subgroupLifetime(0,1)}.isFailure)
    }

    @Test fun discoveryRequiresOpenPublicGroupOrInvitation() {
        assertTrue(canDiscoverGroup(false,false,false,false))
        assertTrue(canDiscoverGroup(false,false,true,true))
        assertFalse(canDiscoverGroup(false,false,true,false))
        assertFalse(canDiscoverGroup(true,false,false,false))
        assertFalse(canDiscoverGroup(false,true,true,true))
    }

    @Test fun categoryOnlyMatchesJoinedSubgroupRows() {
        assertTrue(matchesSubgroupKind("subgroup-a", "research", " ReSea "))
        assertFalse(matchesSubgroupKind("community-a", "research", "research"))
        assertFalse(matchesSubgroupKind("subgroup-b", "class", "research"))
        assertFalse(matchesSubgroupKind("subgroup-a", "research", " "))
    }

    @Test fun deltaKeepsServerOrderAndRevokesRows() {
        val known = mapOf("a" to "old", "b" to "kept")
        val next = reconcileSubgroups(known, listOf("c","b"), listOf("a"), listOf("c" to "new"))
        assertEquals(listOf("new","kept"), next.values.toList())
        assertFalse(next.containsKey("a"))
        assertTrue(reconcileSubgroups(next, emptyList(), listOf("b","c"), emptyList()).isEmpty())
    }

    @Test fun contradictoryDeltasFailClosed() {
        val known = mapOf("a" to "old")
        fun rejects(order:List<String>, removed:List<String>, changes:List<Pair<String,String>>) {
            assertTrue(runCatching { reconcileSubgroups(known, order, removed, changes) }.isFailure)
        }
        rejects(listOf("a"), emptyList(), listOf("a" to "changed"))
        rejects(listOf("a"), listOf("a"), emptyList())
        rejects(listOf("a","b"), emptyList(), emptyList())
        rejects(emptyList(), emptyList(), emptyList())
        rejects(listOf("a","a"), emptyList(), emptyList())
        rejects(listOf("b"), listOf("a"), listOf("b" to "first","b" to "second"))
    }
}
