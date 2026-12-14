package com.cotg.securebridge

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.os.Bundle
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import androidx.documentfile.provider.DocumentFile
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

class MainActivity : Activity() {
 private val worker = "https://cotg-secure-bridge.cotg-secure-bridge.workers.dev"
 private val secrets = SecretStore()
 private lateinit var status: TextView
 @Volatile private var busy = false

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
  return "COTG Secure Bridge 0.1.0\nالمجلد: " + (if(folder) "مختار" else "غير مختار") + "\nالجهاز: " + (if(device.isNotBlank()) "مرتبط" else "غير مرتبط") + "\nالصلاحية: قراءة فقط"
 }

 private fun chooseFolder() { startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT_TREE),4101) }

 @Deprecated("Legacy callback retained for compatibility")
 override fun onActivityResult(requestCode:Int,resultCode:Int,data:Intent?) {
  super.onActivityResult(requestCode,resultCode,data)
  if(requestCode==4101 && resultCode==RESULT_OK) {
   val uri=data?.data ?: return
   val readFlag=data.flags and Intent.FLAG_GRANT_READ_URI_PERMISSION
   contentResolver.takePersistableUriPermission(uri,readFlag)
   getSharedPreferences("bridge",0).edit().putString("tree_uri",uri.toString()).apply()
   status.text=stateText()
  }
 }

 private fun askPairingCode() {
  val input=EditText(this).apply { hint="رمز الاقتران" }
  AlertDialog.Builder(this).setTitle("ربط الجهاز").setView(input).setNegativeButton("إلغاء",null)
   .setPositiveButton("ربط") { _,_ -> val code=input.text.toString(); if(code.isNotBlank()) background { pair(code) } }.show()
 }

 private fun pair(code:String) {
  val response=request("POST","/pair",JSONObject().put("pairing_code",code).put("device_name","CodeOnTheGo Android"),null)
  if(response.optBoolean("ok")) {
   secrets.save(this,JSONObject().put("device_id",response.getString("device_id")).put("device_token",response.getString("device_token")).toString())
   showMessage("تم ربط الجهاز.")
  } else showMessage("فشل الاقتران: "+response.optString("error","network_error"))
 }

 private fun processOne() {
  val auth=credentials() ?: return showMessage("اربط الجهاز أولاً.")
  if(getSharedPreferences("bridge",0).getString("tree_uri",null)==null) return showMessage("اختر مجلد المشروع أولاً.")
  background {
   val headers=JSONObject().put("device_id",auth.getString("device_id")).put("device_token",auth.getString("device_token"))
   val cmd=request("POST","/poll",JSONObject(),headers).optJSONObject("command")
   if(cmd==null) return@background showMessage("لا توجد طلبات معلقة.")
   val id=cmd.optLong("id")
   try {
    val result=executeReadCommand(cmd)
    request("POST","/result",JSONObject().put("command_id",id).put("status","done").put("result",result),headers)
    showMessage("اكتمل الطلب رقم "+id)
   } catch(e:Exception) {
    request("POST","/result",JSONObject().put("command_id",id).put("status","failed").put("error",(e.message ?: "operation_failed").take(500)),headers)
    showMessage("تعذر تنفيذ الطلب رقم "+id)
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
    val limit=payload.optInt("max_bytes",16384).coerceIn(1,65536)
    require(node.length()<=limit) { "file_exceeds_read_limit" }
    val bytes=contentResolver.openInputStream(node.uri)?.use { it.readBytesBounded(limit+1) } ?: error("file_open_failed")
    require(bytes.size<=limit) { "file_exceeds_read_limit" }
    require(!bytes.contains(0.toByte())) { "binary_file_rejected" }
    JSONObject().put("path",path).put("content",String(bytes,Charsets.UTF_8)).put("bytes",bytes.size)
   }
   else -> error("unsupported_command")
  }
 }

 private fun ByteArray.readBytesBounded(limit:Int):ByteArray {
  val out=java.io.ByteArrayOutputStream(); val buffer=ByteArray(4096); var total=0
  while(true) { val n=this@readBytesBoundedInputPlaceholder(); if(n<0) break; total+=n; if(total>limit) error("file_exceeds_read_limit"); out.write(buffer,0,n) }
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
  if(listOf("build",".git",".gradle",".env","secrets","credentials").any { it.equals(name,true) }) return false
  return !name.contains('/') && !name.contains('\\')
 }

 private fun credentials():JSONObject?=try { secrets.load(this)?.let { JSONObject(it) } } catch (_:Exception) { null }

 private fun request(method:String,path:String,body:JSONObject?,auth:JSONObject?):JSONObject {
  val c=URL(worker+path).openConnection() as HttpURLConnection
  c.requestMethod=method; c.connectTimeout=10000; c.readTimeout=15000
  c.setRequestProperty("Accept","application/json")
  if(auth!=null) { c.setRequestProperty("X-Device-Id",auth.getString("device_id")); c.setRequestProperty("Authorization","Bearer "+auth.getString("device_token")) }
  if(body!=null) { c.doOutput=true; c.setRequestProperty("Content-Type","application/json"); c.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) } }
  val stream=if(c.responseCode in 200..299) c.inputStream else c.errorStream
  val text=stream?.bufferedReader()?.use { it.readText() }.orEmpty(); c.disconnect()
  return if(text.isBlank()) JSONObject() else JSONObject(text)
 }

 private fun background(task:()->Unit) {
  if(busy) return
  busy=true
  Thread { try { task() } catch (_:Exception) { showMessage("حدث خطأ في الاتصال أو المعالجة.") } finally { busy=false } }.start()
 }
 private fun showMessage(message:String) { runOnUiThread { status.text=stateText()+"\n"+message } }
}
