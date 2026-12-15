package com.schoolday.app

import android.app.Activity
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.android.billingclient.api.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.text.DateFormat
import java.util.Date

private const val paymentRoot="/v1/auth/payments"
@Composable internal fun LivePayments(token:String){
    val context=LocalContext.current
    val scope=rememberCoroutineScope()
    var wallet by remember(token){mutableStateOf<JSONObject?>(null)}
    var status by remember(token){mutableStateOf("")}
    var busy by remember(token){mutableStateOf(false)}
    var revision by remember(token){mutableIntStateOf(0)}
    LaunchedEffect(token,revision){
        try{wallet=LiveTransport.request(paymentRoot,token=token)}
        catch(e:CancellationException){throw e}catch(_:Exception){wallet=null;status="Purchase wallet unavailable. Activity points are unaffected."}
    }
    val live=wallet?.optString("mode")=="production"
    Text(if(live)"Purchased points wallet" else if(wallet==null)"Purchase wallet" else "Sandbox purchase wallet",style=MaterialTheme.typography.titleLarge)
    if(live)Text("Purchased points are separate from activity points. No transfers or cash-out.")
    else if(wallet!=null)Text("Test credits only. No real payments, spending, cash-out, transfers or ranking benefits.")
    if(status.isNotBlank())Text(status)
    wallet?.let{w->
        Text(w.getLong("balance").toString()+(if(live)" purchased points" else " test credits"),style=MaterialTheme.typography.headlineSmall)
        val enabled=w.getJSONObject("providers").optBoolean("google") && (live || (w.optString("mode")=="sandbox" && BuildConfig.DEBUG && BuildConfig.SCHOOLDAY_BILLING_SANDBOX))
        if(enabled){
            GoogleSandboxPurchases(token,w.getString("accountId"),live,onStatus={status=it},onRefresh={revision++})
        }else{
            Text(if(live)"Google Play purchases are available across age groups, subject to store approval and account restrictions. Contact support if your account is restricted or billing is unavailable." else if(w.getJSONObject("providers").optBoolean("google"))"This build cannot initiate sandbox checkout. Use a sandbox-enabled debug build and a Google Play license tester." else "Google Play sandbox is unavailable for this account. Verify approved tester eligibility and API provider configuration.")
            val packages=w.getJSONArray("packages")
            for(i in 0 until packages.length()){
                val p=packages.getJSONObject(i)
                Text(p.getInt("points").toString()+" credits · RM "+String.format(java.util.Locale.US,"%.2f",p.getInt("amountSen")/100.0)+(if(live)" (reference price)" else " test"))
            }
        }
        Text("Purchase history",style=MaterialTheme.typography.titleMedium)
        val orders=w.getJSONArray("orders")
        if(orders.length()==0)Text("No purchases.")
        for(i in 0 until orders.length()){
            val r=orders.getJSONObject(i)
            Text(r.getInt("credits").toString()+(if(live)" points · " else " credits · ")+r.getString("provider")+" · "+r.getString("status"))
            Text(DateFormat.getDateTimeInstance().format(Date(r.getLong("created"))),style=MaterialTheme.typography.bodySmall)
        }
    }
    TextButton(onClick={revision++},enabled=!busy){Text("Refresh purchases")}
}
@Composable private fun GoogleSandboxPurchases(token:String,owner:String,live:Boolean,onStatus:(String)->Unit,onRefresh:()->Unit){
    val context=LocalContext.current
    val activity=context as? Activity
    val scope=rememberCoroutineScope()
    val statusCallback by rememberUpdatedState(onStatus)
    val refreshCallback by rememberUpdatedState(onRefresh)
    var client by remember(token){mutableStateOf<BillingClient?>(null)}
    var products by remember(token){mutableStateOf<List<ProductDetails>>(emptyList())}
    var selected by remember(token){mutableStateOf<ProductDetails?>(null)}
    var ready by remember(token){mutableStateOf(false)}
    val verifying=remember(token){mutableSetOf<String>()}
    fun settle(purchases:List<Purchase>){
        scope.launch{
            for(p in purchases){
                if(p.purchaseState==Purchase.PurchaseState.PENDING){statusCallback("Purchase pending. Credits will appear only after verification.");continue}
                if(p.purchaseState!=Purchase.PurchaseState.PURCHASED||p.products.size!=1||p.accountIdentifiers?.obfuscatedAccountId!=owner)continue
                if(!verifying.add(p.purchaseToken))continue
                try{
                    val result=LiveTransport.request(paymentRoot+"/google/verify",JSONObject().put("productId",p.products.first()).put("token",p.purchaseToken),token)
                    statusCallback(if(result.optBoolean("finished"))if(live)"Purchase verified." else "Sandbox purchase verified." else "Verified; consumption pending. Retry recovery.")
                    refreshCallback()
                }catch(e:CancellationException){throw e}catch(_:Exception){statusCallback("Purchase not verified. Recover purchases to retry; contact support if a real charge occurred.")}
                finally{verifying.remove(p.purchaseToken)}
            }
        }
    }
    fun recover(b:BillingClient){
        b.queryPurchasesAsync(QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build()){result,list->
            if(result.responseCode==BillingClient.BillingResponseCode.OK)settle(list)
            else scope.launch{statusCallback("Unable to recover Google Play purchases.")}
        }
    }
    DisposableEffect(token,owner,live){
        val b=BillingClient.newBuilder(context).setListener{result,list->
            if(result.responseCode==BillingClient.BillingResponseCode.OK&&list!=null)settle(list)
            else scope.launch{statusCallback(if(result.responseCode==BillingClient.BillingResponseCode.USER_CANCELED)"Purchase cancelled." else "Google Play purchase unavailable.")}
        }.enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build()).build()
        client=b
        b.startConnection(object:BillingClientStateListener{
            override fun onBillingSetupFinished(result:BillingResult){
                scope.launch{
                    if(result.responseCode!=BillingClient.BillingResponseCode.OK){statusCallback("Google Play Billing unavailable.");return@launch}
                    ready=true
                    val ids=(1..10).map{QueryProductDetailsParams.Product.newBuilder().setProductId("points_"+it*100).setProductType(BillingClient.ProductType.INAPP).build()}
                    b.queryProductDetailsAsync(QueryProductDetailsParams.newBuilder().setProductList(ids).build()){response,details->
                        scope.launch{if(response.responseCode==BillingClient.BillingResponseCode.OK)products=details.productDetailsList.sortedBy{it.productId.removePrefix("points_").toIntOrNull()?:0}else statusCallback("Test products unavailable.")}
                    }
                    recover(b)
                }
            }
            override fun onBillingServiceDisconnected(){scope.launch{ready=false;statusCallback("Billing disconnected. Reopen Wallet to reconnect.")}}
        })
        onDispose{b.endConnection();client=null}
    }
    Text(if(live)"Real-money purchase through Google Play. Parent or guardian approval may be required. Purchased points are separate from activity points." else "License-test accounts only. Cancel any real-money payment.")
    products.forEach{product->
        val offer=product.oneTimePurchaseOfferDetails
        if(offer!=null&&(!live||offer.priceCurrencyCode=="MYR"))OutlinedButton(onClick={selected=product},enabled=ready&&activity!=null,modifier=Modifier.fillMaxWidth()){Text(product.productId.removePrefix("points_")+" credits · "+offer.formattedPrice)}
    }
    TextButton(onClick={client?.let{recover(it)}},enabled=ready){Text("Recover unfinished purchases")}
    selected?.let{product->
        AlertDialog(onDismissRequest={selected=null},title={Text(if(live)"Confirm Google Play purchase" else "Google Play license test")},text={Text(if(live)"This purchase charges real money at the displayed Google Play price." else "Proceed only with an approved license-testing Google account and a test payment method. Cancel any real-money payment.")},confirmButton={TextButton(onClick={
            selected=null
            val b=client;val a=activity;val offer=product.oneTimePurchaseOfferDetails
            if(b!=null&&a!=null&&offer!=null){
                val detail=BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(product)
                offer.offerToken?.takeIf{it.isNotBlank()}?.let{detail.setOfferToken(it)}
                val result=b.launchBillingFlow(a,BillingFlowParams.newBuilder().setProductDetailsParamsList(listOf(detail.build())).setObfuscatedAccountId(owner).build())
                if(result.responseCode!=BillingClient.BillingResponseCode.OK)statusCallback("Unable to launch Google Play test purchase.")
            }
        }){Text(if(live)"Open checkout" else "Open test checkout")}},dismissButton={TextButton(onClick={selected=null}){Text("Cancel")}})
    }
}
