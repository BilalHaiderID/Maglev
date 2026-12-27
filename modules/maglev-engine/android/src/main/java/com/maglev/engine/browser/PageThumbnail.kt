package com.maglev.engine.browser

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.SystemClock
import android.webkit.WebView

/**
 * Draws a small picture of the page in front, on the UI thread. A hidden WebView is paused and draws nothing new, so
 * the picture is taken while the tab is in front: when the overview opens, and just before the tab is paused. [store]
 * keeps it for [TabPictures].
 */
internal class PageThumbnail(
    private val eligible: (WebView, String) -> Boolean,
    private val store: (document: String, address: String, picture: Bitmap) -> Unit,
    private val forget: () -> Unit,
) {
    private var requested = ""
    private var generation = 0L
    private var drawn = ""
    private var drawnAt = 0L

    /** Stop a picture that is still to come. The one already kept stays. */
    fun cancel() {
        requested = ""
        generation++
    }

    /** Stop, and drop the picture kept for this tab: its page is no longer the one that was drawn. */
    fun discard() {
        cancel()
        drawn = ""
        forget()
    }

    /** The overview shows [document]. An older picture stays on its card until this one is ready. */
    fun request(view: WebView, document: String) {
        if (requested == document) return
        cancel()
        if (!view.isShown || !eligible(view, document)) return
        requested = document
        // Waits until what the page has now can be drawn.
        // https://developer.android.com/reference/android/webkit/WebView#postVisualStateCallback(long,android.webkit.WebView.VisualStateCallback)
        runCatching {
            view.postVisualStateCallback(generation, object : WebView.VisualStateCallback() {
                override fun onComplete(requestId: Long) {
                    if (requestId == generation) draw(view, document)
                }
            })
        }.onFailure { cancel() }
    }

    /** The tab is about to be paused. The overview may have drawn it a moment ago, as it was left. */
    fun leave(view: WebView, document: String) {
        cancel()
        if (document != drawn || SystemClock.uptimeMillis() - drawnAt >= FRESH_MS) draw(view, document)
    }

    // A provider can fail before it delivers the renderer-gone callback. A tab without a picture is still a tab.
    private fun draw(view: WebView, document: String) {
        runCatching {
            if (!eligible(view, document) || view.width <= 0 || view.height <= 0) return
            val address = view.url ?: return
            val side = minOf(SIDE, view.width, view.height)
            // A page has no transparency to keep, and two bytes a pixel halve what twenty tabs hold.
            val bitmap = Bitmap.createBitmap(side, side, Bitmap.Config.RGB_565)
            val scale = side.toFloat() / minOf(view.width, view.height)
            val canvas = Canvas(bitmap)
            canvas.scale(scale, scale)
            canvas.translate(-view.scrollX.toFloat(), -view.scrollY.toFloat())
            view.draw(canvas)
            // Group tiles show it at a fraction of its size.
            bitmap.setHasMipMap(true)
            drawn = document
            drawnAt = SystemClock.uptimeMillis()
            store(document, address, bitmap)
        }
    }

    private companion object {
        const val SIDE = 320
        const val FRESH_MS = 2000L
    }
}
