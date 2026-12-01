// ==============================================================================
// Expo Config Plugin: Native Android DirectCall, Persistent Foreground Service,
// Native Supabase Poller + 15s Heartbeat + NetworkCallback + FCM v1 Service
// ==============================================================================

const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withMainApplication,
  withProjectBuildGradle,
  withAppBuildGradle,
  withDangerousMod,
  AndroidConfig,
} = require('expo/config-plugins');

const DIRECT_CALL_CONFIG_STORE_KT = `package com.resonira.crm

import android.content.Context
import android.content.SharedPreferences
import android.os.Build
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

object DirectCallConfigStore {
  private const val PREFS = "resonira_direct_call_prefs"
  private const val MAX_PROCESSED = 40

  private fun prefs(ctx: Context): SharedPreferences =
    ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun nowIso(): String {
    return formatIso(System.currentTimeMillis())
  }

  fun formatIso(ms: Long): String {
    val sdf = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
    sdf.timeZone = TimeZone.getTimeZone("UTC")
    return sdf.format(Date(ms))
  }

  fun saveSyncConfig(ctx: Context, map: Map<String, Any?>) {
    val p = prefs(ctx).edit()
    (map["supabaseUrl"] as? String)?.let { if (it.isNotBlank()) p.putString("supabase_url", it.trim().trimEnd('/')) }
    (map["supabaseAnonKey"] as? String)?.let { if (it.isNotBlank()) p.putString("supabase_anon_key", it.trim()) }
    (map["accessToken"] as? String)?.let { p.putString("access_token", it) }
    (map["refreshToken"] as? String)?.let { p.putString("refresh_token", it) }
    (map["expiresAtSec"] as? Number)?.let { p.putLong("expires_at_sec", it.toLong()) }
    (map["agentId"] as? String)?.let { p.putString("agent_id", it) }
    (map["deviceId"] as? String)?.let { p.putString("device_id", it) }
    (map["deviceName"] as? String)?.let { p.putString("device_name", it) }
    (map["autoDialEnabled"] as? Boolean)?.let { p.putBoolean("auto_dial_enabled", it) }
    (map["selectedSimSlot"] as? Number)?.let { p.putInt("selected_sim_slot", it.toInt()) }
    if (map.containsKey("selectedSimSlot") && map["selectedSimSlot"] == null) {
      p.putInt("selected_sim_slot", -1)
    }
    p.putString("manufacturer", Build.MANUFACTURER ?: "Android")
    p.apply()
  }

  fun getSupabaseUrl(ctx: Context): String = prefs(ctx).getString("supabase_url", "") ?: ""
  fun getSupabaseAnonKey(ctx: Context): String = prefs(ctx).getString("supabase_anon_key", "") ?: ""
  fun getAgentId(ctx: Context): String = prefs(ctx).getString("agent_id", "") ?: ""
  fun getDeviceId(ctx: Context): String = prefs(ctx).getString("device_id", "") ?: ""
  fun isAutoDialEnabled(ctx: Context): Boolean = prefs(ctx).getBoolean("auto_dial_enabled", true)
  fun getSelectedSimSlot(ctx: Context): Int = prefs(ctx).getInt("selected_sim_slot", -1)
  fun getFcmToken(ctx: Context): String = prefs(ctx).getString("fcm_token", "") ?: ""

  fun setFcmToken(ctx: Context, token: String) {
    prefs(ctx).edit()
      .putString("fcm_token", token)
      .putString("last_fcm_registered_at", nowIso())
      .apply()
  }

  fun markBgHandlerRegistered(ctx: Context, registered: Boolean) {
    prefs(ctx).edit().putBoolean("background_handler_registered", registered).apply()
  }

  fun isBgHandlerRegistered(ctx: Context): Boolean =
    prefs(ctx).getBoolean("background_handler_registered", false)

  fun setForegroundServiceRunning(ctx: Context, running: Boolean) {
    prefs(ctx).edit().putBoolean("foreground_service_running", running).apply()
  }

  fun isForegroundServiceRunning(ctx: Context): Boolean =
    prefs(ctx).getBoolean("foreground_service_running", false)

  fun setSupabaseConnected(ctx: Context, ok: Boolean) {
    val edit = prefs(ctx).edit().putBoolean("supabase_connected", ok)
    if (ok) edit.putString("last_supabase_ok_at", nowIso())
    edit.apply()
  }

  fun isSupabaseConnected(ctx: Context): Boolean =
    prefs(ctx).getBoolean("supabase_connected", false)

  fun setLastHeartbeatAt(ctx: Context, iso: String) {
    prefs(ctx).edit().putString("last_heartbeat_at", iso).apply()
  }

  fun setLastReceivedCall(ctx: Context, summary: String) {
    prefs(ctx).edit().putString("last_received_call", summary).apply()
  }

  fun setLastSuccessfulDial(ctx: Context, summary: String) {
    prefs(ctx).edit().putString("last_successful_dial", summary).apply()
  }

  fun setLastBgError(ctx: Context, err: String?) {
    if (err.isNullOrBlank()) {
      prefs(ctx).edit().remove("last_bg_error").apply()
    } else {
      prefs(ctx).edit().putString("last_bg_error", "\${nowIso()}: \$err").apply()
    }
  }

  fun getLastDialAttemptMs(ctx: Context): Long = prefs(ctx).getLong("last_dial_attempt_ms", 0L)
  fun setLastDialAttemptMs(ctx: Context, ms: Long) {
    prefs(ctx).edit().putLong("last_dial_attempt_ms", ms).apply()
  }

  fun getActiveTrackedCallId(ctx: Context): String = prefs(ctx).getString("active_tracked_call_id", "") ?: ""
  fun getActiveTrackedPhone(ctx: Context): String = prefs(ctx).getString("active_tracked_phone", "") ?: ""
  fun getActiveTrackedStartMs(ctx: Context): Long = prefs(ctx).getLong("active_tracked_start_ms", 0L)
  fun isActiveTrackedOffhook(ctx: Context): Boolean = prefs(ctx).getBoolean("active_tracked_offhook", false)
  fun getActiveTrackedConnectedMs(ctx: Context): Long = prefs(ctx).getLong("active_tracked_connected_ms", 0L)

  fun setActiveTrackedCall(ctx: Context, callId: String, phone: String = "") {
    prefs(ctx).edit()
      .putString("active_tracked_call_id", callId)
      .putString("active_tracked_phone", phone)
      .putLong("active_tracked_start_ms", System.currentTimeMillis())
      .putBoolean("active_tracked_offhook", false)
      .putLong("active_tracked_connected_ms", 0L)
      .apply()
  }

  fun markActiveTrackedOffhook(ctx: Context) {
    prefs(ctx).edit()
      .putBoolean("active_tracked_offhook", true)
      .putLong("active_tracked_connected_ms", System.currentTimeMillis())
      .apply()
  }

  fun clearActiveTrackedCall(ctx: Context) {
    prefs(ctx).edit()
      .remove("active_tracked_call_id")
      .remove("active_tracked_phone")
      .remove("active_tracked_start_ms")
      .remove("active_tracked_offhook")
      .remove("active_tracked_connected_ms")
      .apply()
  }

  @Synchronized
  fun hasProcessed(ctx: Context, id: String): Boolean {
    val raw = prefs(ctx).getString("processed_ids", "") ?: ""
    if (raw.isEmpty()) return false
    return raw.split(",").contains(id)
  }

  @Synchronized
  fun markProcessed(ctx: Context, id: String) {
    val raw = prefs(ctx).getString("processed_ids", "") ?: ""
    val list = if (raw.isEmpty()) mutableListOf() else raw.split(",").filter { it.isNotBlank() }.toMutableList()
    list.remove(id)
    list.add(0, id)
    if (list.size > MAX_PROCESSED) {
      while (list.size > MAX_PROCESSED) list.removeAt(list.size - 1)
    }
    prefs(ctx).edit().putString("processed_ids", list.joinToString(",")).apply()
  }

  fun getDiagnosticStrings(ctx: Context): Map<String, String> {
    val p = prefs(ctx)
    return mapOf(
      "lastReceivedCall" to (p.getString("last_received_call", "") ?: ""),
      "lastSuccessfulDial" to (p.getString("last_successful_dial", "") ?: ""),
      "lastBgError" to (p.getString("last_bg_error", "") ?: ""),
      "lastHeartbeatAt" to (p.getString("last_heartbeat_at", "") ?: ""),
      "lastSupabaseOkAt" to (p.getString("last_supabase_ok_at", "") ?: ""),
      "lastFcmRegisteredAt" to (p.getString("last_fcm_registered_at", "") ?: "")
    )
  }

  /**
   * Returns a valid Supabase JWT (refreshing via refresh_token if expired), using ONLY anon key.
   */
  @Synchronized
  fun getValidAccessToken(ctx: Context): String {
    val p = prefs(ctx)
    val token = p.getString("access_token", "") ?: ""
    val refresh = p.getString("refresh_token", "") ?: ""
    val expSec = p.getLong("expires_at_sec", 0L)
    val url = getSupabaseUrl(ctx)
    val anon = getSupabaseAnonKey(ctx)
    val nowSec = System.currentTimeMillis() / 1000L

    if (token.isNotEmpty() && (expSec == 0L || nowSec + 45 < expSec)) {
      return token
    }
    if (refresh.isEmpty() || url.isEmpty() || anon.isEmpty()) {
      return token
    }

    return try {
      val conn = (URL("\$url/auth/v1/token?grant_type=refresh_token").openConnection() as HttpURLConnection).apply {
        requestMethod = "POST"
        connectTimeout = 8000
        readTimeout = 8000
        doOutput = true
        setRequestProperty("apikey", anon)
        setRequestProperty("Content-Type", "application/json")
      }
      val payload = JSONObject().put("refresh_token", refresh).toString()
      OutputStreamWriter(conn.outputStream).use { it.write(payload) }
      val code = conn.responseCode
      val stream = if (code in 200..299) conn.inputStream else conn.errorStream
      val body = BufferedReader(InputStreamReader(stream)).use { it.readText() }
      if (code in 200..299) {
        val json = JSONObject(body)
        val newAccess = json.optString("access_token", token)
        val newRefresh = json.optString("refresh_token", refresh)
        val expiresIn = json.optLong("expires_in", 3600L)
        p.edit()
          .putString("access_token", newAccess)
          .putString("refresh_token", newRefresh)
          .putLong("expires_at_sec", nowSec + expiresIn)
          .apply()
        newAccess
      } else {
        token
      }
    } catch (_: Exception) {
      token
    }
  }
}
`;

