package com.schoolday.app

import org.json.JSONObject
import java.io.InputStream
import java.io.IOException
import java.io.ByteArrayOutputStream

internal object JoinedMetadataTransport {
    private const val maxSafe=9_007_199_254_740_991L
    private const val responseLimit=512*1024
    // Missing, coerced, floating or unsafe expiry disables metadata caching,
    // without changing the ordinary authenticated session contract.
    fun sessionExpiry(value:Any?):Long {
        if(value !is Int&&value !is Long)return 0L
        return (value as Number).toLong().takeIf{it in 1..maxSafe}?:0L
    }
    // Reject oversized or invalid UTF-8 before parsing the metadata response.
    fun readGrant(stream:InputStream):JSONObject=readGrant { stream }

    // Enter only after a successful HTTP status has been received. Any open,
    // read or close failure is an incomplete response, not a pre-response
    // connectivity outage. The caller retires the existing offline grant.
    fun readGrant(open:()->InputStream):JSONObject=try {
        open().use { stream ->
            val output=ByteArrayOutputStream()
            val buffer=ByteArray(8192)
            while(true){
                val count=stream.read(buffer)
                if(count<0)break
                require(count>0&&output.size()<=responseLimit-count){"Invalid metadata response size"}
                output.write(buffer,0,count)
            }
            JSONObject(output.toByteArray().decodeToString(throwOnInvalidSequence=true))
        }
    } catch(e:IOException) {
        throw IllegalArgumentException("Incomplete metadata response",e)
    }
}
