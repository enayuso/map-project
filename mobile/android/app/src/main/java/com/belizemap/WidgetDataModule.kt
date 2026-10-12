package com.belizemap

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap

/**
 * Same name and payload shape as iOS's WidgetDataModule, so the JS side is shared: the app pushes
 * weather + favorites here, they are stored in SharedPreferences and the widget redraws. Also
 * owns the launcher shortcuts (the Android analogue of Spotlight) and the "add widget" request.
 */
class WidgetDataModule(private val reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

  override fun getName() = "WidgetDataModule"

  @ReactMethod
  fun updateWidgetData(update: ReadableMap) {
    val e = reactContext.getSharedPreferences(BelizeWidgetProvider.PREFS, Context.MODE_PRIVATE).edit()
    // Only overwrite what the app actually sent: on a fresh launch favorites arrive before the
    // weather has loaded, and blanking the last good weather would leave the widget empty.
    for ((key, field) in listOf("emoji" to "weatherEmoji", "label" to "weatherLabel", "temp" to "tempDisplay")) {
      val v = if (update.hasKey(field)) update.getString(field) else null
      if (!v.isNullOrEmpty()) e.putString(key, v)
    }
    if (update.hasKey("favorites")) {
      val favs = update.getArray("favorites")
      for (i in 0 until 3) {
        val name = if (favs != null && i < favs.size()) favs.getMap(i)?.getString("name") ?: "" else ""
        e.putString("fav$i", name)
      }
    }
    e.putLong("updatedAt", System.currentTimeMillis())
    e.apply()
    BelizeWidgetProvider.refreshAll(reactContext)
  }

  /** Asks the launcher to pin the widget (API 26+); resolves whether the request could be made. */
  @ReactMethod
  fun requestPinWidget(promise: Promise) {
    try {
      val manager = AppWidgetManager.getInstance(reactContext)
      if (!manager.isRequestPinAppWidgetSupported) { promise.resolve(false); return }
      promise.resolve(manager.requestPinAppWidget(ComponentName(reactContext, BelizeWidgetProvider::class.java), null, null))
    } catch (e: Exception) {
      promise.resolve(false)
    }
  }

  /**
   * Dynamic launcher shortcuts for Home/Work/favorites. Each item is {id, label, uri}; the uri is
   * a belizemap:// deep link that carries only an id (JS looks the place up itself).
   */
  @ReactMethod
  fun setShortcuts(items: ReadableArray) {
    try {
      val list = ArrayList<ShortcutInfoCompat>()
      for (i in 0 until minOf(items.size(), ShortcutManagerCompat.getMaxShortcutCountPerActivity(reactContext) - 2)) {
        val m = items.getMap(i) ?: continue
        val id = m.getString("id") ?: continue
        val label = m.getString("label") ?: continue
        val uri = m.getString("uri") ?: continue
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(uri), reactContext, MainActivity::class.java)
        list.add(
          ShortcutInfoCompat.Builder(reactContext, id)
            .setShortLabel(label)
            .setLongLabel(label)
            .setIcon(IconCompat.createWithResource(reactContext, R.mipmap.ic_launcher))
            .setIntent(intent)
            .build(),
        )
      }
      ShortcutManagerCompat.setDynamicShortcuts(reactContext, list)
    } catch (e: Exception) {
      android.util.Log.w("WidgetData", "could not set shortcuts: ${e.message}")
    }
  }
}