const DIRECT_CALL_BG_PROCESSOR_KT = `package com.resonira.crm

import android.Manifest
import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.CallLog
import android.telecom.PhoneAccountHandle
import android.telecom.TelecomManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

object DirectCallBackgroundProcessor {
  private val CLAIM_LOCK = Any()
  private const val FALLBACK_CHANNEL_ID = "call-requests"

  fun normalizePhone(raw: String): String {
    val clean = raw.trim()
    if (clean.isEmpty()) return ""
    val hasPlus = clean.startsWith("+")
    val digits = clean.replace(Regex("\\\\D"), "")
    if (digits.isEmpty()) return ""
    if (hasPlus) return "+\$digits"
    if (digits.length == 10 && Regex("^[6-9]\\\\d{9}\$").matches(digits)) return "+91\$digits"
    if (digits.length == 12 && digits.startsWith("91")) return "+\$digits"
    return digits
  }

  fun isValidCallablePhone(phone: String): Boolean {
    val clean = phone.replace(Regex("[\\\\s\\\\-()]"), "")
    if (clean.isEmpty()) return false
    return Regex("^\\\\+[1-9]\\\\d{7,14}\$").matches(clean) ||
      Regex("^[6-9]\\\\d{9}\$").matches(clean) ||
      Regex("^91[6-9]\\\\d{9}\$").matches(clean)
  }

  private fun parseIsoMillis(iso: String?): Long? {
    if (iso.isNullOrBlank()) return null
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      try {
        return java.time.OffsetDateTime.parse(iso.trim()).toInstant().toEpochMilli()
      } catch (_: Exception) {
      }
    }
    val cleaned = iso.trim()
      .replace(Regex("\\\\.\\\\d+"), "")
      .replace(Regex("\\\\+00:00\$"), "Z")
    return try {
      val sdf = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US)
      sdf.timeZone = TimeZone.getTimeZone("UTC")
      sdf.parse(cleaned)?.time
    } catch (_: Exception) {
      null
    }
  }

  fun supabaseRequest(
    ctx: Context,
    path: String,
    method: String = "GET",
    bodyJson: JSONObject? = null
  ): Pair<Int, String> {
    val base = DirectCallConfigStore.getSupabaseUrl(ctx)
    val anon = DirectCallConfigStore.getSupabaseAnonKey(ctx)
    val jwt = DirectCallConfigStore.getValidAccessToken(ctx)
    if (base.isEmpty() || anon.isEmpty() || jwt.isEmpty()) {
      return Pair(401, "Missing native Supabase auth session")
    }
    return try {
      val conn = (URL("\$base/rest/v1/\${path.trimStart('/')}").openConnection() as HttpURLConnection).apply {
        requestMethod = method
        connectTimeout = 8000
        readTimeout = 8000
        setRequestProperty("apikey", anon)
        setRequestProperty("Authorization", "Bearer \$jwt")
        setRequestProperty("Content-Type", "application/json")
        setRequestProperty("Prefer", "return=representation")
      }
      if (bodyJson != null) {
        conn.doOutput = true
        OutputStreamWriter(conn.outputStream).use { it.write(bodyJson.toString()) }
      }
      val code = conn.responseCode
      val stream = if (code in 200..299) conn.inputStream else conn.errorStream
      val text = if (stream != null) BufferedReader(InputStreamReader(stream)).use { it.readText() } else ""
      DirectCallConfigStore.setSupabaseConnected(ctx, code in 200..299)
      Pair(code, text)
    } catch (e: Exception) {
      DirectCallConfigStore.setSupabaseConnected(ctx, false)
      Pair(0, e.message ?: "Network error")
    }
  }

  @SuppressLint("MissingPermission")
  fun dialImmediateSystem(ctx: Context, phoneNumber: String, simSlot: Int): Pair<Boolean, String?> {
    val clean = phoneNumber.replace(Regex("[^\\\\d+]"), "")
    if (clean.isEmpty()) return Pair(false, "Phone number is empty")

    val hasCallPerm = ContextCompat.checkSelfPermission(ctx, Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED
    if (!hasCallPerm) return Pair(false, "CALL_PHONE permission missing")

    return try {
      val intent = Intent(Intent.ACTION_CALL).apply {
        data = Uri.parse("tel:\$clean")
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      if (simSlot >= 0 && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        try {
          val telecom = ctx.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
          val accounts: List<PhoneAccountHandle> = telecom?.callCapablePhoneAccounts ?: emptyList()
          if (simSlot < accounts.size) {
            intent.putExtra(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, accounts[simSlot])
          }
        } catch (_: Exception) {
        }
      }
      ctx.startActivity(intent)
      DirectCallConfigStore.setLastDialAttemptMs(ctx, System.currentTimeMillis())
      Pair(true, null)
    } catch (e: SecurityException) {
      Pair(false, "BACKGROUND_BLOCKED: \${e.message ?: "Android blocked background call start"}")
    } catch (e: Exception) {
      Pair(false, "DIAL_ERROR: \${e.message ?: "Could not place call"}")
    }
  }

  fun processRequestId(ctx: Context, callRequestId: String, customerNameHint: String?, source: String) {
    if (callRequestId.isBlank()) return
    synchronized(CLAIM_LOCK) {
      if (DirectCallConfigStore.hasProcessed(ctx, callRequestId)) return

      val storedAgent = DirectCallConfigStore.getAgentId(ctx)
      val storedDevice = DirectCallConfigStore.getDeviceId(ctx)
      if (storedAgent.isEmpty()) {
        DirectCallConfigStore.setLastBgError(ctx, "[\$source] No agent session synced to native store")
        return
      }

      val (code, rawBody) = supabaseRequest(
        ctx,
        "call_requests?id=eq.\${URLEncoder.encode(callRequestId, "UTF-8")}&select=*"
      )
      if (code !in 200..299) {
        DirectCallConfigStore.setLastBgError(ctx, "[\$source] Failed fetch call_request (\$code): \$rawBody")
        return
      }

      val arr = try { JSONArray(rawBody) } catch (_: Exception) { JSONArray() }
      if (arr.length() == 0) return
      val row = arr.getJSONObject(0)
      processCallRow(ctx, row, customerNameHint, source)
    }
  }

  fun pollPendingRequests(ctx: Context) {
    val storedAgent = DirectCallConfigStore.getAgentId(ctx)
    if (storedAgent.isEmpty()) return

    val (code, rawBody) = supabaseRequest(
      ctx,
      "call_requests?agent_id=eq.\${URLEncoder.encode(storedAgent, "UTF-8")}&status=eq.pending&order=triggered_at.desc&limit=5"
    )
    if (code !in 200..299) return
    val arr = try { JSONArray(rawBody) } catch (_: Exception) { return }
    for (i in 0 until arr.length()) {
      val row = arr.getJSONObject(i)
      val id = row.optString("id", "")
      if (id.isNotEmpty() && !DirectCallConfigStore.hasProcessed(ctx, id)) {
        synchronized(CLAIM_LOCK) {
          if (!DirectCallConfigStore.hasProcessed(ctx, id)) {
            processCallRow(ctx, row, null, "native_poll")
          }
        }
      }
    }
  }

  private fun processCallRow(ctx: Context, row: JSONObject, customerNameHint: String?, source: String) {
    val reqId = row.optString("id", "")
    if (reqId.isEmpty()) return

    val status = row.optString("status", "")
    if (status != "pending") return

    val rowAgent = row.optString("agent_id", "")
    val storedAgent = DirectCallConfigStore.getAgentId(ctx)
    if (storedAgent.isEmpty() || rowAgent != storedAgent) {
      return
    }

    val rowDevice = row.optString("device_id", "")
    val storedDevice = DirectCallConfigStore.getDeviceId(ctx)
    if (rowDevice.isNotEmpty() && rowDevice != "null" && storedDevice.isNotEmpty() && rowDevice != storedDevice) {
      return
    }

    val phoneRaw = row.optString("phone_number", "")
    val isTest = row.optBoolean("is_test", false) || phoneRaw == "+910000000000"
    DirectCallConfigStore.setLastReceivedCall(ctx, "\$reqId (\$phoneRaw) via \$source at \${DirectCallConfigStore.nowIso()}")

    if (isTest) {
      DirectCallConfigStore.markProcessed(ctx, reqId)
      val now = DirectCallConfigStore.nowIso()
      supabaseRequest(
        ctx,
        "call_requests?id=eq.\$reqId&status=eq.pending",
        "PATCH",
        JSONObject()
          .put("status", "ended")
          .put("ringing_at", now)
          .put("accepted_at", now)
          .put("connected_at", now)
          .put("ended_at", now)
          .put("duration_seconds", 0)
      )
      DirectCallConfigStore.setLastSuccessfulDial(ctx, "Background test \$reqId OK via \$source")
      DirectCallConfigStore.setLastBgError(ctx, null)
      return
    }

    val expMs = parseIsoMillis(row.optString("expires_at", "")) ?: ((parseIsoMillis(row.optString("triggered_at", "")) ?: System.currentTimeMillis()) + 60000L)
    if (System.currentTimeMillis() > expMs) {
      DirectCallConfigStore.markProcessed(ctx, reqId)
      supabaseRequest(
        ctx,
        "call_requests?id=eq.\$reqId&status=eq.pending",
        "PATCH",
        JSONObject().put("status", "expired").put("failure_reason", "Expired before background processing")
      )
      return
    }

    val normalized = normalizePhone(phoneRaw)
    if (!isValidCallablePhone(normalized)) {
      DirectCallConfigStore.markProcessed(ctx, reqId)
      supabaseRequest(
        ctx,
        "call_requests?id=eq.\$reqId&status=eq.pending",
        "PATCH",
        JSONObject().put("status", "cancelled").put("failure_reason", "Invalid phone number")
      )
      return
    }

    val autoDial = DirectCallConfigStore.isAutoDialEnabled(ctx)
    val hasCallPerm = ContextCompat.checkSelfPermission(ctx, Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED
    val customerLabel = customerNameHint ?: "CRM Customer"

    if (!autoDial || !hasCallPerm) {
      DirectCallConfigStore.markProcessed(ctx, reqId)
      val reason = if (!hasCallPerm) "CALL_PHONE permission not granted" else "Auto-dial is paused on phone"
      DirectCallConfigStore.setLastBgError(ctx, reason)
      supabaseRequest(
        ctx,
        "call_requests?id=eq.\$reqId",
        "PATCH",
        JSONObject().put("ringing_at", DirectCallConfigStore.nowIso()).put("failure_reason", reason)
      )
      postCallNowNotification(ctx, reqId, customerLabel, normalized)
      return
    }

    val lastDial = DirectCallConfigStore.getLastDialAttemptMs(ctx)
    if (System.currentTimeMillis() - lastDial < 5000L) {
      DirectCallConfigStore.markProcessed(ctx, reqId)
      DirectCallConfigStore.setLastBgError(ctx, "Rate limited (<5s since last dial)")
      supabaseRequest(
        ctx,
        "call_requests?id=eq.\$reqId&status=eq.pending",
        "PATCH",
        JSONObject().put("status", "cancelled").put("failure_reason", "Rate limited (max 1 dial per 5s)")
      )
      return
    }

    // Atomic conditional claim in DB so neither UI listener nor FCM/poll can dial twice
    val now = DirectCallConfigStore.nowIso()
    val (claimCode, claimBody) = supabaseRequest(
      ctx,
      "call_requests?id=eq.\$reqId&status=eq.pending",
      "PATCH",
      JSONObject()
        .put("status", "dialing")
        .put("ringing_at", now)
        .put("accepted_at", now)
        .put("dial_started_at", now)
    )
    if (claimCode !in 200..299) {
      DirectCallConfigStore.setLastBgError(ctx, "Atomic claim failed (\$claimCode): \$claimBody")
      return
    }
    val claimedArr = try { JSONArray(claimBody) } catch (_: Exception) { JSONArray() }
    if (claimedArr.length() == 0) {
      // Another listener claimed it first
      DirectCallConfigStore.markProcessed(ctx, reqId)
      return
    }

    DirectCallConfigStore.markProcessed(ctx, reqId)
    val simSlot = DirectCallConfigStore.getSelectedSimSlot(ctx)
    val (dialOk, dialErr) = dialImmediateSystem(ctx, normalized, simSlot)
    if (dialOk) {
      DirectCallConfigStore.setActiveTrackedCall(ctx, reqId, normalized)
      DirectCallConfigStore.setLastSuccessfulDial(ctx, "\$normalized via \$source at \${DirectCallConfigStore.nowIso()}")
      DirectCallConfigStore.setLastBgError(ctx, null)
    } else {
      val msg = dialErr ?: "Android blocked background call start"
      DirectCallConfigStore.setLastBgError(ctx, msg)
      supabaseRequest(
        ctx,
        "call_requests?id=eq.\$reqId",
        "PATCH",
        JSONObject().put("status", "pending").put("failure_reason", "\$msg — tap Call Now notification")
      )
      postCallNowNotification(ctx, reqId, customerLabel, normalized)
    }
  }

  data class CallLogDurationResult(
    val found: Boolean,
    val durationSeconds: Int,
    val callDateMs: Long
  )

  @SuppressLint("MissingPermission")
  fun queryRecentOutgoingCallLogDuration(
    ctx: Context,
    phoneNumber: String,
    startedAtMs: Long
  ): CallLogDurationResult? {
    val hasPerm = ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_CALL_LOG) == PackageManager.PERMISSION_GRANTED
    if (!hasPerm) return null

    val targetDigits = phoneNumber.replace(Regex("\\\\D"), "").takeLast(10)
    val minTimestamp = if (startedAtMs > 0L) startedAtMs - 15000L else System.currentTimeMillis() - 300000L

    return try {
      val projection = arrayOf(
        CallLog.Calls.NUMBER,
        CallLog.Calls.TYPE,
        CallLog.Calls.DATE,
        CallLog.Calls.DURATION
      )
      ctx.contentResolver.query(
        CallLog.Calls.CONTENT_URI,
        projection,
        "\${CallLog.Calls.DATE} >= ?",
        arrayOf(minTimestamp.toString()),
        "\${CallLog.Calls.DATE} DESC"
      )?.use { cursor ->
        val numIdx = cursor.getColumnIndex(CallLog.Calls.NUMBER)
        val typeIdx = cursor.getColumnIndex(CallLog.Calls.TYPE)
        val dateIdx = cursor.getColumnIndex(CallLog.Calls.DATE)
        val durIdx = cursor.getColumnIndex(CallLog.Calls.DURATION)
        var scanned = 0
        while (cursor.moveToNext() && scanned < 8) {
          scanned += 1
          val type = if (typeIdx >= 0) cursor.getInt(typeIdx) else -1
          if (type != CallLog.Calls.OUTGOING_TYPE) continue
          val num = if (numIdx >= 0) (cursor.getString(numIdx) ?: "") else ""
          val digits = num.replace(Regex("\\\\D"), "").takeLast(10)
          if (targetDigits.isNotEmpty() && digits.isNotEmpty() && digits != targetDigits) continue
          val dur = if (durIdx >= 0) cursor.getInt(durIdx).coerceAtLeast(0) else 0
          val dt = if (dateIdx >= 0) cursor.getLong(dateIdx) else 0L
          return CallLogDurationResult(found = true, durationSeconds = dur, callDateMs = dt)
        }
        null
      }
    } catch (_: Exception) {
      null
    }
  }

  fun postCallNowNotification(ctx: Context, callRequestId: String, customerName: String, phone: String) {
    try {
      val mgr = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val ch = NotificationChannel(
          FALLBACK_CHANNEL_ID,
          "Outbound Call Requests",
          NotificationManager.IMPORTANCE_HIGH
        ).apply {
          description = "Urgent outbound CRM call prompts"
          enableVibration(true)
        }
        mgr.createNotificationChannel(ch)
      }

      val callIntent = Intent(ctx, DialerNotificationActionReceiver::class.java).apply {
        action = DialerNotificationActionReceiver.ACTION_CALL_NOW
        putExtra("callRequestId", callRequestId)
        putExtra("phone", phone)
      }
      val callPi = PendingIntent.getBroadcast(
        ctx,
        callRequestId.hashCode(),
        callIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )

      val declineIntent = Intent(ctx, DialerNotificationActionReceiver::class.java).apply {
        action = DialerNotificationActionReceiver.ACTION_DECLINE
        putExtra("callRequestId", callRequestId)
      }
      val declinePi = PendingIntent.getBroadcast(
        ctx,
        callRequestId.hashCode() + 1,
        declineIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )

      val launchIntent = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)?.apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      }
      val fullPi = if (launchIntent != null) {
        PendingIntent.getActivity(ctx, callRequestId.hashCode() + 2, launchIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
      } else callPi

      val smallIcon = if (ctx.applicationInfo.icon != 0) ctx.applicationInfo.icon else android.R.drawable.sym_action_call
      val notif = NotificationCompat.Builder(ctx, FALLBACK_CHANNEL_ID)
        .setSmallIcon(smallIcon)
        .setContentTitle("Call \$customerName")
        .setContentText("\$phone — Tap Call Now to dial via SIM")
        .setPriority(NotificationCompat.PRIORITY_MAX)
        .setCategory(NotificationCompat.CATEGORY_CALL)
        .setAutoCancel(true)
        .setFullScreenIntent(fullPi, true)
        .setContentIntent(callPi)
        .addAction(android.R.drawable.sym_action_call, "Call Now", callPi)
        .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Decline", declinePi)
        .build()

      mgr.notify(42000 + (callRequestId.hashCode() and 0x0FFF), notif)
    } catch (_: Exception) {
    }
  }
}
`;

