package com.nexusai.nexus_mobile

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File
import java.io.FileOutputStream
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class MainActivity : FlutterFragmentActivity() {
    companion object {
        private const val CHANNEL = "com.nexus.ai/secure_storage"
        private const val PICKER_CHANNEL = "com.nexus.ai/document_picker"
        private const val REQ_PICK_DOCUMENT = 9101
        private const val REQ_CAPTURE_PHOTO = 9102
        private const val PREFS_NAME = "nexus_secure_storage_prefs"
        private const val KEY_ALIAS = "nexus_ai_aes_key"
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val GCM_TAG_LENGTH = 128
    }

    private var pendingPickerResult: MethodChannel.Result? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, CHANNEL).setMethodCallHandler { call, result ->
            val prefs = applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            when (call.method) {
                "write" -> {
                    val key = call.argument<String>("key")
                    val value = call.argument<String>("value")
                    if (key == null || value == null) {
                        result.error("INVALID_ARGS", "key and value are required", null)
                        return@setMethodCallHandler
                    }
                    try {
                        val encrypted = encryptValue(value)
                        prefs.edit().putString(key, encrypted).apply()
                        result.success(true)
                    } catch (e: Exception) {
                        result.error("ENCRYPT_FAILED", e.message, null)
                    }
                }
                "read" -> {
                    val key = call.argument<String>("key")
                    if (key == null) {
                        result.error("INVALID_ARGS", "key is required", null)
                        return@setMethodCallHandler
                    }
                    try {
                        val stored = prefs.getString(key, null)
                        if (stored == null) {
                            result.success(null)
                        } else {
                            result.success(decryptValue(stored))
                        }
                    } catch (e: Exception) {
                        result.success(null)
                    }
                }
                "delete" -> {
                    val key = call.argument<String>("key")
                    if (key == null) {
                        result.error("INVALID_ARGS", "key is required", null)
                        return@setMethodCallHandler
                    }
                    prefs.edit().remove(key).apply()
                    result.success(true)
                }
                "clear" -> {
                    prefs.edit().clear().apply()
                    result.success(true)
                }
                else -> result.notImplemented()
            }
        }

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, PICKER_CHANNEL).setMethodCallHandler { call, result ->
            when (call.method) {
                "pickDocument" -> {
                    if (pendingPickerResult != null) {
                        result.error("PICKER_BUSY", "Another file picker request is active.", null)
                        return@setMethodCallHandler
                    }
                    pendingPickerResult = result
                    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                        putExtra(
                            Intent.EXTRA_MIME_TYPES,
                            arrayOf(
                                "application/pdf",
                                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                                "text/plain",
                                "text/markdown",
                                "text/csv",
                                "application/json",
                                "image/png",
                                "image/jpeg",
                                "image/webp"
                            )
                        )
                    }
                    startActivityForResult(intent, REQ_PICK_DOCUMENT)
                }
                "capturePhoto" -> {
                    if (pendingPickerResult != null) {
                        result.error("PICKER_BUSY", "Another camera request is active.", null)
                        return@setMethodCallHandler
                    }
                    val intent = Intent(MediaStore.ACTION_IMAGE_CAPTURE)
                    if (intent.resolveActivity(packageManager) == null) {
                        result.error("CAMERA_UNAVAILABLE", "No camera application available on this device.", null)
                        return@setMethodCallHandler
                    }
                    pendingPickerResult = result
                    startActivityForResult(intent, REQ_CAPTURE_PHOTO)
                }
                else -> result.notImplemented()
            }
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        val callback = pendingPickerResult
        if (requestCode != REQ_PICK_DOCUMENT && requestCode != REQ_CAPTURE_PHOTO) return
        pendingPickerResult = null
        if (callback == null) return

        if (resultCode != Activity.RESULT_OK || data == null) {
            callback.success(null)
            return
        }

        try {
            if (requestCode == REQ_PICK_DOCUMENT) {
                val uri: Uri? = data.data
                if (uri == null) {
                    callback.success(null)
                    return
                }
                val fileName = resolveFileName(uri) ?: "document_${System.currentTimeMillis()}"
                val mimeType = contentResolver.getType(uri) ?: "application/octet-stream"
                val dest = File(cacheDir, fileName)
                contentResolver.openInputStream(uri)?.use { input ->
                    FileOutputStream(dest).use { output -> input.copyTo(output) }
                }
                callback.success(
                    mapOf(
                        "name" to fileName,
                        "mimeType" to mimeType,
                        "path" to dest.absolutePath,
                        "sizeBytes" to dest.length()
                    )
                )
            } else {
                val bmp = data.extras?.get("data") as? Bitmap
                if (bmp == null) {
                    callback.success(null)
                    return
                }
                val fileName = "scan_${System.currentTimeMillis()}.jpg"
                val dest = File(cacheDir, fileName)
                FileOutputStream(dest).use { out -> bmp.compress(Bitmap.CompressFormat.JPEG, 92, out) }
                callback.success(
                    mapOf(
                        "name" to fileName,
                        "mimeType" to "image/jpeg",
                        "path" to dest.absolutePath,
                        "sizeBytes" to dest.length()
                    )
                )
            }
        } catch (e: Exception) {
            callback.error("PICK_FAILED", e.message ?: "Failed to read selected file", null)
        }
    }

    private fun resolveFileName(uri: Uri): String? {
        contentResolver.query(uri, null, null, null, null)?.use { cursor ->
            val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            if (idx >= 0 && cursor.moveToFirst()) {
                return cursor.getString(idx)
            }
        }
        return uri.lastPathSegment?.substringAfterLast('/')
    }

    private fun getOrCreateSecretKey(): SecretKey {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE)
        keyStore.load(null)
        val existingKey = keyStore.getKey(KEY_ALIAS, null) as? SecretKey
        if (existingKey != null) {
            return existingKey
        }

        val keyGenerator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            val spec = KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
            keyGenerator.init(spec)
        }
        return keyGenerator.generateKey()
    }

    private fun encryptValue(plainText: String): String {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateSecretKey())
        val iv = cipher.iv
        val cipherBytes = cipher.doFinal(plainText.toByteArray(StandardCharsets.UTF_8))
        val ivB64 = Base64.encodeToString(iv, Base64.NO_WRAP)
        val dataB64 = Base64.encodeToString(cipherBytes, Base64.NO_WRAP)
        return "$ivB64:$dataB64"
    }

    private fun decryptValue(encoded: String): String {
        val parts = encoded.split(":", limit = 2)
        if (parts.size != 2) return ""
        val iv = Base64.decode(parts[0], Base64.NO_WRAP)
        val cipherBytes = Base64.decode(parts[1], Base64.NO_WRAP)
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, getOrCreateSecretKey(), GCMParameterSpec(GCM_TAG_LENGTH, iv))
        val plainBytes = cipher.doFinal(cipherBytes)
        return String(plainBytes, StandardCharsets.UTF_8)
    }
}
