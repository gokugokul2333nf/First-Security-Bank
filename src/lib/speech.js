import { useCallback, useEffect, useRef, useState } from 'react'

/*
 * Context recognition (module 1 in the report): browser speech-to-text, plus
 * text-to-speech so the assistant can talk back. Both degrade gracefully where
 * the browser lacks support.
 */

function getRecognitionCtor() {
  if (typeof window === 'undefined') return null
  return window.SpeechRecognition || window.webkitSpeechRecognition || null
}

const ERRORS = {
  'not-allowed': 'Microphone access was blocked. Allow it in your browser settings to speak.',
  'service-not-allowed': 'Speech recognition is not allowed in this browser.',
  'no-speech': "I didn't hear anything. Tap the mic and try again.",
  'audio-capture': 'No microphone was found.',
  network: 'Speech recognition needs an internet connection.',
}

export function useSpeechRecognition({ lang = 'en-IN', onFinal, onError } = {}) {
  const Ctor = getRecognitionCtor()
  const supported = Boolean(Ctor)
  const [listening, setListening] = useState(false)
  const [interim, setInterim] = useState('')
  const recRef = useRef(null)
  const handlers = useRef({ onFinal, onError })

  useEffect(() => {
    handlers.current = { onFinal, onError }
  }, [onFinal, onError])

  const stop = useCallback(() => {
    recRef.current?.stop()
  }, [])

  const start = useCallback(() => {
    if (!Ctor || recRef.current) return
    const rec = new Ctor()
    rec.lang = lang
    rec.interimResults = true
    rec.continuous = false
    rec.maxAlternatives = 1

    let finalText = ''
    let error = null

    rec.onresult = (e) => {
      let partial = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]
        if (r.isFinal) finalText += r[0].transcript
        else partial += r[0].transcript
      }
      setInterim((finalText + partial).trim())
    }
    rec.onerror = (e) => {
      error = e.error
    }
    rec.onend = () => {
      recRef.current = null
      setListening(false)
      setInterim('')
      const text = finalText.trim()
      if (text) handlers.current.onFinal?.(text)
      else if (error && error !== 'aborted') handlers.current.onError?.(ERRORS[error] ?? 'Speech recognition stopped unexpectedly.')
    }

    recRef.current = rec
    setListening(true)
    try {
      rec.start()
    } catch {
      recRef.current = null
      setListening(false)
      handlers.current.onError?.('Could not start the microphone.')
    }
  }, [Ctor, lang])

  useEffect(
    () => () => {
      const rec = recRef.current
      if (rec) {
        rec.onend = null
        rec.onresult = null
        rec.onerror = null
        rec.abort()
        recRef.current = null
      }
    },
    [],
  )

  return { supported, listening, interim, start, stop }
}

export function useSpeechSynthesis() {
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window
  const [speaking, setSpeaking] = useState(false)
  const safety = useRef(null)

  const cancel = useCallback(() => {
    if (!supported) return
    clearTimeout(safety.current)
    window.speechSynthesis.cancel()
    setSpeaking(false)
  }, [supported])

  const speak = useCallback(
    (text, lang = 'en-IN') => {
      if (!supported || !text) return
      clearTimeout(safety.current)
      window.speechSynthesis.cancel()
      const clean = text.replace(/•/g, '').replace(/₹/g, lang === 'ta-IN' ? 'ரூபாய் ' : 'rupees ')
      const u = new SpeechSynthesisUtterance(clean)
      u.lang = lang
      u.rate = 1
      // Use a voice for the language when the device has one; otherwise the browser picks.
      const voices = window.speechSynthesis.getVoices()
      const voice = voices.find((v) => v.lang === lang) ?? voices.find((v) => v.lang.startsWith(lang.slice(0, 2))) ?? null
      if (voice) u.voice = voice
      const done = () => {
        clearTimeout(safety.current)
        setSpeaking(false)
      }
      u.onstart = () => setSpeaking(true)
      u.onend = done
      u.onerror = done
      setSpeaking(true)
      // Some browsers never fire onend; stop the animation after a sensible time.
      safety.current = setTimeout(done, 2500 + clean.length * 85)
      window.speechSynthesis.speak(u)
    },
    [supported],
  )

  useEffect(
    () => () => {
      clearTimeout(safety.current)
      if (supported) window.speechSynthesis.cancel()
    },
    [supported],
  )

  return { supported, speaking, speak, cancel }
}
