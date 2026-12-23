package com.schoolday.app

import com.google.zxing.BinaryBitmap
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader

internal object NativeDeviceLinkCode {
    private const val prefix = "schoolday-device-link:v1:"
    private val challenge = Regex("[0-9a-f]{64}")
    fun valid(value:String): Boolean = challenge.matches(value)
    fun scanned(value:String): String? =
        if(value.startsWith(prefix))value.removePrefix(prefix).takeIf(::valid) else null
    fun decodePixels(width:Int,height:Int,pixels:IntArray):String? {
        if(width<=0||height<=0||width.toLong()*height>4000000L||pixels.size.toLong()!=width.toLong()*height)return null
        return try{scanned(QRCodeReader().decode(BinaryBitmap(HybridBinarizer(RGBLuminanceSource(width,height,pixels)))).text)}
        catch(_:com.google.zxing.ReaderException){null}
    }
}
