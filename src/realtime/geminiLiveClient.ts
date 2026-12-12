/**
 * Browser WebSocket client for two-way Google Gemini Live native audio +
 * conversational flowchart diagramming (ADR-0003 / ADR-0013 pattern).
 *
 * Streams 16 kHz PCM16 mic audio up via AudioWorklet and plays 24 kHz PCM16
 * Lumen voice audio down with gapless scheduling and instant barge-in.
 */

export type LiveConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error'

export interface GeminiLiveCallbacks {
  onStatusChange?: (status: LiveConnectionStatus, detail?: string) => void
  onUserTranscript?: (text: string) => void
  onAssistantTranscript?: (text: string) => void
  onMicLevel?: (level: number) => void
  onToolCall: (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>> | Record<string, unknown>
  onError?: (message: string) => void
}

interface LiveServerMessage {
  setupComplete?: Record<string, unknown>
  serverContent?: {
    modelTurn?: { parts?: { text?: string; inlineData?: { mimeType?: string; data?: string } }[] }
    turnComplete?: boolean
    interrupted?: boolean
    inputTranscription?: { text?: string }
    outputTranscription?: { text?: string }
  }
  toolCall?: { functionCalls?: { id?: string; name?: string; args?: Record<string, unknown> }[] }
  error?: { message?: string }
}

const LIVE_WS_PATH =
  '/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained'
const INPUT_SAMPLE_RATE = 16000
const OUTPUT_SAMPLE_RATE = 24000
const MIC_CHUNK_SAMPLES = 2048

function liveWsUrl(accessToken: string): string {
  const query = `?access_token=${encodeURIComponent(accessToken)}`
  if (import.meta.env.DEV) {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws'
    return `${proto}://${location.host}/live-ws${LIVE_WS_PATH}${query}`
  }
  return `wss://generativelanguage.googleapis.com${LIVE_WS_PATH}${query}`
}

const CAPTURE_WORKLET_SRC = `
class LumenPcmCapture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.chunks = []
    this.length = 0
  }
  process(inputs) {
    const channel = inputs[0] && inputs[0][0]
    if (channel) {
      let sum = 0
      const pcm = new Int16Array(channel.length)
      for (let i = 0; i < channel.length; i++) {
        const s = Math.max(-1, Math.min(1, channel[i]))
        sum += s * s
        pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff
      }
      this.chunks.push(pcm)
      this.length += pcm.length
      if (this.length >= ${MIC_CHUNK_SAMPLES}) {
        const merged = new Int16Array(this.length)
        let offset = 0
        for (const c of this.chunks) {
          merged.set(c, offset)
          offset += c.length
        }
        const rms = Math.sqrt(sum / channel.length)
        this.chunks = []
        this.length = 0
        this.port.postMessage({ buffer: merged.buffer, rms }, [merged.buffer])
      }
    }
    return true
  }
}
registerProcessor('lumen-pcm-capture', LumenPcmCapture)
`

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}

export class GeminiLiveRoomClient {
  private ws?: WebSocket
  private status: LiveConnectionStatus = 'disconnected'
  private micStream?: MediaStream
  private micCtx?: AudioContext
  private playCtx?: AudioContext
  private playNextTime = 0
  private playingSources = new Set<AudioBufferSourceNode>()
  private userTranscript = ''
  private assistantTranscript = ''

  constructor(private readonly callbacks: GeminiLiveCallbacks) {}

  getStatus(): LiveConnectionStatus {
    return this.status
  }

  private setStatus(status: LiveConnectionStatus, detail?: string): void {
    this.status = status
    this.callbacks.onStatusChange?.(status, detail)
  }

