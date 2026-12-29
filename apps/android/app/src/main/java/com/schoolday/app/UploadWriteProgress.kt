package com.schoolday.app

import java.io.OutputStream
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive

/** Client bytes accepted by the output stream, never server acceptance. */
internal data class UploadWriteProgress(val written: Int, val total: Int) {
    init { require(total > 0 && written in 0..total) }
    val fraction: Float get() = written.toFloat() / total
    val label: String get() = if (written == total) "Waiting for server confirmation…"
        else "Uploading ${(written.toLong() * 100 / total)}%"
}

/** Emit bounded, monotonic byte counts after each successful write. */
internal suspend fun writeUploadBytes(
    bytes: ByteArray, output: OutputStream, onProgress: suspend (UploadWriteProgress) -> Unit
) {
    require(bytes.isNotEmpty())
    var written = 0
    currentCoroutineContext().ensureActive()
    onProgress(UploadWriteProgress(0, bytes.size))
    while (written < bytes.size) {
        currentCoroutineContext().ensureActive()
        val size = minOf(65_536, bytes.size - written)
        output.write(bytes, written, size)
        written += size
        currentCoroutineContext().ensureActive()
        onProgress(UploadWriteProgress(written, bytes.size))
    }
}
