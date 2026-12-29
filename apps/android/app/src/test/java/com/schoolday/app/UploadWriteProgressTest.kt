package com.schoolday.app

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.OutputStream
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

class UploadWriteProgressTest {
    @Test fun reportsOnlyWrittenBytesAndNeverServerAcceptance() = runBlocking {
        val bytes = ByteArray(150_003) { (it % 251).toByte() }
        val output = ByteArrayOutputStream()
        val observed = mutableListOf<UploadWriteProgress>()
        writeUploadBytes(bytes, output) {
            assertEquals(output.size(), it.written)
            observed.add(it)
        }
        assertArrayEquals(bytes, output.toByteArray())
        assertEquals(listOf(0, 65_536, 131_072, bytes.size), observed.map { it.written })
        assertEquals(0f, observed.first().fraction, 0f)
        assertEquals(1f, observed.last().fraction, 0f)
        assertEquals("Waiting for server confirmation…", observed.last().label)
    }

    @Test fun aFailedWriteDoesNotAdvanceTheCounter() = runBlocking {
        val observed = mutableListOf<Int>()
        var successfulWrites = 0
        val broken = object : OutputStream() {
            override fun write(b: Int) = error("unexpected single-byte write")
            override fun write(b: ByteArray, off: Int, len: Int) {
                if (successfulWrites++ > 0) throw IOException("synthetic failure")
            }
        }
        try {
            writeUploadBytes(ByteArray(140_000), broken) { observed.add(it.written) }
            fail("write failure must propagate")
        } catch (_: IOException) { }
        assertEquals(listOf(0, 65_536), observed)
    }

    @Test fun cancelledOrRetiredObserverStopsFurtherWrites() = runBlocking {
        val output = ByteArrayOutputStream()
        try {
            writeUploadBytes(ByteArray(150_000), output) {
                if (it.written == 65_536) throw CancellationException("scope retired")
            }
            fail("cancellation must propagate")
        } catch (_: CancellationException) { }
        assertEquals(65_536, output.size())
    }

    @Test fun coroutineCancellationBeforeFirstWriteLeavesTheStreamEmpty() = runBlocking {
        val output = ByteArrayOutputStream()
        val job = launch {
            writeUploadBytes(ByteArray(100_000), output) { progress ->
                assertEquals(0, progress.written)
                cancel()
            }
        }
        job.join()
        assertTrue(job.isCancelled)
        assertEquals(0, output.size())
    }

    @Test fun invalidSizesCannotProduceCompletion() {
        for (pair in listOf(0 to 0, -1 to 1, 2 to 1)) {
            try { UploadWriteProgress(pair.first, pair.second); fail("invalid progress") }
            catch (_: IllegalArgumentException) { }
        }
    }
}
