package com.schoolday.app

import org.junit.Assert.*
import org.junit.Test

class RoomAttachmentValidationTest {
    @Test fun boundsAndHeaders() {
        assertTrue(RoomAttachmentValidation.valid("%PDF-1.4".toByteArray(),"application/pdf"))
        assertTrue(RoomAttachmentValidation.valid("0000ftyp0000".toByteArray(),"video/mp4"))
        assertTrue(RoomAttachmentValidation.valid("0000ftyp0000".toByteArray(),"video/quicktime"))
        assertFalse(RoomAttachmentValidation.valid("fake".toByteArray(),"application/pdf"))
        assertFalse(RoomAttachmentValidation.valid("0000ftyp".toByteArray(),"video/mp4"))
        assertFalse(RoomAttachmentValidation.valid("0000ftyp0000".toByteArray(),"video/avi"))
        assertFalse(RoomAttachmentValidation.valid(byteArrayOf(),"application/pdf"))
        assertFalse(RoomAttachmentValidation.valid("%PDF-".toByteArray()+ByteArray(10*1024*1024),"application/pdf"))
    }
}
