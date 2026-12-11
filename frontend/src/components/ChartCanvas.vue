<script setup>
import { ref, watch, onMounted, onBeforeUnmount } from 'vue';
import { use, init } from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import { GridComponent, TooltipComponent, LegendComponent } from 'echarts/components';

use([CanvasRenderer, GridComponent, TooltipComponent, LegendComponent]);
const props = defineProps({ option: { type: Object, required: true }, label: { type: String, required: true } });
const element = ref(null);
let chart, observer;
onMounted(() => {
  chart = init(element.value);
  chart.setOption(props.option);
  observer = new ResizeObserver(() => chart?.resize());
  observer.observe(element.value);
});
watch(() => props.option, (option) => chart?.setOption(option, { replaceMerge: ['series', 'xAxis', 'yAxis'] }));
onBeforeUnmount(() => { observer?.disconnect(); chart?.dispose(); });
</script>

<template><div ref="element" class="app-chart" role="img" :aria-label="label"></div></template>
