package com.belizemap

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

class NavigationPackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
    when (name) {
      "NavigationNotificationModule" -> NavigationNotificationModule(reactContext)
      "WidgetDataModule" -> WidgetDataModule(reactContext)
      "MapPerformanceModule" -> MapPerformanceModule(reactContext)
      else -> null
    }

  override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
    mapOf(
      "NavigationNotificationModule" to ReactModuleInfo(
        "NavigationNotificationModule", "NavigationNotificationModule",
        canOverrideExistingModule = false, needsEagerInit = false, isCxxModule = false, isTurboModule = false,
      ),
      "WidgetDataModule" to ReactModuleInfo(
        "WidgetDataModule", "WidgetDataModule",
        canOverrideExistingModule = false, needsEagerInit = false, isCxxModule = false, isTurboModule = false,
      ),
      "MapPerformanceModule" to ReactModuleInfo(
        "MapPerformanceModule", "MapPerformanceModule",
        canOverrideExistingModule = false, needsEagerInit = false, isCxxModule = false, isTurboModule = false,
      )
    )
  }
}
