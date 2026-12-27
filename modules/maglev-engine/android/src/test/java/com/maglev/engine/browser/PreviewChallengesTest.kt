package com.maglev.engine.browser

import org.junit.Assert.*
import org.junit.Test

class PreviewChallengesTest {
    @Test fun unrelatedSiteRecoversButChallengeHostStaysPrivate() {
        val state = PreviewChallenges()
        state.challenge("secure.example.com", "secure.example.com")
        assertFalse(state.allows("secure.example.com"))
        assertTrue(state.allows("article.other.org"))
        assertFalse(state.allows("secure.example.com"))
    }
    @Test fun frameChallengeProtectsShowingAndChallengingHosts() {
        val state = PreviewChallenges()
        state.challenge("news.example.com", "auth.other.org")
        assertFalse(state.allows("news.example.com"))
        assertFalse(state.allows("auth.other.org"))
        assertTrue(state.allows("unrelated.net"))
    }
    @Test fun blankPreviousPageDoesNotBlockUnrelatedSites() {
        val state = PreviewChallenges()
        state.challenge("auth.example.com", "auth.example.com")
        state.remember(null)
        assertTrue(state.allows("unrelated.net"))
        assertFalse(state.allows("auth.example.com"))
    }
    @Test fun laterChallengeNeverClearsAnEarlierRefusal() {
        val state = PreviewChallenges()
        state.challenge("first.example", "first.example")
        state.challenge("later.example", "frame.example")
        assertFalse(state.allows("first.example"))
        assertFalse(state.allows("later.example"))
    }
    @Test fun reachingTheBoundFailsClosed() {
        val state = PreviewChallenges()
        repeat(257) { state.challenge("site$it.example", "site$it.example") }
        assertFalse(state.allows("unrelated.net"))
    }
    @Test fun unknownOwnershipFailsClosed() {
        val state = PreviewChallenges()
        state.challenge(null, "auth.example.com")
        assertFalse(state.allows("unrelated.net"))
        assertFalse(PreviewChallenges().allows(null))
    }
}
