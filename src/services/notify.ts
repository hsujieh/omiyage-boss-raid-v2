import { lineAccessToken } from '../lib/line'

const NOTIFY_URL = (import.meta.env.VITE_NOTIFY_URL ?? '').trim().replace(/\/$/, '')

export const isNotifyConfigured = Boolean(NOTIFY_URL)

async function call(path: string): Promise<Response> {
  const token = lineAccessToken()
  if (!NOTIFY_URL || !token) throw new Error('請在正式站用 LINE 登入後再試')
  return fetch(`${NOTIFY_URL}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    keepalive: true,
  })
}

/** 請後端檢查這次變動是否影響已鎖定的分團；失敗不影響存檔 */
export function notifyChange() {
  if (!NOTIFY_URL || !lineAccessToken()) return
  call('/notify').catch((e) => console.warn('通知送出失敗', e))
}

export async function sendTestNotice() {
  const res = await call('/test')
  if (res.status === 429) throw new Error('今天的通知已達上限')
  if (!res.ok) throw new Error('測試通知發送失敗，請稍後再試')
}
