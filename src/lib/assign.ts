import type { Member, SlotKey } from '../types'
import { BOSSES, bossMaxSize, isBossEnabled, type BossId } from './bosses'
import { DAYS, HOURS, allSlots, normalizeSlot } from './slots'

export interface TeamMember {
  member: Member
  /** 0 表示手動排進沒選的王 */
  rank: number
  /** 這是該角色用突襲卷參加的第二團 */
  extra: boolean
}

export interface Team {
  boss: BossId
  slot: SlotKey
  maxSize: number
  members: TeamMember[]
}

export interface Assignment {
  teams: Team[]
  unassigned: { member: Member; reason: string }[]
  /** 勾了突襲卷、有第一團但這次沒用到突襲卷的角色 */
  unusedExtra: Member[]
}

const SLOTS = allSlots()
const SLOT_INDEX = new Map(SLOTS.map((s, i) => [s, i]))
const CELLS = DAYS.length * HOURS.length
let MAX = BOSSES.map((b) => bossMaxSize(b.id))
const BOSS_INDEX = new Map<BossId, number>(BOSSES.map((b, i) => [b.id, i]))

/** 有隊友的加分高過志願差距：第一志願沒人一起打時改排有隊友的備案 */
const GROUPED = 20
/** 同分時團數越少越好 */
const TEAM_COST = 0.2
const EPS = 1e-6

/** 第一、二、三志願 5、3、2 分，之後 1 分 */
function rankPoints(rank: number): number {
  return [5, 3, 2][rank - 1] ?? 1
}

interface Player {
  m: Member
  acc: number
  /** 有空的小時格，由早到晚 */
  cells: number[]
  /** 該小時格是否選半點 */
  half: Map<number, boolean>
  /** 依志願排序的王 */
  bosses: number[]
  rank: Map<number, number>
  weight: number
}

const keyOf = (boss: number, cell: number) => boss * CELLS + cell
const bossOf = (key: number) => Math.floor(key / CELLS)
const cellOf = (key: number) => key % CELLS

function buildPlayers(members: Member[]): Player[] {
  const accounts = new Map<string, number>()
  return [...members]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((m) => {
      const accKey = m.accountId || m.id
      if (!accounts.has(accKey)) accounts.set(accKey, accounts.size)
      const half = new Map<number, boolean>()
      for (const raw of m.availability) {
        const i = SLOT_INDEX.get(normalizeSlot(raw))
        if (i === undefined) continue
        const cell = i >> 1
        // 選整點的人也能參加同一小時半點開打的團
        half.set(cell, (half.get(cell) ?? true) && i % 2 === 1)
      }
      const bosses = m.bosses.flatMap((b) => {
        const i = isBossEnabled(b) ? BOSS_INDEX.get(b) : undefined
        return i === undefined ? [] : [i]
      })
      return {
        m,
        acc: accounts.get(accKey)!,
        cells: [...half.keys()].sort((a, b) => a - b),
        half,
        bosses,
        rank: new Map(bosses.map((b, i) => [b, i + 1])),
        // 空檔少的人在平手時優先
        weight: 1 + 0.001 / (1 + half.size),
      }
    })
}

function bucketScore(key: number, n: number): number {
  if (n <= 0) return 0
  return (n >= 2 ? GROUPED * n : 0) - TEAM_COST * Math.ceil(n / MAX[bossOf(key)])
}

function pref(pl: Player, key: number): number {
  return rankPoints(pl.rank.get(bossOf(key))!) * pl.weight
}

class Board {
  seat: number[]
  count = new Map<number, number>()
  /** 帳號在某小時格被誰佔用 */
  busy = new Map<number, number>()

  readonly players: Player[]

  constructor(players: Player[]) {
    this.players = players
    this.seat = players.map(() => -1)
  }

  clone(): Board {
    const b = new Board(this.players)
    b.seat = this.seat.slice()
    b.count = new Map(this.count)
    b.busy = new Map(this.busy)
    return b
  }

