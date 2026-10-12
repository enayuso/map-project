import AVFoundation
import Foundation
import React

/// Spoken turn-by-turn instructions via AVSpeechSynthesizer — free, instant
/// and offline (see docs/research/16-next-features-2026-10.md for why not a
/// network voice). Mirrors android/.../SpeechModule.kt: speak() resolves when
/// the utterance finishes. The audio session is configured as a navigation
/// prompt (`.voicePrompt` + `.duckOthers`) so music/podcasts duck, and are
/// restored when speech ends.
@objc(SpeechModule)
class SpeechModule: NSObject, AVSpeechSynthesizerDelegate, AVAudioPlayerDelegate {
  private var audioPlayer: AVAudioPlayer?
  private var audioResolve: RCTPromiseResolveBlock?
  private let synthesizer = AVSpeechSynthesizer()
  private var pending: [ObjectIdentifier: (RCTPromiseResolveBlock, RCTPromiseRejectBlock)] = [:]

  override init() {
    super.init()
    synthesizer.delegate = self
  }

  @objc static func requiresMainQueueSetup() -> Bool { false }

  @objc(isAvailable:resolver:rejecter:)
  func isAvailable(_ language: String, resolver resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    resolve(AVSpeechSynthesisVoice(language: language) != nil)
  }

  @objc(speak:language:rate:resolver:rejecter:)
  func speak(_ text: String, language: String, rate: Double, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.main.async {
      // A newer instruction replaces a stale one still being spoken.
      if self.synthesizer.isSpeaking {
        self.synthesizer.stopSpeaking(at: .immediate)
      }
      let session = AVAudioSession.sharedInstance()
      try? session.setCategory(.playback, mode: .voicePrompt, options: [.duckOthers, .interruptSpokenAudioAndMixWithOthers])
      try? session.setActive(true)

      // Never speak in a different language than asked for (Spanish text read by an English voice is
      // unintelligible): reject, and the JS side mutes and tells the user how to install a voice.
      guard let voice = AVSpeechSynthesisVoice(language: language) else {
        reject("LANG_UNAVAILABLE", "No installed voice for \(language)", nil)
        return
      }
      let utterance = AVSpeechUtterance(string: text)
      utterance.voice = voice
      // AVSpeechUtterance.rate: 0.0...1.0 with ~0.5 as the default pace; map 1.0 -> default.
      utterance.rate = Float(max(0.1, min(1.0, Double(AVSpeechUtteranceDefaultSpeechRate) * rate)))
      self.pending[ObjectIdentifier(utterance)] = (resolve, reject)
      NSLog("Speech start")
      self.synthesizer.speak(utterance)
    }
  }

  /// Plays base64-encoded audio (e.g. the backend's cloud-TTS mp3); resolves true when it finishes.
  @objc(playAudio:resolver:rejecter:)
  func playAudio(_ base64: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    guard let data = Data(base64Encoded: base64) else { reject("PLAY_FAILED", "invalid audio data", nil); return }
    DispatchQueue.main.async {
      do {
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playback, mode: .voicePrompt, options: [.duckOthers, .interruptSpokenAudioAndMixWithOthers])
        try session.setActive(true)
        let player = try AVAudioPlayer(data: data)
        player.delegate = self
        self.audioPlayer = player
        self.audioResolve = resolve
        NSLog("Audio start")
        player.play()
      } catch {
        reject("PLAY_FAILED", error.localizedDescription, error)
      }
    }
  }

  func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
    NSLog("Audio done")
    audioResolve?(flag)
    audioResolve = nil
    audioPlayer = nil
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }

  @objc func stop() {
    DispatchQueue.main.async {
      self.audioPlayer?.stop()
      self.audioResolve?(false)
      self.audioResolve = nil
      self.audioPlayer = nil
      self.synthesizer.stopSpeaking(at: .immediate)
    }
  }

  private func finish(_ utterance: AVSpeechUtterance, completed: Bool) {
    if let (resolve, _) = pending.removeValue(forKey: ObjectIdentifier(utterance)) {
      resolve(completed)
    }
    if pending.isEmpty {
      try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
  }

  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
    NSLog("Speech done")
    finish(utterance, completed: true)
  }

  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
    finish(utterance, completed: false)
  }
}
