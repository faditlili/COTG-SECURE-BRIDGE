package com.cotg.securebridge

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.os.Bundle
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.text.InputType
import java.io.ByteArrayOutputStream
import androidx.documentfile.provider.DocumentFile
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.nio.ByteBuffer
import java.nio.charset.CodingErrorAction
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class MainActivity : Activity() {
 private val worker = "https://cotg-secure-bridge.cotg-secure-bridge.workers.dev"
 private val secrets = SecretStore()
 private lateinit var status: TextView
 private val busy = AtomicBoolean(false)
 private val reservedNames = setOf(
  "build", "out", "target", "node_modules", "secrets", "secret", "credentials", "credential",
  ".git", ".gradle", ".idea", ".ssh", ".aws", ".azure", ".gnupg", ".wrangler", ".terraform"
 )
 private val sensitiveExtensions = Regex("\\.(?:pem|key|p8|p12|pfx|jks|keystore|ppk|der|mobileprovision|tfstate|tfstate\\.backup)$", RegexOption.IGNORE_CASE)
 private val sensitiveNamePattern = Regex("(?:^|[._-])(?:secret|secrets|credential|credentials|private[-_]?key|api[-_]?key|access[-_]?token|refresh[-_]?token|service[-_]?account)(?:[._-]|$)", RegexOption.IGNORE_CASE)
 private val sensitiveExactNames = setOf(".npmrc",".pypirc",".netrc",".dockerconfigjson","id_rsa","id_ed25519","id_ecdsa","id_dsa","authorized_keys","known_hosts","google-services.json","firebase-adminsdk.json")

 override fun onCreate(savedInstanceState: Bundle?) {
  super.onCreate(savedInstanceState)
  val layout = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(28,36,28,24) }
  status = TextView(this).apply { textSize = 16f; text = stateText() }; layout.addView(status)
  layout.addView(Button(this).apply { text = "1. اختيار مجلد المشروع"; setOnClickListener { chooseFolder() } })
  layout.addView(Button(this).apply { text = "2. ربط الجهاز"; setOnClickListener { askPairingCode() } })
  layout.addView(Button(this).apply { text = "3. فحص اتصال Worker"; setOnClickListener { background { val r=request("GET","/health",null,null); showMessage(r.toString()) } } })
  layout.addView(Button(this).apply { text = "4. معالجة طلب واحد"; setOnClickListener { processOne() } })
  setContentView(layout)
 }

 private fun stateText(): String {
  val folder = getSharedPreferences("bridge",0).contains("tree_uri")
  val device = try { JSONObject(secrets.load(this) ?: "{}").optString("device_id") } catch (_: Exception) { "" }
  return "COTG Secure Bridge 0.2.0\nالمجلد: " + (if(folder) "مختار" else "غير مختار") + "\nالجهاز: " + (if(device.isNotBlank()) "مرتبط" else "غير مرتبط") + "\nالصلاحية: قراءة فقط"
 }

 private fun chooseFolder() { startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT_TREE),4101) }

 @Deprecated("Legacy callback retained for compatibility")
 override fun onActivityResult(requestCode:Int,resultCode:Int,data:Intent?) {
  super.onActivityResult(requestCode,resultCode,data)
  if(requestCode==4101 && resultCode==RESULT_OK) {
   val uri=data?.data ?: return
   val readFlag=data.flags and Intent.FLAG_GRANT_READ_URI_PERMISSION
   if(readFlag==0) return showMessage("لم يمنح مدير الملفات صلاحية القراءة.")
   try {
    contentResolver.takePersistableUriPermission(uri,readFlag)
    val selected=DocumentFile.fromTreeUri(this,uri)
    require(selected?.isDirectory==true) { "invalid_project_folder" }
    getSharedPreferences("bridge",0).edit().putString("tree_uri",uri.toString()).apply()
    status.text=stateText()
   } catch (_:Exception) { showMessage("تعذر حفظ صلاحية المجلد. أعد اختياره.") }
  }
 }

 private fun askPairingCode() {
  val input=EditText(this).apply { hint="رمز الاقتران"; inputType=InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD }
  AlertDialog.Builder(this).setTitle("ربط الجهاز").setView(input).setNegativeButton("إلغاء",null)
   .setPositiveButton("ربط") { _,_ -> val code=input.text.toString(); if(code.isNotBlank()) background { pair(code) } }.show()
 }

 private fun pair(code:String) {
  val deviceName="CodeOnTheGo Android"
  val ticketResponse=request("POST","/pairing-ticket",JSONObject()
   .put("pairing_code",code).put("device_name",deviceName),null)
  if(!ticketResponse.optBoolean("ok")) {
   return showMessage("تعذر إصدار تذكرة الاقتران: "+ticketResponse.optString("error","network_error"))
  }
  val ticket=ticketResponse.optString("pairing_ticket")
  if(!Regex("^[a-f0-9]{64}$").matches(ticket)) {
   return showMessage("استجابة تذكرة الاقتران غير صالحة.")
  }
  val response=request("POST","/pair",JSONObject().put("pairing_ticket",ticket),null)
  if(response.optBoolean("ok")) {
   val deviceId=response.optString("device_id")
   val deviceToken=response.optString("device_token")
   if(!Regex("^cotg_[a-f0-9]{16}$").matches(deviceId) || !Regex("^[a-f0-9]{64}$").matches(deviceToken)) {
    return showMessage("استجابة هوية الجهاز غير صالحة.")
   }
   secrets.save(this,JSONObject().put("device_id",deviceId).put("device_token",deviceToken).toString())
   showMessage("تم ربط الجهاز.")
  } else showMessage("فشل الاقتران: "+response.optString("error","network_error"))
 }

 private fun processOne() {
  val auth=credentials() ?: return showMessage("اربط الجهاز أولاً.")
  if(getSharedPreferences("bridge",0).getString("tree_uri",null)==null) return showMessage("اختر مجلد المشروع أولاً.")
  background {
   val headers=JSONObject().put("device_id",auth.getString("device_id")).put("device_token",auth.getString("device_token"))
   val poll=request("POST","/poll",JSONObject(),headers)
   if(poll.has("error")) return@background showMessage("تعذر استلام الطلب: "+poll.optString("error"))
   val cmd=poll.optJSONObject("command")
   if(cmd==null) return@background showMessage("لا توجد طلبات معلقة.")
   val id=cmd.optLong("id")
   val leaseToken=cmd.optString("lease_token")
   if(id<1 || !Regex("^[a-f0-9]{64}$").matches(leaseToken)) {
    return@background showMessage("بيانات حجز المهمة غير صالحة؛ لم يتم تنفيذها.")
   }
   val heartbeat=Executors.newSingleThreadScheduledExecutor()
   heartbeat.scheduleAtFixedRate({
    try {
     request("POST","/heartbeat",JSONObject().put("command_id",id).put("lease_token",leaseToken),headers)
    } catch (_:Exception) { }
   },30,30,TimeUnit.SECONDS)
   try {
    val result=executeReadCommand(cmd)
    require(result.toString().toByteArray(Charsets.UTF_8).size<=80*1024) { "result_too_large" }
    val ack=request("POST","/result",JSONObject().put("command_id",id).put("lease_token",leaseToken).put("status","done").put("result",result),headers)
    require(ack.optBoolean("ok")) { ack.optString("error","result_ack_failed") }
    showMessage("اكتمل الطلب رقم "+id)
   } catch(e:Exception) {
    request("POST","/result",JSONObject().put("command_id",id).put("lease_token",leaseToken).put("status","failed").put("error",(e.message ?: "operation_failed").take(500)),headers)
    showMessage("تعذر تنفيذ الطلب رقم "+id)
   } finally {
    heartbeat.shutdownNow()
   }
  }
 }

 private fun executeReadCommand(command:JSONObject):JSONObject {
  val kind=command.getString("kind"); val payload=command.getJSONObject("payload"); val path=payload.optString("path")
  val parts=validatePath(path,kind=="list_dir")
  val uri=android.net.Uri.parse(getSharedPreferences("bridge",0).getString("tree_uri",null) ?: error("project_folder_missing"))
  var node=DocumentFile.fromTreeUri(this,uri) ?: error("invalid_project_folder")
  for(part in parts) node=node.findFile(part) ?: error("path_not_found")
  return when(kind) {
   "list_dir" -> {
    require(node.isDirectory) { "not_a_directory" }
    val entries=JSONArray()
    node.listFiles().filter { safeName(it.name) }.take(200).forEach { f ->
     entries.put(JSONObject().put("name",f.name).put("type",if(f.isDirectory) "directory" else "file").put("size",if(f.isFile) f.length() else JSONObject.NULL))
    }
    JSONObject().put("path",path).put("entries",entries)
   }
   "read_file" -> {
    require(node.isFile && safeName(node.name)) { "not_a_regular_file" }
    val limit=payload.optInt("max_bytes",16384)
    require(limit in 1..16384) { "invalid_read_limit" }
    require(node.length()<0 || node.length()<=limit) { "file_exceeds_read_limit" }
    val bytes=contentResolver.openInputStream(node.uri)?.use { it.readBytesBounded(limit+1) } ?: error("file_open_failed")
    require(bytes.size<=limit) { "file_exceeds_read_limit" }
    require(!bytes.contains(0.toByte())) { "binary_file_rejected" }
    val content=Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString()
    require(!containsSensitiveMaterial(content)) { "sensitive_content_blocked" }
    JSONObject().put("path",path).put("content",content).put("bytes",bytes.size)
   }
   else -> error("unsupported_command")
  }
 }

 private fun java.io.InputStream.readBytesBounded(limit:Int):ByteArray {
  val out=java.io.ByteArrayOutputStream(); val buffer=ByteArray(4096); var total=0
  while(true) { val n=read(buffer); if(n<0) break; total+=n; if(total>limit) error("file_exceeds_read_limit"); out.write(buffer,0,n) }
  return out.toByteArray()
 }

 private fun validatePath(path:String,allowRoot:Boolean):List<String> {
  if(path.isEmpty() && allowRoot) return emptyList()
  require(path.length<=512 && !path.startsWith("/") && !path.contains('\\')) { "unsafe_path" }
  val parts=path.split("/")
  require(parts.all { safeName(it) && it!="." && it!=".." }) { "unsafe_path" }
  return parts
 }

 private fun safeName(name:String?):Boolean {
  if(name.isNullOrBlank() || name.startsWith(".")) return false
  if(name.contains(':') || name.any { it.code < 0x20 || it.code == 0x7f }) return false
  val normalized=name.lowercase()
  if(reservedNames.contains(normalized)) return false
  if(sensitiveExactNames.contains(normalized)) return false
  if(sensitiveExtensions.containsMatchIn(name) || sensitiveNamePattern.containsMatchIn(name)) return false
  return !name.contains('/') && !name.contains('\\')
 }

 private fun containsSensitiveMaterial(value:String):Boolean {
  val patterns=listOf(
   Regex("-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----"),
   Regex("\\bgh[pousr]_[A-Za-z0-9_]{20,}\\b"),
   Regex("\\bAKIA[0-9A-Z]{16}\\b"),
   Regex("\\bAIza[0-9A-Za-z_-]{35}\\b"),
   Regex("\\bxox[baprs]-[A-Za-z0-9-]{10,}\\b")
  )
  return patterns.any { it.containsMatchIn(value) }
 }

 private fun credentials():JSONObject?=try {
  val raw=secrets.load(this) ?: return null
  val value=JSONObject(raw)
  val deviceId=value.optString("device_id")
  val deviceToken=value.optString("device_token")
  if(Regex("^cotg_[a-f0-9]{16}$").matches(deviceId) && Regex("^[a-f0-9]{64}$").matches(deviceToken)) value else null
 } catch (_:Exception) { null }

 private fun request(method:String,path:String,body:JSONObject?,auth:JSONObject?):JSONObject {
  val c=URL(worker+path).openConnection() as HttpURLConnection
  try {
   c.requestMethod=method; c.connectTimeout=10000; c.readTimeout=15000; c.instanceFollowRedirects=false; c.useCaches=false
   c.setRequestProperty("Accept","application/json")
   if(auth!=null) { c.setRequestProperty("X-Device-Id",auth.getString("device_id")); c.setRequestProperty("Authorization","Bearer "+auth.getString("device_token")) }
   if(body!=null) { c.doOutput=true; c.setRequestProperty("Content-Type","application/json"); c.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) } }
   val code=c.responseCode
   val stream=if(code in 200..299) c.inputStream else c.errorStream
   val responseText=stream?.use { input ->
    val output=ByteArrayOutputStream()
    val buffer=ByteArray(4096)
    var total=0
    while(true) {
     val count=input.read(buffer)
     if(count<0) break
     total+=count
     require(total<=128*1024) { "worker_response_too_large" }
     output.write(buffer,0,count)
    }
    String(output.toByteArray(),Charsets.UTF_8)
   }.orEmpty()
   val parsed=if(responseText.isBlank()) JSONObject() else JSONObject(responseText)
   if(code !in 200..299 && !parsed.has("error")) parsed.put("error","http_$code")
   return parsed
  } finally { c.disconnect() }
 }

 private fun background(task:()->Unit) {
  if(!busy.compareAndSet(false,true)) return
  Thread { try { task() } catch (_:Exception) { showMessage("حدث خطأ في الاتصال أو المعالجة.") } finally { busy.set(false) } }.start()
 }
 private fun showMessage(message:String) { runOnUiThread { status.text=stateText()+"\n"+message } }
}
