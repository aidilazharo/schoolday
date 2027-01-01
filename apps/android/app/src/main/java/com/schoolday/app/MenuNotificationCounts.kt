package com.schoolday.app

internal object MenuNotificationCounts {
    val keys=setOf("Chats","Games","Calls","Friends")
    fun count(value:Any?):Long? {
        val n=value as? Number ?: return null
        val d=n.toDouble()
        if(!d.isFinite() || d<0 || d>9007199254740991.0 || d%1.0!=0.0)return null
        return d.toLong()
    }
    fun badge(count:Long?):String? = count?.takeIf{it>0}?.let{if(it>99)"99+" else it.toString()}
}