  n(key: number) {
    return this.count.get(key) ?? 0
  }

  holder(p: number, cell: number) {
    return this.busy.get(this.players[p].acc * CELLS + cell)
  }

  put(p: number, key: number) {
    this.seat[p] = key
    this.count.set(key, this.n(key) + 1)
    this.busy.set(this.players[p].acc * CELLS + cellOf(key), p)
  }

  take(p: number) {
    const key = this.seat[p]
    if (key < 0) return
    this.seat[p] = -1
    this.count.set(key, this.n(key) - 1)
    this.busy.delete(this.players[p].acc * CELLS + cellOf(key))
  }

  score(): number {
    let s = 0
    for (const [key, n] of this.count) s += bucketScore(key, n)
    this.seat.forEach((key, p) => {
      if (key >= 0) s += pref(this.players[p], key)
    })
    return s
  }

  moveDelta(p: number, to: number): number {
    const from = this.seat[p]
    const pl = this.players[p]
    const a = this.n(from)
    const b = this.n(to)
    return (
      bucketScore(from, a - 1) - bucketScore(from, a) +
      bucketScore(to, b + 1) - bucketScore(to, b) +
      pref(pl, to) - pref(pl, from)
    )
  }
}

/** 同一帳號的角色各配一個不重複的小時格，讓最多角色有位置 */
function matchCells(board: Board, list: number[]): Map<number, number> {
  const owner = new Map<number, number>()
  const visit = (p: number, seen: Set<number>): boolean => {
    for (const cell of board.players[p].cells) {
      if (seen.has(cell) || board.holder(p, cell) !== undefined) continue
      seen.add(cell)
      const other = owner.get(cell)
      if (other === undefined || visit(other, seen)) {
        owner.set(cell, p)
        return true
      }
    }
    return false
  }
  const order = [...list].sort(
    (a, b) => board.players[a].cells.length - board.players[b].cells.length || a - b,
  )
  for (const p of order) visit(p, new Set())
  return new Map([...owner].map(([cell, p]) => [p, cell]))
}

/** 套用一組移動，分數變高才保留 */
function tryMoves(board: Board, moves: [number, number][]): boolean {
  const before = moves.map(([p]) => [p, board.seat[p]] as [number, number])
  const touched = new Set<number>()
  let delta = 0
  const shift = (p: number, key: number, dir: 1 | -1) => {
    const n = board.n(key)
    delta += bucketScore(key, n + dir) - bucketScore(key, n) + dir * pref(board.players[p], key)
    if (dir > 0) board.put(p, key)
    else board.take(p)
  }
  for (const [p, key] of before) shift(p, key, -1)
  let ok = true
  for (const [p, key] of moves) {
    const slot = board.players[p].acc * CELLS + cellOf(key)
    if (touched.has(slot) || board.busy.has(slot)) {
      ok = false
      break
    }
    touched.add(slot)
  }
  if (ok) {
    for (const [p, key] of moves) shift(p, key, 1)
    if (delta > EPS) return true
    for (const [p, key] of moves) shift(p, key, -1)
  }
  for (const [p, key] of before) board.put(p, key)
  return false
}

