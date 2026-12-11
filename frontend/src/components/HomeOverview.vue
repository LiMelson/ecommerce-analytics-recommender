<script setup>
import DataTable from './DataTable.vue';
import { computed, ref } from 'vue';
import AppChart from './LazyChart.js';
import AppIcon from './AppIcon.vue';
import { number } from '../data/behavior.js';
import { seriesColors, overviewTrendOption } from '../data/charts.js';

const props = defineProps({
  name: String,
  dataset: Object,
  dateRange: String,
  stats: { type: Object, required: true },
  kpis: { type: Array, required: true },
  canAnalyze: Boolean,
  canRecommend: Boolean,
  canImport: Boolean,
});
const emit = defineEmits(['navigate', 'import']);

const selectedKey = ref('pv');
const hasData = computed(() => Boolean(props.dataset && props.dataset.id === props.stats.dataset_id));
const selected = computed(() => props.kpis.find(kpi => kpi.key === selectedKey.value));
const days = computed(() => hasData.value ? props.stats.days : []);
const chart = computed(() => days.value.length
  ? overviewTrendOption(days.value, selected.value, seriesColors[selected.value.key])
  : null);
const links = computed(() => [
  { id: 'screen', icon: 'PanelsTopLeft', label: '打开数据大屏', description: '集中查看数据和转化路径', visible: true },
  { id: 'funnel', icon: 'Filter', label: '漏斗转化分析', description: '查看浏览到购买的流失环节', visible: props.canAnalyze },
  { id: 'rfm', icon: 'Users', label: '查看用户画像', description: '分析用户分群与购买偏好', visible: props.canAnalyze },
  { id: 'recommend', icon: 'Sparkles', label: '生成智能推荐', description: '按用户查看 Top 10 商品', visible: props.canRecommend },
  { id: 'import', icon: 'Upload', label: '导入行为数据', description: '上传文件并检查字段', visible: props.canImport },
].filter(link => link.visible));
</script>

<template>
  <section class="overview" aria-labelledby="overview-title">
    <header class="overview-header">
      <div>
        <p v-if="name" class="overview-greeting">你好，{{ name }}</p>
        <h1 id="overview-title">用户行为概览</h1>
      </div>
      <div v-if="dataset" class="overview-source">
        <span class="overview-source-icon"><AppIcon name="Database" :size="20" /></span>
        <div><span class="overview-source-title">{{ dataset.name }}</span><span>{{ dateRange }}</span></div>
      </div>
    </header>

    <div class="overview-layout">
      <article class="panel overview-main" aria-labelledby="overview-trend-title">
        <div class="overview-metrics" role="group" aria-label="选择趋势指标">
          <button
            v-for="kpi in kpis" :key="kpi.key" type="button" class="overview-metric"
            :style="{ '--metric-color': seriesColors[kpi.key] }" :aria-pressed="selectedKey === kpi.key"
            @click="selectedKey = kpi.key"
          >
            <span class="overview-metric-label"><AppIcon :name="kpi.icon" :size="17" />{{ kpi.label }}</span>
            <strong>{{ hasData ? number(kpi.value) : '—' }}</strong>
            <small>{{ kpi.note }}</small>
          </button>
        </div>
        <div class="overview-chart">
          <div class="overview-chart-header">
            <div>
              <h2 id="overview-trend-title">每日{{ selected.label }}趋势</h2>
              <p>{{ selected.key === 'users' ? '按天去重 · 人' : '按日期统计 · 次' }}</p>
            </div>
            <button v-if="hasData && canAnalyze" type="button" class="text-button" @click="emit('navigate', 'daily')">查看每日明细</button>
          </div>
          <AppChart v-if="chart" :option="chart" height="clamp(250px, 23vw, 340px)" :label="`按日期显示${selected.label}`" />
          <p v-else class="overview-empty">{{ dataset ? '暂无每日统计' : '导入数据后可查看趋势' }}</p>
          <details v-if="chart" class="chart-data">
            <summary>查看趋势数据</summary>
            <DataTable :caption="`${selected.label}每日趋势`"  :aria-label="`${selected.label}每日数据`">
              <thead><tr><th scope="col">日期</th><th scope="col">{{ selected.label }}</th></tr></thead>
              <tbody><tr v-for="day in days" :key="day.day"><th scope="row">{{ day.day }}</th><td>{{ number(day[selected.key]) }}</td></tr></tbody>
            </DataTable>
          </details>
        </div>
      </article>

      <aside class="overview-side" aria-label="工作入口与样本规模">
        <div class="panel overview-links">
          <h2>常用操作</h2>
          <button
            v-for="link in links" :key="link.id" class="overview-link" type="button"
            :aria-label="`${link.label}，${link.description}`"
            @click="link.id === 'import' ? emit('import') : emit('navigate', link.id)"
          >
            <span class="overview-link-icon"><AppIcon :name="link.icon" :size="17" /></span>
            <span><strong>{{ link.label }}</strong><small>{{ link.description }}</small></span>
            <AppIcon class="overview-link-chevron" name="ChevronRight" :size="16" />
          </button>
        </div>
        <div v-if="hasData" class="panel overview-sample">
          <h2>样本规模</h2>
          <dl>
            <div><dt>行为记录</dt><dd>{{ number(stats.total) }}</dd></div>
            <div><dt>商品数</dt><dd>{{ number(stats.items) }}</dd></div>
            <div><dt>类目数</dt><dd>{{ number(stats.categories) }}</dd></div>
          </dl>
        </div>
      </aside>
    </div>
  </section>
