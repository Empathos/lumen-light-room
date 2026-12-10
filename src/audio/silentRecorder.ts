/**
 * Phase 1 shared-mic silent audio capture scaffold.
 * Buffers room audio locally while the agent listens silently (TTS muted),
 * and supports optional 3-second speaker voice check-in clips for real-name
 * attribution during buffered diarization.
 */

export interface RecordedAudioBuffer {
  blob: Blob
  mimeType: string
  durationMs: number
}

export class SilentRoomRecorder {
  private recorder: MediaRecorder | null = null
  private stream: MediaStream | null = null
  private chunks: BlobPart[] = []
  private startedAt = 0

  async start(): Promise<void> {
    if (this.recorder && this.recorder.state === 'recording') return
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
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
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = null
    this.recorder = null
    this.chunks = []
  }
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
