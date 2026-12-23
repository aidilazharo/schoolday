package com.schoolday.app

/** Header checks only: delivery still depends on the existing server scanner and room authorization. */
internal object RoomAttachmentValidation {
    fun valid(bytes: ByteArray, type: String): Boolean {
        if(bytes.isEmpty() || bytes.size > 10*1024*1024)return false
        return when(type) {
            "application/pdf" -> bytes.size >= 5 && bytes.copyOfRange(0,5).contentEquals("%PDF-".toByteArray(Charsets.US_ASCII))
            "video/mp4","video/quicktime" -> bytes.size >= 12 && bytes.copyOfRange(4,8).contentEquals("ftyp".toByteArray(Charsets.US_ASCII))
            else -> false
        }
    }
}
