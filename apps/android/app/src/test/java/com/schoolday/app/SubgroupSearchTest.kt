package com.schoolday.app

import org.junit.Assert.*
import org.junit.Test

class SubgroupSearchTest {
    @Test fun categoryOnlyMatchesJoinedSubgroupRows() {
        assertTrue(matchesSubgroupKind("subgroup-a", "research", " ReSea "))
        assertFalse(matchesSubgroupKind("community-a", "research", "research"))
        assertFalse(matchesSubgroupKind("subgroup-b", "class", "research"))
        assertFalse(matchesSubgroupKind("subgroup-a", "research", " "))
    }
}
