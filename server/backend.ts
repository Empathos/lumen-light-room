/**
 * Framework-agnostic server handlers for Lumen Light Room (SPEC S3).
 * Wired locally by server/devPlugin.ts and portable to Netlify/Edge functions.
 * All provider keys live strictly server-side.
 */

export interface RoomServerEnv {
  GEMINI_API_KEY?: string
  GEMINI_LIVE_MODEL?: string
  GEMINI_DIARIZE_MODEL?: string
  GEMINI_FLOWCHART_MODEL?: string
  LIVEKIT_URL?: string
  LIVEKIT_API_KEY?: string
  LIVEKIT_API_SECRET?: string
  SPEECHMATICS_API_KEY?: string
}

export interface ApiResponse {
  status: number
  body: Record<string, unknown>
}

export function handleHealth(env: RoomServerEnv): ApiResponse {
  return {
    status: 200,
    body: {
      ok: true,
      service: 'lumen-light-room',
      phase1Ready: Boolean(env.GEMINI_API_KEY),
      phase2Ready: Boolean(
        env.LIVEKIT_URL && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET && env.SPEECHMATICS_API_KEY,
      ),
    },
  }
}

export async function handleLiveToken(env: RoomServerEnv): Promise<ApiResponse> {
  if (!env.GEMINI_API_KEY) {
    return { status: 500, body: { error: 'GEMINI_API_KEY is not configured on the server.' } }
  }
  return {
    status: 501,
    body: {
      error: 'Scaffold stub (Phase 1 Slice 1.4): Gemini Live ephemeral token minting pending build.',
    },
  }
}

export async function handleDiarize(
  env: RoomServerEnv,
  _payload: Record<string, unknown>,
): Promise<ApiResponse> {
  if (!env.GEMINI_API_KEY) {
    return { status: 500, body: { error: 'GEMINI_API_KEY is not configured on the server.' } }
  }
  return {
    status: 501,
    body: {
      error:
        'Scaffold stub (Phase 1 Slice 1.2): Google buffered diarization (/api/diarize) pending build.',
    },
  }
}

export async function handleGenerateFlowchart(
  env: RoomServerEnv,
  _payload: Record<string, unknown>,
): Promise<ApiResponse> {
  if (!env.GEMINI_API_KEY) {
    return { status: 500, body: { error: 'GEMINI_API_KEY is not configured on the server.' } }
  }
  return {
    status: 501,
    body: {
      error:
        'Scaffold stub (Phase 1 Slice 1.3): Structured speaker flowchart generator pending build.',
    },
  }
}

export async function handleDescribeImage(
  env: RoomServerEnv,
  _payload: Record<string, unknown>,
): Promise<ApiResponse> {
  if (!env.GEMINI_API_KEY) {
    return { status: 500, body: { error: 'GEMINI_API_KEY is not configured on the server.' } }
  }
  return {
    status: 501,
    body: {
      error:
        'Scaffold stub (Phase 1 Slice 1.5): Delegated sketch vision recognition (/api/image/describe) pending build.',
    },
  }
}
