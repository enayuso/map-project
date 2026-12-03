import CoreLocation
import UIKit
import Foundation
import React

/// Location that keeps flowing with the app in the background, for turn-by-turn navigation and
/// live location sharing — the iOS counterpart of Android's NavigationService/NavigationNotificationModule.
/// Kakao Map and Naver Map do the same: a background-location session, with iOS showing its own
/// blue "using your location" indicator instead of a notification. Fixes are delivered to JS as
/// "NavLocation" events (same payload as Android). The session runs only while at least one reason
/// ("navigation", "sharing") is active, and is released as soon as none is.
@objc(BackgroundLocationModule)
class BackgroundLocationModule: RCTEventEmitter, CLLocationManagerDelegate {
  private let manager = CLLocationManager()
  private var reasons = Set<String>()
  private var hasListeners = false
  private var permissionRequests: [RCTPromiseResolveBlock] = []
  // Live-share upload, done natively (not from a JS timer) so it keeps going whatever the JS runtime is doing.
  private var shareUrl: URL?
  private var shareOwnerToken: String?
  private var lastPush = Date.distantPast
  private let pushInterval: TimeInterval = 15

  override init() {
    super.init()
    DispatchQueue.main.async {
      self.manager.delegate = self
      self.manager.pausesLocationUpdatesAutomatically = false
      self.manager.activityType = .automotiveNavigation
    }
  }

  @objc override static func requiresMainQueueSetup() -> Bool { true }
  override func supportedEvents() -> [String]! { ["NavLocation", "SharingStopRequested"] }
  override func startObserving() { hasListeners = true }
  override func stopObserving() { hasListeners = false }

  private var hasPreciseLocation: Bool {
    let status = manager.authorizationStatus
    return (status == .authorizedAlways || status == .authorizedWhenInUse)
      && manager.accuracyAuthorization == .fullAccuracy
  }

  @objc(authorizePreciseLocation:resolver:rejecter:)
  func authorizePreciseLocation(_ prompt: Bool, resolver resolve: @escaping RCTPromiseResolveBlock,
                                rejecter _: RCTPromiseRejectBlock) {
    DispatchQueue.main.async {
      guard prompt, self.manager.authorizationStatus == .notDetermined else {
        resolve(self.hasPreciseLocation)
        return
      }
      self.permissionRequests.append(resolve)
      if self.permissionRequests.count == 1 {
        self.manager.requestWhenInUseAuthorization()
      }
    }
  }

  @objc(start:)
  func start(_ reason: String) {
    DispatchQueue.main.async {
      self.reasons.insert(reason)
      self.apply()
    }
  }

  /// Keeps the screen on while navigating; released when navigation ends.
  @objc(setKeepAwake:)
  func setKeepAwake(_ on: Bool) {
    DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = on }
  }

  @objc(stop:)
  func stop(_ reason: String) {
    DispatchQueue.main.async {
      self.reasons.remove(reason)
      self.apply()
    }
  }

  /// Starts a background-location session that also uploads the position to `url` (PUT {lat, lon}) every 15 s.
  @objc(startSharing:ownerToken:)
  func startSharing(_ url: String, ownerToken: String) {
    DispatchQueue.main.async {
      self.shareUrl = URL(string: url)
      self.shareOwnerToken = ownerToken
      self.lastPush = Date()
      self.reasons.insert("sharing")
      self.apply()
    }
  }

  @objc(stopSharing)
  func stopSharing() {
    DispatchQueue.main.async {
      self.shareUrl = nil
      self.shareOwnerToken = nil
      self.reasons.remove("sharing")
      self.apply()
    }
  }

  private func push(_ l: CLLocation) {
    let now = Date()
    let age = now.timeIntervalSince(l.timestamp)
    guard let url = shareUrl, let ownerToken = shareOwnerToken,
          now.timeIntervalSince(lastPush) >= pushInterval,
          age >= 0, age < 30, l.horizontalAccuracy >= 0, l.horizontalAccuracy <= 100 else { return }
    lastPush = now
    var req = URLRequest(url: url, timeoutInterval: 8)
    req.httpMethod = "PUT"
    req.setValue(ownerToken, forHTTPHeaderField: "X-Share-Owner-Token")
    req.setValue("application/json", forHTTPHeaderField: "Content-Type")
    req.httpBody = try? JSONSerialization.data(withJSONObject: ["lat": l.coordinate.latitude, "lon": l.coordinate.longitude])
    // 429 / network errors: simply retried at the next interval; a 404 means the share ended.
    URLSession.shared.dataTask(with: req) { [weak self] _, response, _ in
      if (response as? HTTPURLResponse)?.statusCode == 404 {
        DispatchQueue.main.async {
          guard let self = self, self.shareUrl == url, self.shareOwnerToken == ownerToken else { return }
          self.shareUrl = nil
          self.shareOwnerToken = nil
          self.reasons.remove("sharing")
          self.apply()
          if self.hasListeners { self.sendEvent(withName: "SharingStopRequested", body: nil) }
        }
      }
    }.resume()
  }

  /// Navigation wants the best fixes; a share only needs ~10 m and saves battery.
  private func apply() {
    guard !reasons.isEmpty, hasPreciseLocation else {
      manager.stopUpdatingLocation()
      manager.allowsBackgroundLocationUpdates = false
      manager.showsBackgroundLocationIndicator = false
      return
    }
    manager.desiredAccuracy = reasons.contains("navigation") ? kCLLocationAccuracyBestForNavigation : kCLLocationAccuracyNearestTenMeters
    manager.distanceFilter = reasons.contains("navigation") ? kCLDistanceFilterNone : 10
    manager.allowsBackgroundLocationUpdates = true
    manager.showsBackgroundLocationIndicator = true
    manager.startUpdatingLocation()
  }

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    guard hasPreciseLocation, let l = locations.last else { return }
    push(l)
    guard hasListeners else { return }
    sendEvent(withName: "NavLocation", body: [
      "lat": l.coordinate.latitude,
      "lon": l.coordinate.longitude,
      "accuracy": l.horizontalAccuracy >= 0 ? l.horizontalAccuracy : -1,
      "speed": l.speed >= 0 ? l.speed : -1,
      "bearing": l.course >= 0 ? l.course : -1,
      "time": l.timestamp.timeIntervalSince1970 * 1000,
    ])
  }

  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    if manager.authorizationStatus != .notDetermined {
      let pending = permissionRequests
      permissionRequests.removeAll()
      pending.forEach { $0(hasPreciseLocation) }
    }
    if !reasons.isEmpty { apply() }
  }

  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    NSLog("BackgroundLocation error: \(error.localizedDescription)")
  }
}
