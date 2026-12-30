<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { BOSSES, bossLabel, bossMaxSize, enabledBosses, isBossEnabled, type BossId } from '../lib/bosses'
import {
  cleanTeams,
  conflicts,
  isFree,
  seatCount,
  seatLimit,
  settingIssue,
  sortTeams,
  teamRank,
  type ManualTeam,
} from '../lib/manualTeams'
import { DAYS, HOURS, formatSlot, hourCellKeys, parseSlot, topSlots } from '../lib/slots'
import { perAccount } from '../lib/survey'
import type { DayKey, Member, SlotKey, WeekInfo } from '../types'

const props = defineProps<{
  initial: ManualTeam[]
  members: Member[]
  dayLabels: WeekInfo['dayLabels']
  busy?: boolean
  error?: string
}>()
const emit = defineEmits<{ save: [teams: ManualTeam[]]; cancel: [] }>()

type EditTeam = ManualTeam & { key: number }
let seq = 0
const wrap = (t: ManualTeam): EditTeam => ({ ...t, key: ++seq })

const teams = ref<EditTeam[]>(cleanTeams(props.initial, props.members).map(wrap))
const snapshot = () => JSON.stringify(teams.value.map(({ boss, slot, seats }) => ({ boss, slot, seats })))
const original = snapshot()
const dirty = computed(() => snapshot() !== original)

// 編輯途中有人刪角色或取消突襲卷
watch(
  () => props.members,
  (members) => {
    teams.value = cleanTeams(teams.value, members) as EditTeam[]
  },
)

const byId = computed(() => new Map(props.members.map((m) => [m.id, m])))
const membersIn = (t: ManualTeam) => t.seats.flatMap((s) => byId.value.get(s.id) ?? [])

const pool = computed(() =>
  props.members
    .map((m) => ({ m, n: seatCount(teams.value, m.id) }))
    .filter(({ m, n }) => n < seatLimit(m))
    .sort((a, b) => a.n - b.n || a.m.nickname.localeCompare(b.m.nickname, 'zh-Hant')),
)

function dateOf(day: DayKey) {
  return props.dayLabels.find((d) => d.key === day)?.dateLabel ?? ''
}
function when(slot: string) {
  return `${dateOf(parseSlot(slot).day)} ${formatSlot(slot)}`.trim()
}

function reclean() {
  teams.value = cleanTeams(teams.value, props.members) as EditTeam[]
}

function newTeam(m?: Member, extra = true) {
  const source = m ? [m] : pool.value.length ? pool.value.map((x) => x.m) : props.members
  const taken = new Set(m ? teams.value.filter((t) => t.seats.some((s) => s.id === m.id)).map((t) => t.slot.split(':')[0]) : [])
  const slot = topSlots(perAccount(source), 300).find((s) => !taken.has(s.slot.split(':')[0]))?.slot ?? 'tue-21:00'
  const votes = (b: BossId) => source.filter((x) => x.bosses[0] === b).length
  const boss = m?.bosses[0] ?? enabledBosses().sort((a, b) => votes(b.id) - votes(a.id))[0].id
  const team = wrap({ boss, slot, seats: m ? [{ id: m.id, extra }] : [] })
  teams.value.push(team)
  reclean()
}

function disband(t: EditTeam) {
  teams.value = teams.value.filter((x) => x.key !== t.key)
  reclean()
}

/* 時間選擇 */
function freeInDay(list: Member[], day: DayKey) {
  return list.filter((m) => HOURS.some((h) => isFree(m, hourCellKeys(day, h)[1]))).length
}
function countText(n: number, total: number) {
  return total ? `（${n}/${total} 人有空）` : ''
}
function refList(t: ManualTeam) {
  return t.seats.length ? membersIn(t) : perAccount(props.members)
}
function dayOptions(t: ManualTeam) {
  const list = refList(t)
  return DAYS.map((d) => ({
    key: d.key,
    label: `${dateOf(d.key)} 週${d.label}${countText(freeInDay(list, d.key), list.length)}`,
  }))
}
function timeOptions(t: ManualTeam) {
  const list = refList(t)
  const { day } = parseSlot(t.slot)
  return HOURS.flatMap((h) => hourCellKeys(day, h)).map((slot) => ({
    slot,
    label: `${slot.split('-')[1]}${countText(list.filter((m) => isFree(m, slot)).length, list.length)}`,
  }))
}
function setDay(t: EditTeam, day: DayKey) {
  const list = refList(t)
  const same = `${day}-${t.slot.split('-')[1]}`
  const count = (s: SlotKey) => list.filter((m) => isFree(m, s)).length
  let best = same
  for (const h of HOURS) for (const s of hourCellKeys(day, h)) if (count(s) > count(best)) best = s
  t.slot = best
}

