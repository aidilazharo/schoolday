package com.schoolday.app

import org.junit.Assert.*
import org.junit.Test

class SubgroupSearchTest {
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
