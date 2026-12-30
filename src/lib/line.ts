import liff from '@line/liff'

export const isLiffConfigured = Boolean(
  (import.meta.env.VITE_LIFF_ID as string | undefined)?.trim(),
)

/** localhost / 127.0.0.1 無法當 LIFF Endpoint */
export function isLocalDevHost(): boolean {
  if (typeof window === 'undefined') return false
  const host = window.location.hostname
  return host === 'localhost' || host === '127.0.0.1'
}

/** 本機不走 LIFF */
export const isLiffUsable = isLiffConfigured && !isLocalDevHost()

function appBaseUrl(): string {
  const base = import.meta.env.BASE_URL || '/'
  const origin = window.location.origin
  const path = base.endsWith('/') ? base : `${base}/`
  return `${origin}${path}`
}

/** 只在已登入時取資料；未登入不自動跳轉 */
export async function fetchLineProfileIfLoggedIn(): Promise<{
  userId: string
  displayName: string
} | null> {
  const liffId = (import.meta.env.VITE_LIFF_ID as string | undefined)?.trim()
  if (!liffId || isLocalDevHost()) return null

  await liff.init({ liffId })
  if (!liff.isLoggedIn()) return null

  const profile = await liff.getProfile()
  return {
    userId: profile.userId,
    displayName: profile.displayName,
  }
}

export async function startLineLogin(): Promise<void> {
  const liffId = (import.meta.env.VITE_LIFF_ID as string | undefined)?.trim()
  if (isLocalDevHost()) return
  if (!liffId) throw new Error('尚未設定 LINE 登入')
  await liff.init({ liffId })
  if (!liff.isLoggedIn()) {
    liff.login({ redirectUri: appBaseUrl() })
  }
}

export function lineAccessToken(): string {
  if (!isLiffUsable) return ''
  try {
    return liff.getAccessToken() ?? ''
  } catch {
    return ''
  }
}