/* 移動成員 */
type Move = { id: string; from: number | null }
type Dest = number | 'new' | null
const moving = ref<Move | null>(null)
const dialog = ref<HTMLDialogElement | null>(null)
const mover = computed(() => (moving.value ? byId.value.get(moving.value.id) ?? null : null))

async function pick(id: string, from: number | null) {
  moving.value = { id, from }
  await nextTick()
  dialog.value?.showModal()
}
function close() {
  dialog.value?.close()
  moving.value = null
}

function without(id: string, from: number | null): ManualTeam[] {
  return teams.value.map((t) => (t.key === from ? { ...t, seats: t.seats.filter((s) => s.id !== id) } : t))
}

const targets = computed(() => (moving.value ? targetsFor(moving.value) : []))

function targetsFor(mv: Move) {
  const m = byId.value.get(mv.id)
  if (!m) return []
  const rest = without(m.id, mv.from)
  return (rest as EditTeam[])
    .filter((t) => t.key !== mv.from && !t.seats.some((s) => s.id === m.id))
    .map((t) => {
      const max = bossMaxSize(t.boss)
      const full = t.seats.length >= max
      const issues = conflicts(m, t, rest, props.members)
      const rank = teamRank(m, t.boss)
      return { t, max, full, issues, rank, order: full ? 100 : issues.length * 10 + (rank ?? 9) }
    })
    .sort((a, b) => a.order - b.order)
}

function moveTo(key: Dest) {
  if (moving.value) applyMove(moving.value, key)
  close()
}

function applyMove(mv: Move, key: Dest) {
  const m = byId.value.get(mv.id)
  if (!m) return
  const wasExtra = teams.value.find((t) => t.key === mv.from)?.seats.find((s) => s.id === m.id)?.extra ?? true
  teams.value = without(m.id, mv.from) as EditTeam[]
  if (key === 'new') newTeam(m, wasExtra)
  else if (key !== null) {
    teams.value.find((t) => t.key === key)?.seats.push({ id: m.id, extra: wasExtra })
  }
  reclean()
}

/* 電腦版拖拉 */
const pointer = window.matchMedia('(any-pointer: fine)')
const canDrag = ref(pointer.matches)
const onPointer = () => (canDrag.value = pointer.matches)
pointer.addEventListener('change', onPointer)
onUnmounted(() => pointer.removeEventListener('change', onPointer))

const dragging = ref<Move | null>(null)
const over = ref<Dest | undefined>(undefined)
const dragTargets = computed(
  () => new Map((dragging.value ? targetsFor(dragging.value) : []).map((o) => [o.t.key, o])),
)

const isDragging = (id: string, from: number | null) =>
  dragging.value?.id === id && dragging.value.from === from

function onDragStart(e: DragEvent, id: string, from: number | null) {
  if (!canDrag.value || !e.dataTransfer) return
  e.dataTransfer.effectAllowed = 'move'
  e.dataTransfer.setData('text/plain', id)
  dragging.value = { id, from }
}

function endDrag() {
  dragging.value = null
  over.value = undefined
}

function canDrop(dest: Dest) {
  if (!dragging.value) return false
  if (dest === 'new') return true
  if (dest === null) return dragging.value.from !== null
  const o = dragTargets.value.get(dest)
  return !!o && !o.full
}

function onDragOver(e: DragEvent, dest: Dest) {
  if (!canDrop(dest)) return
  e.preventDefault()
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
  over.value = dest
}

function onDragLeave(e: DragEvent) {
  if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) over.value = undefined
}

function onDrop(e: DragEvent, dest: Dest) {
  if (!dragging.value || !canDrop(dest)) return
  e.preventDefault()
  applyMove(dragging.value, dest)
  endDrag()
}

function dropInfo(key: number) {
  if (!dragging.value || dragging.value.from === key) return null
  const o = dragTargets.value.get(key)
  if (!o) return { tone: 'blocked', text: '已在這團' }
  if (o.full) return { tone: 'blocked', text: '已滿' }
  if (o.issues.length) return { tone: 'risky', text: o.issues.join('、') }
  return { tone: 'fit', text: `有空 · 第${o.rank}志願` }
}

function seatAttrs(id: string, from: number | null) {
  return {
    role: 'button',
    tabindex: 0,
    draggable: canDrag.value,
    onClick: () => pick(id, from),
    onKeydown: (e: KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== ' ') return
      e.preventDefault()
      void pick(id, from)
    },
    onDragstart: (e: DragEvent) => onDragStart(e, id, from),
    onDragend: endDrag,
  }
}

