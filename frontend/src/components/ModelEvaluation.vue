<script setup>
import DataTable from './DataTable.vue';
import { computed, ref, watch } from 'vue';
import { dateTime, number } from '../data/behavior.js';
import AppIcon from './AppIcon.vue';
import EmptyState from './EmptyState.vue';

const props = defineProps({
  model: Object,
  versions: { type: Array, default: () => [] },
  pending: Boolean,
  canTrain: Boolean,
  canActivate: Boolean,
  busy: Boolean,
});
const emit = defineEmits(['train', 'activate']);
const inspected = ref('');
const selected = computed(() => props.versions.find((model) => model.id === inspected.value) || props.model);
const metrics = computed(() => selected.value?.metrics || {});
const measures = [
  { key: 'recall_at_10', label: 'Recall@10', help: '前十件商品覆盖了多少实际购买商品' },
  { key: 'ndcg_at_10', label: 'NDCG@10', help: '实际购买商品在前十件中的排序质量' },
  { key: 'coverage_at_10', label: '商品覆盖率', help: '前十结果中的不同商品占候选目录的比例' },
];
const percent = (value) => Number.isFinite(value) ? `${(value * 100).toFixed(2)}%` : '—';
const seconds = (value) => `${value.toFixed(2)} 秒`;
function snapshotSize(bytes) {
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(2)} MiB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(2)} KiB`;
  return `${number(bytes)} B`;
}

watch(() => props.model?.id, () => { inspected.value = ''; });
</script>

<template>
  <section class="panel model-evaluation" aria-label="模型评估与版本">
    <div class="panel-heading model-evaluation-heading">
      <div>
        <h2><span class="heading-mark"></span>模型评估与版本</h2>
        <p class="muted small">以相同数据和购买目标比较两种推荐方法。</p>
      </div>
      <button v-if="canTrain && model" class="button" :disabled="pending || busy" @click="emit('train')">
        <AppIcon name="RefreshCw" :size="15" />{{ pending ? '新版本训练中' : '训练新版本' }}
      </button>
    </div>
    <div v-if="selected" class="model-version-inspect">
      <span class="mono">{{ selected.id }}</span>
      <span :class="['badge', selected.id === model?.id ? 'success' : 'neutral']">
        {{ selected.id === model?.id ? '正在使用' : '历史或候选版本' }}
      </span>
    </div>
    <template v-if="metrics.evaluation_users > 0">
      <DataTable caption="模型离线评估指标" class="evaluation-table">
        <thead>
          <tr><th scope="col">离线指标</th><th scope="col">ItemCF</th><th scope="col">Popular 热门榜</th></tr>
        </thead>
        <tbody>
          <tr v-for="entry in measures" :key="entry.key">
            <th scope="row">{{ entry.label }}<small>{{ entry.help }}</small></th>
            <td>{{ percent(metrics['itemcf_' + entry.key]) }}</td>
            <td>{{ percent(metrics['popular_' + entry.key]) }}</td>
          </tr>
        </tbody>
      </DataTable>
      <p class="section-note">
        训练段 {{ number(metrics.evaluation_fit_rows) }} 条 · 验证段 {{ number(metrics.evaluation_target_rows) }} 条
        · 可评估用户 {{ number(metrics.evaluation_users) }} 人
        <template v-if="metrics.evaluation_cutoff_ms"> · 验证开始于 {{ dateTime(metrics.evaluation_cutoff_ms) }}</template>
      </p>
    </template>
    <EmptyState v-else icon="ChartColumn" title="暂无离线评估" :description="metrics.evaluation_users === 0
      ? '验证时间段需要包含可推荐商品的购买记录。'
      : selected ? '此版本未记录离线评估。' : '模型训练完成后可查看评估。'" />
    <dl v-if="metrics.fit_seconds != null || metrics.training_rows != null || metrics.snapshot_bytes != null" class="evaluation-resources">
      <div v-if="metrics.training_rows != null"><dt>训练记录</dt><dd>{{ number(metrics.training_rows) }} 条</dd></div>
      <div v-if="metrics.fit_seconds != null"><dt>模型拟合</dt><dd>{{ seconds(metrics.fit_seconds) }}</dd></div>
      <div v-if="metrics.evaluation_seconds != null"><dt>离线评估</dt><dd>{{ seconds(metrics.evaluation_seconds) }}</dd></div>
      <div v-if="metrics.peak_rss_mib != null"><dt>训练进程峰值内存</dt><dd>{{ number(Math.round(metrics.peak_rss_mib)) }} MiB</dd></div>
      <div v-if="metrics.snapshot_bytes != null"><dt>训练快照</dt><dd>{{ snapshotSize(metrics.snapshot_bytes) }}</dd></div>
      <div v-if="metrics.snapshot_seconds != null"><dt>生成快照</dt><dd>{{ seconds(metrics.snapshot_seconds) }}</dd></div>
      <div v-if="metrics.snapshot_read_seconds != null"><dt>读取快照</dt><dd>{{ seconds(metrics.snapshot_read_seconds) }}</dd></div>
    </dl>
    <details v-if="versions.length" class="model-history">
      <summary>模型版本（{{ versions.length }}）</summary>
      <ul>
        <li v-for="version in versions" :key="version.id">
          <div>
            <strong>{{ version.name }}</strong>
            <small class="mono">{{ version.id }}</small>
          </div>
          <div class="model-history-actions">
            <span v-if="version.id === model?.id" class="badge success">正在使用</span>
            <button class="text-button" :aria-pressed="selected?.id === version.id" @click="inspected = version.id">
              查看评估
            </button>
            <button v-if="canActivate && version.id !== model?.id" class="button" :disabled="busy" @click="emit('activate', version)">
              启用此版本
            </button>
          </div>
        </li>
      </ul>
    </details>
  </section>
</template>
