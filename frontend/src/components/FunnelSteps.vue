<script setup>
import { computed } from 'vue';
import { number } from '../data/behavior.js';

const props = defineProps({ stages: { type: Array, required: true } });
const firstCount = computed(() => props.stages[0]?.value || 0);
const steps = computed(() => props.stages.map((stage, index) => {
  const previous = props.stages[index - 1]?.value;
  return { ...stage, width: firstCount.value ? stage.value / firstCount.value * 100 : 0,
    rate: previous > 0 ? stage.value / previous : null };
}));
const lowestRate = computed(() => {
  const rates = steps.value.map(step => step.rate).filter(Number.isFinite);
  return rates.length > 1 && Math.min(...rates) < Math.max(...rates) ? Math.min(...rates) : null;
});
</script>

<template>
  <ol v-if="firstCount" class="funnel-steps" aria-label="同一用户和商品的行为转化路径">
    <li v-for="(step, index) in steps" :key="step.name" class="funnel-step" :class="`stage-${index}`">
      <div v-if="step.rate !== null" class="funnel-transition" :class="{ 'is-lowest': step.rate === lowestRate }">
        <span aria-hidden="true">↓</span> {{ (step.rate * 100).toFixed(1) }}% 转入下一阶段
        <strong v-if="step.rate === lowestRate">转化最低</strong>
      </div>
      <div class="funnel-stage"><span>{{ step.name }}</span><strong>{{ number(step.value) }} 组</strong></div>
      <div class="funnel-track" aria-hidden="true"><span :style="{ width: `${step.width}%` }"></span></div>
    </li>
  </ol>
  <p v-else class="funnel-empty">暂无从浏览开始的路径</p>
</template>

<style scoped>
.funnel-steps { display: grid; gap: 8px; padding: 5px 0 0; margin: 0; list-style: none; }
.funnel-stage { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin-bottom: 5px; font-size: .84rem; color: #21444d; }
.funnel-stage strong { font-weight: 720; font-variant-numeric: tabular-nums; }
.funnel-track { height: 14px; background: #e5eff0; border-radius: 4px; overflow: hidden; }
.funnel-track span { display: block; height: 100%; border-radius: 4px; background: #278b94; }
.stage-1 .funnel-track span { background: #cc9759; }
.stage-2 .funnel-track span { background: #a56529; }
.funnel-transition { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; min-height: 24px; margin-bottom: 4px; font-size: .76rem; color: #4d6570; font-variant-numeric: tabular-nums; }
.funnel-transition.is-lowest { color: #874615; font-weight: 650; }
.funnel-transition strong { background: #f8e6cd; border-radius: 4px; padding: 2px 5px; }
.funnel-empty { display: grid; place-items: center; min-height: 144px; color: #4d6570; font-size: .84rem; }
</style>
