package com.cotg.securebridge

import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.View
import android.widget.ScrollView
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
 private val worker = BuildConfig.WORKER_ORIGIN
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
  window.statusBarColor = Color.rgb(10, 17, 31)
  window.navigationBarColor = Color.rgb(10, 17, 31)
  window.decorView.setBackgroundColor(Color.rgb(10, 17, 31))

  val page = LinearLayout(this).apply {
   orientation = LinearLayout.VERTICAL
   setPadding(dp(20), dp(22), dp(20), dp(24))
   setBackgroundColor(Color.rgb(10, 17, 31))
   layoutDirection = View.LAYOUT_DIRECTION_RTL
  }
  val scroll = ScrollView(this).apply {
   isFillViewport = true
   clipToPadding = false
   setBackgroundColor(Color.rgb(10, 17, 31))
   setPadding(0, 0, 0, dp(8))
   setOnApplyWindowInsetsListener { view, insets ->
    view.setPadding(
     insets.systemWindowInsetLeft,
     insets.systemWindowInsetTop,
     insets.systemWindowInsetRight,
     dp(8) + insets.systemWindowInsetBottom
    )
    insets
   }
   addView(page)
  }

  val brand = TextView(this).apply {
   text = "COTG  /  SECURE BRIDGE"
   textSize = 11f
   letterSpacing = 0.16f
   setTextColor(Color.rgb(116, 224, 204))
   typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
   gravity = Gravity.END
  }
  page.addView(brand, fullWidth())
  page.addView(space(12))

  val hero = LinearLayout(this).apply {
   orientation = LinearLayout.VERTICAL
   setPadding(dp(20), dp(22), dp(20), dp(22))
   background = rounded("#14243A", 24, "#24415A")
   gravity = Gravity.END
  }
  hero.addView(TextView(this).apply {
   text = "مساحة الربط الآمن"
   textSize = 25f
   setTextColor(Color.WHITE)
   typeface = Typeface.create("sans-serif", Typeface.BOLD)
   gravity = Gravity.END
  }, fullWidth())
  hero.addView(space(8))
  hero.addView(TextView(this).apply {
   text = "تحكّم واضح في اتصال مشروعك، مع صلاحيات قراءة محدودة ومراجعة كل طلب قبل معالجته."
   textSize = 14f
   setTextColor(Color.rgb(190, 205, 220))
   gravity = Gravity.END
   setLineSpacing(dp(3).toFloat(), 1f)
  }, fullWidth())
  hero.addView(space(16))
  val version = TextView(this).apply {
   text = "ANDROID COMPANION  •  v0.2.0"
   textSize = 10f
   letterSpacing = 0.08f
   setTextColor(Color.rgb(116, 224, 204))
   gravity = Gravity.END
  }
  hero.addView(version, fullWidth())
  page.addView(hero, fullWidth())
  page.addView(space(18))

  page.addView(sectionTitle("حالة الجهاز"))
  page.addView(space(9))
  val statusCard = LinearLayout(this).apply {
   orientation = LinearLayout.VERTICAL
   setPadding(dp(16), dp(15), dp(16), dp(15))
   background = rounded("#111E30", 18, "#26364A")
  }
  status = TextView(this).apply {
   text = stateText()
   textSize = 14f
   setTextColor(Color.rgb(218, 228, 239))
   gravity = Gravity.END
   setLineSpacing(dp(5).toFloat(), 1f)
  }
  statusCard.addView(status, fullWidth())
  page.addView(statusCard, fullWidth())
  page.addView(space(20))

  page.addView(sectionTitle("إجراءات الجهاز"))
  page.addView(space(5))
  page.addView(actionCard(
   "01", "اختيار مجلد المشروع",
   "حدد مجلد المشروع الذي يسمح التطبيق بقراءته فقط.",
   "اختيار المجلد", "#1C9C8B"
  ) { chooseFolder() })
  page.addView(space(10))
  page.addView(actionCard(
   "02", "ربط هذا الجهاز",
   "إنشاء هوية مستقلة وآمنة لهذا التطبيق.",
   "بدء الاقتران", "#3978D4"
  ) { askPairingCode() })
  page.addView(space(10))
  page.addView(actionCard(
   "03", "فحص اتصال الخدمة",
   "التحقق من استجابة Worker عبر اتصال HTTPS.",
   "فحص الاتصال", "#566B88"
  ) {
   background {
    val r = request("GET", "/health", null, null)
    showMessage(if (r.optBoolean("ok")) "الخدمة متاحة وتستجيب." else "تعذر تأكيد جاهزية الخدمة: " + r.optString("error", "network_error"))
   }
  })
  page.addView(space(10))
  page.addView(actionCard(
   "04", "معالجة طلب واحد",
   "استلام طلب قراءة واحد وتنفيذه ثم إرسال النتيجة.",
   "معالجة الطلب", "#7B61C9"
  ) { processOne() })

  page.addView(space(20))
  val safety = LinearLayout(this).apply {
   orientation = LinearLayout.VERTICAL
   setPadding(dp(16), dp(14), dp(16), dp(14))
   background = rounded("#182B2B", 16, "#28514C")
  }
  safety.addView(TextView(this).apply {
   text = "حدود الأمان مفعّلة"
   textSize = 14f
   setTextColor(Color.rgb(137, 231, 205))
   typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
   gravity = Gravity.END
  }, fullWidth())
  safety.addView(space(5))
  safety.addView(TextView(this).apply {
   text = "قراءة فقط  •  لا تنفيذ أوامر  •  لا تعديل أو حذف ملفات"
   textSize = 12f
   setTextColor(Color.rgb(190, 211, 207))
   gravity = Gravity.END
  }, fullWidth())
  page.addView(safety, fullWidth())
  page.addView(space(18))
  page.addView(TextView(this).apply {
   text = "COTG SECURE BRIDGE  ·  PRIVATE BY DESIGN"
   textSize = 9f
   letterSpacing = 0.12f
   setTextColor(Color.rgb(105, 124, 146))
   gravity = Gravity.CENTER
  }, fullWidth())

  setContentView(scroll)
  scroll.requestApplyInsets()
 }

 private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

 private fun fullWidth(): LinearLayout.LayoutParams =
  LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)

 private fun space(height: Int): View = View(this).apply {
  layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(height))
 }

 private fun sectionTitle(value: String): TextView = TextView(this).apply {
  text = value
  textSize = 17f
  setTextColor(Color.WHITE)
  typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
  gravity = Gravity.END
 }

 private fun rounded(fill: String, radius: Int, stroke: String): GradientDrawable =
  GradientDrawable().apply {
   setColor(Color.parseColor(fill))
   cornerRadius = dp(radius).toFloat()
   setStroke(dp(1), Color.parseColor(stroke))
  }

 private fun actionCard(
  number: String,
  title: String,
  description: String,
  action: String,
  accent: String,
  onClick: () -> Unit
 ): LinearLayout {
  val card = LinearLayout(this).apply {
   orientation = LinearLayout.VERTICAL
   setPadding(dp(15), dp(14), dp(15), dp(14))
   background = rounded("#111E30", 18, "#26364A")
   layoutDirection = View.LAYOUT_DIRECTION_RTL
  }
  val top = LinearLayout(this).apply {
   orientation = LinearLayout.HORIZONTAL
   gravity = Gravity.CENTER_VERTICAL
  }
  val badge = TextView(this).apply {
   text = number
   textSize = 11f
   typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
   setTextColor(Color.parseColor(accent))
   gravity = Gravity.CENTER
   background = rounded("#1B2C42", 12, "#31465F")
   setPadding(dp(11), dp(7), dp(11), dp(7))
  }
  top.addView(badge, LinearLayout.LayoutParams(dp(42), dp(34)))
  val heading = TextView(this).apply {
   text = title
   textSize = 15f
   setTextColor(Color.WHITE)
   typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
   gravity = Gravity.END
  }
  top.addView(heading, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
   marginEnd = dp(10)
  })
  card.addView(top, fullWidth())
  card.addView(space(7))
  card.addView(TextView(this).apply {
   text = description
   textSize = 12f
   setTextColor(Color.rgb(163, 180, 199))
   gravity = Gravity.END
  }, fullWidth())
  card.addView(space(12))
  val button = Button(this).apply {
   text = action
   textSize = 13f
   isAllCaps = false
   setTextColor(Color.WHITE)
   background = rounded(accent, 12, accent)
   minHeight = dp(46)
   setPadding(dp(14), 0, dp(14), 0)
   setOnClickListener { onClick() }
  }
  card.addView(button, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(46)))
  return card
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
  AlertDialog.Builder(this).setTitle("ربط الجهاز")
   .setMessage("استخدم رمز اقتران عشوائياً بطول 32 محرفاً أو أكثر. لا تضعه في ملفات المشروع.")
   .setView(input).setNegativeButton("إلغاء",null)
   .setPositiveButton("ربط") { _,_ ->
    val code=input.text.toString()
    if(code.length < 32) showMessage("رمز الاقتران يجب أن يحتوي على 32 محرفاً على الأقل.")
    else background { pair(code) }
   }.show()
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
   Regex("(?i)-----BEGIN PGP PRIVATE KEY BLOCK-----"),
   Regex("\\bgh[pousr]_[A-Za-z0-9_]{20,}\\b"),
   Regex("\\bAKIA[0-9A-Z]{16}\\b"),
   Regex("\\bAIza[0-9A-Za-z_-]{35}\\b"),
   Regex("\\bxox[baprs]-[A-Za-z0-9-]{10,}\\b"),
   Regex("(?i)(?:api[_-]?key|client[_-]?secret|access[_-]?token)\\s*[:=]\\s*['\"]?[^\\s'\"]{12,}")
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