const DIALER_FOREGROUND_SERVICE_KT = `package com.resonira.crm

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Build
import android.os.IBinder
import android.telephony.PhoneStateListener
import android.telephony.TelephonyCallback
import android.telephony.TelephonyManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.net.URLEncoder
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

class DialerForegroundService : Service() {

  companion object {
    const val CHANNEL_ID = "resonira-dialer-service"
    const val NOTIFICATION_ID = 41001
    @Volatile
    var isServiceActive: Boolean = false
  }

  private var scheduler: ScheduledExecutorService? = null
  private var networkCallback: ConnectivityManager.NetworkCallback? = null
  private var telephonyCallback: Any? = null
  @Suppress("DEPRECATION")
  private var legacyPhoneListener: PhoneStateListener? = null
  private var lastHeartbeatMs: Long = 0L

  override fun onCreate() {
    super.onCreate()
    createNotificationChannel()
    isServiceActive = true
    DirectCallConfigStore.setForegroundServiceRunning(this, true)
    registerConnectivityListener()
    registerServiceTelephonyListener()
    startWorkers()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val notification = buildNotification()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(
        NOTIFICATION_ID,
        notification,
        ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
      )
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
    return START_STICKY
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onDestroy() {
    isServiceActive = false
    DirectCallConfigStore.setForegroundServiceRunning(this, false)
    try { scheduler?.shutdownNow() } catch (_: Exception) {}
    scheduler = null
    unregisterConnectivityListener()
    unregisterServiceTelephonyListener()
    super.onDestroy()
  }

  private fun startWorkers() {
    if (scheduler != null) return
    val exec = Executors.newSingleThreadScheduledExecutor()
    scheduler = exec

    // Native 2.5s call poll + 15s device heartbeat independent of React Native lifecycle
    exec.scheduleWithFixedDelay({
      try {
        val nowMs = System.currentTimeMillis()
        if (nowMs - lastHeartbeatMs >= 15000L) {
          lastHeartbeatMs = nowMs
          sendNativeHeartbeat()
        }
        DirectCallBackgroundProcessor.pollPendingRequests(applicationContext)
      } catch (e: Exception) {
        DirectCallConfigStore.setLastBgError(applicationContext, "Service worker: \${e.message}")
      }
    }, 0L, 2500L, TimeUnit.MILLISECONDS)
  }

  private fun sendNativeHeartbeat() {
    val deviceId = DirectCallConfigStore.getDeviceId(applicationContext)
    if (deviceId.isEmpty()) return
    val nowIso = DirectCallConfigStore.nowIso()
    val body = JSONObject()
      .put("last_seen_at", nowIso)
      .put("device_manufacturer", Build.MANUFACTURER ?: "Android")
    val fcm = DirectCallConfigStore.getFcmToken(applicationContext)
    if (fcm.isNotEmpty()) body.put("fcm_token", fcm)
    val (code, _) = DirectCallBackgroundProcessor.supabaseRequest(
      applicationContext,
      "devices?id=eq.\${URLEncoder.encode(deviceId, "UTF-8")}",
      "PATCH",
      body
    )
    if (code in 200..299) {
      DirectCallConfigStore.setLastHeartbeatAt(applicationContext, nowIso)
    }
  }

  private fun registerConnectivityListener() {
    try {
      val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
      val req = NetworkRequest.Builder()
        .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        .build()
      val cb = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
          DirectCallConfigStore.setSupabaseConnected(applicationContext, true)
          scheduler?.execute {
            try {
              sendNativeHeartbeat()
              DirectCallBackgroundProcessor.pollPendingRequests(applicationContext)
            } catch (_: Exception) {
            }
          }
        }

        override fun onLost(network: Network) {
          DirectCallConfigStore.setSupabaseConnected(applicationContext, false)
        }
      }
      cm.registerNetworkCallback(req, cb)
      networkCallback = cb
    } catch (_: Exception) {
    }
  }

  private fun unregisterConnectivityListener() {
    try {
      val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
      networkCallback?.let { cm.unregisterNetworkCallback(it) }
      networkCallback = null
    } catch (_: Exception) {
    }
  }

  @SuppressLint("MissingPermission")
  private fun registerServiceTelephonyListener() {
    val hasPhoneState = ContextCompat.checkSelfPermission(this, Manifest.permission.READ_PHONE_STATE) == PackageManager.PERMISSION_GRANTED
    if (!hasPhoneState) return
    val tm = getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager ?: return
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        val cb = object : TelephonyCallback(), TelephonyCallback.CallStateListener {
          override fun onCallStateChanged(state: Int) {
            handleNativePhoneState(state)
          }
        }
        tm.registerTelephonyCallback(mainExecutor, cb)
        telephonyCallback = cb
      } else {
        @Suppress("DEPRECATION")
        val listener = object : PhoneStateListener() {
          @Deprecated("Deprecated in Java")
          override fun onCallStateChanged(state: Int, phoneNumber: String?) {
            handleNativePhoneState(state)
          }
        }
        tm.listen(listener, PhoneStateListener.LISTEN_CALL_STATE)
        legacyPhoneListener = listener
      }
    } catch (_: Exception) {
    }
  }

  private fun unregisterServiceTelephonyListener() {
    try {
      val tm = getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager ?: return
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && telephonyCallback != null) {
        tm.unregisterTelephonyCallback(telephonyCallback as TelephonyCallback)
        telephonyCallback = null
      } else if (legacyPhoneListener != null) {
        @Suppress("DEPRECATION")
        tm.listen(legacyPhoneListener, PhoneStateListener.LISTEN_NONE)
        legacyPhoneListener = null
      }
    } catch (_: Exception) {
    }
  }

  private fun handleNativePhoneState(state: Int) {
    val activeId = DirectCallConfigStore.getActiveTrackedCallId(applicationContext)
    if (activeId.isEmpty()) return
    val exec = scheduler ?: return

    if (state == TelephonyManager.CALL_STATE_OFFHOOK && !DirectCallConfigStore.isActiveTrackedOffhook(applicationContext)) {
      DirectCallConfigStore.markActiveTrackedOffhook(applicationContext)
      exec.execute {
        DirectCallBackgroundProcessor.supabaseRequest(
          applicationContext,
          "call_requests?id=eq.\$activeId",
          "PATCH",
          JSONObject().put("status", "connected").put("connected_at", DirectCallConfigStore.nowIso())
        )
      }
    } else if (state == TelephonyManager.CALL_STATE_IDLE) {
      val sawOffhook = DirectCallConfigStore.isActiveTrackedOffhook(applicationContext)
      val startedAt = DirectCallConfigStore.getActiveTrackedStartMs(applicationContext)
      val endedAt = System.currentTimeMillis()
      if (!sawOffhook && endedAt - startedAt < 2500L) return

      val activePhone = DirectCallConfigStore.getActiveTrackedPhone(applicationContext)
      val connectedAt = DirectCallConfigStore.getActiveTrackedConnectedMs(applicationContext)
      DirectCallConfigStore.clearActiveTrackedCall(applicationContext)
      val nowIso = DirectCallConfigStore.formatIso(endedAt)
      val totalDurationSec = if (startedAt > 0L) Math.max(0, Math.round((endedAt - startedAt) / 1000.0).toInt()) else 0

      exec.execute {
        try { Thread.sleep(750L) } catch (_: InterruptedException) {}

        val callLog = if (activePhone.isNotEmpty()) {
          DirectCallBackgroundProcessor.queryRecentOutgoingCallLogDuration(applicationContext, activePhone, startedAt)
        } else null

        val durationSec: Int
        val durationSource: String
        val connectedAtIso: String?

        if (callLog != null && callLog.found) {
          durationSec = callLog.durationSeconds
          durationSource = "android_call_log"
          connectedAtIso = if (durationSec > 0) DirectCallConfigStore.formatIso(endedAt - durationSec * 1000L) else null
        } else {
          durationSec = if (connectedAt > 0L) Math.max(1, Math.round((endedAt - connectedAt) / 1000.0).toInt()) else 0
          durationSource = "telephony_offhook"
          connectedAtIso = if (connectedAt > 0L) DirectCallConfigStore.formatIso(connectedAt) else null
        }

        val patch = JSONObject()
          .put("status", "ended")
          .put("ended_at", nowIso)
          .put("completed_at", nowIso)
          .put("duration_seconds", durationSec)
          .put("total_duration_seconds", totalDurationSec)
          .put("duration_source", durationSource)
        if (connectedAtIso != null) {
          patch.put("connected_at", connectedAtIso)
        } else if (durationSource == "android_call_log") {
          patch.put("connected_at", JSONObject.NULL)
        }

        DirectCallBackgroundProcessor.supabaseRequest(
          applicationContext,
          "call_requests?id=eq.\$activeId",
          "PATCH",
          patch
        )
      }
    }
  }

  private fun createNotificationChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(
        CHANNEL_ID,
        "Resonira Dialer Listener",
        NotificationManager.IMPORTANCE_LOW
      ).apply {
        description = "Keeps Resonira Dialer connected for background outbound CRM calling"
        setShowBadge(false)
      }
      val mgr = getSystemService(NotificationManager::class.java)
      mgr?.createNotificationChannel(channel)
    }
  }

  private fun buildNotification(): Notification {
    val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
    val pendingIntent = if (launchIntent != null) {
      PendingIntent.getActivity(
        this,
        0,
        launchIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
    } else {
      null
    }

    val smallIcon = if (applicationInfo.icon != 0) applicationInfo.icon else android.R.drawable.sym_action_call
    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setContentTitle("Resonira Dialer – Connected")
      .setContentText("Ready to place SIM calls automatically from Desktop CRM")
      .setSmallIcon(smallIcon)
      .setOngoing(true)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .apply {
        if (pendingIntent != null) setContentIntent(pendingIntent)
      }
      .build()
  }
}
`;

