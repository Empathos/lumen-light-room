/**
 * Phase 1 shared-mic silent audio capture (Slice 1.1 / LR-007).
 * Buffers room audio locally while the agent listens silently (TTS muted),
 * emits a real-time RMS volume meter, and supports optional 3-second speaker
 * voice check-in clips for real-name attribution during buffered diarization.
 */

export interface RecordedAudioBuffer {
  blob: Blob
  mimeType: string
  durationMs: number
}

export class SilentRoomRecorder {
  private recorder: MediaRecorder | null = null
  private stream: MediaStream | null = null
  private audioCtx: AudioContext | null = null
  private meterTimer: number | null = null
  private chunks: BlobPart[] = []
  private startedAt = 0

  async start(onLevel?: (level: number) => void): Promise<void> {
    if (this.recorder && this.recorder.state === 'recording') return
    // Prefer real hardware microphones over virtual/dead default devices (Lumen Light GAP-004)
    let preferredDeviceId: string | undefined
    try {
      const devices = await navigator.mediaDevices.enumerateDevices()
      const audioInputs = devices.filter((d) => d.kind === 'audioinput' && d.deviceId)
      const realMic = audioInputs.find(
        (d) => d.label && !/virtual|cable|vb-audio|stereo mix/i.test(d.label),
      )
      preferredDeviceId = realMic?.deviceId
    } catch {
      /* ignore enumeration errors before permission grant */
    }
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        ...(preferredDeviceId ? { deviceId: { ideal: preferredDeviceId } } : {}),
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    })
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : 'audio/webm'
    this.chunks = []
    this.startedAt = Date.now()
    this.recorder = new MediaRecorder(this.stream, { mimeType })
    this.recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) this.chunks.push(ev.data)
    }
    this.recorder.start(500)

    if (onLevel && typeof AudioContext !== 'undefined') {
      try {
        const ctx = new AudioContext()
        const src = ctx.createMediaStreamSource(this.stream)
        const analyser = ctx.createAnalyser()
        analyser.fftSize = 512
        src.connect(analyser)
        const buf = new Uint8Array(analyser.fftSize)
        this.audioCtx = ctx
        this.meterTimer = window.setInterval(() => {
          analyser.getByteTimeDomainData(buf)
          let sum = 0
          for (let i = 0; i < buf.length; i++) {
            const v = (buf[i] - 128) / 128
            sum += v * v
          }
          const rms = Math.sqrt(sum / buf.length)
          onLevel(Math.min(1, rms * 3.5))
        }, 80)
      } catch {
        /* non-fatal if AudioContext is restricted */
      }
    }
  }

  async stop(): Promise<RecordedAudioBuffer | null> {
    const rec = this.recorder
    if (!rec) return null
    return new Promise((resolve) => {
      rec.onstop = () => {
        const mimeType = rec.mimeType || 'audio/webm'
        const blob = new Blob(this.chunks, { type: mimeType })
        const durationMs = Math.max(0, Date.now() - this.startedAt)
        this.cleanup()
        resolve({ blob, mimeType, durationMs })
      }
      rec.stop()
    })
  }

  isRecording(): boolean {
    return this.recorder?.state === 'recording'
  }

  private cleanup(): void {
    if (this.meterTimer !== null) {
      window.clearInterval(this.meterTimer)
      this.meterTimer = null
    }
    if (this.audioCtx) {
      void this.audioCtx.close()
      this.audioCtx = null
    }
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = null
    this.recorder = null
    this.chunks = []
  }
}

/** Captures a short voice check-in clip (default 3s) for real-name speaker attribution. */
export async function recordEnrollmentClip(
  durationMs = 3000,
): Promise<{ audioBase64: string; mimeType: string }> {
  const rec = new SilentRoomRecorder()
  await rec.start()
  await new Promise((resolve) => setTimeout(resolve, durationMs))
  const audio = await rec.stop()
  if (!audio) throw new Error('Enrollment recording did not produce audio.')
  const audioBase64 = await blobToBase64(audio.blob)
  return { audioBase64, mimeType: audio.mimeType }
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer()
  const bytes = new Uint8Array(buf)
  let binary = ''
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary)
}
