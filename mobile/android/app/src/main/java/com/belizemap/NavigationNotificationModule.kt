package com.belizemap

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Looper
import android.os.SystemClock
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule

/**
 * Android background-location keep-alive: starts NavigationService (foreground service + ongoing
 * notification) and, while it runs, its own location updates, delivered to JS as
 * "NavLocation" events. Two independent reasons keep it alive — turn-by-turn navigation and live
 * location sharing — and it stops only when neither is active.
 *
 * Why its own location: @maplibre/maplibre-react-native deliberately pauses its location
 * manager when the activity pauses (MLRNLocationModule.onHostPause), so with the app in
 * the background the JS side would stop receiving fixes even though the foreground service
 * keeps the process alive. Measured on the emulator before this existed: counter frozen,
 * no announcements, stale notification. The platform LocationManager has no such pause.
 */
class NavigationNotificationModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName() = "NavigationNotificationModule"

  init {
    // If the user swipes the app away mid-trip, never leave GPS running (NavigationService.onTaskRemoved).
    NavigationService.onTaskRemovedHook = { navActive = false; sharingActive = false; shareUpload = null; stopLocation() }
    NavigationService.onStopSharingHook = {
      sharingActive = false
      shareUpload = null
      if (reactContext.hasActiveReactInstance()) {
        reactContext.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit("SharingStopRequested", null)
      }
      refreshOrStop()
    }
  }

  private var navActive = false
  private var sharingActive = false
  private var navTitle = ""
  private var navText = ""
  private var sharingTitle = ""
  private var sharingText = ""

  // Live-share upload, done natively: React Native pauses JS timers when the app is in the
  // background, so a JS setInterval would silently stop updating the share. The service keeps this
  // process (and this listener) alive, so the upload happens here, independent of JS.
  private data class ShareUpload(val url: String, val ownerToken: String)
  @Volatile private var shareUpload: ShareUpload? = null
  private var lastPushMs = 0L
  private val pushExecutor = java.util.concurrent.Executors.newSingleThreadExecutor()

  private fun hasFreshShareFix(location: Location): Boolean {
    val age = SystemClock.elapsedRealtime() - location.elapsedRealtimeNanos / 1_000_000
    return location.hasAccuracy() && location.accuracy in 0f..100f && age in 0L until 30_000L
  }

  private fun hasFineLocation() =
    ContextCompat.checkSelfPermission(reactContext, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED

  private fun pushShare(location: Location) {
    val upload = shareUpload ?: return
    val now = SystemClock.elapsedRealtime()
    if (now - lastPushMs < SHARE_PUSH_INTERVAL_MS || !hasFreshShareFix(location)) return
    lastPushMs = now
    pushExecutor.execute {
      if (shareUpload !== upload || !hasFreshShareFix(location) || !hasFineLocation()) return@execute
      try {
        val conn = java.net.URL(upload.url).openConnection() as java.net.HttpURLConnection
        conn.requestMethod = "PUT"
        conn.instanceFollowRedirects = false
        conn.setRequestProperty("X-Share-Owner-Token", upload.ownerToken)
        conn.connectTimeout = 8000
        conn.readTimeout = 8000
        conn.doOutput = true
        conn.setRequestProperty("Content-Type", "application/json")
        conn.outputStream.use { it.write("{\"lat\":${location.latitude},\"lon\":${location.longitude}}".toByteArray()) }
        val code = conn.responseCode
        conn.disconnect()
        if (code == 404) android.os.Handler(Looper.getMainLooper()).post {
          if (shareUpload === upload) NavigationService.onStopSharingHook?.invoke()
        }
        // 429 / network errors: just try again at the next interval.
      } catch (e: Exception) {
        android.util.Log.w("NavigationNotification", "share update failed: ${e.message}")
      }
    }
  }

  private var listener: LocationListener? = null
  private var intervalMs = 1000L
  private val SHARING_INTERVAL_MS = 5000L
  private val SHARE_PUSH_INTERVAL_MS = 15_000L

  private val locationListener = object : LocationListener {
    override fun onLocationChanged(location: Location) {
      val map = Arguments.createMap()
      map.putDouble("lat", location.latitude)
      map.putDouble("lon", location.longitude)
      map.putDouble("accuracy", if (location.hasAccuracy()) location.accuracy.toDouble() else -1.0)
      map.putDouble("speed", if (location.hasSpeed()) location.speed.toDouble() else -1.0)
      map.putDouble("bearing", if (location.hasBearing()) location.bearing.toDouble() else -1.0)
      map.putDouble("time", location.time.toDouble())
      if (reactContext.hasActiveReactInstance()) {
        reactContext.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit("NavLocation", map)
      }
      pushShare(location)
    }
    @Deprecated("required on old API levels") override fun onStatusChanged(provider: String?, status: Int, extras: android.os.Bundle?) {}
    override fun onProviderEnabled(provider: String) {}
    override fun onProviderDisabled(provider: String) {}
  }

  private fun startLocation() {
    if (listener != null) return
    if (!hasFineLocation()) return
    val lm = reactContext.getSystemService(Context.LOCATION_SERVICE) as LocationManager
    val provider = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && lm.isProviderEnabled(LocationManager.FUSED_PROVIDER)) LocationManager.FUSED_PROVIDER else LocationManager.GPS_PROVIDER
    try {
      @Suppress("MissingPermission")
      lm.requestLocationUpdates(provider, intervalMs, 0f, locationListener, Looper.getMainLooper())
      listener = locationListener
    } catch (e: Exception) {
      android.util.Log.w("NavigationNotification", "location updates unavailable: ${e.message}")
    }
  }

  private fun stopLocation() {
    val l = listener ?: return
    (reactContext.getSystemService(Context.LOCATION_SERVICE) as LocationManager).removeUpdates(l)
    listener = null
  }

  /** Starts (or re-labels) the service; navigation text wins over the sharing text while both run. */
  private fun startOrRefresh() {
    val title = if (navActive) navTitle else sharingTitle
    val text = if (navActive) navText else sharingText
    val intent = Intent(reactContext, NavigationService::class.java)
      .putExtra(NavigationService.EXTRA_TITLE, title)
      .putExtra(NavigationService.EXTRA_TEXT, text)
      .putExtra(NavigationService.EXTRA_SHARING, !navActive)
    try {
      ContextCompat.startForegroundService(reactContext, intent)
    } catch (e: Exception) {
      android.util.Log.w("NavigationNotification", "could not start foreground service: ${e.message}")
    }
    startLocation()
  }

  private fun refreshOrStop() {
    if (navActive || sharingActive) {
      NavigationService.update(
        reactContext,
        if (navActive) navTitle else sharingTitle,
        if (navActive) navText else sharingText,
        !navActive,
      )
    } else {
      stopLocation()
      reactContext.stopService(Intent(reactContext, NavigationService::class.java))
    }
  }

  @ReactMethod
  fun start(title: String, text: String) {
    navActive = true; navTitle = title; navText = text
    startOrRefresh()
  }

  /** Live location sharing: keep location and the process alive with the app in the background. */
  @ReactMethod
  fun startSharing(title: String, text: String, url: String, ownerToken: String, stopLabel: String) {
    NavigationService.stopLabel = stopLabel
    sharingActive = true; sharingTitle = title; sharingText = text
    shareUpload = ShareUpload(url, ownerToken); lastPushMs = SystemClock.elapsedRealtime()
    // A share only needs a fix every few seconds; navigation tightens this itself (setInterval).
    if (!navActive) intervalMs = SHARING_INTERVAL_MS
    startOrRefresh()
  }

  @ReactMethod
  fun stopSharing() {
    if (!sharingActive) return
    sharingActive = false
    shareUpload = null
    refreshOrStop()
  }

  /** Adaptive power: JS slows fixes while walking or standing still and speeds them back up. */
  @ReactMethod
  fun setInterval(ms: Double) {
    val next = ms.toLong().coerceIn(500L, 30_000L)
    if (next == intervalMs) return
    intervalMs = next
    if (listener != null) { stopLocation(); startLocation() }
  }

  @ReactMethod
  fun update(title: String, text: String) {
    navTitle = title; navText = text
    NavigationService.update(reactContext, title, text, false)
  }

  /** Keeps the screen on while navigating (Kakao/Naver do the same); cleared when navigation ends. */
  @ReactMethod
  fun setKeepAwake(on: Boolean) {
    val activity = reactContext.currentActivity ?: return
    activity.runOnUiThread {
      if (on) activity.window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      else activity.window.clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }
  }

  @ReactMethod
  fun stop() {
    navActive = false
    if (sharingActive && intervalMs != SHARING_INTERVAL_MS) {
      intervalMs = SHARING_INTERVAL_MS
      if (listener != null) { stopLocation(); startLocation() }
    }
    refreshOrStop()
  }

  // Required by RCTDeviceEventEmitter-style modules that JS may attach to.
  @ReactMethod fun addListener(eventName: String) {}
  @ReactMethod fun removeListeners(count: Int) {}

  override fun invalidate() {
    stopLocation()
    super.invalidate()
  }
}
