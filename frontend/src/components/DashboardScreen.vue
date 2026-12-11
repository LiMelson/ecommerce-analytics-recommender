<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import AppChart from './LazyChart.js';
import DataTable from './DataTable.vue';
import AppIcon from './AppIcon.vue';
import FunnelSteps from './FunnelSteps.vue';
import { labelCategory, number } from '../data/behavior.js';
import { activityHeatmapOption, chartColors, hourlyOption, rankColor, segmentOption, seriesColors, trendOption } from '../data/charts.js';

const props = defineProps({
  stats: { type: Object, required: true },
  dataset: Object,
  metrics: Object,
  dateRange: { type: String, required: true },
  canAnalyze: Boolean,
  loading: Boolean,
});
const emit = defineEmits(['navigate']);
const colors = { ...chartColors, amber: chartColors.gold, violet: chartColors.purple };
const segmentColors = {
  潜在转化用户: colors.blue,
  高频活跃用户: colors.teal,
  近期购买用户: '#428f9e',
  高频待唤回用户: colors.amber,
  低频待唤回用户: colors.violet,
};
const segmentFallback = [colors.blue, colors.teal, colors.amber, colors.violet, '#428f9e'];
const dailyLegend = [
  { name: '浏览量', color: seriesColors.pv, axis: '左轴' },
  { name: '购买量', color: seriesColors.buy, axis: '右轴', line: true },
];
const hourlyLegend = [
  { name: '浏览', color: colors.blue, axis: '左轴' }, { name: '收藏', color: colors.violet, axis: '右轴', line: true },
  { name: '加购', color: colors.teal, axis: '右轴', line: true }, { name: '购买', color: colors.amber, axis: '右轴', line: true },
];
const hasOverview = computed(() => props.dataset && props.dataset.id === props.stats.dataset_id);
const ratio = (value, total) => total > 0 ? `${(value / total * 100).toFixed(2)}%` : '—';
const funnel = computed(() => props.metrics?.funnel || []);
const completeRate = computed(() => funnel.value.length > 1 ? ratio(funnel.value.at(-1).value, funnel.value[0].value) : '—');
const compactCount = (value) => {
  if (value >= 1e8) return `${Number((value / 1e8).toFixed(1))}亿`;
  return value >= 10000 ? `${Number((value / 10000).toFixed(1))}万` : number(value);
};
const kpis = computed(() => [
  { name: '活跃用户', value: props.stats.users, icon: 'Users', color: 'teal' },
  { name: '加购事件', value: props.stats.counts.cart, icon: 'ShoppingCart', color: 'blue' },
  { name: '购买事件', value: props.stats.counts.buy, icon: 'ShoppingBag', color: 'amber' },
  { name: '完整路径转化率', value: completeRate.value, icon: 'ChartNoAxesCombined', color: 'green', note: '完成购买路径的组合 ÷ 浏览组合', analysis: true },
].filter(kpi => !kpi.analysis || props.canAnalyze));

const screenRoot = ref(null);
const fullscreenSupported = ref(false);
const fullscreen = ref(false);
const fullscreenError = ref('');
const seriesVisibility = reactive({ daily: {}, hourly: {} });
const dailyDays = computed(() => hasOverview.value ? props.stats.days : []);
const hourlyRows = computed(() => props.metrics?.hourly || []);
const trendColumns = {
  daily: [['pv', '浏览量'], ['buy', '购买量']],
  hourly: [['pv', '浏览量'], ['fav', '收藏量'], ['cart', '加购量'], ['buy', '购买量']],
};
const purchasePeak = computed(() => dailyDays.value.reduce((peak, day) => day.buy > (peak?.buy || 0) ? day : peak, null));
const heatmapSelection = ref(null);
watch(() => props.dataset?.id, () => { heatmapSelection.value = null; });
const heatmapKey = computed(() => heatmapSelection.value ?? (props.stats.counts.pv ? 'pv' : 'buy'));
const heatmapLabels = { pv: '浏览', buy: '购买' };
const heatmapRows = computed(() => props.metrics?.heatmap || []);
const heatmapDataOpen = ref(false);
const heatmap = computed(() => heatmapRows.value.length
  ? activityHeatmapOption(heatmapRows.value, heatmapKey.value, heatmapLabels[heatmapKey.value]) : null);

