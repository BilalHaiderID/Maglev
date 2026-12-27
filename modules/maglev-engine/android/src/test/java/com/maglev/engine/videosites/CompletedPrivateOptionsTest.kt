package com.maglev.engine.videosites

import org.junit.Assert.*
import org.junit.Test

class CompletedPrivateOptionsTest {
    private val url = "https://example.test/private"
    private val answer = VideoSites.Answer("{}", VideoSites.SignInUse(true, "example.test", "file", false))
    private var generation = 1L
    private val pending = VideoSites.CompletedPrivateAnswers(currentGeneration = { generation }, currentPostGeneration = { "post" })
    private fun issue() = requireNotNull(pending.issue(url, answer, 100, 200))

    @Test fun samePrivatePageReceivesTheOriginalAnswerExactlyOnce() {
        val holder = issue()
        val received = requireNotNull(pending.take(holder, url, true, 300))
        assertSame(answer, received.answer)
        assertEquals(100L, received.readAt)
        assertNull(pending.take(holder, url, true, 301))
        assertNull(pending.take("options-private-completed-forged", url, true, 301))
    }

    @Test fun revocationBeforeIssuingOrTakingInvalidatesTheAnswer() {
        val holder = issue()
        pending.stageCard("card", url, answer, 100)
        generation = 2
        assertNull(pending.issue(url, answer, 100, 200, generation = 1))
        assertNull(pending.issueStartup(url, 300, generation = 1))
        assertNull(pending.promoteCard("card", url, 300))
        assertNull(pending.take(holder, url, true, 300))
        assertNull(pending.take(holder, url, true, 301))
        val replacement = requireNotNull(pending.issue(url, answer, 100, 302))
        assertNotNull(pending.take(replacement, url, true, 303))
    }

    @Test fun publicOtherPageExpiredAndCancelledClaimsCannotReuseTheAnswer() {
        assertNull(pending.take(issue(), url, false, 300))
        assertNull(pending.take(issue(), "https://example.test/other", true, 300))
        assertNull(pending.take(issue(), url, true, 100L + VideoSites.FRESH_MS))
        val cancelled = issue()
        assertTrue(pending.discard(cancelled))
        assertNull(pending.take(cancelled, url, true, 300))
        val unsigned = VideoSites.Answer("{}", answer.signIn.copy(used = false))
        assertNull(pending.issue(url, unsigned, 100, 200))
    }
}