function optimize(board: Board, active: number[]) {
  const { players } = board
  // 每個「王＋小時」可能來的人
  const pool = new Map<number, number[]>()
  for (const p of active) {
    for (const b of players[p].bosses) {
      for (const c of players[p].cells) {
        const key = keyOf(b, c)
        const list = pool.get(key)
        if (list) list.push(p)
        else pool.set(key, [p])
      }
    }
  }
  const keys = [...pool.keys()].sort((a, b) => pool.get(b)!.length - pool.get(a)!.length || a - b)

  const siblings = new Map<number, number[]>()
  for (const p of active) {
    const acc = players[p].acc
    siblings.set(acc, [...(siblings.get(acc) ?? []), p])
  }

  const free = (p: number, key: number) => {
    const h = board.holder(p, cellOf(key))
    return h === undefined || h === p
  }

  const single = () => {
    let changed = false
    for (const p of active) {
      let best = -1
      let gain = EPS
      for (const b of players[p].bosses) {
        for (const c of players[p].cells) {
          const key = keyOf(b, c)
          if (key === board.seat[p] || !free(p, key)) continue
          const d = board.moveDelta(p, key)
          if (d > gain) {
            gain = d
            best = key
          }
        }
      }
      if (best >= 0) {
        board.take(p)
        board.put(p, best)
        changed = true
      }
    }
    return changed
  }

  // 幾個人一起換到同一團，避免各自卡在單人團
  const gather = () => {
    let changed = false
    for (const key of keys) {
      const list = pool.get(key)!
      if (list.length + board.n(key) < 2) continue
      const seen = new Set<number>()
      const cands = list
        .filter((p) => board.seat[p] !== key && free(p, key))
        .map((p) => {
          const from = board.seat[p]
          return { p, from, v: pref(players[p], key) - pref(players[p], from) }
        })
        .sort((x, y) => y.v - x.v || x.p - y.p)
        .filter(({ p }) => {
          const acc = players[p].acc
          if (seen.has(acc)) return false
          seen.add(acc)
          return true
        })
      if (cands.length < 2) continue

      // 同一來源的人綁成一組，整團一起搬時才不會被拆散的損失擋住
      const units: (typeof cands)[] = []
      const bySource = new Map<number, typeof cands>()
      for (const c of cands) {
        const g = bySource.get(c.from)
        if (g) g.push(c)
        else bySource.set(c.from, [c])
      }
      for (const [from, g] of bySource) {
        const n = board.n(from)
        const keen = g.filter((c) => c.v > 0)
        if (g.length === n && n > 1) units.push(g)
        else if (keen.length > 1) units.push(keen)
        else for (const c of g) units.push([c])
      }
      const unitValue = (u: typeof cands) => {
        const n = board.n(u[0].from)
        return u.reduce((s, c) => s + c.v, 0) + bucketScore(u[0].from, n - u.length) - bucketScore(u[0].from, n)
      }
      const ordered = units
        .map((u) => ({ u, v: unitValue(u) }))
        .sort((x, y) => y.v / y.u.length - x.v / x.u.length || x.u[0].p - y.u[0].p)

      const base = board.n(key)
      const left = new Map<number, number>()
      const picked: number[] = []
      let bestLen = 0
      let bestGain = EPS
      let acc = 0
      for (const { u } of ordered) {
        for (const c of u) {
          const n = left.get(c.from) ?? board.n(c.from)
          acc += c.v + bucketScore(c.from, n - 1) - bucketScore(c.from, n)
          left.set(c.from, n - 1)
          picked.push(c.p)
          const g = acc + bucketScore(key, base + picked.length) - bucketScore(key, base)
          if (g > bestGain) {
            bestGain = g
            bestLen = picked.length
          }
        }
      }
      if (bestLen > 1 && tryMoves(board, picked.slice(0, bestLen).map((p) => [p, key]))) changed = true
    }
    return changed
  }

  // 同帳號的角色互相讓出時段
  const swap = () => {
    let changed = false
    for (const group of siblings.values()) {
      if (group.length < 2) continue
      for (const p of group) {
        for (const q of group) {
          if (p === q) continue
          const target = cellOf(board.seat[q])
          if (!players[p].half.has(target)) continue
          const options: number[] = []
          for (const b of players[q].bosses) {
            for (const c of players[q].cells) {
              if (c === target || !free(q, keyOf(b, c))) continue
              options.push(keyOf(b, c))
            }
          }
          const value = (k: number) =>
            bucketScore(k, board.n(k) + 1) - bucketScore(k, board.n(k)) + pref(players[q], k)
          options.sort((x, y) => value(y) - value(x) || x - y)
          outer: for (const b of players[p].bosses) {
            for (const k of options.slice(0, 6)) {
              if (tryMoves(board, [[p, keyOf(b, target)], [q, k]])) {
                changed = true
                break outer
              }
            }
          }
        }
      }
    }
    return changed
  }

  for (let i = 0; i < 20; i++) {
    const a = single()
    const b = gather()
    const c = swap()
    if (!a && !b && !c) break
  }
}