function syncFullscreen() {
  fullscreen.value = document.fullscreenElement === screenRoot.value;
}

async function toggleFullscreen() {
  fullscreenError.value = '';
  try {
    if (fullscreen.value) await document.exitFullscreen();
    else await screenRoot.value.requestFullscreen();
  } catch {
    fullscreenError.value = '暂时无法切换全屏。';
  }
}

onMounted(() => {
  fullscreenSupported.value = Boolean(document.fullscreenEnabled && screenRoot.value?.requestFullscreen);
  document.addEventListener('fullscreenchange', syncFullscreen);
});
onBeforeUnmount(() => document.removeEventListener('fullscreenchange', syncFullscreen));

const daily = computed(() => {
  const days = dailyDays.value;
  if (!days.length) return null;
  const option = trendOption(days);
  option.grid = { top: 19, bottom: 30, left: 52, right: 47 };
  option.legend = { show: false, selected: { ...seriesVisibility.daily } };
  option.tooltip = { ...option.tooltip, valueFormatter: (value) => `${number(value)} 次` };
  option.xAxis = { ...option.xAxis, data: days.map((day) => day.day), boundaryGap: true };
  option.xAxis.axisLabel = { ...option.xAxis.axisLabel, formatter: (day) => day.slice(5), hideOverlap: true, margin: 9 };
  option.yAxis.forEach((axis, index) => {
    axis.name = '';
    axis.minInterval = 1;
    axis.splitNumber = 4;
    axis.axisLabel = { ...axis.axisLabel, formatter: compactCount, color: dailyLegend[index].color, margin: 8 };
  });
  option.series = [
    {
      name: '浏览量', type: 'bar', data: days.map((day) => day.pv), barMaxWidth: 35,
      itemStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [
        { offset: 0, color: colors.blue }, { offset: 1, color: 'transparent' },
      ] }, borderRadius: [4, 4, 0, 0] },
    },
    {
      name: '购买量', type: 'line', yAxisIndex: 1, data: days.map((day) => day.buy),
      lineStyle: { color: colors.amber, width: 2.5 }, itemStyle: { color: colors.amber },
      symbol: 'circle', symbolSize: 6, showSymbol: days.length <= 2, z: 3,
      markPoint: purchasePeak.value ? { symbol: 'circle', symbolSize: 11, label: { show: false },
        tooltip: { show: false }, data: [{ coord: [purchasePeak.value.day, purchasePeak.value.buy] }] } : undefined,
    },
  ];
  return option;
});

const hourly = computed(() => {
  const values = props.metrics?.hourly;
  if (!values?.length) return null;
  const option = hourlyOption(values);
  if (!option.series.length) return null;
  option.grid = { top: 14, bottom: 30, left: 49, right: 49 };
  option.legend = { show: false, selected: { ...seriesVisibility.hourly } };
  option.tooltip = { ...option.tooltip, valueFormatter: (value) => `${number(value)} 次` };
  option.xAxis.axisLabel = { ...option.xAxis.axisLabel, interval: 5, hideOverlap: true, margin: 9 };
  option.yAxis.forEach((axis) => {
    axis.name = '';
    axis.splitNumber = 4;
    axis.axisLabel = { ...axis.axisLabel, formatter: compactCount, margin: 8 };
  });
  option.series.forEach((series) => {
    const color = hourlyLegend.find((entry) => entry.name === series.name).color;
    series.itemStyle.color = color;
    if (series.lineStyle) series.lineStyle.color = color;
  });
  return option;
});

const rfGroups = computed(() => (props.metrics?.rf || []).map((group, index) => ({
  ...group,
  color: segmentColors[group.name] || segmentFallback[index % segmentFallback.length],
})));
const rfTotal = computed(() => rfGroups.value.reduce((sum, group) => sum + group.value, 0));
const retentionValues = computed(() => {
  const cohorts = props.metrics?.retention || [];
  return Array.from({ length: 7 }, (_, offset) => {
    let users = 0;
    let retained = 0;
    for (const cohort of cohorts) {
      const rate = cohort.retention[offset + 1];
      if (!Number.isFinite(rate)) continue;
      users += cohort.users;
      retained += cohort.users * rate;
    }
    return users ? Math.round(retained / users * 1000) / 10 : null;
  });
});