  async connect(): Promise<void> {
    if (this.status === 'connecting' || this.status === 'connected') return
    this.setStatus('connecting')

    try {
      const tokenRes = await fetch('/api/live-token', { method: 'POST' })
      const tokenText = await tokenRes.text()
      if (!tokenRes.ok) {
        throw new Error(`Token request failed (${tokenRes.status}): ${tokenText}`)
      }
      const { accessToken, setup } = JSON.parse(tokenText) as {
        accessToken?: string
        setup?: Record<string, unknown>
      }
      if (!accessToken || !setup) {
        throw new Error('Server token response missing accessToken or setup.')
      }

      this.playCtx = new AudioContext({ sampleRate: OUTPUT_SAMPLE_RATE })
      if (this.playCtx.state === 'suspended') {
        await this.playCtx.resume()
      }
      this.playNextTime = 0

      const ws = new WebSocket(liveWsUrl(accessToken))
      this.ws = ws

      ws.addEventListener('open', () => {
        this.send({ setup })
      })
      ws.addEventListener('message', (e: MessageEvent) => {
        void this.receive(e.data as string | Blob)
      })
      ws.addEventListener('error', () => {
        this.callbacks.onError?.('WebSocket connection error.')
      })
      ws.addEventListener('close', (e: CloseEvent) => {
        if (this.status !== 'connecting' && this.status !== 'connected') return
        const detail = `close ${e.code}${e.reason ? `: ${e.reason}` : ''}`
        if (e.code !== 1000) {
          this.callbacks.onError?.(`Live voice ended (${detail})`)
        }
        this.cleanup()
        this.setStatus(e.code === 1000 ? 'disconnected' : 'error', detail)
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      this.cleanup()
      this.setStatus('error', msg)
      this.callbacks.onError?.(msg)
    }
  }

  /** Sends a typed message into the active live voice conversation. */
  sendText(text: string): boolean {
    const trimmed = text.trim()
    if (!trimmed || !this.isOpen()) return false
    this.send({
      clientContent: {
        turns: [{ role: 'user', parts: [{ text: trimmed }] }],
        turnComplete: true,
      },
    })
    return true
  }

  /** Injects silent context (e.g. a newly recognized hand-drawn sketch) without forcing a reply. */
  injectSilentContext(text: string): void {
    if (!text.trim() || !this.isOpen()) return
    this.send({
      clientContent: {
        turns: [{ role: 'user', parts: [{ text }] }],
        turnComplete: false,
      },
    })
  }

  disconnect(): void {
    this.cleanup()
    this.setStatus('disconnected')
  }

  private isOpen(): boolean {
    return Boolean(this.ws && this.ws.readyState === WebSocket.OPEN)
  }

  private send(payload: Record<string, unknown>): void {
    if (!this.isOpen() || !this.ws) return
    this.ws.send(JSON.stringify(payload))
  }

  private async receive(data: string | Blob): Promise<void> {
    const raw = typeof data === 'string' ? data : await data.text()
    let msg: LiveServerMessage
    try {
      msg = JSON.parse(raw) as LiveServerMessage
    } catch {
      return
    }

    if (msg.setupComplete) {
      this.setStatus('connected')
      void this.startMic()
      return
    }

    if (msg.toolCall?.functionCalls && msg.toolCall.functionCalls.length > 0) {
      const responses = await Promise.all(
        msg.toolCall.functionCalls.map(async (call) => {
          const id = call.id || ''
          const name = call.name || ''
          let result: Record<string, unknown> = { ok: true }
          try {
            result = await this.callbacks.onToolCall(name, call.args ?? {})
          } catch (err) {
            result = { ok: false, error: err instanceof Error ? err.message : String(err) }
          }
          return { id, name, response: result }
        }),
      )
      this.send({ toolResponse: { functionResponses: responses } })
      return
    }

    const content = msg.serverContent
    if (!content) {
      if (msg.error?.message) this.callbacks.onError?.(msg.error.message)
      return
    }

    if (content.interrupted) {
      this.flushPlayback()
      this.emitAssistantTranscript()
      return
    }

    if (content.inputTranscription?.text) {
      this.userTranscript += content.inputTranscription.text
    }
    if (content.outputTranscription?.text) {
      this.emitUserTranscript()
      this.assistantTranscript += content.outputTranscription.text
    }

    for (const part of content.modelTurn?.parts ?? []) {
      const inline = part.inlineData
      if (inline?.data && (inline.mimeType ?? '').startsWith('audio/pcm')) {
        this.emitUserTranscript()
        this.playAudioChunk(inline.data, inline.mimeType)
      }
    }

    if (content.turnComplete) {
      this.emitUserTranscript()
      this.emitAssistantTranscript()
    }
  }

  private emitUserTranscript(): void {
    const text = this.userTranscript.trim()
    this.userTranscript = ''
    if (text) this.callbacks.onUserTranscript?.(text)
  }

  private emitAssistantTranscript(): void {
    const text = this.assistantTranscript.trim()
    this.assistantTranscript = ''
    if (text) this.callbacks.onAssistantTranscript?.(text)
  }

  private async startMic(): Promise<void> {
    try {
      let preferredDeviceId: string | undefined
      try {
        const devices = await navigator.mediaDevices.enumerateDevices()
        const realMic = devices.find(
          (d) =>
            d.kind === 'audioinput' &&
            d.deviceId &&
            d.label &&
            !/virtual|cable|vb-audio|stereo mix/i.test(d.label),
        )
        preferredDeviceId = realMic?.deviceId
      } catch {
        /* ignore before permission */
      }

      const mic = await navigator.mediaDevices.getUserMedia({
        audio: {
          ...(preferredDeviceId ? { deviceId: { ideal: preferredDeviceId } } : {}),
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      })
      this.micStream = mic

      const ctx = new AudioContext({ sampleRate: INPUT_SAMPLE_RATE })
      this.micCtx = ctx
      const workletUrl = URL.createObjectURL(
        new Blob([CAPTURE_WORKLET_SRC], { type: 'application/javascript' }),
      )
      try {
        await ctx.audioWorklet.addModule(workletUrl)
      } finally {
        URL.revokeObjectURL(workletUrl)
      }

      const source = ctx.createMediaStreamSource(mic)
      const capture = new AudioWorkletNode(ctx, 'lumen-pcm-capture')
      capture.port.onmessage = (e: MessageEvent<{ buffer: ArrayBuffer; rms: number }>) => {
        if (!this.isOpen()) return
        this.callbacks.onMicLevel?.(Math.min(1, e.data.rms * 4))
        this.send({
          realtimeInput: {
            audio: {
              data: toBase64(e.data.buffer),
              mimeType: `audio/pcm;rate=${INPUT_SAMPLE_RATE}`,
            },
          },
        })
      }
      source.connect(capture)

      const sink = ctx.createGain()
      sink.gain.value = 0
      capture.connect(sink)
      sink.connect(ctx.destination)
    } catch (err) {
      this.callbacks.onError?.(
        `Microphone unavailable: ${err instanceof Error ? err.message : String(err)}`,
      )
    }
  }

  private playAudioChunk(b64: string, mimeType?: string): void {
    const ctx = this.playCtx
    if (!ctx) return
    try {
      if (ctx.state === 'suspended') void ctx.resume()
      const rate = Number(mimeType?.match(/rate=(\d+)/)?.[1]) || OUTPUT_SAMPLE_RATE
      const binary = atob(b64)
      const byteLen = binary.length
      const bytes = new Uint8Array(byteLen)
      for (let i = 0; i < byteLen; i++) bytes[i] = binary.charCodeAt(i)

      const sampleCount = Math.floor(byteLen / 2)
      if (sampleCount === 0) return
      const view = new DataView(bytes.buffer)
      const samples = new Float32Array(sampleCount)
      for (let i = 0; i < sampleCount; i++) {
        samples[i] = view.getInt16(i * 2, true) / 32768
      }

      const buffer = ctx.createBuffer(1, sampleCount, rate)
      buffer.copyToChannel(samples, 0)
      const source = ctx.createBufferSource()
      source.buffer = buffer
      source.connect(ctx.destination)
      this.playingSources.add(source)
      source.onended = () => this.playingSources.delete(source)

      const startAt = Math.max(ctx.currentTime, this.playNextTime)
      source.start(startAt)
      this.playNextTime = startAt + buffer.duration
    } catch {
      /* drop malformed chunk */
    }
  }

  private flushPlayback(): void {
    for (const source of this.playingSources) {
      try {
        source.stop()
      } catch {
        /* already stopped */
      }
    }
    this.playingSources.clear()
    this.playNextTime = 0
  }

  private cleanup(): void {
    this.flushPlayback()
    this.callbacks.onMicLevel?.(0)
    this.micStream?.getTracks().forEach((t) => t.stop())
    this.micStream = undefined
    if (this.micCtx) {
      void this.micCtx.close().catch(() => {})
      this.micCtx = undefined
    }
    if (this.playCtx) {
      void this.playCtx.close().catch(() => {})
      this.playCtx = undefined
    }
    if (this.ws) {
      const ws = this.ws
      this.ws = undefined
      try {
        ws.close(1000)
      } catch {
        /* noop */
      }
    }
    this.userTranscript = ''
    this.assistantTranscript = ''
  }
}
