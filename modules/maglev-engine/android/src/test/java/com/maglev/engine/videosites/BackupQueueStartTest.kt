package com.maglev.engine.videosites

import java.io.File
import java.io.IOException
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

class BackupQueueStartTest {
    @Test fun anOlderQueueCopyCannotResumeAfterARewriteAndRestart() {
        val dir = kotlin.io.path.createTempDirectory().toFile()
        try {
            val q = queue(true, "held").put("id", "q")
            val store = WorkStore(syncBakFd = {
                if (File(dir, "q.json.bak").exists()) throw IOException("Unavailable")
                it.fd.sync()
            })
            store.save(dir, q)
            store.save(dir, JSONObject(q.toString()).put("paused", false))
            assertFalse(WorkStore().requiresIndividualResume(dir, "q"))
            File(dir, "q.json").writeText("{")
            val recovered = WorkStore()
            check(recovered.load(dir, "q")!!.optBoolean("paused"))
            recovered.save(dir, q)
            val restart = WorkStore()
            val result = PlaylistQueue.startAllWith(
                Any(), { restart.load(dir, "q") }, { error("Must preserve the hold") },
                recovered = { restart.requiresIndividualResume(dir, "q") },
            ) { error("Must preserve a later pause") }
            assertEquals("INVALID_STATE", result["code"])
            assertEquals(0, result["started"])
        } finally {
            dir.deleteRecursively()
        }
    }

    private class Queue(var saved: JSONObject?) {
        fun start(resume: (String) -> Map<String, Any?>): Map<String, Any?> =
            PlaylistQueue.startAllWith(Any(), { saved?.let { JSONObject(it.toString()) } }, { saved = JSONObject(it.toString()) }) {
                target -> resume(target.id)
            }
    }

    private fun entry(id: String) = JSONObject().put("result", "added").put("downloadId", id)

    private fun queue(paused: Boolean, vararg ids: String) = JSONObject()
        .put("kind", "queue").put("paused", paused)
        .put("entries", JSONArray(ids.map(::entry)))

    @Test fun missingAndWrongKindRefuse() {
        assertEquals("NOT_FOUND", Queue(null).start { error("resume") }["code"])
        assertEquals("NOT_FOUND", Queue(queue(true).put("kind", "job")).start { error("resume") }["code"])
    }

    @Test fun partialReceiptRetainsOnlyFailedAndHeldChildren() {
        val queue = Queue(queue(true, "first", "held", "refused", "threw"))
        val seen = mutableListOf<String>()
        val first = queue.start {
            assertFalse(queue.saved!!.optBoolean("paused"))
            seen += it
            when (it) {
                "held" -> mapOf("ok" to true, "held" to true)
                "refused" -> mapOf("ok" to false, "code" to "BUSY")
                "threw" -> throw IllegalStateException("unavailable")
                else -> mapOf("ok" to true, "started" to true)
            }
        }
        assertEquals(listOf("first", "held", "refused", "threw"), seen)
        assertEquals(mapOf("ok" to true, "started" to 1, "pending" to true), first)
        queue.saved!!.getJSONArray("entries").put(entry("added-after-release"))
        seen.clear()
        val retry = queue.start { seen += it; mapOf("ok" to true, "started" to true) }
        assertEquals(listOf("held", "refused", "threw"), seen)
        assertEquals(3, retry["started"])
        assertNull(retry["pending"])
        assertEquals(0, queue.start { error("already started") }["started"])
    }

    @Test fun retryReservesItsChildrenBeforeResumeAndNeverReplaysAnUnconfirmedAttempt() {
        var disk = queue(true, "held").toString()
        var fail = false
        fun start(resume: () -> Map<String, Any?>) = PlaylistQueue.startAllWith(
            Any(), { JSONObject(disk) }, { disk = it.toString() },
            saveProgress = { if (!fail) disk = it.toString(); !fail },
        ) { resume() }

        assertEquals(true, start { mapOf("ok" to true, "held" to true) }["pending"])
        fail = true
        assertEquals(1, start { mapOf("ok" to true, "started" to true) }["started"])
        // Only the pre-resume write survived. A subsequent pause must win.
        fail = false
        assertEquals(mapOf("ok" to true, "started" to 0), start { error("stale retry") })
        assertFalse(JSONObject(disk).getJSONArray("entries").getJSONObject(0).optBoolean("backupStartPending"))
    }

