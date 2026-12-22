let audio
let wake

export async function unlockAlerts() {
  try {
    const Context = window.AudioContext ?? window.webkitAudioContext
    if (!Context) return false
    if (!audio || audio.state === 'closed') audio = new Context()
    if (audio.state !== 'running') {
      // A blocked resume can stay pending until another user gesture.
      let timeout
      try {
        await Promise.race([audio.resume(), new Promise(resolve => { timeout = setTimeout(resolve, 1500) })])
      } finally {
        clearTimeout(timeout)
      }
    }
    return audio.state === 'running'
  } catch { return false }
}

export async function testAlert(settings) {
  if (settings.mute) return 'Sound is muted. Untick “Mute sounds and speech” to hear the test.'
  if (settings.volume === 0) return 'Volume is at zero. Turn it up to hear the test.'
  await unlockAlerts()
  // Preview once without changing the preference for automatic alerts.
  const result = playAlert({ ...settings, alertEnabled:true },'Kitchen alert test.')
  if (!result.chime) return result.speech
    ? 'The chime is unavailable. Trying speech only.'
    : 'Couldn’t play the test. Check that this tab can play sound, then try again.'
  return settings.alertEnabled ? 'Playing the test alert.' : 'Playing a test. Choose Enable alerts for reminders.'
}

export function playAlert(settings, message) {
  const result = { chime:false, speech:false }
  if (!settings.alertEnabled || settings.mute || settings.volume === 0 || document.hidden) return result
  if (audio?.state === 'running') {
    try {
      for (const [index,frequency] of [523.25,659.25,783.99].entries()) {
        const start = audio.currentTime + index * 0.105
        const oscillator = audio.createOscillator()
        const volume = audio.createGain()
        oscillator.frequency.value = frequency
        volume.gain.setValueAtTime(0.001,start)
        volume.gain.exponentialRampToValueAtTime(Math.max(0.001,settings.volume * 0.22),start + 0.025)
        volume.gain.exponentialRampToValueAtTime(0.001,start + 0.24)
        oscillator.connect(volume).connect(audio.destination)
        oscillator.start(start)
        oscillator.stop(start + 0.25)
      }
      result.chime = true
    } catch { /* Speech and on-screen alerts can still work. */ }
  }
  if (settings.speech && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window) {
    try {
      const utterance = new SpeechSynthesisUtterance(message)
      utterance.lang = 'en-GB'
      utterance.volume = settings.volume
      utterance.voice = window.speechSynthesis.getVoices().find(voice => voice.voiceURI === settings.voice) ?? null
      window.speechSynthesis.cancel()
      window.speechSynthesis.speak(utterance)
      result.speech = true
    } catch { /* Visual alerts remain available. */ }
  }
  return result
}

export async function keepAwake(enabled, notify) {
  if (!enabled) {
    if (wake && !wake.released) await wake.release()
    notify('Keep awake is off.')
    return
  }
  if (document.hidden) return
  if (wake && !wake.released) return
  try {
    wake = await navigator.wakeLock.request('screen')
    notify('Screen wake lock active.')
    wake.addEventListener('release', () => notify('Wake lock released. Keep the screen on manually if needed.'), { once:true })
  } catch {
    notify('Wake lock unavailable. On iOS/iPadOS, keep the app visible and adjust Auto-Lock manually.')
  }
}
