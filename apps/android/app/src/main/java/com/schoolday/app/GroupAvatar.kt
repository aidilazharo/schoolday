package com.schoolday.app
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
object GroupBrand{
 val images=mapOf("school" to "sk","class" to "sk","staff" to "sk","admin" to "sk","secondary" to "smk","university" to "um","uni-course" to "um","research-group" to "um","science-club" to "sk","support-sk" to "sk","support-smk" to "smk","support-um" to "um")
 val names=mapOf("school" to "SK Cyberjaya","secondary" to "SMK Cyberjaya","university" to "Universiti Malaya")
 fun title(id:String,fallback:String)=names[id]?:fallback
}
@Composable fun GroupAvatar(channel:String,title:String,size:Dp=44.dp){
 val logo=InstitutionLogoData.images[GroupBrand.images[channel]?:channel]
 Box(Modifier.size(size).clip(RoundedCornerShape(9.dp)).background(if(logo!=null)Color.Transparent else androidx.compose.material3.MaterialTheme.colorScheme.surfaceVariant),contentAlignment=Alignment.Center){
  if(logo!=null)Image(bitmap=logo,contentDescription=null,modifier=Modifier.fillMaxSize().padding(2.dp),contentScale=ContentScale.Fit)
  else Text(title.take(1).uppercase(),fontSize=16.sp,fontWeight=FontWeight.Bold,color=androidx.compose.material3.MaterialTheme.colorScheme.onSurfaceVariant)
 }
}