function solve(start: Board, list: number[]): Board {
  const { players } = start
  const byAcc = new Map<number, number[]>()
  for (const p of list) byAcc.set(players[p].acc, [...(byAcc.get(players[p].acc) ?? []), p])
  const cells = new Map<number, number>()
  for (const group of byAcc.values()) for (const [p, c] of matchCells(start, group)) cells.set(p, c)
  const active = [...cells.keys()].sort((a, b) => a - b)
  if (!active.length) return start

  // 兩種起點各算一次，取分數高的
  const popularity = new Map<number, number>()
  for (const p of active) {
    for (const b of players[p].bosses) {
      for (const c of players[p].cells) popularity.set(keyOf(b, c), (popularity.get(keyOf(b, c)) ?? 0) + 1)
    }
  }

  const first = start.clone()
  for (const p of active) first.put(p, keyOf(players[p].bosses[0], cells.get(p)!))

  const second = start.clone()
  for (const p of active) {
    const c = cells.get(p)!
    const val = (b: number) => {
      const k = keyOf(b, c)
      return (popularity.get(k) ?? 0) + start.n(k)
    }
    const b = [...players[p].bosses].sort((x, y) => val(y) - val(x))[0]
    second.put(p, keyOf(b, c))
  }

  optimize(first, active)
  optimize(second, active)
  return second.score() > first.score() + EPS ? second : first
}

interface Rescue {
  solo: number
  helper: number
  key: number
  value: number
}

/**
 * 突襲卷只當緩衝：有人落單時，才找一位有突襲卷的人多打一團陪他。
 * 先讓最多落單的人有隊友，再比志願分數。
 */
function rescueSolos(board: Board, seated: number[]): Map<number, number> {
  const { players } = board
  const extra = new Map<number, number>()
  const helpers = seated.filter((p) => players[p].m.raidTicket)
  if (!helpers.length) return extra

  const options: Rescue[][] = []
  for (const s of seated) {
    if (board.n(board.seat[s]) !== 1) continue
    const list: Rescue[] = []
    for (const h of helpers) {
      if (players[h].acc === players[s].acc) continue
      for (const b of players[s].bosses) {
        if (!players[h].rank.has(b)) continue
        for (const c of players[s].cells) {
          const key = keyOf(b, c)
          const holder = board.holder(s, c)
          if ((holder !== undefined && holder !== s) || board.holder(h, c) !== undefined) continue
          if (!players[h].half.has(c) || (key !== board.seat[s] && board.n(key) > 0)) continue
          // 以落單者的志願為主
          const value = pref(players[s], key) * 10 + pref(players[h], key) + (key === board.seat[s] ? 0.01 : 0)
          list.push({ solo: s, helper: h, key, value })
        }
      }
    }
    if (!list.length) continue
    list.sort((x, y) => y.value - x.value || x.key - y.key || x.helper - y.helper)
    // 同一組人與王只留前幾個時段，控制搜尋量
    const kept = new Map<number, number>()
    options.push(
      list.filter((r) => {
        const k = r.helper * BOSSES.length + bossOf(r.key)
        const n = kept.get(k) ?? 0
        kept.set(k, n + 1)
        return n < 4
      }),
    )
  }
  options.sort((x, y) => x.length - y.length || x[0].solo - y[0].solo)

  const used = new Set<number>()
  const current: Rescue[] = []
  let best: Rescue[] = []
  let bestScore = 0
  let budget = 20000
  const slotsOf = (r: Rescue) => [
    r.helper,
    -1 - (players[r.helper].acc * CELLS + cellOf(r.key)),
    -1 - (players[r.solo].acc * CELLS + cellOf(r.key)),
  ]
  const search = (i: number, score: number) => {
    if (score > bestScore + EPS) {
      bestScore = score
      best = current.slice()
    }
    if (i >= options.length) return
    budget--
    if (score + (options.length - i) * 1100 <= bestScore) return
    for (const r of options[i]) {
      const ids = slotsOf(r)
      if (ids.some((id) => used.has(id))) continue
      ids.forEach((id) => used.add(id))
      current.push(r)
      search(i + 1, score + 1000 + r.value)
      current.pop()
      ids.forEach((id) => used.delete(id))
      // 超過搜尋量後只沿第一條路排完
      if (budget <= 0) return
    }
    search(i + 1, score)
  }
  search(0, 0)

  for (const r of best) board.take(r.solo)
  for (const r of best) {
    board.put(r.solo, r.key)
    extra.set(r.helper, r.key)
  }
  return extra
}

