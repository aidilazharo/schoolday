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
