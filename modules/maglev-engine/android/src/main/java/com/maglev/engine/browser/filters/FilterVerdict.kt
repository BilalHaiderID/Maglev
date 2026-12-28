package com.maglev.engine.browser.filters

/** Values returned by nativeFiltersCheck. Only REDIRECT carries a replacement resource. */
internal object FilterVerdict {
    const val ALLOW = 0
    const val BLOCK = 1
    const val EXCEPTED = 2
    const val REDIRECT = 3

    /** Any typed exception wins. A miss or a plain block cannot erase an earlier redirect. */
    inline fun candidates(types: List<String>, check: (String) -> Int): Int {
        var result = ALLOW
        for (type in types) {
            when (check(type)) {
                EXCEPTED -> return ALLOW
                REDIRECT -> result = REDIRECT
                BLOCK -> if (result == ALLOW) result = BLOCK
            }
        }
        return result
    }

    inline fun <T : Any> replacement(result: Int, types: List<String>, lookup: (String) -> T?): T? =
        if (result == REDIRECT) types.firstNotNullOfOrNull(lookup) else null
}
