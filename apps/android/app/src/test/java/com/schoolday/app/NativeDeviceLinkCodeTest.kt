package com.schoolday.app
import org.junit.Assert.*
import org.junit.Test
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
class NativeDeviceLinkCodeTest {
    @Test fun separatesBrowserQrFromPrivatePairing() {
        val challenge="a".repeat(64)
        assertEquals(challenge,NativeDeviceLinkCode.scanned("schoolday-device-link:v1:"+challenge))
        assertTrue(NativeDeviceLinkCode.valid(challenge))
        for(value in listOf(challenge,"schoolday-device-link:v2:"+challenge,"schoolday-device-link:v1:"+challenge.uppercase(),"schoolday-device-link:v1:"+challenge+"\n","schoolday-device-link:v1:"+challenge.dropLast(1),"12345678-1234-1234-1234-123456789abc."+challenge,"https://example.invalid/"+challenge))assertNull(NativeDeviceLinkCode.scanned(value))
    }
    @Test fun decodesGeneratedBrowserQrOnly() {
        val challenge="b".repeat(64)
        fun decode(text:String):String?{
            val matrix=QRCodeWriter().encode(text,BarcodeFormat.QR_CODE,320,320)
            val pixels=IntArray(matrix.width*matrix.height){n->if(matrix[n%matrix.width,n/matrix.width])0xff000000.toInt() else 0xffffffff.toInt()}
            return NativeDeviceLinkCode.decodePixels(matrix.width,matrix.height,pixels)
        }
        assertEquals(challenge,decode("schoolday-device-link:v1:"+challenge))
        assertNull(decode("12345678-1234-1234-1234-123456789abc."+challenge))
        assertNull(NativeDeviceLinkCode.decodePixels(4000,4000,intArrayOf()))
        assertNull(NativeDeviceLinkCode.decodePixels(2,2,intArrayOf()))
    }
}
