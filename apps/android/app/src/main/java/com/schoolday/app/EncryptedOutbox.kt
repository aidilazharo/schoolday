package com.schoolday.app

import android.content.ContentValues
import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

// Canonical ASCII hex encoding check, not a substitute for GCM authentication.
internal fun isEncryptedEnvelope(value:String):Boolean =
    value.length in 58..8248 && value.length%2==0 &&
        value.all { it in '0'..'9' || it in 'a'..'f' }

/** Stores ciphertext only; keys, tokens and plaintext never enter this table. */
internal class EncryptedOutbox(context: Context) {
    private val app=context.applicationContext
    suspend fun put(account:String,conversation:String,id:String,ciphertext:String)=withContext(Dispatchers.IO){
        require(isEncryptedEnvelope(ciphertext)){"Invalid encrypted message"}
        LiveLocalStore(app).use { store ->
            val db=store.writableDatabase
            db.beginTransaction()
            try {
                val count=db.rawQuery("SELECT COUNT(*) FROM encrypted_outbox WHERE account_id=?",arrayOf(account)).use{it.moveToFirst();it.getInt(0)}
                require(count<500){"Too many pending messages. Reconnect first."}
                db.insertOrThrow("encrypted_outbox",null,ContentValues().apply{
                    put("id",id);put("account_id",account);put("conversation_id",conversation)
                    put("ciphertext",ciphertext);put("created_at",System.currentTimeMillis())
                })
                db.setTransactionSuccessful()
            }finally{db.endTransaction()}
        }
    }
    suspend fun load(account:String,conversation:String):Map<String,String> = withContext(Dispatchers.IO){
        LiveLocalStore(app).use{store->
            store.readableDatabase.rawQuery("SELECT id,ciphertext FROM encrypted_outbox WHERE account_id=? AND conversation_id=? ORDER BY created_at LIMIT 500",arrayOf(account,conversation)).use{rows->
                buildMap{while(rows.moveToNext()){val ciphertext=rows.getString(1);require(isEncryptedEnvelope(ciphertext)){"Invalid encrypted message"};put(rows.getString(0),ciphertext)}}
            }
        }
    }
    suspend fun remove(account:String,conversation:String,id:String)=withContext(Dispatchers.IO){
        LiveLocalStore(app).use{store->store.writableDatabase.delete("encrypted_outbox","account_id=? AND conversation_id=? AND id=?",arrayOf(account,conversation,id))}
    }
}