const rf = computed(() => {
  if (!rfTotal.value) return null;
  const option = segmentOption(rfGroups.value);
  option.legend = { show: false };
  option.series[0] = {
    ...option.series[0], center: ['50%', '50%'], radius: ['70%', '94%'], stillShowZeroSum: false,
    data: rfGroups.value.map(({ name, value, color }) => ({ name, value, itemStyle: { color } })),
    itemStyle: { borderColor: '#fafdfe', borderWidth: 2 },
  };
  return option;
});

const retention = computed(() => {
  const values = retentionValues.value;
  if (!values.some(Number.isFinite)) return null;
  const days = values.map((_, i) => `第 ${i + 1} 天`);
  const upper = Math.max(10, Math.ceil(Math.max(...values) / 10) * 10);
  return {
    grid: { top: 15, bottom: 26, left: 39, right: 16 },
    tooltip: { trigger: 'axis', renderMode: 'richText', valueFormatter: (value) => Number.isFinite(value) ? `${value}%` : '未覆盖' },
    xAxis: { type: 'category', boundaryGap: false, data: days, axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: '#506779', interval: 1, hideOverlap: true } },
    yAxis: { type: 'value', min: 0, max: upper, splitNumber: 4, axisLabel: { color: '#506779', formatter: '{value}%' }, splitLine: { lineStyle: { color: '#deeaee' } } },
    series: [{ name: '留存率', type: 'line', data: values, itemStyle: { color: colors.teal }, lineStyle: { width: 2.5 }, areaStyle: { opacity: .12 }, symbolSize: 7 }],
  };
});

const panels = computed(() => [
  { id: 'daily', title: '每日行为趋势', description: '按日期汇总行为次数', label: '每日浏览量与购买量分别使用左右坐标轴', height: 'var(--trend-height)', option: daily.value, legend: dailyLegend },
  { id: 'funnel', metric: 'funnel', title: '行为转化漏斗', description: '按同一用户和商品的顺序路径统计' },
  { id: 'heatmap', metric: 'heatmap', title: '行为时段热力图', description: '按北京时间展示样本最近 28 天', label: `${heatmapLabels[heatmapKey.value]}事件按日期与小时的分布`, height: Math.max(170, heatmapRows.value.length / 24 * 11 + 70), option: heatmap.value },
  { id: 'hourly', metric: 'hourly', title: '每时行为趋势', description: '按北京时间汇总行为次数', label: '北京时间 24 小时内各类行为的事件分布', height: 'var(--trend-height)', option: hourly.value, legend: hourlyLegend.filter((entry) => hourly.value?.series.some((series) => series.name === entry.name)) },
  { id: 'rfm', metric: 'rf', title: 'RF 用户分群', description: '最近购买间隔与购买频次', label: '按最近购买时间与购买频次划分的用户分布', height: 142, option: rf.value },
  { id: 'retention', metric: 'retention', title: '用户留存趋势', description: '按用户数加权，仅统计已覆盖的日期', label: '加权用户留存率，第 1 天到第 7 天', height: 180, option: retention.value, empty: '暂无次日及后续留存数据' },
]);
const rankings = [
  { id: 'categories', metric: 'category', title: '购买类目排行' },
  { id: 'products', metric: 'product', title: '购买商品排行' },
];
const analysisPanels = computed(() => props.canAnalyze ? panels.value : panels.value.slice(0, 1));
const screenWidth = ref(0);
const screenFont = computed(() => screenWidth.value >= 1600 ? 14 : screenWidth.value >= 1200 ? 13 : 12);
const rankingLimit = computed(() => screenWidth.value >= 1440 ? 8 : 5);
const displayPanels = computed(() => analysisPanels.value.map((panel) => {
  if (!panel.option) return panel;
  const resizeAxis = (axis) => ({ ...axis, axisLabel: { ...axis.axisLabel, fontSize: screenFont.value } });
  const axes = (axis) => Array.isArray(axis) ? axis.map(resizeAxis) : resizeAxis(axis);
  const { xAxis, yAxis, ...option } = panel.option;
  return { ...panel, option: {
    ...option,
    ...(xAxis ? { xAxis: axes(xAxis) } : {}), ...(yAxis ? { yAxis: axes(yAxis) } : {}),
  } };
}));
const shortcuts = [
  ['daily', '趋势'], ['funnel', '漏斗'], ['heatmap', '热力'], ['rfm', '分群'], ['retention', '留存'], ['ranking', '排行'],
];
function jumpTo(id) {
  const target = screenRoot.value?.querySelector(`[data-screen-section="${id}"]`);
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: 'start' });
}
let screenObserver;
onMounted(() => {
  screenWidth.value = screenRoot.value?.clientWidth || 0;
  if (typeof ResizeObserver === 'undefined') return;
  screenObserver = new ResizeObserver(([entry]) => { screenWidth.value = entry.contentRect.width; });
  screenObserver.observe(screenRoot.value);
});
onBeforeUnmount(() => screenObserver?.disconnect());

