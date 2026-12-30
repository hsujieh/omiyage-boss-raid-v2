<script setup lang="ts">
import { bossRank, enabledBosses, type BossId } from '../lib/bosses'

const props = defineProps<{
  modelValue: BossId[]
  disabled?: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: BossId[]]
}>()

function toggle(id: BossId) {
  if (props.disabled) return
  const index = props.modelValue.indexOf(id)
  if (index >= 0) {
    emit(
      'update:modelValue',
      props.modelValue.filter((boss) => boss !== id),
    )
    return
  }
  emit('update:modelValue', [...props.modelValue, id])
}
</script>

<template>
  <section class="bosses">
    <h2>想打哪種王</h2>
    <p class="muted tip">
      可複選。依點選順序排志願，先點的是第一志願，後面當備案。再點一次可取消。
    </p>
    <div class="chips">
      <button
        v-for="boss in enabledBosses()"
        :key="boss.id"
        type="button"
        class="chip"
        :class="{ on: modelValue.includes(boss.id) }"
        :disabled="disabled"
        :aria-pressed="modelValue.includes(boss.id)"
        @click="toggle(boss.id)"
      >
        <span v-if="bossRank(modelValue, boss.id)" class="rank-badge">
          {{ bossRank(modelValue, boss.id) }}
        </span>
        {{ boss.label }}
      </button>
    </div>
  </section>
</template>

<style scoped>
.bosses {
  margin-top: 1.25rem;
}

.bosses h2 {
  font-family: var(--font-display);
  margin: 0 0 0.25rem;
  font-size: 1.15rem;
}

.tip {
  margin: 0 0 0.75rem;
  font-size: 0.88rem;
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  border: 1px solid var(--line);
  background: var(--bg-panel);
  color: var(--ink);
  border-radius: 999px;
  padding: 0.55rem 0.9rem;
  min-height: 40px;
}

.chip.on {
  border-color: var(--accent);
  background: rgba(224, 168, 74, 0.18);
  color: var(--accent-soft);
  font-weight: 700;
}

.chip:disabled {
  opacity: 0.75;
}

.rank-badge {
  display: inline-grid;
  place-items: center;
  min-width: 1.25rem;
  height: 1.25rem;
  border-radius: 999px;
  background: var(--accent);
  color: #1a1208;
  font-size: 0.75rem;
  font-weight: 800;
}
</style>
