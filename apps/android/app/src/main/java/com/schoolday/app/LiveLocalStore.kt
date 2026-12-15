package com.schoolday.app
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper

internal class LiveLocalStore(context:Context):SQLiteOpenHelper(context,"schoolday-live.sqlite",null,LiveSchema.version) {
    override fun onConfigure(db:SQLiteDatabase){db.setForeignKeyConstraintsEnabled(true)}
    override fun onCreate(db:SQLiteDatabase){apply(db,0,LiveSchema.version)}
    override fun onUpgrade(db:SQLiteDatabase,oldVersion:Int,newVersion:Int){apply(db,oldVersion,newVersion)}
    override fun onDowngrade(db:SQLiteDatabase,oldVersion:Int,newVersion:Int){
        throw IllegalStateException("Newer local schema; update Schoolday. Existing data preserved.")
    }
    private fun apply(db:SQLiteDatabase,old:Int,new:Int){
        require(old in 0..new && new<=LiveSchema.version)
        for(index in old until new) LiveSchema.migrations[index].forEach{db.execSQL(it)}
    }
}

internal object LiveJoinQueue {
    private fun file(context:Context,token:String):android.util.AtomicFile {
        val hash=java.security.MessageDigest.getInstance("SHA-256").digest(token.toByteArray()).joinToString(""){"%02x".format(it.toInt() and 255)}
        return android.util.AtomicFile(java.io.File(context.noBackupFilesDir,"group-joins-"+hash+".json"))
    }
    @Synchronized fun pending(context:Context,token:String):List<String>{
        return try{val a=org.json.JSONArray(file(context,token).readFully().toString(Charsets.UTF_8));(0 until a.length()).map{a.getString(it)}}catch(_:Exception){emptyList()}
    }
    @Synchronized private fun save(context:Context,token:String,items:List<String>){
        val f=file(context,token);val out=f.startWrite()
        try{out.write(org.json.JSONArray(items).toString().toByteArray());f.finishWrite(out)}catch(e:Exception){f.failWrite(out);throw e}
    }
    @Synchronized fun add(context:Context,token:String,id:String){val items=pending(context,token);if(id !in items){require(items.size<100);save(context,token,items+id)}}
    @Synchronized fun remove(context:Context,token:String,id:String){save(context,token,pending(context,token).filter{it!=id})}
    @Synchronized fun clear(context:Context,token:String){file(context,token).delete()}
}