export function assignTeams(members: Member[]): Assignment {
  MAX = BOSSES.map((b) => bossMaxSize(b.id))
  const players = buildPlayers(members)
  const valid = players.flatMap((pl, p) => (pl.cells.length && pl.bosses.length ? [p] : []))

  // 第一輪：每個角色先排一團
  const first = solve(new Board(players), valid)

  const extra = rescueSolos(first, valid.filter((p) => first.seat[p] >= 0))

  const buckets = new Map<number, { p: number; extra: boolean }[]>()
  const collect = (key: number, p: number, isExtra: boolean) => {
    if (key < 0) return
    buckets.set(key, [...(buckets.get(key) ?? []), { p, extra: isExtra }])
  }
  first.seat.forEach((key, p) => collect(key, p, false))
  for (const [p, key] of extra) collect(key, p, true)

  const teams: { slot: number; boss: number; team: Team }[] = []
  for (const [key, seats] of buckets) {
    const boss = bossOf(key)
    const max = MAX[boss]
    seats.sort((a, b) => players[a.p].rank.get(boss)! - players[b.p].rank.get(boss)! || a.p - b.p)
    // 超過上限時平均拆團
    const parts = Math.ceil(seats.length / max)
    for (let i = 0; i < parts; i++) {
      const part = seats.filter((_, j) => j % parts === i)
      const cell = cellOf(key)
      const slot = cell * 2 + (part.some(({ p }) => players[p].half.get(cell)) ? 1 : 0)
      teams.push({
        slot,
        boss,
        team: {
          boss: BOSSES[boss].id,
          slot: SLOTS[slot],
          maxSize: max,
          members: part
            .map(({ p, extra }) => ({ member: players[p].m, rank: players[p].rank.get(boss)!, extra }))
            .sort((a, b) => a.rank - b.rank || a.member.nickname.localeCompare(b.member.nickname, 'zh-Hant')),
        },
      })
    }
  }

  return {
    teams: teams.sort((a, b) => a.slot - b.slot || a.boss - b.boss).map((t) => t.team),
    unassigned: players.flatMap((pl, p) => {
      if (first.seat[p] >= 0) return []
      const reason = !pl.bosses.length
        ? pl.m.storedBosses?.length
          ? '選的王目前都已關閉'
          : '沒有選想打的王'
        : !pl.cells.length
          ? '沒有可用的時段'
          : '空檔不夠，同帳號的角色要錯開時段'
      return [{ member: pl.m, reason }]
    }),
    unusedExtra: players.flatMap((pl, p) =>
      pl.m.raidTicket && first.seat[p] >= 0 && !extra.has(p) ? [pl.m] : [],
    ),
  }
}
