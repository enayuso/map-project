package com.belizemap

import android.os.SystemClock
import android.util.Log
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

class MainActivity : ReactActivity() {
  private val launchStarted = SystemClock.elapsedRealtime()
  private var mapLaunchRecorded = false

  fun recordFirstUsableMap() {
    if (mapLaunchRecorded) return
    mapLaunchRecorded = true
    Log.i("MapPerformance", "firstUsableMapMs=${SystemClock.elapsedRealtime() - launchStarted}")
    reportFullyDrawn()
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "BelizeMap"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)
}