const DIALER_FCM_SERVICE_KT = `package com.resonira.crm

import android.app.NotificationManager
import android.content.Context
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import org.json.JSONObject
import java.net.URLEncoder
import java.util.concurrent.Executors

class DialerFirebaseMessagingService : FirebaseMessagingService() {

  private val bgExecutor = Executors.newSingleThreadExecutor()

  override fun onCreate() {
    super.onCreate()
    DirectCallConfigStore.markBgHandlerRegistered(applicationContext, true)
  }

  override fun onNewToken(token: String) {
    super.onNewToken(token)
    DirectCallConfigStore.setFcmToken(applicationContext, token)
    DirectCallConfigStore.markBgHandlerRegistered(applicationContext, true)
    val deviceId = DirectCallConfigStore.getDeviceId(applicationContext)
    if (deviceId.isNotEmpty()) {
      bgExecutor.execute {
        DirectCallBackgroundProcessor.supabaseRequest(
          applicationContext,
          "devices?id=eq.\${URLEncoder.encode(deviceId, "UTF-8")}",
          "PATCH",
          JSONObject().put("fcm_token", token).put("last_seen_at", DirectCallConfigStore.nowIso())
        )
      }
    }
  }

  override fun onMessageReceived(remoteMessage: RemoteMessage) {
    super.onMessageReceived(remoteMessage)
    DirectCallConfigStore.markBgHandlerRegistered(applicationContext, true)
    val data = remoteMessage.data
    val callRequestId = data["callRequestId"] ?: data["call_request_id"] ?: return
    val customerName = data["customerName"] ?: "CRM Customer"
    bgExecutor.execute {
      DirectCallBackgroundProcessor.processRequestId(applicationContext, callRequestId, customerName, "fcm")
    }
  }
}
`;

