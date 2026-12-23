package com.schoolday.app

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import com.google.zxing.BinaryBitmap
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private val pairingPattern=Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\\.[0-9a-fA-F]{64}$")
private fun readPairing(bitmap:Bitmap):String? {
    val width=bitmap.width;val height=bitmap.height
    if(width<=0||height<=0||width.toLong()*height>4000000L)return null
    val pixels=IntArray(width*height);bitmap.getPixels(pixels,0,width,0,0,width,height)
    val code=QRCodeReader().decode(BinaryBitmap(HybridBinarizer(RGBLuminanceSource(width,height,pixels)))).text.trim()
    return code.takeIf{pairingPattern.matches(it)}?.lowercase(java.util.Locale.ROOT)
}

@Composable internal fun PairingQrImport(enabled:Boolean,onCode:(String)->Unit){
    val context=LocalContext.current;val scope=rememberCoroutineScope()
    var notice by remember{mutableStateOf("")};var decoding by remember{mutableStateOf(false)}
    val stillEnabled by rememberUpdatedState(enabled)
    fun decode(load:()->Bitmap?){
        if(decoding || !stillEnabled)return
        decoding=true
        scope.launch{
            try{
                val code=withContext(Dispatchers.IO){load()?.let{bitmap->try{readPairing(bitmap)}finally{bitmap.recycle()}}}
                if(!stillEnabled)return@launch
                if(code!=null){onCode(code);notice="Code scanned. Review it before joining."}
                else notice="No valid pairing QR found. Try a clearer image or paste the code."
            }catch(e:CancellationException){throw e}catch(_:Exception){notice="No valid pairing QR found. Try a clearer image or paste the code."}
            finally{decoding=false}
        }
    }
    val photo=rememberLauncherForActivityResult(ActivityResultContracts.GetContent()){uri->
        if(uri!=null)decode{
            val resolver=context.contentResolver
            val bounds=BitmapFactory.Options().apply{inJustDecodeBounds=true}
            resolver.openInputStream(uri)?.use{BitmapFactory.decodeStream(it,null,bounds)}
            if(bounds.outWidth<=0||bounds.outHeight<=0)null else {
                var sample=1
                while(bounds.outWidth/sample>1800||bounds.outHeight/sample>1800)sample*=2
                resolver.openInputStream(uri)?.use{BitmapFactory.decodeStream(it,null,BitmapFactory.Options().apply{inSampleSize=sample;inPreferredConfig=Bitmap.Config.ARGB_8888})}
            }
        }
    }
    val camera=rememberLauncherForActivityResult(ActivityResultContracts.TakePicturePreview()){bitmap->if(bitmap!=null)decode{bitmap}}
    OutlinedButton(enabled=enabled&&!decoding,onClick={try{camera.launch(null)}catch(_:Exception){notice="Camera unavailable. Select an image or paste the code."}}){Text("Scan private pairing QR")}
    OutlinedButton(enabled=enabled&&!decoding,onClick={try{photo.launch("image/*")}catch(_:Exception){notice="Image picker unavailable. Paste the code."}}){Text("Select QR image")}
    if(notice.isNotEmpty())Text(notice)
}
