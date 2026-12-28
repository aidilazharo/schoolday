package com.schoolday.app

import java.security.KeyPairGenerator
import java.security.Signature
import java.util.Base64
import org.json.JSONObject
import org.json.JSONArray

// Only the non-exported test host installs this endpoint. No HTTP fallback.
internal class SyntheticWorldEndpoint : WorldTestEndpoint {
    private val pair = KeyPairGenerator.getInstance("RSA").apply { initialize(2048) }.generateKeyPair()
    override val pin = Base64.getEncoder().encodeToString(pair.public.encoded)
    @Volatile var lastAction = ""
    @Volatile var launches = 0
    override suspend fun request(token: String, body: JSONObject): JSONObject {
        val type = body.getString("type")
        if (type == "offline") {
            launches++
            check(token in listOf("student","expired","short","second"))
            val now = System.currentTimeMillis()
            val start = if (token=="expired") now-61000 else now
            val end = start + if (token=="short") 2500 else 60000
            val message = "world-offline-v1."+body.getString("challenge")+"."+start+"."+end
            val proof = Signature.getInstance("SHA256withRSA").run {
                initSign(pair.private)
                update(message.toByteArray(Charsets.US_ASCII))
                sign()
            }
            return JSONObject().put("message",message).put("signature",Base64.getEncoder().encodeToString(proof))
        }
        val room="00000000-0000-4000-8000-000000000090"
        val item=JSONObject().put("room",room).put("seat",0).put("role",token)
        when(token){
            "guardian" -> item.put("granted",true).put("until",System.currentTimeMillis()+60000)
            "teacher" -> item.put("paused",false).put("reports",JSONArray().put(JSONObject().put("report","7").put("reason","safety")))
            "student" -> Unit
            else -> error("no controls")
        }
        if(type=="panel") return JSONObject().put("items",JSONArray().put(item))
        check(body.getString("room")==room)
        when(token){
            "guardian" -> check(type=="revoke" && body.getString("scope")=="world-private-v1" && body.getInt("seat")==0)
            "teacher" -> check(body.getInt("seat")==0 && (type=="pause" || (type=="review" && body.getString("report")=="7" && body.getString("decision")=="upheld")))
            "student" -> check(type=="block" || (type=="report" && body.getString("reason")=="safety"))
        }
        lastAction=type
        return JSONObject().put("ok",true)
    }
}