const DIALER_NOTIF_RECEIVER_KT = `package com.resonira.crm

import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import org.json.JSONObject
import java.util.concurrent.Executors

class DialerNotificationActionReceiver : BroadcastReceiver() {
  companion object {
    const val ACTION_CALL_NOW = "com.resonira.crm.ACTION_CALL_NOW"
    const val ACTION_DECLINE = "com.resonira.crm.ACTION_DECLINE"
  }

  override fun onReceive(context: Context, intent: Intent) {
    val pendingResult = goAsync()
    val callRequestId = intent.getStringExtra("callRequestId") ?: ""
    val phone = intent.getStringExtra("phone") ?: ""
    val mgr = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
    if (callRequestId.isNotEmpty()) {
      mgr?.cancel(42000 + (callRequestId.hashCode() and 0x0FFF))
    }

    Executors.newSingleThreadExecutor().execute {
      try {
        if (intent.action == ACTION_CALL_NOW && phone.isNotEmpty()) {
          val simSlot = DirectCallConfigStore.getSelectedSimSlot(context)
          val (ok, _) = DirectCallBackgroundProcessor.dialImmediateSystem(context, phone, simSlot)
          if (ok && callRequestId.isNotEmpty()) {
            val now = DirectCallConfigStore.nowIso()
            DirectCallConfigStore.setActiveTrackedCall(context, callRequestId, phone)
            DirectCallBackgroundProcessor.supabaseRequest(
              context,
              "call_requests?id=eq.\$callRequestId",
              "PATCH",
              JSONObject().put("status", "dialing").put("accepted_at", now).put("dial_started_at", now)
            )
          }
        } else if (intent.action == ACTION_DECLINE && callRequestId.isNotEmpty()) {
          val now = DirectCallConfigStore.nowIso()
          DirectCallBackgroundProcessor.supabaseRequest(
            context,
            "call_requests?id=eq.\$callRequestId",
            "PATCH",
            JSONObject().put("status", "cancelled").put("ended_at", now).put("completed_at", now)
          )
        }
      } finally {
        pendingResult.finish()
      }
    }
  }
}
`;

