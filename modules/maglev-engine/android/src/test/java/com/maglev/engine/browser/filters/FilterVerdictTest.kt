package com.maglev.engine.browser.filters

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class FilterVerdictTest {
    private val types = listOf("media", "xmlhttprequest")

    @Test fun typedExceptionsWinAndPlainBlocksSkipResourceLookups() {
        for (first in -2..3) for (second in -2..3) {
            val answers = listOf(first, second)
            val result = FilterVerdict.candidates(types) { answers[types.indexOf(it)] }
            val expected = when {
                2 in answers -> 0
                3 in answers -> 3
                1 in answers -> 1
                else -> 0
            }
            assertEquals(answers.toString(), expected, result)
            var calls = 0
            val resource = FilterVerdict.replacement(result, types) {
                calls++
                if (it == "xmlhttprequest") "stub" else null
            }
            if (expected == 3) {
                assertEquals("stub", resource)
                assertEquals(2, calls)
            } else {
                assertNull(resource)
                assertEquals(0, calls)
            }
        }
    }

    @Test fun firstResourceWins() {
        val result = FilterVerdict.candidates(types) { 3 }
        val calls = mutableListOf<String>()
        assertEquals("media", FilterVerdict.replacement(result, types) { calls.add(it); it })
        assertEquals(listOf("media"), calls)
    }
}
