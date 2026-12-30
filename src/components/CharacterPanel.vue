<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import BossPicker from './BossPicker.vue'
import { storedBossesOf } from '../composables/useWeekData'
import { activeBosses, bossLabel, isBossEnabled, keepClosedBosses, type BossId } from '../lib/bosses'
import type { CharacterInput } from '../lib/survey'
import { JOBS, type JobName } from '../lib/jobs'
import { characterLabel } from '../lib/display'
import type { Character } from '../types'

const props = defineProps<{
  lineName: string
  characters: Character[]
  ready?: boolean
  busy?: boolean
  error?: string
}>()

const emit = defineEmits<{
  save: [payload: CharacterInput]
  remove: [id: string]
}>()

const editingId = ref<string | 'new' | null>(null)
const form = reactive({
  job: JOBS[0] as JobName,
  level: 175,
  bosses: [] as BossId[],
})
const formError = ref('')

function startCreate() {
  editingId.value = 'new'
  form.job = JOBS[0]
  form.level = 175
  form.bosses = []
  formError.value = ''
}

function startEdit(character: Character) {
  editingId.value = character.id
  form.job = character.job
  form.level = character.level
  form.bosses = [...character.bosses]
  formError.value = ''
}

function cancel() {
  editingId.value = null
}

/** 還沒有角色時直接打開新增表單 */
watch(
  () => props.ready,
  (ready) => {
    if (ready && !props.characters.length && !editingId.value) startCreate()
  },
  { immediate: true },
)

const editingCharacter = computed(
  () => props.characters.find((c) => c.id === editingId.value) ?? null,
)

/** 還沒有角色時表單直接放在頁面上，其餘用視窗 */
const asDialog = computed(() => props.characters.length > 0)

/** 角色刪除後關閉編輯視窗 */
watch(
  () => props.characters,
  () => {
    if (!editingId.value || editingId.value === 'new' || editingCharacter.value) return
    if (props.characters.length) cancel()
    else startCreate()
  },
)

const formEl = ref<HTMLFormElement | null>(null)
watch(editingId, async (id) => {
  if (!id || !asDialog.value) return
  await nextTick()
  formEl.value?.focus()
})

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && asDialog.value) cancel()
}

function remove() {
  if (editingCharacter.value) emit('remove', editingCharacter.value.id)
}

function submit() {
  const level = Math.floor(Number(form.level))
  if (!Number.isFinite(level) || level < 1 || level > 200) return
  if (!activeBosses(form.bosses).length) {
    formError.value = '請至少選一種想打的王'
    return
  }
  const id = editingId.value && editingId.value !== 'new' ? editingId.value : undefined
  emit('save', {
    id,
    job: form.job,
    level,
    bosses: keepClosedBosses(form.bosses, id ? storedBossesOf(id) : []),
  })
  editingId.value = null
}

const closedOf = (id: string) => storedBossesOf(id).filter((b) => !isBossEnabled(b)).map(bossLabel).join('、')

function label(character: Character) {
  return characterLabel(props.lineName, character.level, character.job)
}
</script>

