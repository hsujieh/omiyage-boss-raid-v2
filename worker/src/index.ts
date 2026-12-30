import { DurableObject } from 'cloudflare:workers'
import { openWeekIds } from '../../src/lib/week'
import { decodeFields, freshChanges, readPlan, weekMessage, type Sent } from './changes'

interface Env {
  NOTIFIER: DurableObjectNamespace<Notifier>
  LINE_CHANNEL_ACCESS_TOKEN: string
  FIREBASE_PROJECT_ID: string
  GUILD_ID: string
  LIFF_ID: string
  ADMIN_USER_ID: string
  ALLOWED_ORIGIN: string
}

/** 等一下再發，把同一個人連續的修改合成一則 */
const DELAY_MS = 60_000
const MAX_WAIT_MS = 180_000
/** 免費額度每月 200 則，限制每日上限避免被灌爆 */
const DAILY_LIMIT = 20

async function lineUserId(token: string, channelId: string): Promise<string | null> {
  if (!token) return null
  const check = await fetch(`https://api.line.me/oauth2/v2.1/verify?access_token=${encodeURIComponent(token)}`)
  if (!check.ok) return null
  const info = (await check.json()) as { client_id?: string; expires_in?: number }
  if (info.client_id !== channelId || !info.expires_in) return null
  const res = await fetch('https://api.line.me/v2/profile', { headers: { Authorization: `Bearer ${token}` } })
  if (!res.ok) return null
  return ((await res.json()) as { userId?: string }).userId ?? null
}

async function push(env: Env, text: string) {
  const res = await fetch('https://api.line.me/v2/bot/message/push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.LINE_CHANNEL_ACCESS_TOKEN}` },
    body: JSON.stringify({ to: env.ADMIN_USER_ID, messages: [{ type: 'text', text: text.slice(0, 4900) }] }),
  })
  if (!res.ok) throw new Error(`LINE push ${res.status}: ${await res.text()}`)
}

async function readDoc(env: Env, path: string): Promise<Record<string, unknown> | null> {
  const url = `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents/guilds/${env.GUILD_ID}/${path}`
  const res = await fetch(url)
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`Firestore ${res.status}`)
  return decodeFields(((await res.json()) as { fields?: Record<string, any> }).fields)
}

interface Pending {
  since: number
  accounts: string[]
  tries: number
}

export class Notifier extends DurableObject<Env> {
  async enqueue(accountId: string) {
    const now = Date.now()
    const p = (await this.ctx.storage.get<Pending>('pending')) ?? { since: now, accounts: [], tries: 0 }
    if (!p.accounts.includes(accountId)) p.accounts.push(accountId)
    await this.ctx.storage.put('pending', p)
    await this.ctx.storage.setAlarm(Math.min(now + DELAY_MS, p.since + MAX_WAIT_MS))
  }

  async test() {
    if (!(await this.takeQuota())) return false
    await push(this.env, '【OMIYAGE】測試通知：LINE 通知已經接通。分團鎖定後有人變動，會在這裡提醒你。')
    return true
  }

  private async takeQuota() {
    const day = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
    const q = await this.ctx.storage.get<{ day: string; n: number }>('quota')
    const n = q?.day === day ? q.n : 0
    if (n >= DAILY_LIMIT) return false
    await this.ctx.storage.put('quota', { day, n: n + 1 })
    return true
  }

  async alarm() {
    const p = await this.ctx.storage.get<Pending>('pending')
    if (!p) return
    await this.ctx.storage.delete('pending')
    try {
      await this.flush(p.accounts)
    } catch (e) {
      console.error(e)
      if (p.tries >= 2) return
      const next = await this.ctx.storage.get<Pending>('pending')
      await this.ctx.storage.put('pending', {
        since: Date.now(),
        accounts: [...new Set([...p.accounts, ...(next?.accounts ?? [])])],
        tries: p.tries + 1,
      })
      await this.ctx.storage.setAlarm(Date.now() + DELAY_MS)
    }
  }

  private async flush(accounts: string[]) {
    const weeks = openWeekIds()
    const stored = await this.ctx.storage.list<Sent>({ prefix: 'sent:' })
    const stale = [...stored.keys()].filter((k) => !weeks.includes(k.split(':')[1]))
    if (stale.length) await this.ctx.storage.delete(stale)

    const parts: string[] = []
    const updates: Record<string, Sent> = {}
    for (const week of weeks) {
      const plan = readPlan(await readDoc(this.env, `weeks/${week}`))
      if (!plan) continue
      const lines: string[] = []
      for (const acc of accounts) {
        const key = `sent:${week}:${acc}`
        const signup = await readDoc(this.env, `weeks/${week}/signups/${encodeURIComponent(acc)}`)
        const r = freshChanges(plan, acc, signup, stored.get(key))
        lines.push(...r.lines)
        updates[key] = r.sent
      }
      if (lines.length) parts.push(weekMessage(week, lines, this.env.LIFF_ID))
    }
    if (parts.length && (await this.takeQuota())) await push(this.env, parts.join('\n\n'))
    for (const [k, v] of Object.entries(updates)) await this.ctx.storage.put(k, v)
  }
}

export default {
  async fetch(req, env): Promise<Response> {
    const cors = {
      'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    }
    const reply = (status: number, body: object = {}) => Response.json(body, { status, headers: cors })
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    const { pathname } = new URL(req.url)
    if (req.method !== 'POST' || (pathname !== '/notify' && pathname !== '/test')) return reply(404)

    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '')
    const userId = await lineUserId(token, env.LIFF_ID.split('-')[0])
    if (!userId) return reply(401, { error: 'unauthorized' })

    const notifier = env.NOTIFIER.get(env.NOTIFIER.idFromName('main'))
    if (pathname === '/test') {
      if (userId !== env.ADMIN_USER_ID) return reply(403, { error: 'forbidden' })
      try {
        return (await notifier.test()) ? reply(200, { ok: true }) : reply(429, { error: 'limit' })
      } catch (e) {
        console.error(e)
        return reply(502, { error: 'push failed' })
      }
    }
    await notifier.enqueue(`line:${userId}`)
    return reply(202, { ok: true })
  },
} satisfies ExportedHandler<Env>