function dropAttrs(dest: Dest) {
  return {
    onDragenter: (e: DragEvent) => onDragOver(e, dest),
    onDragover: (e: DragEvent) => onDragOver(e, dest),
    onDragleave: onDragLeave,
    onDrop: (e: DragEvent) => onDrop(e, dest),
  }
}

const overfull = computed(() => teams.value.find((t) => t.seats.length > bossMaxSize(t.boss)))

function save() {
  if (overfull.value) return
  const out = sortTeams(cleanTeams(teams.value, props.members))
    .filter((t) => t.seats.length)
    .map(({ boss, slot, seats }) => ({ boss, slot, seats: seats.map((s) => ({ ...s })) }))
  emit('save', out)
}

function cancel() {
  if (dirty.value && !confirm('放棄這次的分團修改？')) return
  emit('cancel')
}

const route = useRoute()
const router = useRouter()
const removeGuard = router.beforeEach((to) => {
  if (to.query.view === 'stats' && to.query.week === route.query.week) return true
  return !dirty.value || confirm('分團還沒儲存，確定要離開嗎？')
})
onUnmounted(removeGuard)

const val = (e: Event) => (e.target as HTMLSelectElement).value
</script>

<template>
  <div class="editor" :class="{ 'can-drag': canDrag }">
    <p class="muted hint">
      {{ canDrag ? '把成員拖到別團，或點成員換團；' : '點成員可以換團，' }}用選單改王或時間。紅字只是提醒，仍然可以儲存。</p>

    <section
      class="pool"
      :class="{ droppable: canDrop(null), over: over === null }"
      v-bind="dropAttrs(null)"
    >
      <h3>可安排的成員</h3>
      <p v-if="!pool.length" class="muted small">
        {{ canDrop(null) ? '放到這裡移出團隊' : '所有成員都已排入。' }}
      </p>
      <div v-else class="pool-list">
        <div
          v-for="{ m, n } in pool"
          :key="m.id"
          class="seat"
          :class="{ lifted: isDragging(m.id, null) }"
          v-bind="seatAttrs(m.id, null)"
        >
          <span>{{ m.nickname }}</span>
          <span class="tag" :class="n ? 'extra' : 'bad'">{{ n ? '突襲卷可再排一團' : '尚未排入' }}</span>
        </div>
      </div>
    </section>

    <ul class="teams">
      <li
        v-for="t in teams"
        :key="t.key"
        class="team"
        :class="[dropInfo(t.key)?.tone, { over: over === t.key }]"
        v-bind="dropAttrs(t.key)"
      >
        <span v-if="dropInfo(t.key)" class="drop-info">{{ dropInfo(t.key)!.text }}</span>
        <div class="team-head">
          <select aria-label="選擇王" :value="t.boss" @change="t.boss = val($event) as BossId">
            <option
              v-for="b in BOSSES.filter((x) => isBossEnabled(x.id) || x.id === t.boss)"
              :key="b.id"
              :value="b.id"
              :disabled="b.id !== t.boss && t.seats.length > bossMaxSize(b.id)"
            >
              {{ b.label }}（{{ isBossEnabled(b.id) ? `上限 ${bossMaxSize(b.id)}` : '已關閉' }}）
            </option>
          </select>
          <span class="muted small">{{ t.seats.length }}/{{ bossMaxSize(t.boss) }} 人</span>
        </div>
        <div class="when">
          <select aria-label="選擇日期" :value="parseSlot(t.slot).day" @change="setDay(t, val($event) as DayKey)">
            <option v-for="d in dayOptions(t)" :key="d.key" :value="d.key">{{ d.label }}</option>
          </select>
          <select aria-label="選擇時間" :value="t.slot" @change="t.slot = val($event)">
            <option v-for="o in timeOptions(t)" :key="o.slot" :value="o.slot">{{ o.label }}</option>
          </select>
        </div>

        <p v-if="settingIssue(t)" class="warn small">{{ settingIssue(t) }}</p>
        <p v-if="!t.seats.length" class="muted small">{{ canDrag ? '把成員拖進來，或點成員移進這一團。' : '點其他成員，把他移進這一團。' }}空的團不會儲存。</p>
        <ul v-else class="roster">
          <li v-for="s in t.seats" :key="s.id">
            <div
              v-if="byId.get(s.id)"
              class="seat"
              :class="{ lifted: isDragging(s.id, t.key) }"
              v-bind="seatAttrs(s.id, t.key)"
            >
              <span>{{ byId.get(s.id)!.nickname }}</span>
              <span class="tags">
                <span v-if="s.extra" class="tag extra">突襲卷</span>
                <span v-if="teamRank(byId.get(s.id)!, t.boss)" class="tag" :class="{ top: teamRank(byId.get(s.id)!, t.boss) === 1 }">
                  第{{ teamRank(byId.get(s.id)!, t.boss) }}志願
                </span>
                <span v-for="c in conflicts(byId.get(s.id)!, t, teams, members)" :key="c" class="tag bad">{{ c }}</span>
              </span>
            </div>
          </li>
        </ul>
        <button type="button" class="link danger" @click="disband(t)">解散這團</button>
      </li>
      <li class="add-cell">
        <button
          type="button"
          class="add"
          :class="{ droppable: canDrop('new'), over: over === 'new' }"
          v-bind="dropAttrs('new')"
          @click="newTeam()"
        >
          {{ dragging ? '放到這裡新增一團' : '＋ 新增一團' }}
        </button>
      </li>
    </ul>

    <div class="bar">
      <p v-if="error" class="err" role="alert">{{ error }}</p>
      <p v-else-if="overfull" class="err" role="alert">
        {{ when(overfull.slot) }} {{ bossLabel(overfull.boss) }}超過上限 {{ bossMaxSize(overfull.boss) }} 人，請先調整
      </p>
      <div class="bar-actions">
        <button type="button" class="btn btn-ghost" :disabled="busy" @click="cancel">取消</button>
        <button type="button" class="btn btn-primary" :disabled="busy || !!overfull" @click="save">
          {{ busy ? '儲存中…' : '儲存分團' }}
        </button>
      </div>
    </div>

    <dialog ref="dialog" class="mover" aria-labelledby="mover-title" @close="moving = null" @click.self="close">
      <div v-if="mover && moving" class="mover-body">
        <div class="mover-head">
          <div>
            <h3 id="mover-title">{{ moving.from === null ? '加入' : '移到' }}哪一團</h3>
            <p class="muted small">{{ mover.nickname }}</p>
            <p class="muted small">志願：{{ mover.bosses.map(bossLabel).join(' › ') || '未選' }}</p>
          </div>
          <button type="button" class="link" @click="close">關閉</button>
        </div>
        <ul class="targets">
          <li v-for="o in targets" :key="o.t.key">
            <button type="button" class="target" :disabled="o.full" @click="moveTo(o.t.key)">
              <span class="target-top">
                <strong>{{ bossLabel(o.t.boss) }}</strong>
                <span class="muted small">{{ o.t.seats.length }}/{{ o.max }} 人</span>
              </span>
              <span class="time">{{ when(o.t.slot) }}</span>
              <span v-if="o.full" class="muted small">已滿</span>
              <span v-else-if="o.issues.length" class="warn small">
                {{ o.issues.join('、') }}{{ o.rank ? ` · 第${o.rank}志願` : '' }}
              </span>
              <span v-else class="good small">有空 · 第{{ o.rank }}志願</span>
            </button>
          </li>
          <li>
            <button type="button" class="target" @click="moveTo('new')">
              <strong>＋ 為他新增一團</strong>
            </button>
          </li>
          <li v-if="moving.from !== null">
            <button type="button" class="target danger" @click="moveTo(null)">移出這一團</button>
          </li>
        </ul>
      </div>
    </dialog>
  </div>
