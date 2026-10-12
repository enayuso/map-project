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
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule

/**
 * Android navigation keep-alive: starts NavigationService (foreground service + ongoing
 * notification) and, while it runs, its own location updates, delivered to JS as
 * "NavLocation" events.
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
    NavigationService.onTaskRemovedHook = { stopLocation() }
  }

  private var listener: LocationListener? = null
  private var intervalMs = 1000L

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
    }
    @Deprecated("required on old API levels") override fun onStatusChanged(provider: String?, status: Int, extras: android.os.Bundle?) {}
    override fun onProviderEnabled(provider: String) {}
    override fun onProviderDisabled(provider: String) {}
  }

  private fun startLocation() {
    if (listener != null) return
    val granted = ContextCompat.checkSelfPermission(reactContext, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
    if (!granted) return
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

  @ReactMethod
  fun start(title: String, text: String) {
    val intent = Intent(reactContext, NavigationService::class.java)
      .putExtra(NavigationService.EXTRA_TITLE, title)
      .putExtra(NavigationService.EXTRA_TEXT, text)
    try {
      ContextCompat.startForegroundService(reactContext, intent)
    } catch (e: Exception) {
      android.util.Log.w("NavigationNotification", "could not start foreground service: ${e.message}")
    }
    startLocation()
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
    NavigationService.update(reactContext, title, text)
  }

  @ReactMethod
  fun stop() {
    stopLocation()
    reactContext.stopService(Intent(reactContext, NavigationService::class.java))
  }

  // Required by RCTDeviceEventEmitter-style modules that JS may attach to.
  @ReactMethod fun addListener(eventName: String) {}
  @ReactMethod fun removeListeners(count: Int) {}

  override fun invalidate() {
    stopLocation()
    super.invalidate()
  }
}
