package com.maglev.engine.browser

import android.graphics.Bitmap
import android.graphics.Canvas
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.net.URI

/** One request per live WebView. The picture never leaves the UI thread or outlives its overview. */
internal class PageThumbnail(
    private val ready: () -> Unit,
    private val eligible: (WebView, String) -> Boolean,
) {
    private var installed: WebView? = null
    private var frame: JavaScriptReplyProxy? = null
    private var requested = ""
    private var generation = 0L
    private var pending: Bitmap? = null
    private var picture: Bitmap? = null
    private var sensitive = false

    /** Unsupported WebViews stay on the local title and icon. There is no page-world fallback. */
    fun install(view: WebView) {
        installed = view
        runCatching {
            if (!WebViewFeature.isFeatureSupported(WebViewFeature.JS_INJECTION_IN_FRAME_AND_WORLD)) return
            val rules = setOf("*")
            val world = WebViewCompat.getExecutionWorld(view, "MaglevTabPreview")
            WebViewCompat.addWebMessageListener(view, "MaglevPreview", rules, world) { sender, message, origin, main, reply ->
                if (!main || sender !== installed || origin.scheme != "https") return@addWebMessageListener
                if (message.data == "ready") {
                    if (view.url?.let { android.net.Uri.parse(it).host } == origin.host) {
                        cancel()
                        frame = reply
                        ready()
                    }
                } else if (reply === frame) {
                    when (message.data) {
                        "drop:$generation" -> cancel()
                        "allow:$generation" -> draw(view, generation)
                        "verified:$generation" -> publish(view)
                    }
                }
            }
            WebViewCompat.addJavaScriptOnEvent(view, PreviewProbe.SCRIPT, WebViewCompat.INJECTION_EVENT_DOCUMENT_START, rules, world)
        }
    }

    fun detach() {
        installed = null
        newDocument()
    }

    fun newDocument() {
        cancel()
        frame = null
        sensitive = false
    }

    /** Even a form removed after entry must not make this document eligible. */
    fun refuse() {
        sensitive = true
        cancel()
    }

    fun cancel() {
        val previous = requested
        requested = ""
        if (previous.isNotEmpty()) runCatching { frame?.postMessage("stop:$generation") }
        generation++
        pending = null
        picture = null
        if (previous.isNotEmpty()) TabThumbnailView.refresh(previous)
    }

    fun image(document: String): Bitmap? = picture?.takeIf {
        document == requested && installed?.let { current(it, generation) } == true
    }

    fun request(view: WebView, document: String) {
        if (requested == document && (document.isEmpty() || current(view, generation))) return
        cancel()
        val target = frame ?: return
        if (document.isEmpty() || sensitive) return
        requested = document
        val ticket = generation
        if (!current(view, ticket)) return cancel()
        // A paused or stalled renderer might never reply. Do not keep unverified pixels indefinitely.
        view.postDelayed({ if (ticket == generation && picture == null) cancel() }, 1500L)
        runCatching { target.postMessage("check:$generation:${view.url}") }.onFailure { cancel() }
    }

    // A provider can fail after accepting the work and before delivering the renderer-gone callback.
    private fun current(view: WebView, ticket: Long): Boolean = runCatching {
        if (ticket != generation || requested.isEmpty() || sensitive || !eligible(view, requested)) return false
        if (!view.isAttachedToWindow || !view.hasWindowFocus() || !view.isShown || view.width <= 0 || view.height <= 0) return false
        val url = view.url ?: return false
        ordinaryAddress(url)
    }.getOrDefault(false)

    private fun withoutCookies(view: WebView): Boolean = runCatching {
            val url = view.url ?: return false
            val cookies = WebViewSupport.cookieManager() ?: return false
            cookies.getCookie(url).isNullOrEmpty()
        }.getOrDefault(false)

    // The callback guarantees that the checked DOM can be drawn. It may include newer changes,
    // so the isolated frame also has to confirm the same request after the draw.
    // https://developer.android.com/reference/android/webkit/WebView#postVisualStateCallback(long,android.webkit.WebView.VisualStateCallback)
    private fun draw(view: WebView, ticket: Long) {
        if (!current(view, ticket)) return cancel()
        runCatching {
            view.postVisualStateCallback(ticket, object : WebView.VisualStateCallback() {
                override fun onComplete(requestId: Long) {
                    if (requestId != generation) return
                    if (!current(view, requestId) || !withoutCookies(view)) return cancel()
                    runCatching {
                        val side = minOf(320, view.width, view.height)
                        val bitmap = Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888)
                        val scale = side.toFloat() / minOf(view.width, view.height)
                        val canvas = Canvas(bitmap)
                        canvas.scale(scale, scale)
                        canvas.translate(-view.scrollX.toFloat(), -view.scrollY.toFloat())
                        view.draw(canvas)
                        if (requestId != generation) return
                        pending = bitmap
                        frame?.postMessage("verify:$requestId:${view.url}")
                    }.onFailure { cancel() }
                }
            })
        }.onFailure { cancel() }
    }

    private fun publish(view: WebView) {
        if (pending == null || !current(view, generation) || !withoutCookies(view)) return cancel()
        picture = pending
        pending = null
        TabThumbnailView.refresh(requested)
    }

    companion object {
        private val sensitiveRoute = Regex(
            """(?i)account|auth|bank|billing|cart|checkout|dashboard|inbox|login|logout|mail|message|order|password|payment|private|profile|reset|secret|session|settings|sign[-_]?in|token|verify|wallet|[a-z0-9_-]{36,}""",
        )

        /** Skip addresses with credentials, opaque parameters, private hosts or account routes. */
        internal fun ordinaryAddress(url: String): Boolean = runCatching {
            if (url.length > 512) return false
            val uri = URI(url)
            val host = uri.host ?: return false
            uri.scheme == "https" && (uri.port == -1 || uri.port == 443) && uri.userInfo == null &&
                uri.query == null && uri.fragment == null && '%' !in url &&
                host.last().isLetter() && !LocalHost.isLanHost(host) &&
                !host.endsWith(".internal", ignoreCase = true) && !sensitiveRoute.containsMatchIn(url)
        }.getOrDefault(false)
    }
}
