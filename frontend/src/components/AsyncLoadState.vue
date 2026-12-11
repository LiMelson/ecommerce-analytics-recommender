<script setup>
defineProps({ error: Object, subject: { type: String, default: '图表' } });
const reload = () => window.location.reload();
</script>

<template>
  <div v-if="error" class="chart-load-state chart-load-error" role="alert">
    <span>{{ subject }}加载失败。</span>
    <button type="button" class="button small-button" @click="reload">重新加载页面</button>
  </div>
  <div v-else class="chart-load-state" role="status">
    <div class="chart-skeleton" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
    <span>正在加载{{ subject }}…</span>
  </div>
</template>