</template>

<style scoped>
.hint {
  font-size: 0.88rem;
  margin: 0.35rem 0 0.85rem;
}

.small {
  font-size: 0.85rem;
  margin: 0;
}

ul {
  list-style: none;
  margin: 0;
  padding: 0;
}

h3 {
  margin: 0;
  font-size: 1rem;
}

.pool {
  display: grid;
  gap: 0.6rem;
  margin-bottom: 1rem;
}

.pool-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr));
  gap: 0.5rem;
}

.teams {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr));
  gap: 1rem 0.75rem;
  align-items: start;
}

.team {
  display: grid;
  gap: 0.6rem;
  min-width: 0;
  background: var(--bg-panel);
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 0.9rem;
}

.team-head {
  display: flex;
  align-items: center;
  gap: 0.6rem;
}

.team-head select {
  flex: 1;
  font-weight: 700;
}

.when {
  display: grid;
  gap: 0.4rem;
}

.when select {
  color: var(--accent-soft);
}

select {
  width: 100%;
  min-width: 0;
  min-height: 40px;
  padding: 0.35rem 0.5rem;
  background: var(--bg-deep);
  color: var(--ink);
  border: 1px solid var(--line);
  border-radius: 8px;
  font-size: 0.92rem;
}

.roster {
  display: grid;
  gap: 0.4rem;
}