<template>
  <section class="chars">
    <p v-if="ready === false" class="muted">載入角色…</p>
    <p v-else-if="!characters.length" class="muted empty">
      還沒有角色。先新增一個，再填問卷。
    </p>

    <ul v-else class="list">
      <li v-for="character in characters" :key="character.id" class="card">
        <div class="pick">
          <span class="info">
            <span class="name">{{ label(character) }}</span>
            <span v-if="character.bosses.length" class="status">
              {{ character.bosses.map((b, i) => `${i + 1}. ${bossLabel(b)}`).join('　') }}
            </span>
            <span v-else-if="closedOf(character.id)" class="status missing">
              選的王（{{ closedOf(character.id) }}）目前已關閉，請按編輯改選
            </span>
            <span v-else class="status missing">還沒設定想打的王，請按編輯補上</span>
          </span>
        </div>
        <div class="actions">
          <button type="button" class="btn btn-ghost" :disabled="busy" @click="startEdit(character)">
            編輯
          </button>
        </div>
      </li>
    </ul>

    <div
      v-if="editingId"
      :class="{ overlay: asDialog }"
      @click.self="asDialog && cancel()"
      @keydown="onKeydown"
    >
      <form
        ref="formEl"
        class="form"
        tabindex="-1"
        :role="asDialog ? 'dialog' : undefined"
        :aria-modal="asDialog ? 'true' : undefined"
        aria-labelledby="char-form-title"
        @submit.prevent="submit"
      >
        <div>
          <h2 id="char-form-title">{{ editingId === 'new' ? '新增角色' : '編輯角色' }}</h2>
          <p v-if="editingCharacter" class="muted target">{{ label(editingCharacter) }}</p>
        </div>
        <p v-if="asDialog && error" class="banner warn">{{ error }}</p>
        <div class="fields">
          <div class="field">
            <label for="job">職業</label>
            <select id="job" v-model="form.job">
              <option v-for="job in JOBS" :key="job" :value="job">{{ job }}</option>
            </select>
          </div>
          <div class="field">
            <label for="level">等級</label>
            <input id="level" v-model.number="form.level" type="number" min="1" max="200" required />
          </div>
        </div>
        <BossPicker
          :model-value="activeBosses(form.bosses)"
          @update:model-value="(v) => { form.bosses = v; formError = '' }"
        />
        <p v-if="editingCharacter && closedOf(editingCharacter.id)" class="muted closed">
          {{ closedOf(editingCharacter.id) }}目前已關閉，重新開放後會自動恢復。
        </p>
        <p v-if="formError" class="banner warn" role="alert">{{ formError }}</p>
        <div class="form-actions">
          <button
            v-if="editingCharacter"
            type="button"
            class="btn btn-danger remove"
            :disabled="busy"
            @click="remove"
          >
            刪除
          </button>
          <button
            v-if="characters.length"
            type="button"
            class="btn btn-ghost"
            @click="cancel"
          >
            取消
          </button>
          <button class="btn btn-primary" type="submit" :disabled="busy">儲存角色</button>
        </div>
      </form>
    </div>

    <button
      v-else-if="ready !== false"
      type="button"
      class="add"
      :disabled="busy"
      @click="startCreate"
    >
      ＋ 新增角色
    </button>
  </section>
</template>

<style scoped>
.closed {
  margin: 0;
  font-size: 0.85rem;
}

.empty {
  margin: 0;
}

.list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.75rem;
}

.card {
  display: flex;
  gap: 0.6rem;
  align-items: center;
}

.pick {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  text-align: left;
  background: var(--bg-panel);
  border: 1px solid var(--line);
  color: var(--ink);
  border-radius: 12px;
  padding: 0.9rem 1rem;
  transition: border-color 0.15s ease;
}

.info {
  display: grid;
  gap: 0.2rem;
  min-width: 0;
}

.name {
  font-weight: 700;
  font-size: 1.05rem;
  overflow-wrap: anywhere;
}

.status {
  font-size: 0.85rem;
  color: var(--ink-muted);
}

.status.missing {
  color: #f0a0a0;
}

.go {
  flex: 0 0 auto;
  color: var(--accent-soft);
  font-weight: 700;
}

.actions {
  flex: 0 0 auto;
  display: flex;
  gap: 0.4rem;
}

.actions .btn {
  min-height: 38px;
  padding: 0.4rem 0.95rem;
  font-size: 0.88rem;
}

.add {
  width: 100%;
  margin-top: 0.9rem;
  padding: 0.9rem;
  border: 1px dashed rgba(232, 238, 247, 0.28);
  border-radius: 12px;
  background: transparent;
  color: var(--ink);
  font-weight: 700;
}

.add:hover:not(:disabled) {
  border-color: var(--accent);
  color: var(--accent-soft);
}

.form {
  margin-top: 0.9rem;
  display: grid;
  gap: 0.9rem;
  padding: 1.1rem;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--bg-panel);
}

.form h2 {
  margin: 0;
  font-family: var(--font-display);
  font-size: 1.1rem;
}

.fields {
  display: grid;
  grid-template-columns: 2fr 1fr;
  gap: 0.75rem;
}

.fields .field {
  min-width: 0;
}

.target {
  margin: 0.25rem 0 0;
  font-size: 0.9rem;
  overflow-wrap: anywhere;
}

.form:focus {
  outline: none;
}

.form :deep(.bosses) {
  margin-top: 0;
}

.form :deep(.chip) {
  min-height: 36px;
  padding: 0.35rem 0.75rem;
  font-size: 0.92rem;
}

.form .banner {
  margin: 0;
}

.overlay {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: grid;
  place-items: center;
  padding: 1rem;
  background: rgba(8, 10, 14, 0.72);
  backdrop-filter: blur(6px);
}

.overlay .form {
  width: min(520px, 100%);
  max-height: calc(100dvh - 2rem);
  overflow-y: auto;
  margin: 0;
  padding: 1.5rem;
  border-radius: 16px;
  box-shadow: var(--shadow);
}

.form-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
}

.remove {
  margin-right: auto;
}

@media (max-width: 560px) {
  .overlay .form {
    padding: 1.1rem;
  }

  .form-actions .btn {
    padding: 0.6rem 0.95rem;
  }
}
</style>
