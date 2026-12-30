<script setup lang="ts">
import { computed, ref } from 'vue'
import TeamEditor from './TeamEditor.vue'
import { useIdentity } from '../composables/useIdentity'
import { isAdminId } from '../lib/admin'
import { assignTeams, type Team } from '../lib/assign'
import { bossLabel } from '../lib/bosses'
import { fromManual, makeBaseline, planChanges, settingIssue, toManual, type ManualPlan, type ManualTeam } from '../lib/manualTeams'
import { formatSlot, parseSlot } from '../lib/slots'
import { savePlan } from '../services/week'
import type { Member, WeekInfo } from '../types'

const props = defineProps<{
  weekId: string
  members: Member[]
  plan: ManualPlan | null
  dayLabels: WeekInfo['dayLabels']
  myIds?: string[]
}>()

const { accountId, lineName } = useIdentity()
const isAdmin = computed(() => isAdminId(accountId.value))

const error = ref('')
const busy = ref(false)
const draft = ref<ManualTeam[] | null>(null)

const result = computed(() =>
  props.plan ? fromManual(props.plan.teams, props.members) : assignTeams(props.members),
)
const assignedCount = computed(() => props.members.length - result.value.unassigned.length)

/** 鎖定後的變動只提醒管理員 */
const changes = computed(() => (isAdmin.value && props.plan ? planChanges(props.plan, props.members) : []))
/** 鎖定後管理員又改了王的設定 */
const settingIssues = computed(() =>
  isAdmin.value && props.plan
    ? toManual(result.value).flatMap((t) => {
        const issue = settingIssue(t)
        return issue ? [`${when(t.slot)} ${bossLabel(t.boss)}：${issue}`] : []
      })
    : [],
)
const changedPeople = computed(() => new Set(changes.value.map((c) => c.accountId)).size)

function tagsFor(id: string, team?: Team): string[] {
  return [
    ...new Set(
      changes.value
        .filter((c) => c.id === id && (!c.team || (team && c.team.boss === team.boss && c.team.slot === team.slot)))
        .filter((c) => !team || c.team || c.tag === '取消突襲卷')
        .map((c) => c.tag),
    ),
  ]
}

function when(slot: string): string {
  const { day } = parseSlot(slot)
  const date = props.dayLabels.find((d) => d.key === day)?.dateLabel
  return date ? `${date} ${formatSlot(slot)}` : formatSlot(slot)
}

function startEdit() {
  error.value = ''
  draft.value = toManual(result.value)
}

async function store(value: ManualPlan | null) {
  busy.value = true
  error.value = ''
  try {
    await savePlan(props.weekId, value)
    draft.value = null
  } catch (e) {
    error.value = e instanceof Error ? e.message : '儲存分團失敗'
  } finally {
    busy.value = false
  }
}

function save(teams: ManualTeam[]) {
  void store({ teams, baseline: makeBaseline(teams, props.members), updatedAt: Date.now(), updatedBy: lineName.value })
}

function acknowledge() {
  if (!props.plan) return
  const teams = toManual(result.value)
  void store({ ...props.plan, teams, baseline: makeBaseline(teams, props.members) })
}

function reset() {
  if (confirm('恢復自動分團？手動調整的內容會被清除。')) void store(null)
}
</script>