.seat {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 0.3rem 0.5rem;
  width: 100%;
  min-height: 42px;
  padding: 0.45rem 0.7rem;
  text-align: left;
  background: rgba(255, 255, 255, 0.04);
  color: var(--ink);
  border: 1px solid var(--line);
  border-radius: 8px;
  font-size: 0.92rem;
  overflow-wrap: anywhere;
}

.seat {
  cursor: pointer;
  line-height: 1.5;
}

.can-drag .seat {
  cursor: grab;
  user-select: none;
}

.seat.lifted {
  opacity: 0.4;
}

.can-drag .pool {
  padding: 0.75rem;
  border: 1px dashed var(--line);
  border-radius: 12px;
}

.droppable {
  border-color: var(--accent);
}

.over {
  box-shadow: 0 0 0 2px var(--accent);
  background: #26324a;
}

.team {
  position: relative;
}

.team.fit {
  border-color: var(--ok);
}

.team.risky {
  border-color: rgba(240, 160, 160, 0.6);
}

.team.blocked {
  opacity: 0.5;
}

.drop-info {
  position: absolute;
  top: -0.7rem;
  right: 0.75rem;
  z-index: 1;
  padding: 0 0.55rem;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--bg-deep);
  color: var(--ink-muted);
  font-size: 0.78rem;
  pointer-events: none;
}

.fit .drop-info {
  border-color: var(--ok);
  color: var(--ok);
}

.risky .drop-info {
  border-color: rgba(240, 160, 160, 0.6);
  color: #f0a0a0;
}

.seat:hover,
.target:hover:not(:disabled),
.add:hover {
  border-color: var(--accent);
}

.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem;
}

.tag {
  font-size: 0.75rem;
  padding: 0.05rem 0.45rem;
  border-radius: 999px;
  border: 1px solid var(--line);
  color: var(--ink-muted);
  white-space: nowrap;
}

.tag.top {
  border-color: var(--accent);
  color: var(--accent-soft);
}

.tag.extra {
  border-color: rgba(111, 207, 151, 0.5);
  color: var(--ok);
}

.tag.bad {
  border-color: rgba(240, 160, 160, 0.5);
  color: #f0a0a0;
}

.link {
  justify-self: end;
  background: none;
  border: 0;
  padding: 0.35rem 0.2rem;
  color: var(--ink-muted);
  font-size: 0.88rem;
}

.danger {
  color: #f0a0a0;
}

.add {
  width: 100%;
  min-height: 64px;
  border: 1px dashed rgba(232, 238, 247, 0.3);
  border-radius: 12px;
  background: transparent;
  color: var(--accent-soft);
  font-weight: 700;
}

.bar {
  position: sticky;
  bottom: calc(0.75rem + env(safe-area-inset-bottom, 0px));
  z-index: 10;
  max-width: 560px;
  margin: 1.25rem auto 0;
  padding: 0.75rem;
  display: grid;
  gap: 0.6rem;
  background: var(--bg-panel);
  border: 1px solid var(--line);
  border-radius: 14px;
  box-shadow: var(--shadow);
}

.bar-actions {
  display: flex;
  gap: 0.6rem;
}

.bar-actions .btn-primary {
  flex: 1;
}

.err {
  margin: 0;
  color: #f0a0a0;
  text-align: center;
}

.mover {
  width: min(440px, calc(100% - 1.5rem));
  max-height: 85dvh;
  padding: 0;
  background: var(--bg-mid);
  color: var(--ink);
  border: 1px solid var(--line);
  border-radius: 14px;
  box-shadow: var(--shadow);
}

.mover::backdrop {
  background: rgba(0, 0, 0, 0.6);
}

.mover-body {
  display: grid;
  gap: 0.9rem;
  padding: 1.1rem;
}

.mover-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 0.75rem;
}

.mover-head h3 {
  font-size: 1.15rem;
  margin-bottom: 0.25rem;
}

.mover-head .link {
  flex: 0 0 auto;
}

.targets {
  display: grid;
  gap: 0.5rem;
}

.target {
  display: grid;
  gap: 0.1rem;
  width: 100%;
  padding: 0.65rem 0.85rem;
  text-align: left;
  background: var(--bg-panel);
  color: var(--ink);
  border: 1px solid var(--line);
  border-radius: 10px;
}

.target.danger {
  color: #f0a0a0;
}

.target:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.target-top {
  display: flex;
  justify-content: space-between;
  gap: 0.5rem;
}

.time {
  color: var(--accent-soft);
  font-size: 0.9rem;
}

.good {
  color: var(--ok);
}

.warn {
  color: #f0a0a0;
}
</style>
