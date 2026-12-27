package com.maglev.engine.browser

import android.annotation.SuppressLint
import android.content.ComponentCallbacks2
import android.content.Context
import android.content.res.Configuration
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

/** Draw the live document's current picture over its fallback. A card never holds a bitmap. */
@SuppressLint("ViewConstructor")
class TabThumbnailView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
    private val paint = Paint(Paint.FILTER_BITMAP_FLAG)
    private val bounds = Rect()
    internal var documentId = ""
        set(value) {
            if (field == value) return
            val previous = field
            field = value
            if (isAttachedToWindow) {
                MaglevBrowserView.previewChanged(previous)
                MaglevBrowserView.previewChanged(value)
            }
            invalidate()
        }

    init {
        setWillNotDraw(false)
        isSaveEnabled = false
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        if (cards.isEmpty()) context.applicationContext.registerComponentCallbacks(memory)
        cards.add(this)
        MaglevBrowserView.previewChanged(documentId)
        invalidate()
    }

    override fun onDetachedFromWindow() {
        if (cards.remove(this) && cards.isEmpty()) context.applicationContext.unregisterComponentCallbacks(memory)
        MaglevBrowserView.previewChanged(documentId)
        super.onDetachedFromWindow()
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        if (isAttachedToWindow) MaglevBrowserView.previewChanged(documentId)
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val image = MaglevBrowserView.thumbnailFor(documentId) ?: return
        val size = maxOf(width, height)
        val start = (width - size) / 2
        bounds.set(start, 0, start + size, size)
        canvas.drawBitmap(image, null, bounds, paint)
    }

    companion object {
        private val memory = object : ComponentCallbacks2 {
            override fun onTrimMemory(level: Int) = MaglevBrowserView.hideThumbnails()
            @Suppress("OVERRIDE_DEPRECATION")
            override fun onLowMemory() = MaglevBrowserView.hideThumbnails()
            override fun onConfigurationChanged(newConfig: Configuration) = Unit
        }
        private val cards = mutableSetOf<TabThumbnailView>()

        internal fun wanted(document: String): Boolean =
            cards.any { it.documentId == document && it.isShown && it.width > 0 && it.height > 0 }

        internal fun refresh(documentId: String) {
            for (card in cards) if (card.documentId == documentId) card.invalidate()
        }
    }
}