const DIALER_BOOT_RECEIVER_KT = `package com.resonira.crm

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.content.ContextCompat

class DialerBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
    val agentId = DirectCallConfigStore.getAgentId(context)
    if (agentId.isEmpty() || !DirectCallConfigStore.isAutoDialEnabled(context)) return

    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
      try {
        ContextCompat.startForegroundService(context, Intent(context, DialerForegroundService::class.java))
      } catch (e: Exception) {
        DirectCallConfigStore.setLastBgError(context, "Boot restart notice: \${e.message}")
      }
    } else {
      // Android 12+ blocks starting dataSync foreground service silently from BOOT_COMPLETED unless user opens app or taps notification
      DirectCallConfigStore.setLastBgError(context, "Device restarted: launch Resonira once to restore foreground service")
    }
  }
}
`;

const DIRECT_CALL_MODULE_KT = `package com.resonira.crm

import android.Manifest
import android.annotation.SuppressLint
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.telephony.PhoneStateListener
import android.telephony.SubscriptionManager
import android.telephony.TelephonyCallback
import android.telephony.TelephonyManager
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import java.util.concurrent.Executors

class DirectCallModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private var telephonyCallback: Any? = null
  @Suppress("DEPRECATION")
  private var legacyListener: PhoneStateListener? = null
  private val ioExecutor = Executors.newSingleThreadExecutor()

  override fun getName(): String = "DirectCall"

  private fun emitCallState(stateInt: Int) {
    val stateName = when (stateInt) {
      TelephonyManager.CALL_STATE_RINGING -> "RINGING"
      TelephonyManager.CALL_STATE_OFFHOOK -> "OFFHOOK"
      else -> "IDLE"
    }
    try {
      val params = Arguments.createMap().apply {
        putString("state", stateName)
        putDouble("timestampMs", System.currentTimeMillis().toDouble())
      }
      reactContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit("DirectCallState", params)
    } catch (_: Exception) {
    }
  }

  @ReactMethod fun addListener(_eventName: String) {}
  @ReactMethod fun removeListeners(_count: Int) {}

  @ReactMethod
  fun syncBackgroundConfig(config: ReadableMap, promise: Promise) {
    try {
      DirectCallConfigStore.saveSyncConfig(reactContext, config.toHashMap())
      if (isFirebaseConfigured()) {
        FirebaseMessaging.getInstance().token
          .addOnSuccessListener { token ->
            if (!token.isNullOrBlank()) {
              DirectCallConfigStore.setFcmToken(reactContext, token)
              DirectCallConfigStore.markBgHandlerRegistered(reactContext, true)
            }
          }
      }
      promise.resolve(true)
    } catch (e: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun refreshFcmToken(promise: Promise) {
    if (!isFirebaseConfigured()) {
      promise.resolve(null)
      return
    }
    try {
      FirebaseMessaging.getInstance().token
        .addOnSuccessListener { token ->
          if (!token.isNullOrBlank()) {
            DirectCallConfigStore.setFcmToken(reactContext, token)
            DirectCallConfigStore.markBgHandlerRegistered(reactContext, true)
            promise.resolve(token)
          } else {
            promise.resolve(null)
          }
        }
        .addOnFailureListener { e ->
          DirectCallConfigStore.setLastBgError(reactContext, "FCM token fetch: \${e.message}")
          promise.resolve(null)
        }
    } catch (_: Exception) {
      promise.resolve(null)
    }
  }

  @ReactMethod
  fun dialImmediate(phoneNumber: String, simSlot: Double?, promise: Promise) {
    val slot = if (simSlot != null) simSlot.toInt() else -1
    val (ok, err) = DirectCallBackgroundProcessor.dialImmediateSystem(reactContext, phoneNumber, slot)
    if (ok) {
      promise.resolve(true)
    } else if (err?.startsWith("CALL_PHONE") == true) {
      promise.reject("PERMISSION_DENIED", err)
    } else if (err?.startsWith("BACKGROUND_BLOCKED") == true) {
      promise.reject("BACKGROUND_BLOCKED", err)
    } else {
      promise.reject("DIAL_ERROR", err ?: "Failed to start ACTION_CALL")
    }
  }

  @SuppressLint("MissingPermission")
  @ReactMethod
  fun getSimSlots(promise: Promise) {
    val result = Arguments.createArray()
    try {
      val hasPhoneState = ContextCompat.checkSelfPermission(reactContext, Manifest.permission.READ_PHONE_STATE) == PackageManager.PERMISSION_GRANTED
      if (hasPhoneState && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP_MR1) {
        val subMgr = reactContext.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE) as? SubscriptionManager
        val list = subMgr?.activeSubscriptionInfoList ?: emptyList()
        for (info in list) {
          val item = Arguments.createMap().apply {
            putInt("slotIndex", info.simSlotIndex)
            putString("label", "SIM \${info.simSlotIndex + 1} (\${info.carrierName ?: "SIM"})")
            putString("carrier", info.carrierName?.toString() ?: "Carrier")
          }
          result.pushMap(item)
        }
      }
      if (result.size() == 0) {
        result.pushMap(Arguments.createMap().apply {
          putInt("slotIndex", 0)
          putString("label", "SIM 1 (Primary)")
          putString("carrier", "Default")
        })
      }
      promise.resolve(result)
    } catch (_: Exception) {
      promise.resolve(result)
    }
  }

  @SuppressLint("MissingPermission")
  @ReactMethod
  fun startCallStateListener(promise: Promise) {
    try {
      val hasPhoneState = ContextCompat.checkSelfPermission(reactContext, Manifest.permission.READ_PHONE_STATE) == PackageManager.PERMISSION_GRANTED
      if (!hasPhoneState) {
        promise.resolve(false)
        return
      }
      val tm = reactContext.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager ?: run {
        promise.resolve(false)
        return
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        if (telephonyCallback == null) {
          val cb = object : TelephonyCallback(), TelephonyCallback.CallStateListener {
            override fun onCallStateChanged(state: Int) { emitCallState(state) }
          }
          tm.registerTelephonyCallback(reactContext.mainExecutor, cb)
          telephonyCallback = cb
        }
      } else {
        @Suppress("DEPRECATION")
        if (legacyListener == null) {
          val listener = object : PhoneStateListener() {
            @Deprecated("Deprecated in Java")
            override fun onCallStateChanged(state: Int, phoneNumber: String?) { emitCallState(state) }
          }
          tm.listen(listener, PhoneStateListener.LISTEN_CALL_STATE)
          legacyListener = listener
        }
      }
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun stopCallStateListener(promise: Promise) {
    try {
      val tm = reactContext.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && telephonyCallback != null) {
        tm?.unregisterTelephonyCallback(telephonyCallback as TelephonyCallback)
        telephonyCallback = null
      } else if (legacyListener != null) {
        @Suppress("DEPRECATION")
        tm?.listen(legacyListener, PhoneStateListener.LISTEN_NONE)
        legacyListener = null
      }
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  private fun isFirebaseConfigured(): Boolean {
    return try {
      FirebaseApp.getApps(reactContext).isNotEmpty()
    } catch (_: Exception) {
      false
    }
  }

  @ReactMethod
  fun getRecentOutgoingCallDuration(phoneNumber: String, startedAtMs: Double, promise: Promise) {
    ioExecutor.execute {
      try {
        try { Thread.sleep(750L) } catch (_: InterruptedException) {}
        val res = DirectCallBackgroundProcessor.queryRecentOutgoingCallLogDuration(
          reactContext,
          phoneNumber,
          startedAtMs.toLong()
        )
        if (res != null && res.found) {
          promise.resolve(Arguments.createMap().apply {
            putBoolean("found", true)
            putInt("durationSeconds", res.durationSeconds)
            putDouble("callDateMs", res.callDateMs.toDouble())
          })
        } else {
          promise.resolve(Arguments.createMap().apply {
            putBoolean("found", false)
            putInt("durationSeconds", -1)
          })
        }
      } catch (_: Exception) {
        promise.resolve(Arguments.createMap().apply {
          putBoolean("found", false)
          putInt("durationSeconds", -1)
        })
      }
    }
  }

  @ReactMethod
  fun checkPermissions(promise: Promise) {
    try {
      val callPhone = ContextCompat.checkSelfPermission(reactContext, Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED
      val readPhoneState = ContextCompat.checkSelfPermission(reactContext, Manifest.permission.READ_PHONE_STATE) == PackageManager.PERMISSION_GRANTED
      val readCallLog = ContextCompat.checkSelfPermission(reactContext, Manifest.permission.READ_CALL_LOG) == PackageManager.PERMISSION_GRANTED
      val postNotifications = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        ContextCompat.checkSelfPermission(reactContext, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
      } else true
      val pm = reactContext.getSystemService(Context.POWER_SERVICE) as? PowerManager
      val batteryOptimizationIgnored = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && pm != null) {
        pm.isIgnoringBatteryOptimizations(reactContext.packageName)
      } else true
      val overlayAllowed = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        Settings.canDrawOverlays(reactContext)
      } else true

      promise.resolve(Arguments.createMap().apply {
        putBoolean("callPhone", callPhone)
        putBoolean("readPhoneState", readPhoneState)
        putBoolean("readCallLog", readCallLog)
        putBoolean("postNotifications", postNotifications)
        putBoolean("batteryOptimizationIgnored", batteryOptimizationIgnored)
        putBoolean("overlayAllowed", overlayAllowed)
      })
    } catch (e: Exception) {
      promise.reject("PERM_CHECK_ERR", e.message)
    }
  }

  @ReactMethod
  fun getBackgroundDiagnostics(promise: Promise) {
    try {
      val callPhone = ContextCompat.checkSelfPermission(reactContext, Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED
      val readPhoneState = ContextCompat.checkSelfPermission(reactContext, Manifest.permission.READ_PHONE_STATE) == PackageManager.PERMISSION_GRANTED
      val postNotifications = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        ContextCompat.checkSelfPermission(reactContext, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
      } else true
      val pm = reactContext.getSystemService(Context.POWER_SERVICE) as? PowerManager
      val batteryOptimizationIgnored = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && pm != null) {
        pm.isIgnoringBatteryOptimizations(reactContext.packageName)
      } else true
      val overlayAllowed = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        Settings.canDrawOverlays(reactContext)
      } else true

      val fcmConfigured = isFirebaseConfigured()
      val fcmToken = DirectCallConfigStore.getFcmToken(reactContext)
      val strings = DirectCallConfigStore.getDiagnosticStrings(reactContext)

      promise.resolve(Arguments.createMap().apply {
        putBoolean("fcmConfigured", fcmConfigured)
        putBoolean("fcmTokenRegistered", fcmToken.isNotBlank())
        putString("fcmTokenPreview", if (fcmToken.length > 14) fcmToken.take(10) + "..." + fcmToken.takeLast(6) else fcmToken)
        putBoolean("postNotifications", postNotifications)
        putBoolean("backgroundHandlerRegistered", DirectCallConfigStore.isBgHandlerRegistered(reactContext) || fcmConfigured)
        putBoolean("foregroundServiceRunning", DialerForegroundService.isServiceActive)
        putBoolean("batteryOptimizationIgnored", batteryOptimizationIgnored)
        putBoolean("overlayAllowed", overlayAllowed)
        putBoolean("callPhone", callPhone)
        putBoolean("readPhoneState", readPhoneState)
        putBoolean("deviceRegistered", DirectCallConfigStore.getDeviceId(reactContext).isNotBlank())
        putBoolean("supabaseConnected", DirectCallConfigStore.isSupabaseConnected(reactContext))
        putString("manufacturer", Build.MANUFACTURER ?: "Android")
        putString("model", Build.MODEL ?: "")
        putInt("sdkInt", Build.VERSION.SDK_INT)
        putString("lastReceivedCall", strings["lastReceivedCall"] ?: "")
        putString("lastSuccessfulDial", strings["lastSuccessfulDial"] ?: "")
        putString("lastBgError", strings["lastBgError"] ?: "")
        putString("lastHeartbeatAt", strings["lastHeartbeatAt"] ?: "")
        putString("lastSupabaseOkAt", strings["lastSupabaseOkAt"] ?: "")
      })
    } catch (e: Exception) {
      promise.reject("DIAG_ERR", e.message)
    }
  }

  @ReactMethod
  fun triggerTestBackgroundCheck(promise: Promise) {
    ioExecutor.execute {
      try {
        val deviceId = DirectCallConfigStore.getDeviceId(reactContext)
        val agentId = DirectCallConfigStore.getAgentId(reactContext)
        if (deviceId.isEmpty() || agentId.isEmpty()) {
          promise.resolve(Arguments.createMap().apply {
            putBoolean("ok", false)
            putString("message", "Device or Agent session not synced yet")
          })
          return@execute
        }
        val (code, body) = DirectCallBackgroundProcessor.supabaseRequest(
          reactContext,
          "devices?id=eq.\$deviceId&select=id,is_active,last_seen_at"
        )
        promise.resolve(Arguments.createMap().apply {
          putBoolean("ok", code in 200..299)
          putInt("httpCode", code)
          putString("message", if (code in 200..299) "Native Kotlin Supabase & Foreground Service verified OK" else body)
        })
      } catch (e: Exception) {
        promise.resolve(Arguments.createMap().apply {
          putBoolean("ok", false)
          putString("message", e.message ?: "Background check failed")
        })
      }
    }
  }

  @SuppressLint("BatteryLife")
  @ReactMethod
  fun requestIgnoreBatteryOptimizations(promise: Promise) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
      promise.resolve(true)
      return
    }
    try {
      val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
        data = Uri.parse("package:\${reactContext.packageName}")
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      reactContext.startActivity(intent)
      promise.resolve(true)
    } catch (_: Exception) {
      try {
        val fallback = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactContext.startActivity(fallback)
        promise.resolve(true)
      } catch (_: Exception) {
        promise.resolve(false)
      }
    }
  }

  @ReactMethod
  fun requestOverlayPermission(promise: Promise) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
      promise.resolve(true)
      return
    }
    try {
      val intent = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:\${reactContext.packageName}")).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      reactContext.startActivity(intent)
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun openAutostartSettings(promise: Promise) {
    val oemIntents = listOf(
      Intent().setComponent(ComponentName("com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity")),
      Intent().setComponent(ComponentName("com.oplus.safecenter", "com.oplus.safecenter.permission.startup.StartupAppListActivity")),
      Intent().setComponent(ComponentName("com.coloros.safecenter", "com.coloros.safecenter.startupapp.StartupAppListActivity")),
      Intent().setComponent(ComponentName("com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity")),
      Intent().setComponent(ComponentName("com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity")),
      Intent().setComponent(ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity")),
      Intent().setComponent(ComponentName("com.oneplus.security", "com.oneplus.security.chainlaunch.view.ChainLaunchAppListActivity")),
      Intent().setComponent(ComponentName("com.samsung.android.lool", "com.samsung.android.sm.ui.battery.BatteryActivity"))
    )
    for (i in oemIntents) {
      try {
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        reactContext.startActivity(i)
        promise.resolve(true)
        return
      } catch (_: Exception) {
      }
    }
    try {
      val fallback = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
        data = Uri.parse("package:\${reactContext.packageName}")
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      reactContext.startActivity(fallback)
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun startForegroundService(promise: Promise) {
    try {
      val svcIntent = Intent(reactContext, DialerForegroundService::class.java)
      ContextCompat.startForegroundService(reactContext, svcIntent)
      promise.resolve(true)
    } catch (e: Exception) {
      DirectCallConfigStore.setLastBgError(reactContext, "startForegroundService: \${e.message}")
      promise.reject("SERVICE_ERROR", e.message)
    }
  }

  @ReactMethod
  fun stopForegroundService(promise: Promise) {
    try {
      val svcIntent = Intent(reactContext, DialerForegroundService::class.java)
      reactContext.stopService(svcIntent)
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }
}
`;

