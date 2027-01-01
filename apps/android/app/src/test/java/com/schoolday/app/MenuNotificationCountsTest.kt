package com.schoolday.app
import org.junit.Assert.*
import org.junit.Test
class MenuNotificationCountsTest {
    @Test fun countAndBadgeAreStrict(){
        assertEquals(3L,MenuNotificationCounts.count(3))
        for(value in listOf(-1, 1.5, "3", Double.POSITIVE_INFINITY, true, null)) assertNull(MenuNotificationCounts.count(value))
        assertEquals("99+",MenuNotificationCounts.badge(100L))
        assertEquals("3",MenuNotificationCounts.badge(3L))
        assertNull(MenuNotificationCounts.badge(0L))
        assertNull(MenuNotificationCounts.badge(null))
    }
}
