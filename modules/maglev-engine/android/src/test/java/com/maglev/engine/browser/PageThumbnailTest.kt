package com.maglev.engine.browser

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PageThumbnailTest {
    @Test fun ordinaryArticles() {
        assertTrue(PageThumbnail.ordinaryAddress("https://example.org/"))
        assertTrue(PageThumbnail.ordinaryAddress("https://www.example.org/travel/tokyo"))
    }

    @Test fun privateOrAmbiguousRoutes() {
        for (url in listOf(
            "http://example.org", "file:///tmp/page", "https://user@example.org/",
            "https://a.lan/", "https://a.home.arpa/", "https://a.localdomain/", "https://a.localhost/",
            "https://a.INTERNAL/", "https://localhost/", "https://10.0.0.1/", "https://example.local/",
            "https://example.org:444/", "https://example.org/path?x=1", "https://example.org/#fragment",
            "https://example.org/account", "https://login.example.org", "https://example.org/sign-in",
            "https://example.org/%61uth", "https://example.org/logout", "https://example.org/settings",
            "https://example.org/" + "a".repeat(50), "https://example.org/payments",
        )) assertFalse(url, PageThumbnail.ordinaryAddress(url))
    }
}
