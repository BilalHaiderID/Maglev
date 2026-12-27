package com.maglev.engine.videosites

import java.util.UUID

/** Completed answers wait in memory, under VideoSites' read lock, until Options claims them or leaves. */
internal class CompletedPrivateOptions {
    data class Grant(val url: String, val answer: VideoSites.Answer, val readAt: Long, val generation: Long)

    private val pending = LinkedHashMap<String, Grant>()

    fun issue(grant: Grant, now: Long, generation: Long): String? {
        if (!grant.current(now, generation) || !grant.answer.signIn.used) return null
        pending.values.removeAll { !it.current(now, generation) }
        if (pending.size >= 16) pending.remove(pending.keys.first())
        return ("options-completed-" + UUID.randomUUID()).also { pending[it] = grant }
    }

    fun take(holder: String, url: String, privateOptions: Boolean, now: Long, generation: Long): Grant? =
        pending.remove(holder)?.takeIf { privateOptions && it.url == url && it.current(now, generation) }

    fun discard(holder: String): Boolean = pending.remove(holder) != null

    private fun Grant.current(now: Long, liveGeneration: Long): Boolean =
        generation == liveGeneration && now - readAt in 0 until VideoSites.FRESH_MS
}