    @Test fun oldPendingEntryWithoutAConfirmedOutcomeNeverAuthorizesResume() {
        val saved = queue(false, "old").put("backupReleased", true)
        saved.getJSONArray("entries").getJSONObject(0).put("backupStartPending", true)
        assertEquals(mapOf("ok" to true, "started" to 0), Queue(saved).start { error("unknown outcome") })
    }

    @Test fun noOpAndMissingChildrenSettleWithoutStartCredit() {
        val queue = Queue(queue(true, "already-active", "finished", "failed-probe", "file-choice", "removed", "started"))
        val result = queue.start {
            when (it) {
                "started" -> mapOf("ok" to true, "started" to true)
                "removed" -> mapOf("ok" to false, "code" to "NOT_FOUND")
                else -> mapOf("ok" to true)
            }
        }
        assertEquals(mapOf("ok" to true, "started" to 1), result)
        assertEquals(0, queue.start { error("settled") }["started"])
    }

    @Test fun twoRestoredQueuesNeverResumeAnOrdinaryFailedRow() {
        for (site in listOf("first.example", "second.example")) {
            val stored = queue(true, "direct-mp4").put("pageUrl", "https://$site/video")
            stored.getJSONArray("entries").getJSONObject(0).put("preexisting", true).put("retake", true)
            val queue = Queue(stored)
            assertEquals(mapOf("ok" to true, "started" to 0), queue.start { error("ordinary download must stay untouched") })
        }
    }

    @Test fun provenanceProtectsWaitingRowsOnBothSidesOfRelease() {
        val paused = queue(true)
        val released = queue(false).put("backupReleased", true)
        assertEquals(mapOf("paused" to true, "skipWaitingLinkRefresh" to true), PlaylistQueue.mediaAddOptions(paused))
        assertEquals(mapOf("skipWaitingLinkRefresh" to true), PlaylistQueue.mediaAddOptions(released))
        assertEquals(emptyMap<String, Any?>(), PlaylistQueue.mediaAddOptions(queue(false)))
        assertEquals(mapOf("paused" to true), PlaylistQueue.mediaAddOptions(queue(true).put("batch", true)))
    }

    @Test fun oldQueueReceiptCannotResumeAnUnmarkedOrForeignDownload() {
        val started = mapOf("ok" to true, "started" to true)
        fun resume(origin: String?) = PlaylistQueue.resumeOwnedDownload(
            "shared", "restored:restore-0",
            mapOf("ok" to true, "downloads" to listOf(mapOf("id" to "shared", "state" to "needs_link", "origin" to origin))),
        ) { started }
        assertEquals("NOT_FOUND", resume(null)["code"])
        assertEquals("NOT_FOUND", resume("other:ordinary")["code"])
        assertEquals(started, resume("restored:restore-0"))
    }

    @Test fun interruptedAddIsRecoveredBeforeReleaseAndRemainsHeldWhenReadFails() {
        var saved = queue(true, "child").apply {
            getJSONArray("entries").getJSONObject(0).put("result", "adding").remove("downloadId")
        }
        fun start(recover: (JSONObject) -> Boolean, resume: (PlaylistQueue.ResumeTarget) -> Map<String, Any?>) =
            PlaylistQueue.startAllWith(Any(), { JSONObject(saved.toString()) }, { saved = it }, recover = recover, resume = resume)
        assertEquals("BUSY", start({ false }) { error("can't verify ownership") }["code"])
        assertEquals(true, saved.optBoolean("paused"))
        val result = start(recover = {
            it.getJSONArray("entries").put(0, entry("child"))
            true
        }) { target ->
            assertEquals("child", target.id)
            mapOf("ok" to true, "started" to true)
        }
        assertEquals(1, result["started"])
    }

    @Test fun pausedBatchCanStillRetryItsPreexistingChild() {
        val saved = queue(true, "batch-retry").put("batch", true)
        saved.getJSONArray("entries").getJSONObject(0).put("preexisting", true).put("retake", true)
        val queue = Queue(saved)
        assertEquals(1, queue.start {
            assertEquals("batch-retry", it)
            mapOf("ok" to true)
        }["started"])
    }

    @Test fun ordinaryQueueKeepsItsPreviousResumeBehavior() {
        val queue = Queue(queue(false, "ordinary"))
        repeat(2) {
            val result = queue.start { mapOf("ok" to true, "held" to true) }
            assertEquals(mapOf("ok" to true, "started" to 1), result)
        }
    }
}
