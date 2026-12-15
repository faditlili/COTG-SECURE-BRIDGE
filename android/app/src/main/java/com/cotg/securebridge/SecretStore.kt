package com.cotg.securebridge

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal class SecretStore {
 private val alias = "cotg_bridge_device_v1"
 private fun key(): SecretKey {
  val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
  (store.getKey(alias, null) as? SecretKey)?.let { return it }
  val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
  gen.init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setRandomizedEncryptionRequired(true).build())
  return gen.generateKey()
 }
 fun save(context: android.content.Context, value: String) {
  val cipher = Cipher.getInstance("AES/GCM/NoPadding"); cipher.init(Cipher.ENCRYPT_MODE, key())
  val packed = cipher.iv + cipher.doFinal(value.toByteArray(Charsets.UTF_8))
  check(context.getSharedPreferences("bridge_secure", 0).edit().putString("device_blob", Base64.encodeToString(packed, Base64.NO_WRAP)).commit()) { "credential_storage_failed" }
 }
 fun load(context: android.content.Context): String? {
  val enc = context.getSharedPreferences("bridge_secure", 0).getString("device_blob", null) ?: return null
  return try { val packed = Base64.decode(enc, Base64.NO_WRAP); require(packed.size > 12); val c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, packed.copyOfRange(0,12))); String(c.doFinal(packed.copyOfRange(12,packed.size)), Charsets.UTF_8) } catch (_: Exception) { null }
 }
}