function metricPlaceholder(key, empty = '暂无可展示的数据') {
  if (props.loading && props.metrics?.[key] === undefined) return '正在读取数据…';
  return props.metrics?.[key] === null ? '这项指标暂不可用' : empty;
}

function chartPlaceholder(panel) {
  if (panel.metric) return metricPlaceholder(panel.metric, panel.empty);
  return props.loading && !hasOverview.value ? '正在读取数据…' : '暂无趋势数据';
}
</script>

<template>
  <section ref="screenRoot" class="analytics-screen" aria-labelledby="analytics-screen-title">
    <header class="screen-banner">
      <div class="screen-banner-heading">
        <span class="screen-banner-icon"><AppIcon name="PanelsTopLeft" :size="25" /></span>
        <div>
          <h1 id="analytics-screen-title">电商用户行为数据大屏</h1>
          <p v-if="dataset" class="screen-dataset-meta">
            <span>{{ dataset.name }}</span><span><AppIcon name="CalendarDays" :size="14" />{{ dateRange }}</span>
          </p>
        </div>
      </div>
      <div class="screen-banner-actions">
        <button class="screen-header-button" @click="emit('navigate', 'home')"><AppIcon name="House" :size="16" />返回首页</button>
        <button v-if="fullscreenSupported" class="screen-header-button" @click="toggleFullscreen">
          <AppIcon :name="fullscreen ? 'X' : 'Maximize2'" :size="16" />{{ fullscreen ? '退出全屏' : '全屏展示' }}
        </button>
      </div>
    </header>
    <p v-if="fullscreenError" class="screen-status" role="status">{{ fullscreenError }}</p>

    <dl v-if="dataset" class="screen-metrics" :class="{ 'screen-metrics-compact': !canAnalyze }" aria-label="核心行为指标">
      <div v-for="kpi in kpis" :key="kpi.name" class="screen-metric" :class="`tone-${kpi.color}`">
        <dt :title="kpi.note">{{ kpi.name }}<AppIcon :name="kpi.icon" :size="16" /></dt>
        <dd>{{ hasOverview ? (typeof kpi.value === 'number' ? number(kpi.value) : kpi.value) : '—' }}</dd>
        <dd v-if="kpi.note" class="screen-metric-note">{{ kpi.note }}</dd>
      </div>
    </dl>

    <nav v-if="dataset && canAnalyze" class="screen-section-nav" aria-label="大屏章节">
      <button v-for="[id, label] in shortcuts" :key="id" type="button" @click="jumpTo(id)">{{ label }}</button>
    </nav>
    <div v-if="dataset" class="screen-chart-grid" :class="{ 'screen-overview-only': !canAnalyze }">
      <article v-for="panel in displayPanels" :key="panel.id" class="screen-analysis-card" :class="`screen-card-${panel.id}`" :aria-label="panel.title" :data-screen-section="panel.id" tabindex="-1">
        <div class="screen-card-heading">
          <div><h2>{{ panel.title }}</h2><p>{{ panel.description }}</p></div>
          <button v-if="canAnalyze && panel.id !== 'heatmap'" class="screen-details" :aria-label="`查看${panel.title}`" @click="emit('navigate', panel.id)">查看</button>
          <div v-if="panel.id === 'heatmap' && panel.option" class="screen-legend screen-heatmap-controls" role="group" aria-label="热力图行为">
            <button v-for="(label, key) in heatmapLabels" :key="key" class="screen-legend-key" :aria-pressed="heatmapKey === key" @click="heatmapSelection = key">{{ label }}</button>
          </div>
        </div>
        <div v-if="panel.option && panel.legend" class="screen-legend" role="group" :aria-label="`${panel.title}图例`">
          <button v-for="entry in panel.legend" :key="entry.name" class="screen-legend-key"
            :aria-pressed="seriesVisibility[panel.id][entry.name] !== false"
            @click="seriesVisibility[panel.id][entry.name] = seriesVisibility[panel.id][entry.name] === false">
            <span class="screen-legend-symbol" :class="{ 'is-line': entry.line }" :style="{ background: entry.color }" aria-hidden="true"></span>
            {{ entry.name }}<small v-if="entry.axis">{{ entry.axis }}</small>
          </button>
        </div>
        <p v-if="panel.id === 'daily' && purchasePeak && seriesVisibility.daily['购买量'] !== false" class="screen-peak">
          购买峰值 <strong>{{ number(purchasePeak.buy) }} 次</strong><span>{{ purchasePeak.day }}</span>
        </p>
        <FunnelSteps v-if="panel.id === 'funnel' && metrics?.funnel" :stages="funnel" />
        <div v-else-if="panel.option" :class="{ 'screen-donut': panel.id === 'rfm' }">
          <AppChart :option="panel.option" :height="panel.height" :label="`${panel.title}，${panel.label}。可查看数据表。`" :heatmap="panel.id === 'heatmap'" />
          <div v-if="panel.id === 'rfm'" class="screen-donut-total">
            <strong>{{ number(rfTotal) }}</strong><span>分群用户</span>
          </div>
        </div>
        <p v-else class="screen-empty">{{ chartPlaceholder(panel) }}</p>
        <table v-if="panel.id === 'rfm' && panel.option" class="screen-key-table" aria-label="各分群用户数与占比">
          <caption class="sr-only">RF 分群用户数与占比</caption>
          <thead><tr><th scope="col">用户分群</th><th scope="col">人数</th><th scope="col">占比</th></tr></thead>
          <tbody>
            <tr v-for="group in rfGroups" :key="group.name">
              <th scope="row"><i :style="{ background: group.color }" aria-hidden="true"></i>{{ group.name }}</th>
              <td>{{ number(group.value) }}</td><td>{{ ratio(group.value, rfTotal) }}</td>
            </tr>
          </tbody>
        </table>
        <details v-if="trendColumns[panel.id] && panel.option" class="chart-data">
          <summary>查看{{ panel.id === 'daily' ? '每日' : '每时' }}数据</summary>
          <DataTable :caption="panel.title" bounded>
            <thead><tr><th scope="col">{{ panel.id === 'daily' ? '日期' : '小时' }}</th><th v-for="[key, label] in trendColumns[panel.id]" :key="key" scope="col">{{ label }}</th></tr></thead>
            <tbody>
              <tr v-for="row in panel.id === 'daily' ? dailyDays : hourlyRows" :key="row.day ?? row.hour">
                <th scope="row">{{ row.day ?? (String(row.hour).padStart(2, '0') + ':00') }}</th>
                <td v-for="[key] in trendColumns[panel.id]" :key="key">{{ number(row[key]) }}</td>
              </tr>
            </tbody>
          </DataTable>
        </details>
        <p v-if="panel.id === 'retention' && retentionValues[0] !== null" class="screen-retention-summary">
          <span>次日加权留存</span><strong>{{ retentionValues[0].toFixed(1) }}%</strong>
        </p>
        <details v-if="panel.id === 'retention' && panel.option" class="chart-data">
          <summary>查看留存数据</summary>
          <table class="screen-key-table" aria-label="加权留存率">
            <caption class="sr-only">加权留存率</caption>
            <thead><tr><th scope="col">首现后</th><th scope="col">加权留存率</th></tr></thead>
            <tbody><tr v-for="(value, index) in retentionValues" :key="index"><th scope="row">第 {{ index + 1 }} 天</th><td>{{ value == null ? '—' : `${value.toFixed(1)}%` }}</td></tr></tbody>
          </table>
        </details>
        <details v-if="panel.id === 'heatmap' && panel.option" class="chart-data" @toggle="heatmapDataOpen = $event.currentTarget.open">
          <summary>查看热力图数据</summary>
          <DataTable v-if="heatmapDataOpen" caption="热力图数据" bounded>
              <thead><tr><th scope="col">日期</th><th scope="col">小时</th><th scope="col">{{ heatmapLabels[heatmapKey] }}次数</th></tr></thead>
              <tbody><tr v-for="row in heatmapRows" :key="`${row.day}-${row.hour}`"><td>{{ row.day }}</td><td>{{ String(row.hour).padStart(2, '0') }}:00</td><td>{{ number(row[heatmapKey]) }}</td></tr></tbody>
          </DataTable>
        </details>
      </article>
    </div>

    <div v-if="dataset && canAnalyze" class="screen-detail-grid" data-screen-section="ranking" tabindex="-1">
      <article v-for="ranking in rankings" :key="ranking.id" class="screen-analysis-card" :aria-label="ranking.title">
        <div class="screen-card-heading">
          <div><h2>{{ ranking.title }}</h2><p>按购买事件数取前 {{ rankingLimit }} 名</p></div>
          <button class="screen-details" :aria-label="`查看${ranking.title}`" @click="emit('navigate', ranking.id)">查看</button>
        </div>
        <ol v-if="metrics?.[ranking.metric]?.length" class="screen-ranking">
          <li v-for="(entry, index) in metrics[ranking.metric].slice(0, rankingLimit)" :key="entry.id">
            <span class="screen-rank-order" aria-hidden="true">{{ index + 1 }}</span>
            <span class="screen-rank-item" :title="entry.id">{{ ranking.id === 'categories' ? labelCategory(entry.id, dataset?.is_demo) : `商品 ${entry.id}` }}</span>
            <b>{{ number(entry.count) }}</b>
            <span class="screen-rank-track" aria-hidden="true"><i :style="{ width: `${entry.count / Math.max(1, metrics[ranking.metric][0].count) * 100}%`, backgroundColor: rankColor(index + 1) }"></i></span>
          </li>
        </ol>
        <p v-else class="screen-empty">{{ metricPlaceholder(ranking.metric, '暂无购买记录') }}</p>
      </article>
    </div>
  </section>