<template>
  <section class="assign">
    <div class="head">
      <h2>{{ draft ? '編輯分團' : plan ? '分團結果' : '自動分團' }}</h2>
      <span v-if="members.length && !draft" class="muted">
        {{ assignedCount }}/{{ members.length }} 個角色已排入
      </span>
      <div v-if="isAdmin && !draft && (members.length || plan)" class="actions">
        <button v-if="plan" type="button" class="btn btn-ghost" :disabled="busy" @click="reset">
          恢復自動分團
        </button>
        <button v-if="members.length" type="button" class="btn btn-ghost" :disabled="busy" @click="startEdit">
          編輯分團
        </button>
      </div>
    </div>

    <p v-if="error && !draft" class="banner warn">{{ error }}</p>

    <TeamEditor
      v-if="draft"
      :initial="draft"
      :members="members"
      :day-labels="dayLabels"
      :busy="busy"
      :error="error"
      @save="save"
      @cancel="draft = null"
    />
    <p v-else-if="!members.length && !changes.length" class="muted">還沒有人填寫，有問卷後會自動分團。</p>

    <template v-else>
      <p class="muted hint">
        {{
          plan
            ? '這一週的分團已由管理員調整並鎖定，問卷變動時不會重排。'
            : '依大家的空檔和志願自動安排，問卷變動時會重新分配。'
        }}
      </p>

      <div v-if="changes.length" class="changes" role="status">
        <div class="changes-head">
          <strong>鎖定後有 {{ changedPeople }} 人的資料變動</strong>
          <button type="button" class="btn btn-ghost" :disabled="busy" @click="acknowledge">標為已處理</button>
        </div>
        <ul>
          <li v-for="(c, i) in changes" :key="i"><b>{{ c.name }}</b> {{ c.text }}</li>
        </ul>
      </div>

      <div v-if="settingIssues.length" class="changes" role="status">
        <div class="changes-head"><strong>已鎖定的分團和目前的設定不符</strong></div>
        <ul>
          <li v-for="(s, i) in settingIssues" :key="i">{{ s }}</li>
        </ul>
      </div>

      <p v-if="!result.teams.length" class="none">{{ plan ? '目前沒有任何一團。' : '目前湊不出任何一團。' }}</p>
      <ul v-else class="teams">
        <li
          v-for="(team, i) in result.teams"
          :key="i"
          class="team"
          :class="{ mine: team.members.some((t) => myIds?.includes(t.member.id)) }"
        >
          <div class="team-head">
            <strong>{{ bossLabel(team.boss) }}</strong>
            <span class="size">{{ team.members.length }}/{{ team.maxSize }} 人</span>
          </div>
          <p class="time">{{ when(team.slot) }}</p>
          <ul class="roster">
            <li v-for="t in team.members" :key="t.member.id">
              <span :class="{ me: myIds?.includes(t.member.id) }">{{ t.member.nickname }}</span>
              <span class="tags">
                <span v-for="tag in tagsFor(t.member.id, team)" :key="tag" class="tag changed">{{ tag }}</span>
                <span v-if="t.extra" class="tag extra">突襲卷</span>
                <span v-if="t.rank" class="tag" :class="{ top: t.rank === 1 }">第{{ t.rank }}志願</span>
                <span v-else class="tag other">志願外</span>
              </span>
            </li>
          </ul>
        </li>
      </ul>

      <div v-if="result.unassigned.length" class="left">
        <h3>尚未排入</h3>
        <ul>
          <li v-for="u in result.unassigned" :key="u.member.id">
            <span :class="{ me: myIds?.includes(u.member.id) }">{{ u.member.nickname }}</span>
            <span class="muted">{{ u.reason }}</span>
            <span v-for="tag in tagsFor(u.member.id)" :key="tag" class="tag changed">{{ tag }}</span>
          </li>
        </ul>
      </div>

      <p v-if="result.unusedExtra.length" class="muted hint">
        {{ plan ? '未使用突襲卷' : '這次沒用到突襲卷（有人落單時才會用來補位）' }}：{{
          result.unusedExtra.map((m) => m.nickname).join('、')
        }}
      </p>
    </template>
  </section>
</template>

<style scoped>
.assign {
  margin-top: 1.75rem;
}

.head {
  display: flex;
  align-items: center;
  gap: 0.5rem 0.75rem;
  flex-wrap: wrap;
}

h2 {
  font-family: var(--font-display);
  margin: 0;
  font-size: 1.25rem;
}

.head .muted,
.hint {
  font-size: 0.88rem;
}

.hint {
  margin: 0.35rem 0 0.85rem;
}

.none {
  margin: 0 0 0.85rem;
}

ul {
  list-style: none;
  margin: 0;
  padding: 0;
}

.teams {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
  gap: 0.75rem;
  margin-bottom: 0.85rem;
}

.team {
  background: var(--bg-panel);
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 0.9rem 1rem;
}

.team.mine {
  border-color: var(--mine);
}

.team-head {
  display: flex;
  justify-content: space-between;
  gap: 0.5rem;
}

.team-head strong {
  font-size: 1.05rem;
}

.size {
  color: var(--ink-muted);
  font-size: 0.88rem;
}

.time {
  margin: 0.15rem 0 0.6rem;
  color: var(--accent-soft);
  font-weight: 700;
}

.roster {
  display: grid;
  gap: 0.35rem;
  font-size: 0.92rem;
}

.roster li {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
  overflow-wrap: anywhere;
}

.me {
  color: #8cc8ee;
  font-weight: 700;
}

.tags {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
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

.left {
  margin-bottom: 0.85rem;
}

.left h3 {
  margin: 0 0 0.4rem;
  font-size: 1rem;
}

.left ul {
  display: grid;
  gap: 0.3rem;
  font-size: 0.92rem;
}

.left li {
  display: flex;
  flex-wrap: wrap;
  gap: 0 0.75rem;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-left: auto;
}

.actions .btn {
  min-height: 38px;
  padding: 0.35rem 1rem;
  font-size: 0.88rem;
}

.tag.changed {
  border-color: rgba(240, 160, 160, 0.6);
  color: #f0a0a0;
}

.changes {
  margin-bottom: 1rem;
  padding: 0.8rem 1rem;
  border: 1px solid rgba(240, 160, 160, 0.5);
  border-radius: 12px;
  background: rgba(224, 112, 112, 0.08);
  font-size: 0.92rem;
}

.changes-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  margin-bottom: 0.5rem;
  color: #f0a0a0;
}

.changes-head .btn {
  min-height: 34px;
  padding: 0.25rem 0.9rem;
  font-size: 0.85rem;
}

.changes ul {
  display: grid;
  gap: 0.25rem;
}

.tag.other {
  border-style: dashed;
}
</style>
