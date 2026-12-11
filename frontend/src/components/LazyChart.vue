<script setup>
import { defineAsyncComponent, onMounted, onBeforeUnmount, ref } from 'vue';
import AsyncLoadState from './AsyncLoadState.vue';

const props = defineProps({
  option: { type: Object, required: true },
  height: { type: [String, Number], default: 320 },
  label: { type: String, required: true },
  heatmap: Boolean,
});
const setupChart = (loader) => defineAsyncComponent({
  loader: () => loader().then(({ default: chart }) => chart),
  loadingComponent: AsyncLoadState,
  errorComponent: AsyncLoadState,
  delay: 120,
  timeout: 15_000,
});
const standardChart = setupChart(() => import('./AppChart.vue'));
const heatmapChart = setupChart(() => import('./HeatmapChart.vue'));
const frame = ref(null);
const visible = ref(false);
let observer;
onMounted(() => {
  if (!('IntersectionObserver' in window)) {
    visible.value = true;
    return;
  }
  observer = new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting) {
      visible.value = true;
      observer.disconnect();
    }
  }, { rootMargin: '220px' });
  observer.observe(frame.value);
});
onBeforeUnmount(() => observer?.disconnect());
</script>

<template>
  <div ref="frame" class="chart-frame" :style="{ height: typeof props.height === 'number' ? `${props.height}px` : props.height }">
    <component v-if="visible" :is="heatmap ? heatmapChart : standardChart" :option="option" :label="label" />
    <AsyncLoadState v-else />
  </div>
</template>