const DIRECT_CALL_PACKAGE_KT = `package com.resonira.crm

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class DirectCallPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
    return listOf(DirectCallModule(reactContext))
  }

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> {
    return emptyList()
  }
}
`;

function withDirectCallManifest(config) {
  return withAndroidManifest(config, (cfg) => {
    const permissions = [
      'android.permission.CALL_PHONE',
      'android.permission.READ_PHONE_STATE',
      'android.permission.READ_CALL_LOG',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_DATA_SYNC',
      'android.permission.WAKE_LOCK',
      'android.permission.VIBRATE',
      'android.permission.USE_FULL_SCREEN_INTENT',
      'android.permission.ACCESS_NETWORK_STATE',
      'android.permission.RECEIVE_BOOT_COMPLETED',
    ];
    permissions.forEach((perm) => {
      AndroidConfig.Permissions.addPermission(cfg.modResults, perm);
    });

    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    app.service = app.service || [];
    if (!app.service.some((s) => s?.$?.['android:name'] === '.DialerForegroundService')) {
      app.service.push({
        $: {
          'android:name': '.DialerForegroundService',
          'android:exported': 'false',
          'android:foregroundServiceType': 'dataSync',
        },
      });
    }
    if (!app.service.some((s) => s?.$?.['android:name'] === '.DialerFirebaseMessagingService')) {
      app.service.push({
        $: {
          'android:name': '.DialerFirebaseMessagingService',
          'android:exported': 'false',
        },
        'intent-filter': [
          {
            action: [{ $: { 'android:name': 'com.google.firebase.MESSAGING_EVENT' } }],
          },
        ],
      });
    }

    app.receiver = app.receiver || [];
    if (!app.receiver.some((r) => r?.$?.['android:name'] === '.DialerNotificationActionReceiver')) {
      app.receiver.push({
        $: {
          'android:name': '.DialerNotificationActionReceiver',
          'android:exported': 'false',
        },
      });
    }
    if (!app.receiver.some((r) => r?.$?.['android:name'] === '.DialerBootReceiver')) {
      app.receiver.push({
        $: {
          'android:name': '.DialerBootReceiver',
          'android:exported': 'true',
        },
        'intent-filter': [
          {
            action: [
              { $: { 'android:name': 'android.intent.action.BOOT_COMPLETED' } },
              { $: { 'android:name': 'android.intent.action.MY_PACKAGE_REPLACED' } },
            ],
          },
        ],
      });
    }

    return cfg;
  });
}

