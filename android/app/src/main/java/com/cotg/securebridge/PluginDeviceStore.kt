package com.cotg.securebridge

import android.content.Context
import android.util.Base64
import org.json.JSONObject
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties

/** Stores only this plugin's device identity and an encrypted device token. */
internal class PluginDeviceStore(
    context: Context,
    pluginId: String,
) {
    private val preferences = context.getSharedPreferences(
        "cotg_bridge_device_" + pluginId.replace(Regex("[^A-Za-z0-9_]"), "_"),
        Context.MODE_PRIVATE
    )
    private val alias = "cotg_bridge_plugin_" + pluginId.replace(Regex("[^A-Za-z0-9_]"), "_")

    data class Credentials(val deviceId: String, val deviceToken: String)

    @Synchronized
    fun save(deviceId: String, deviceToken: String) {
        require(Regex("^cotg_[a-f0-9]{16}$").matches(deviceId))
        require(Regex("^[a-f0-9]{64}$").matches(deviceToken))
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val packed = cipher.iv + cipher.doFinal(deviceToken.toByteArray(Charsets.UTF_8))
        check(preferences.edit()
            .putString("device_id", deviceId)
            .putString("device_token", Base64.encodeToString(packed, Base64.NO_WRAP))
            .commit()) { "credential_storage_failed" }
    }

    @Synchronized
    fun load(): Credentials? {
        val id = preferences.getString("device_id", null) ?: return null
        val encoded = preferences.getString("device_token", null) ?: return null
        return try {
            require(Regex("^cotg_[a-f0-9]{16}$").matches(id))
            val packed = Base64.decode(encoded, Base64.NO_WRAP)
            require(packed.size > 12)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(
                Cipher.DECRYPT_MODE,
                key(),
                GCMParameterSpec(128, packed.copyOfRange(0, 12))
            )
            val token = String(
                cipher.doFinal(packed.copyOfRange(12, packed.size)),
                Charsets.UTF_8
            )
            require(Regex("^[a-f0-9]{64}$").matches(token))
            Credentials(id, token)
        } catch (_: Exception) {
            null
        }
    }

    private fun key(): SecretKey {
        val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (keyStore.getKey(alias, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(
                alias,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true)
                .build()
        )
        return generator.generateKey()
    }
}
