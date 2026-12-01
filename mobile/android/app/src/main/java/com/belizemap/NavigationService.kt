package com.belizemap

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder

/**
 * Foreground service that exists only while something needs location with the app out of sight:
 * turn-by-turn navigation and/or live location sharing (the same approach Kakao Map and Naver Map
 * use: a persistent "sharing your location" notification instead of silent background tracking).
 *
 * Why: measured on the emulator — once the app leaves the foreground, Android marks its
 * location request inactive ("(inactive)", no new fixes) and spoken guidance goes silent.
 * A foreground service of type `location`, started while the app is visible, keeps the
 * app's location updates and speech alive with the screen locked or another app in front,
 * and the ongoing notification is the Android counterpart of the iOS Live Activity (next
 * turn + ETA). It does no location work itself; it only keeps the process in the
 * foreground-service state. No ACCESS_BACKGROUND_LOCATION is needed because it is started
 * from a visible app ("while in use").
 */
class NavigationService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP_SHARING) {
      // The "Stop sharing" notification button: the module ends the share and tells JS.
      onStopSharingHook?.invoke()
      return START_NOT_STICKY
    }
    val title = intent?.getStringExtra(EXTRA_TITLE) ?: lastTitle
    val text = intent?.getStringExtra(EXTRA_TEXT) ?: lastText
    lastTitle = title; lastText = text
    ensureChannel(this)
    val sharingOnly = intent?.getBooleanExtra(EXTRA_SHARING, false) ?: lastSharingOnly
    lastSharingOnly = sharingOnly
    val notification = build(this, title, text, sharingOnly)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
    running = true
    return START_NOT_STICKY
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    // The app was swiped away from recents: stop GPS and the notification, don't linger.
    onTaskRemovedHook?.invoke()
    stopSelf()
    super.onTaskRemoved(rootIntent)
  }

  override fun onDestroy() {
    running = false
    super.onDestroy()
  }

  companion object {
    const val CHANNEL_ID = "navigation"
    const val NOTIFICATION_ID = 4201
    const val EXTRA_TITLE = "title"
    const val EXTRA_TEXT = "text"
    const val EXTRA_SHARING = "sharing"
    const val ACTION_STOP_SHARING = "com.belizemap.STOP_SHARING"
    @Volatile var running = false
    @Volatile var onTaskRemovedHook: (() -> Unit)? = null
    @Volatile var onStopSharingHook: (() -> Unit)? = null
    /** Localized by JS (the app language can differ from the device language). */
    @Volatile var stopLabel: String? = null
    private var lastSharingOnly = false
    private var lastTitle = ""
    private var lastText = ""

    fun ensureChannel(context: Context) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (nm.getNotificationChannel(CHANNEL_ID) == null) {
          // Low importance: no sound or heads-up — voice guidance is the audible part.
          val channel = NotificationChannel(CHANNEL_ID, "Navigation", NotificationManager.IMPORTANCE_LOW)
          channel.description = "Next turn and arrival time while navigating"
          nm.createNotificationChannel(channel)
        }
      }
    }

    fun build(context: Context, title: String, text: String, sharingOnly: Boolean = false): Notification {
      val open = Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
      val pending = PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
      val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(context, CHANNEL_ID) else Notification.Builder(context)
      if (sharingOnly) {
        // Sharing has no turn to show, so give the user the control that matters: stop, right here.
        val stop = Intent(context, NavigationService::class.java).setAction(ACTION_STOP_SHARING)
        val stopPending = PendingIntent.getService(context, 1, stop, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        builder.addAction(Notification.Action.Builder(null, stopLabel ?: context.getString(R.string.stop_sharing), stopPending).build())
      } else {
        builder.setStyle(Notification.BigTextStyle().bigText(text))
      }
      return builder
        .setSmallIcon(if (sharingOnly) android.R.drawable.ic_menu_mylocation else android.R.drawable.ic_menu_directions)
        .setContentTitle(title)
        .setContentText(text)
        .setContentIntent(pending)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setCategory(if (sharingOnly) Notification.CATEGORY_SERVICE else Notification.CATEGORY_NAVIGATION)
        .setVisibility(Notification.VISIBILITY_PUBLIC)
        .build()
    }

    fun update(context: Context, title: String, text: String, sharingOnly: Boolean = false) {
      lastTitle = title; lastText = text; lastSharingOnly = sharingOnly
      if (!running) return
      val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      nm.notify(NOTIFICATION_ID, build(context, title, text, sharingOnly))
    }
  }
}
