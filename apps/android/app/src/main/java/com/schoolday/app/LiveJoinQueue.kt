package com.schoolday.app

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import java.io.File
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONArray

internal interface JoinStorage {
    fun read(name: String): ByteArray?
    fun write(name: String, bytes: ByteArray)
    fun delete(name: String): Boolean
    fun key(alias: String, create: Boolean): SecretKey?
    fun retire(alias: String)
}

internal class DeviceJoinStorage(private val root: File) : JoinStorage {
    private fun file(name: String) = AtomicFile(File(root, name))
    override fun read(name: String): ByteArray? {
        val target = file(name)
        if (!target.baseFile.exists() && !File(root, "$name.bak").exists()) return null
        return target.openRead().use {
            require(it.available() in 1..262144)
            it.readBytes()
        }
    }
    override fun write(name: String, bytes: ByteArray) {
        val target = file(name)
        val stream = target.startWrite()
        try {
            stream.write(bytes)
            target.finishWrite(stream)
        } catch (e: Exception) {
            target.failWrite(stream)
            throw e
        }
        check(bytes.contentEquals(read(name)))
    }
    override fun delete(name: String): Boolean {
        file(name).delete()
        return listOf("", ".bak", ".new").none { File(root, name + it).exists() }
    }
    private fun store() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    override fun key(alias: String, create: Boolean): SecretKey? {
        val current = store().getKey(alias, null) as SecretKey?
        if (current != null || !create) return current
        val generator = KeyGenerator.getInstance("AES", "AndroidKeyStore")
        generator.init(KeyGenParameterSpec.Builder(alias,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setKeySize(256).setBlockModes("GCM").setEncryptionPaddings("NoPadding").build())
        return generator.generateKey()
    }
    override fun retire(alias: String) = store().deleteEntry(alias)
}

internal class SessionJoins(private val storage: JoinStorage) {
    private val retired = mutableSetOf<String>()
    private fun scope(token: String) = MessageDigest.getInstance("SHA-256")
        .digest(token.toByteArray()).joinToString("") { "%02x".format(it.toInt() and 255) }

    private inner class Queue(hash: String) {
        val legacy = "group-joins-$hash.json"
        val alias = "schoolday-group-joins-v1-$hash"
        val name = "$alias.bin"
        val marker = "$alias.retired"
        fun revoked() = storage.read(marker) != null

        fun parse(bytes: ByteArray): List<String> {
            val array = JSONArray(bytes.decodeToString(throwOnInvalidSequence = true))
            require(array.length() <= 100)
            return List(array.length()) { array.get(it) as String }.also { ids ->
                require(ids.all { it.matches(Regex("[a-zA-Z0-9_-]{1,100}")) })
                require(ids.distinct().size == ids.size)
            }
        }

        fun save(ids: List<String>) {
            check(!revoked())
            val bytes = JSONArray(ids).toString().toByteArray()
            require(parse(bytes) == ids && bytes.size <= 262116)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, checkNotNull(storage.key(alias, storage.read(name) == null)))
            check(cipher.iv.size == 12)
            cipher.updateAAD(name.toByteArray())
            storage.write(name, cipher.iv + cipher.doFinal(bytes))
        }

        fun load(): List<String> {
            if(revoked())return emptyList()
            val bytes = storage.read(name)
            if (bytes == null) {
                val old = storage.read(legacy) ?: return emptyList()
                val ids = parse(old)
                save(ids)
                check(storage.delete(legacy))
                return ids
            }
            require(bytes.size >= 30)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, checkNotNull(storage.key(alias, false)),
                GCMParameterSpec(128, bytes, 0, 12))
            cipher.updateAAD(name.toByteArray())
            val ids = parse(cipher.doFinal(bytes, 12, bytes.size - 12))
            if (storage.read(legacy) != null) check(storage.delete(legacy))
            return ids
        }
    }

    @Synchronized fun pending(token: String): List<String> = try {
        val hash = scope(token)
        if (hash in retired) emptyList() else Queue(hash).load()
    } catch (_: Exception) { emptyList() }

    @Synchronized fun add(token: String, id: String) {
        val hash = scope(token)
        check(hash !in retired)
        val queue = Queue(hash)
        val ids = queue.load()
        if (id !in ids) queue.save(ids + id)
    }

    @Synchronized fun remove(token: String, id: String) {
        val hash = scope(token)
        if (hash in retired) return
        val queue = Queue(hash)
        val ids = queue.load()
        if (id in ids) queue.save(ids - id)
    }

    @Synchronized fun clear(token: String): Boolean {
        val hash = scope(token)
        retired.add(hash)
        val queue = Queue(hash)
        // A delayed worker can outlive the in-process retired set.
        val marked = runCatching { storage.write(queue.marker,byteArrayOf(1)) }.isSuccess
        val keyRemoved = runCatching { storage.retire(queue.alias) }.isSuccess
        val oldRemoved = runCatching { storage.delete(queue.legacy) }.getOrDefault(false)
        val removed = runCatching { storage.delete(queue.name) }.getOrDefault(false)
        return marked && keyRemoved && removed && oldRemoved
    }
}

internal object LiveJoinQueue {
    private var instance: SessionJoins? = null
    @Synchronized private fun queue(context: Context) = instance
        ?: SessionJoins(DeviceJoinStorage(context.noBackupFilesDir)).also { instance = it }
    fun pending(context: Context, token: String) = queue(context).pending(token)
    fun add(context: Context, token: String, id: String) = queue(context).add(token, id)
    fun remove(context: Context, token: String, id: String) = queue(context).remove(token, id)
    fun clear(context: Context, token: String) = queue(context).clear(token)
}