</template>

<style scoped>
.analytics-screen {
  --screen-ink: #153444;
  --screen-muted: #496272;
  --screen-gap: clamp(10px, 1.1vw, 16px);
  --trend-height: 228px;
  container-type: inline-size;
  min-width: 0;
  padding: clamp(10px, 1.25vw, 18px);
  border: 1px solid #28525a;
  border-radius: 14px;
  background: radial-gradient(ellipse at top left, #1c4951, #10333d 44%, #102832);
  color: var(--screen-ink);
}
.analytics-screen:fullscreen { padding: clamp(14px, 2vw, 30px); border: 0; border-radius: 0; overflow: auto; }
.analytics-screen:fullscreen::backdrop { background: #102e36; }
.screen-banner { display: flex; justify-content: space-between; align-items: center; gap: 12px 16px; flex-wrap: wrap; padding: 12px 14px; background: #1b525b; color: #fff; border-radius: 9px; }
.screen-banner-heading, .screen-dataset-meta, .screen-dataset-meta > span { display: flex; align-items: center; gap: 8px; }
.screen-banner-heading { gap: 12px; flex: 1 1 320px; min-width: 0; }
.screen-banner-heading > div { min-width: 0; }
.screen-banner-icon { display: grid; place-items: center; width: 41px; height: 41px; flex: none; color: #e3f8f4; border: 1px solid #79a5a8; border-radius: 8px; background: #2b7177; }
.screen-banner h1 { color: inherit; margin: 0; font-size: clamp(20px, 2.3vw, 30px); font-weight: 710; letter-spacing: .01em; line-height: 1.28; }
.screen-dataset-meta { flex-wrap: wrap; margin: 4px 0 0; color: #e0f2f4; font-size: .81rem; }
.screen-dataset-meta > span { min-width: 0; overflow-wrap: anywhere; }
.screen-dataset-meta > span + span { margin-left: 4px; }
.screen-banner-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 7px; }
.screen-header-button { display: inline-flex; align-items: center; gap: 6px; padding: 6px 9px; min-height: 36px; border: 1px solid #8ab4b6; border-radius: 6px; color: #f1fbfa; background: #245a63; font-size: .81rem; white-space: nowrap; }
.screen-header-button:hover { background: #327078; }
.screen-header-button:focus-visible { outline: 2px solid #ffe4aa; outline-offset: 3px; }
.screen-status { margin: 8px 4px; color: #ffe6b7; font-size: .85rem; }

.screen-metrics, .screen-chart-grid, .screen-detail-grid { display: grid; gap: var(--screen-gap); margin: var(--screen-gap) 0 0; }
.screen-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.screen-metric, .screen-analysis-card { min-width: 0; border: 1px solid #d7e5ea; border-radius: 9px; background: #fafdfe; }
.screen-metric { padding: 10px 13px 11px; border-color: var(--metric-line); background: var(--metric-tint); }
.tone-teal { --metric-color: #206d70; --metric-line: #9ccdc7; --metric-tint: #ddf1ef; }
.tone-blue { --metric-color: #345c8b; --metric-line: #a9c5dd; --metric-tint: #e0effb; }
.tone-amber { --metric-color: #885320; --metric-line: #e2c29c; --metric-tint: #fbeedc; }
.tone-green { --metric-color: #2e6955; --metric-line: #adcbba; --metric-tint: #e4f2e9; }
.screen-metric dt { display: flex; align-items: center; justify-content: space-between; gap: 5px; color: var(--screen-ink); font-size: .85rem; font-weight: 620; }
.screen-metric dt svg { flex: none; color: var(--metric-color); }
.screen-metric dd { margin: 5px 0 0; color: var(--metric-color); font-size: clamp(22px, 3.3cqw, 41px); font-weight: 740; line-height: 1.18; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.screen-metric .screen-metric-note { margin-top: 3px; color: var(--screen-muted); font-size: var(--text-xs); font-weight: 500; line-height: 1.3; }

.screen-analysis-card { --trend-height: 228px; padding: 13px clamp(11px, 1.1vw, 17px); }
.screen-card-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; margin: 0 0 8px; }
.screen-card-heading h2 { margin: 0; color: var(--screen-ink); font-size: clamp(1rem, 1.35cqw, 1.13rem); line-height: 1.35; font-weight: 710; }
.screen-card-heading p { margin: 3px 0 0; color: var(--screen-muted); font-size: .79rem; line-height: 1.4; }
.screen-details { min-height: 32px; padding: 4px 9px; border: 1px solid #b9d6d8; color: #196466; border-radius: 6px; font-size: .82rem; white-space: nowrap; }
.screen-details:hover { background: #e5f2f1; }
.screen-legend { display: flex; flex-wrap: wrap; gap: 5px 6px; min-height: 29px; margin: 2px 0 4px; }
.screen-legend-key { display: flex; align-items: center; gap: 5px; min-height: 28px; padding: 3px 7px; border: 1px solid #d5e3e9; border-radius: 5px; background: #f0f6f8; color: var(--screen-ink); font-size: .78rem; line-height: 1.2; }
.screen-legend-key:hover { border-color: #9dbfc9; }
.screen-legend-key small { color: var(--screen-muted); font-size: var(--text-xs); }
.screen-legend-key[aria-pressed='false'] { background: transparent; text-decoration: line-through; }
.screen-legend-symbol { width: 10px; height: 8px; border-radius: 2px; }
.screen-legend-symbol.is-line { height: 3px; }
.screen-peak { display: flex; flex-wrap: wrap; align-items: baseline; gap: 5px 8px; width: fit-content; margin: 6px 0 2px; padding: 4px 8px; border-radius: 5px; background: #f8eddd; color: #765025; font-size: .76rem; font-variant-numeric: tabular-nums; }
.screen-peak strong { color: #7e4319; }
.screen-heatmap-controls { justify-content: flex-end; margin: 0; }
.screen-heatmap-controls .screen-legend-key[aria-pressed='false'] { text-decoration: none; }
.screen-heatmap-controls .screen-legend-key[aria-pressed='true'] { background: #17666c; border-color: #17666c; color: #fff; }
.screen-donut { position: relative; }
.screen-donut-total { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; pointer-events: none; color: var(--screen-muted); font-size: .72rem; }
.screen-donut-total strong { font-size: 1rem; line-height: 1.25; color: var(--screen-ink); font-variant-numeric: tabular-nums; }

.screen-key-table { width: 100%; margin: 4px 0 0; table-layout: auto; border-collapse: collapse; font-variant-numeric: tabular-nums; }
.screen-key-table :is(td, th) { padding: 5px 2px; background: transparent; border: 0; text-align: right; font-size: .77rem; color: var(--screen-ink); white-space: nowrap; }
.screen-key-table :is(td, th):first-child { padding-right: 5px; text-align: left; white-space: normal; }
.screen-key-table thead th { color: var(--screen-muted); font-weight: 630; }
.screen-key-table tbody tr { border-top: 1px solid #e2ecef; }
.screen-key-table tbody th { font-weight: 540; }
.screen-key-table i { display: inline-block; width: 7px; height: 7px; margin-right: 5px; border-radius: 2px; vertical-align: 1px; }
.screen-retention-summary { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px; background: #e2f0ee; border-radius: 6px; color: #305b61; font-size: .82rem; }
.screen-retention-summary strong { color: #155a60; font-size: .95rem; }

.screen-ranking { display: grid; gap: 8px; padding: 0; list-style: none; margin: 9px 0 1px; }
.screen-ranking li { display: grid; gap: 3px 8px; grid-template-columns: 23px minmax(0, 1fr) auto; align-items: center; font-size: .82rem; }
.screen-rank-order { display: inline-grid; place-items: center; color: #2f666b; background: #e5f1f2; border-radius: 4px; font-weight: 680; width: 22px; height: 22px; }
.screen-rank-item { min-width: 0; overflow-wrap: anywhere; }
.screen-ranking b { font-variant-numeric: tabular-nums; color: #254a61; font-weight: 680; }
.screen-rank-track { grid-column: 2 / -1; display: block; height: 6px; background: #e6eff1; border-radius: 3px; overflow: hidden; }
.screen-rank-track i { display: block; height: 100%; background: #238184; border-radius: inherit; }
.screen-detail-grid article:last-child .screen-rank-track i { background: #416d9f; }
.screen-empty { display: grid; place-items: center; min-height: 154px; padding: 12px; color: var(--screen-muted); font-size: .84rem; text-align: center; }
.screen-section-nav { display: none; }
.screen-chart-grid { align-items: start; }
.screen-ranking li { font-size: clamp(13px, 1.05cqw, 15px); }
@media (max-width: 760px) {
  .screen-section-nav { display: flex; gap: 6px; position: sticky; top: 0; overflow-x: auto; z-index: 5; margin-top: 10px; padding: 4px; border-radius: 8px; background: var(--surface); }
  .screen-section-nav button { flex: 1 0 auto; min-height: 44px; padding-inline: 5px; color: var(--primary-dark); font-size: 13px; }
  [data-screen-section] { scroll-margin-top: 58px; }
}

@container (min-width: 580px) {
  .screen-metrics { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .screen-metrics-compact { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .screen-chart-grid, .screen-detail-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .screen-card-retention, .screen-overview-only > .screen-card-daily { grid-column: 1 / -1; }
}
@container (min-width: 850px) {
  .screen-analysis-card { --trend-height: 234px; }
  .screen-chart-grid { grid-template-columns: repeat(12, minmax(0, 1fr)); }
  .screen-chart-grid > .screen-analysis-card { grid-column: span 6; }
  .screen-chart-grid > .screen-card-daily { grid-column: span 8; }
  .screen-chart-grid > .screen-card-funnel { grid-column: span 4; }
  .screen-chart-grid > .screen-card-heatmap { grid-column: span 7; }
  .screen-chart-grid > .screen-card-hourly { grid-column: span 5; }
  .screen-overview-only > .screen-card-daily { grid-column: 1 / -1; }
}
@container (min-width: 1150px) {
  .screen-analysis-card { --trend-height: 265px; }
}

</style>
