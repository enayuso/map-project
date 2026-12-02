package com.belizemap

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.text.format.DateUtils
import android.widget.RemoteViews

/**
 * Home-screen widget: current weather + up to three saved places, the Android counterpart of the
 * iOS BelizeMapHomeWidget. It fetches nothing itself — the app pushes data through
 * WidgetDataModule whenever weather/favorites change — and it shows when that data was last
 * updated so stale weather is never presented as current.
 */
class BelizeWidgetProvider : AppWidgetProvider() {

  override fun onUpdate(context: Context, manager: AppWidgetManager, appWidgetIds: IntArray) {
    for (id in appWidgetIds) manager.updateAppWidget(id, build(context))
  }

  companion object {
    const val PREFS = "belize_widget"

    fun refreshAll(context: Context) {
      val manager = AppWidgetManager.getInstance(context)
      val ids = manager.getAppWidgetIds(ComponentName(context, BelizeWidgetProvider::class.java))
      for (id in ids) manager.updateAppWidget(id, build(context))
    }

    private fun build(context: Context): RemoteViews {
      val views = RemoteViews(context.packageName, R.layout.widget_belize)
      val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      val updatedAt = p.getLong("updatedAt", 0L)
      if (updatedAt == 0L) {
        views.setTextViewText(R.id.widget_weather, "BelizeMap")
        views.setTextViewText(R.id.widget_label, context.getString(R.string.widget_empty))
        for (id in intArrayOf(R.id.widget_fav1, R.id.widget_fav2, R.id.widget_fav3)) views.setTextViewText(id, "")
        views.setTextViewText(R.id.widget_updated, "")
      } else {
        val temp = p.getString("temp", "") ?: ""
        val label = p.getString("label", "").orEmpty()
        views.setTextViewText(R.id.widget_weather, listOf(temp, label).filter { it.isNotBlank() }.joinToString(" · "))
        views.setTextViewText(R.id.widget_label, p.getString("label", "") ?: "")
        val ids = intArrayOf(R.id.widget_fav1, R.id.widget_fav2, R.id.widget_fav3)
        for (i in ids.indices) {
          val name = p.getString("fav$i", "") ?: ""
          views.setTextViewText(ids[i], name)
        }
        views.setTextViewText(
          R.id.widget_updated,
          DateUtils.getRelativeTimeSpanString(updatedAt, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS).toString(),
        )
      }
      val open = Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      val pending = PendingIntent.getActivity(context, 1, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
      views.setOnClickPendingIntent(R.id.widget_root, pending)
      return views
    }
  }
}