</template>

<style scoped>
.overview { display: grid; gap: 22px; min-width: 0; }
.overview-header {
  display: flex; justify-content: space-between; align-items: end; gap: 14px 22px; flex-wrap: wrap;
  padding: 11px 1px 19px; border-bottom: 1px solid #cfdde5;
}
.overview-header h1 { margin: 4px 0 0; font-size: clamp(28px, 3.4vw, 43px); line-height: 1.2; letter-spacing: -.035em; }
.overview-greeting { margin: 0; color: #486675; font-size: 14px; }
.overview-source { display: flex; gap: 10px; align-items: center; min-width: 0; }
.overview-source > div { display: grid; gap: 4px; color: var(--muted); font-size: 12px; overflow-wrap: anywhere; }
.overview-source .overview-source-title { color: var(--text); font-size: 14px; font-weight: 650; }
.overview-source-icon { display: grid; place-items: center; width: 38px; height: 38px; flex: none; border-radius: 9px; background: #e0ebf0; color: #416278; }
.overview-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(240px, 27%); align-items: start; gap: 18px; }
.overview-main, .overview-side { min-width: 0; }
.overview-side { display: grid; gap: 14px; }
.overview-metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); border-bottom: 1px solid var(--line); }
.overview-metric {
  min-width: 0; display: grid; gap: 6px; align-content: start; text-align: left; padding: 16px 13px 15px;
  border-bottom: 3px solid transparent; color: var(--muted);
}
.overview-metric:first-child { border-top-left-radius: 13px; }
.overview-metric:last-child { border-top-right-radius: 13px; }
.overview-metric + .overview-metric { border-inline-start: 1px solid var(--line); }
.overview-metric:is(:hover, [aria-pressed='true']) { background: #eef4f8; }
.overview-metric[aria-pressed='true'] { border-bottom-color: var(--metric-color); }
.overview-metric:focus-visible { outline-offset: -5px; }
.overview-metric-label { display: flex; gap: 7px; align-items: center; font-size: 13px; font-weight: 650; color: var(--text); }
.overview-metric-label svg { color: var(--metric-color); flex: none; }
.overview-metric strong { color: var(--metric-color); font-size: clamp(18px, 2.03vw, 29px); line-height: 1.2; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.overview-metric small { font-size: var(--text-xs); }
.overview-chart { padding: 20px 20px 12px; }
.overview-chart-header { display: flex; justify-content: space-between; align-items: start; gap: 8px 12px; flex-wrap: wrap; margin-bottom: 12px; }
.overview h2 { margin: 0; color: var(--text); font-size: 16px; line-height: 1.4; }
.overview-chart-header h2 { font-size: 19px; }
.overview-chart-header p { margin: 4px 0 0; color: var(--muted); font-size: 12px; }
.overview-chart-header .text-button { padding-block: 4px; font-size: 13px; }
.overview-empty { display: grid; place-content: center; min-height: 220px; color: var(--muted); }
.overview-links, .overview-sample { padding: 16px; }
.overview-links h2 { margin: 0 0 7px; }
.overview-link { display: grid; grid-template-columns: auto minmax(0,1fr) auto; gap: 9px; align-items: center; padding: 9px 4px; width: 100%; text-align: left; min-height: 49px; }
.overview-link + .overview-link { border-top: 1px solid #e5edf1; }
.overview-link:hover { background: #f1f6f8; }
.overview-link strong, .overview-link small { display: block; }
.overview-link strong { font-size: 13px; color: var(--text); }
.overview-link small { margin-top: 2px; font-size: var(--text-xs); color: var(--muted); }
.overview-link-icon { display: grid; place-items: center; width: 31px; height: 31px; border-radius: 7px; background: #edf4f7; color: #3c6377; }
.overview-link-chevron { color: #547281; }
.overview-sample dl { display: grid; gap: 6px; margin: 10px 0 0; }
.overview-sample dl > div { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 5px 10px; align-items: baseline; }
.overview-sample dt { color: var(--muted); font-size: 13px; }
.overview-sample dd { margin: 0; color: var(--text); font-size: 14px; font-weight: 650; font-variant-numeric: tabular-nums; }
@media (max-width: 900px) {
  .overview-layout { grid-template-columns: minmax(0, 1fr); }
  .overview-side { grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr); }
}
@media (max-width: 640px) {
  .overview { gap: 15px; }
  .overview-header { padding-block: 3px 13px; }
  .overview-side { grid-template-columns: minmax(0, 1fr); }
  .overview-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .overview-metric { padding: 12px; }
  .overview-metric:nth-child(3) { border-inline-start: 0; }
  .overview-metric:nth-child(n + 3) { border-top: 1px solid var(--line); }
  .overview-metric:nth-child(2) { border-top-right-radius: 13px; }
  .overview-metric:last-child { border-top-right-radius: 0; }
  .overview-chart { padding: 15px 12px 9px; }
}
</style>
