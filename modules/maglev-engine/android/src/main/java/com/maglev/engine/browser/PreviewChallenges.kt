package com.maglev.engine.browser

/** Keep hosts that requested authentication private for the life of this browser view. */
internal class PreviewChallenges {
    private val hosts = mutableSetOf<String>()
    private var unknown = false

    private fun host(value: String?): String? = value?.lowercase()?.trimEnd('.')?.takeIf { it.isNotEmpty() }

    fun remember(value: String?) {
        val name = host(value) ?: return
        // A limit keeps state bounded; losing a restriction could expose a later page.
        if (hosts.size >= 256 && name !in hosts) unknown = true else hosts.add(name)
    }

    fun challenge(pageHost: String?, challengeHost: String?) {
        if (host(pageHost) == null || host(challengeHost) == null) unknown = true
        remember(pageHost)
        remember(challengeHost)
    }

    fun allows(pageHost: String?): Boolean = !unknown && host(pageHost)?.let { it !in hosts } == true
}