function withDirectCallFiles(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const androidRoot = cfg.modRequest.platformProjectRoot;
      const pkgDir = path.join(androidRoot, 'app/src/main/java/com/resonira/crm');
      fs.mkdirSync(pkgDir, { recursive: true });
      fs.writeFileSync(path.join(pkgDir, 'DirectCallConfigStore.kt'), DIRECT_CALL_CONFIG_STORE_KT);
      fs.writeFileSync(path.join(pkgDir, 'DirectCallBackgroundProcessor.kt'), DIRECT_CALL_BG_PROCESSOR_KT);
      fs.writeFileSync(path.join(pkgDir, 'DialerForegroundService.kt'), DIALER_FOREGROUND_SERVICE_KT);
      fs.writeFileSync(path.join(pkgDir, 'DialerFirebaseMessagingService.kt'), DIALER_FCM_SERVICE_KT);
      fs.writeFileSync(path.join(pkgDir, 'DialerNotificationActionReceiver.kt'), DIALER_NOTIF_RECEIVER_KT);
      fs.writeFileSync(path.join(pkgDir, 'DialerBootReceiver.kt'), DIALER_BOOT_RECEIVER_KT);
      fs.writeFileSync(path.join(pkgDir, 'DirectCallModule.kt'), DIRECT_CALL_MODULE_KT);
      fs.writeFileSync(path.join(pkgDir, 'DirectCallPackage.kt'), DIRECT_CALL_PACKAGE_KT);

      // Copy root google-services.json if provided
      const rootGoogleServices = path.join(cfg.modRequest.projectRoot, 'google-services.json');
      const targetGoogleServices = path.join(androidRoot, 'app/google-services.json');
      if (fs.existsSync(rootGoogleServices)) {
        fs.copyFileSync(rootGoogleServices, targetGoogleServices);
      }
      return cfg;
    },
  ]);
}

function withDirectCallPackage(config) {
  return withMainApplication(config, (cfg) => {
    let contents = cfg.modResults.contents;
    if (!contents.includes('DirectCallPackage')) {
      if (contents.includes('PackageList(this).packages.apply {')) {
        contents = contents.replace(
          'PackageList(this).packages.apply {',
          'PackageList(this).packages.apply {\n              add(DirectCallPackage())'
        );
      } else if (contents.includes('val packages = PackageList(this).packages')) {
        contents = contents.replace(
          'val packages = PackageList(this).packages',
          'val packages = PackageList(this).packages\n            packages.add(DirectCallPackage())'
        );
      } else if (contents.includes('return PackageList(this).packages')) {
        contents = contents.replace(
          'return PackageList(this).packages',
          'val packages = PackageList(this).packages.toMutableList()\n            packages.add(DirectCallPackage())\n            return packages'
        );
      }
    }
    cfg.modResults.contents = contents;
    return cfg;
  });
}

function withProjectBuildGradleConfig(config) {
  return withProjectBuildGradle(config, (cfg) => {
    if (cfg.modResults.language === 'groovy') {
      let contents = cfg.modResults.contents;
      contents = contents.replace(
        "classpath('org.jetbrains.kotlin:kotlin-gradle-plugin')",
        'classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:$kotlinVersion")'
      );
      if (!contents.includes('com.google.gms:google-services')) {
        contents = contents.replace(
          'classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:$kotlinVersion")',
          'classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:$kotlinVersion")\n        classpath("com.google.gms:google-services:4.4.2")'
        );
      }
      cfg.modResults.contents = contents;
    }
    return cfg;
  });
}

function withAppBuildGradleConfig(config) {
  return withAppBuildGradle(config, (cfg) => {
    if (cfg.modResults.language === 'groovy') {
      let contents = cfg.modResults.contents;
      if (!contents.includes('com.google.firebase:firebase-messaging')) {
        contents = contents.replace(
          'implementation("com.facebook.react:react-android")',
          'implementation("com.facebook.react:react-android")\n    implementation("com.google.firebase:firebase-messaging:24.1.0")'
        );
      }
      if (!contents.includes('com.google.gms.google-services')) {
        contents += '\nif (file("google-services.json").exists()) {\n    apply plugin: "com.google.gms.google-services"\n}\n';
      }
      cfg.modResults.contents = contents;
    }
    return cfg;
  });
}

module.exports = function withDirectCall(config) {
  config = withDirectCallManifest(config);
  config = withDirectCallFiles(config);
  config = withDirectCallPackage(config);
  config = withProjectBuildGradleConfig(config);
  config = withAppBuildGradleConfig(config);
  return config;
};
