import UIKit
import React
import React_RCTAppDelegate
import ReactAppDependencyProvider
import CoreSpotlight
import OSLog

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
  private let launchStarted = ProcessInfo.processInfo.systemUptime
  private var mapLaunchRecorded = false
  private let mapLogger = Logger(subsystem: "com.belizemap", category: "MapPerformance")

  func recordFirstUsableMap() {
    guard !mapLaunchRecorded else { return }
    mapLaunchRecorded = true
    let milliseconds = Int((ProcessInfo.processInfo.systemUptime - launchStarted) * 1_000)
    mapLogger.notice("firstUsableMapMs=\(milliseconds, privacy: .public)")
  }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  private var reactNativeDelegate: ReactNativeDelegate?
  private var reactNativeFactory: RCTReactNativeFactory?

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene else { return }

    // Queue a Spotlight selection before React Native reads pending selections.
    connectionOptions.userActivities.forEach(handleSpotlightActivity)
    let initialURL = connectionOptions.urlContexts.first?.url
      ?? connectionOptions.userActivities.first { $0.activityType == NSUserActivityTypeBrowsingWeb }?.webpageURL
    let launchOptions: [UIApplication.LaunchOptionsKey: Any]? = initialURL.map { [.url: $0] }

    let delegate = ReactNativeDelegate()
    delegate.dependencyProvider = RCTAppDependencyProvider()
    let factory = RCTReactNativeFactory(delegate: delegate)

    reactNativeDelegate = delegate
    reactNativeFactory = factory

    let window = UIWindow(windowScene: windowScene)
    window.backgroundColor = .systemBackground
    self.window = window

    factory.startReactNative(
      withModuleName: "BelizeMap",
      in: window,
      launchOptions: launchOptions
    )
  }

  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    for context in URLContexts {
      _ = RCTLinkingManager.application(UIApplication.shared, open: context.url, options: [:])
    }
  }

  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    handleSpotlightActivity(userActivity)
    if userActivity.activityType == NSUserActivityTypeBrowsingWeb, let url = userActivity.webpageURL {
      _ = RCTLinkingManager.application(UIApplication.shared, open: url, options: [:])
    }
  }

  private func handleSpotlightActivity(_ userActivity: NSUserActivity) {
    guard userActivity.activityType == CSSearchableItemActionType,
      let itemId = userActivity.userInfo?[CSSearchableItemActivityIdentifier] as? String else { return }
    SpotlightModule.handleContinuation(itemId: itemId)
  }
}

@objc(MapPerformanceModule)
final class MapPerformanceModule: NSObject {
  @objc static func requiresMainQueueSetup() -> Bool { false }

  @objc func recordFirstUsableMap() {
    DispatchQueue.main.async {
      (UIApplication.shared.delegate as? AppDelegate)?.recordFirstUsableMap()
    }
  }
}

class ReactNativeDelegate: RCTDefaultReactNativeFactoryDelegate {
  override func sourceURL(for bridge: RCTBridge) -> URL? {
    self.bundleURL()
  }

  override func bundleURL() -> URL? {
#if DEBUG
    RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: "index")
#else
    Bundle.main.url(forResource: "main", withExtension: "jsbundle")
#endif
  }
}
