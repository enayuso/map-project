package com.belizemap

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

class SpeechPackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
    if (name == "SpeechModule") SpeechModule(reactContext) else null

  override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
    mapOf(
      "SpeechModule" to ReactModuleInfo(
        "SpeechModule", "SpeechModule",
        canOverrideExistingModule = false, needsEagerInit = false, isCxxModule = false, isTurboModule = false,
      )
    )
  }
}
