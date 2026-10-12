package com.belizemap

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.util.Base64
import java.io.File
import android.os.Build
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap

/**
 * Spoken turn-by-turn instructions via the phone's own TextToSpeech engine —
 * free, instant and offline (a network voice per instruction would add latency
 * and fail without signal; see docs/research/16-next-features-2026-10.md).
 *
 * speak() resolves when the utterance finishes (or rejects with a reason),
 * which is also how it's verified on an emulator launched with -no-audio:
 * logcat shows "Speech start/done" without anything being heard.
 * Navigation-guidance audio focus ducks music/podcasts instead of pausing them.
 */
class SpeechModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private var tts: TextToSpeech? = null
  private var ready = false
  private var initStarted = false
  private val pending = ConcurrentHashMap<String, Promise>()
  private var focusRequest: AudioFocusRequest? = null
  private val audioManager get() = reactContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager

  override fun getName() = "SpeechModule"

  /** TextToSpeech initializes asynchronously and can end up with no engine at all. */
  private fun ensureEngine(onReady: (Boolean) -> Unit) {
    if (ready) { onReady(true); return }
    if (initStarted) { // init in flight: poll briefly rather than queue callbacks
      Thread {
        var waited = 0
        while (!ready && waited < 3000) { Thread.sleep(100); waited += 100 }
        onReady(ready)
      }.start()
      return
    }
    initStarted = true
    tts = TextToSpeech(reactContext.applicationContext) { status ->
      ready = status == TextToSpeech.SUCCESS
      if (ready) {
        tts?.setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build()
        )
        tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
          override fun onStart(id: String) { android.util.Log.i("SpeechModule", "Speech start $id") }
          override fun onDone(id: String) {
            android.util.Log.i("SpeechModule", "Speech done $id")
            abandonFocus(); pending.remove(id)?.resolve(true)
          }
          @Deprecated("required override") override fun onError(id: String) {
            android.util.Log.w("SpeechModule", "Speech error $id")
            abandonFocus(); pending.remove(id)?.reject("SPEECH_ERROR", "utterance failed")
          }
        })
      } else {
        initStarted = false // allow a later retry
      }
      onReady(ready)
    }
  }

  private fun requestFocus() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
        .setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build()
        ).build()
      focusRequest = req
      audioManager.requestAudioFocus(req)
    }
  }

  private fun abandonFocus() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      focusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
    }
  }

  /** Whether an engine exists and has voice data for [language] (BCP-47, e.g. "es-ES"). */
  @ReactMethod
  fun isAvailable(language: String, promise: Promise) {
    ensureEngine { ok ->
      if (!ok) { promise.resolve(false); return@ensureEngine }
      val r = tts?.isLanguageAvailable(Locale.forLanguageTag(language)) ?: TextToSpeech.LANG_NOT_SUPPORTED
      promise.resolve(r >= TextToSpeech.LANG_AVAILABLE)
    }
  }

  @ReactMethod
  fun speak(text: String, language: String, rate: Double, promise: Promise) {
    ensureEngine { ok ->
      val engine = tts
      if (!ok || engine == null) { promise.reject("NO_ENGINE", "No text-to-speech engine available"); return@ensureEngine }
      val locale = Locale.forLanguageTag(language)
      // Never speak in a *different* voice than asked for: Spanish text read by an English voice
      // is unintelligible, which is worse than silence. LANG_MISSING_DATA (-1) and
      // LANG_NOT_SUPPORTED (-2) both count as unavailable. The JS side mutes and tells the user.
      if (engine.isLanguageAvailable(locale) < TextToSpeech.LANG_AVAILABLE) {
        promise.reject("LANG_UNAVAILABLE", "No installed voice for $language"); return@ensureEngine
      }
      engine.language = locale
      engine.setSpeechRate(rate.toFloat())
      val id = "u${System.nanoTime()}"
      pending[id] = promise
      requestFocus()
      // QUEUE_FLUSH: a newer instruction replaces a stale one still being spoken.
      if (engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, id) != TextToSpeech.SUCCESS) {
        pending.remove(id); abandonFocus(); promise.reject("SPEAK_FAILED", "speak() was refused")
      }
    }
  }

  private var player: MediaPlayer? = null

  /** Plays base64-encoded audio (e.g. the backend's cloud-TTS mp3). Resolves true when it finishes. */
  @ReactMethod
  fun playAudio(base64: String, promise: Promise) {
    try {
      val file = File(reactContext.cacheDir, "tts_${System.nanoTime()}.mp3")
      file.writeBytes(Base64.decode(base64, Base64.DEFAULT))
      player?.release()
      val mp = MediaPlayer()
      player = mp
      mp.setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
          .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
          .build()
      )
      mp.setDataSource(file.absolutePath)
      mp.setOnCompletionListener {
        android.util.Log.i("SpeechModule", "Audio done")
        it.release(); player = null; file.delete(); abandonFocus(); promise.resolve(true)
      }
      mp.setOnErrorListener { p, _, _ ->
        p.release(); player = null; file.delete(); abandonFocus(); promise.reject("PLAY_FAILED", "audio playback failed"); true
      }
      mp.setOnPreparedListener { requestFocus(); android.util.Log.i("SpeechModule", "Audio start"); it.start() }
      mp.prepareAsync()
    } catch (e: Exception) {
      promise.reject("PLAY_FAILED", e.message)
    }
  }

  @ReactMethod
  fun stop() {
    player?.release(); player = null
    tts?.stop()
    abandonFocus()
    pending.values.forEach { it.resolve(false) }
    pending.clear()
  }

  override fun invalidate() {
    tts?.shutdown(); tts = null; ready = false; initStarted = false
    super.invalidate()
  }
}
