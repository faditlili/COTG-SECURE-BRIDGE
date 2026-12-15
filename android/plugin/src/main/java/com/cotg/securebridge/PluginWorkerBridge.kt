package com.cotg.securebridge

import android.app.AlertDialog
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.text.InputType
import android.widget.EditText
import android.widget.Toast
import com.itsaky.androidide.plugins.PluginLogger
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.io.ByteArrayOutputStream
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Outbound-only Worker transport owned by the IDE plugin lifecycle.
 * It can read only files exposed by ProjectReadService (open editor buffers).
 */
internal class PluginWorkerBridge(
    private val context: Context,
    pluginId: String,
    private val logger: PluginLogger,
    private val readService: () -> ProjectReadService?,
) {
    private val workerOrigin = "https://cotg-secure-bridge.cotg-secure-bridge.workers.dev"
    private companion object { const val MAX_RESPONSE_BYTES = 128 * 1024 }
    private val store = PluginDeviceStore(context, pluginId)
    private val mainHandler = Handler(Looper.getMainLooper())
    private val running = AtomicBoolean(false)
    private val busy = AtomicBoolean(false)
    @Volatile private var executor: ScheduledExecutorService? = null
    @Volatile private var activeHeartbeat: ScheduledExecutorService? = null

    fun showPairingDialog(dialogContext: Context) {
        val input = EditText(dialogContext).apply {
            hint = "رمز اقتران الجهاز"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
        }
        AlertDialog.Builder(dialogContext)
            .setTitle("ربط إضافة CodeOnTheGo")
            .setMessage("أدخل رمز اقتران عشوائياً بطول 32 محرفاً أو أكثر. لن يُحفظ الرمز؛ سيُحفظ رمز الجهاز الناتج مشفراً.")
            .setView(input)
            .setNegativeButton("إلغاء", null)
            .setPositiveButton("ربط") { _, _ ->
                val pairingCode = input.text?.toString().orEmpty()
                if (pairingCode.isBlank()) {
                    showMessage("رمز الاقتران فارغ.")
                } else {
                    pair(pairingCode)
                }
            }
            .show()
    }

    fun start() {
        if (!running.compareAndSet(false, true)) return
        val worker = Executors.newSingleThreadScheduledExecutor { task ->
            Thread(task, "cotg-bridge-poll").apply { isDaemon = true }
        }
        executor = worker
        worker.scheduleWithFixedDelay({
            if (!running.get() || !busy.compareAndSet(false, true)) return@scheduleWithFixedDelay
            try {
                pollOnce()
            } catch (error: Exception) {
                logger.warn("Bridge polling failed; no credentials or file contents were logged.")
            } finally {
                busy.set(false)
            }
        }, 1, 5, TimeUnit.SECONDS)
        logger.info("Outbound bridge polling is active while this plugin is active.")
    }

    fun stop() {
        running.set(false)
        activeHeartbeat?.shutdownNow()
        activeHeartbeat = null
        executor?.shutdownNow()
        executor = null
        logger.info("Outbound bridge polling stopped.")
    }

    private fun pair(pairingCode: String) {
        val worker = executor
        if (worker == null || worker.isShutdown) {
            showMessage("الإضافة غير نشطة حالياً. فعّل الإضافة ثم أعد المحاولة.")
            return
        }
        try {
            worker.execute {
                try {
                    val deviceName = "CodeOnTheGo IDE Plugin"
                    val ticketResponse = request(
                        "POST",
                        "/pairing-ticket",
                        JSONObject()
                            .put("pairing_code", pairingCode)
                            .put("device_name", deviceName),
                        null
                    )
                    if (!running.get()) return@execute
                    if (!ticketResponse.optBoolean("ok")) {
                        val error = ticketResponse.optString("error", "ticket_issue_failed")
                        showMessage("تعذر إصدار تذكرة الاقتران: $error")
                        return@execute
                    }
                    val ticket = ticketResponse.optString("pairing_ticket")
                    if (!Regex("^[a-f0-9]{64}$").matches(ticket)) {
                        showMessage("استجابة تذكرة الاقتران غير صالحة.")
                        return@execute
                    }
                    val response = request(
                        "POST",
                        "/pair",
                        JSONObject().put("pairing_ticket", ticket),
                        null
                    )
                    if (!running.get()) return@execute
                    if (!response.optBoolean("ok")) {
                        val error = response.optString("error", "pairing_failed")
                        showMessage("فشل الاقتران: $error")
                        return@execute
                    }
                    store.save(response.getString("device_id"), response.getString("device_token"))
                    showMessage("تم اقتران إضافة CodeOnTheGo. ستبدأ معالجة طلبات القراءة أثناء تفعيل الإضافة.")
                } catch (_: Exception) {
                    showMessage("تعذر إكمال الاقتران. تحقق من الاتصال وإعداد Worker.")
                }
            }
        } catch (_: RejectedExecutionException) {
            showMessage("الإضافة قيد الإيقاف. أعد تفعيلها ثم حاول مجدداً.")
        }
    }

    private fun pollOnce() {
        val credentials = store.load() ?: return
        val auth = credentials.deviceId to credentials.deviceToken
        val response = request("POST", "/poll", JSONObject(), auth)
        if (response.has("error")) {
            logger.warn("Worker rejected a device poll: " + response.optString("error"))
            return
        }
        val command = response.optJSONObject("command") ?: return
        val commandId = command.optLong("id", -1L)
        val leaseToken = command.optString("lease_token")
        if (commandId < 1L || !Regex("^[a-f0-9]{64}$").matches(leaseToken)) {
            logger.warn("Worker returned an invalid command lease; command was not executed.")
            return
        }
        if (!running.get()) return
        val heartbeat = Executors.newSingleThreadScheduledExecutor { task ->
            Thread(task, "cotg-bridge-heartbeat").apply { isDaemon = true }
        }
        activeHeartbeat = heartbeat
        heartbeat.scheduleAtFixedRate({
            if (running.get()) {
                try {
                    request(
                        "POST",
                        "/heartbeat",
                        JSONObject()
                            .put("command_id", commandId)
                            .put("lease_token", leaseToken),
                        auth
                    )
                } catch (_: Exception) {
                    logger.warn("Command lease heartbeat failed.")
                }
            }
        }, 30, 30, TimeUnit.SECONDS)
        val result = try {
            executeReadCommand(command).also { value ->
                require(value.toString().toByteArray(Charsets.UTF_8).size <= 80 * 1024) { "result_too_large" }
            }
        } catch (error: Exception) {
            if (running.get()) {
                request(
                    "POST",
                    "/result",
                    JSONObject()
                        .put("command_id", commandId)
                        .put("lease_token", leaseToken)
                        .put("status", "failed")
                        .put("error", (error.message ?: "read_failed").take(500)),
                    auth
                )
            }
            return
        } finally {
            heartbeat.shutdownNow()
            if (activeHeartbeat === heartbeat) activeHeartbeat = null
        }
        if (!running.get()) return
        val ack = request(
            "POST",
            "/result",
            JSONObject()
                .put("command_id", commandId)
                .put("lease_token", leaseToken)
                .put("status", "done")
                .put("result", result),
            auth
        )
        if (!ack.optBoolean("ok")) {
            val failureAck = request(
                "POST",
                "/result",
                JSONObject()
                    .put("command_id", commandId)
                    .put("lease_token", leaseToken)
                    .put("status", "failed")
                    .put("error", "result_ack_failed"),
                auth
            )
            if (!failureAck.optBoolean("ok")) {
                logger.warn("Worker did not accept completion or failure for command $commandId.")
            }
        } else {
            logger.info("Completed read-only IDE command $commandId.")
        }
    }

    private fun executeReadCommand(command: JSONObject): JSONObject {
        val service = readService() ?: error("ide_read_service_unavailable")
        val kind = command.getString("kind")
        val payload = command.getJSONObject("payload")
        val path = payload.getString("path")
        return when (kind) {
            "read_file" -> {
                val maxBytes = payload.optInt("max_bytes", ProjectReadService.MAX_FILE_BYTES)
                require(maxBytes in 1..ProjectReadService.MAX_FILE_BYTES) { "invalid_read_limit" }
                val file = service.readOpenFile(path)
                require(file.bytes <= maxBytes) { "file_exceeds_read_limit" }
                JSONObject()
                    .put("path", file.path)
                    .put("content", file.content)
                    .put("bytes", file.bytes)
            }
            "list_dir" -> listOpenFiles(service, path)
            else -> error("unsupported_command")
        }
    }

    /** Lists only editor-open files; it never enumerates the project filesystem. */
    private fun listOpenFiles(service: ProjectReadService, directory: String): JSONObject {
        service.validateDirectoryPath(directory)
        val prefix = if (directory.isEmpty()) "" else "$directory/"
        val entries = LinkedHashMap<String, String>()
        service.listOpenFiles().forEach { file ->
            // Do not disclose hidden paths (for example .env or .git entries), even as names.
            if (file.path.split('/').any { it.startsWith(".") }) return@forEach
            if (!file.path.startsWith(prefix)) return@forEach
            val remainder = file.path.removePrefix(prefix)
            if (remainder.isEmpty()) return@forEach
            val name = remainder.substringBefore('/')
            val type = if (remainder.contains('/')) "directory" else "file"
            if (name.isNotBlank()) {
                val previous = entries[name]
                if (previous != "directory") entries[name] = type
            }
        }
        val array = JSONArray()
        entries.entries.sortedBy { it.key }.take(200).forEach { (name, type) ->
            array.put(
                JSONObject()
                    .put("name", name)
                    .put("type", type)
                    .put("size", JSONObject.NULL)
            )
        }
        return JSONObject().put("path", directory).put("entries", array)
    }

    private fun request(
        method: String,
        path: String,
        body: JSONObject?,
        auth: Pair<String, String>?,
    ): JSONObject {
        val connection = URL(workerOrigin + path).openConnection() as HttpURLConnection
        try {
            connection.requestMethod = method
            connection.connectTimeout = 10_000
            connection.readTimeout = 15_000
            connection.instanceFollowRedirects = false
            connection.useCaches = false
            connection.setRequestProperty("Accept", "application/json")
            if (auth != null) {
                connection.setRequestProperty("X-Device-Id", auth.first)
                connection.setRequestProperty("Authorization", "Bearer " + auth.second)
            }
            if (body != null) {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use {
                    it.write(body.toString().toByteArray(Charsets.UTF_8))
                }
            }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val raw = stream?.use { readBounded(it, MAX_RESPONSE_BYTES) }.orEmpty()
            val parsed = if (raw.isBlank()) JSONObject() else JSONObject(raw)
            if (status !in 200..299 && !parsed.has("error")) {
                parsed.put("error", "http_$status")
            }
            return parsed
        } finally {
            connection.disconnect()
        }
    }

    /** Read a bounded HTTP body so a malformed or hostile response cannot exhaust device memory. */
    private fun readBounded(stream: java.io.InputStream, limit: Int): String {
        val output = ByteArrayOutputStream(minOf(limit, 8192))
        val buffer = ByteArray(8192)
        var total = 0
        while (true) {
            val count = stream.read(buffer)
            if (count < 0) break
            total += count
            require(total <= limit) { "worker_response_too_large" }
            output.write(buffer, 0, count)
        }
        return output.toString(Charsets.UTF_8.name())
    }

    private fun showMessage(message: String) {
        mainHandler.post {
            Toast.makeText(context, message, Toast.LENGTH_LONG).show()
        }
    }
}
