package com.maglev.engine.videosites

import org.junit.Assert.*
import org.junit.Test

class CompletedPrivateOptionsTest {
    private val url = "https://example.test/private"
    private val answer = VideoSites.Answer("{}", VideoSites.SignInUse(true, "example.test", "file", false))
    private val grant = CompletedPrivateOptions.Grant(url, answer, 100L, 1L)

    @Test fun samePrivatePageReceivesTheOriginalAnswerExactlyOnce() {
        val pending = CompletedPrivateOptions()
        val holder = requireNotNull(pending.issue(grant, 200, 1))
        val received = requireNotNull(pending.take(holder, url, true, 300, 1))
        assertSame(answer, received.answer)
        assertEquals(100L, received.readAt)
        assertNull(pending.take(holder, url, true, 301, 1))
        assertNull(pending.take("options-completed-forged", url, true, 301, 1))
    }

    @Test fun revocationBeforeIssuingOrTakingInvalidatesTheAnswer() {
        val pending = CompletedPrivateOptions()
        assertNull(pending.issue(grant, 200, 2))
        val holder = requireNotNull(pending.issue(grant, 200, 1))
        assertNull(pending.take(holder, url, true, 300, 2))
        assertNull(pending.take(holder, url, true, 301, 1))
        val replacement = requireNotNull(pending.issue(grant.copy(generation = 2), 302, 2))
        assertNotNull(pending.take(replacement, url, true, 303, 2))
    }

    @Test fun publicOtherPageExpiredAndCancelledClaimsCannotReuseTheAnswer() {
        val pending = CompletedPrivateOptions()
        fun issue() = requireNotNull(pending.issue(grant, 200, 1))
        assertNull(pending.take(issue(), url, false, 300, 1))
        assertNull(pending.take(issue(), "https://example.test/other", true, 300, 1))
        assertNull(pending.take(issue(), url, true, 100L + VideoSites.FRESH_MS, 1))
        val cancelled = issue()
        assertTrue(pending.discard(cancelled))
        assertNull(pending.take(cancelled, url, true, 300, 1))
        val unsigned = VideoSites.Answer("{}", answer.signIn.copy(used = false))
        assertNull(pending.issue(grant.copy(answer = unsigned), 200, 1))
    }
}
