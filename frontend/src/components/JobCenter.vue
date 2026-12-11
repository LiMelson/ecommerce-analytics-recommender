<script setup>
import DataTable from './DataTable.vue';
import { computed } from 'vue';
import { dateTime, number } from '../data/behavior.js';
import AppIcon from './AppIcon.vue';
import ListPager from './ListPager.vue';
import ListStatus from './ListStatus.vue';

const props = defineProps({
  jobs: { type: Array, required: true },
  page: { type: Number, required: true },
  total: { type: Number, required: true },
  dataset: String,
  retryingJob: String,
  operations: Object,
  operationsUnavailable: Boolean,
  canManage: Boolean,
  canImport: Boolean,
  canRecommend: Boolean,
  loading: Boolean,
  error: String,
});
const emit = defineEmits([
  'refresh', 'page', 'server-import', 'filter', 'clear-filter',
  'download', 'rejects', 'recommend', 'recover', 'retry-training', 'retry-import', 'retry', 'show-retry',
]);
const kinds = { import: '数据导入', train: '模型训练', export: '数据导出' };
const stageNames = {
  queued: '排队中', validating: '校验数据', loading: '写入数据', summarizing: '生成统计',
  exporting: '生成文件', snapshot: '准备训练数据', training: '拟合模型', publishing: '发布模型',
  completed: '完成', failed: '失败',
};
const stateNames = { queued: '排队中', running: '进行中', ready: '完成', failed: '失败' };
const stateColors = { queued: 'neutral', running: 'progress', ready: 'success', failed: 'danger' };
const reasonNames = {
  row_shape: '列数不匹配', required: '缺少必填值', user_id: '用户 ID 无效',
  item_id: '商品 ID 无效', category_id: '类目 ID 无效', behavior_type: '行为类型无效',
  timestamp: '时间无效', row: '行格式无效',
};
const serviceNames = {
  mysql: 'MySQL', clickhouse: 'ClickHouse', recommendation: '推荐服务',
  import_worker: '导入进程', training_worker: '训练进程',
};
const serviceStates = {
  ready: ['在线', 'success'], unconfigured: ['未配置', 'neutral'],
  offline: ['离线', 'danger'], error: ['异常', 'danger'],
};
const displayDataset = computed(() => props.jobs.find((job) => job.dataset_id === props.dataset)?.dataset_name || '');

function duration(seconds) {
  if (!Number.isFinite(seconds)) return '—';
  const n = Math.max(0, Math.round(seconds));
  if (n < 60) return `${n} 秒`;
  if (n < 3600) return `${Math.floor(n / 60)} 分 ${n % 60} 秒`;
  return `${Math.floor(n / 3600)} 小时 ${Math.floor(n / 60) % 60} 分`;
}

function jobElapsed(job) {
  if (!job.started_at) return null;
  return duration((job.status === 'running' ? Date.now() / 1000 : job.updated_at) - job.started_at);
}
</script>

<template>
  <div class="dataset-content job-center">
    <div class="panel-heading job-center-heading">
      <div>
        <h2>后台任务</h2>
        <p class="muted small">跟踪数据入库、模型训练和文件导出。</p>
      </div>
      <div class="inline-actions">
        <button v-if="canManage || canImport" class="button" @click="emit('server-import')">
          <AppIcon name="Upload" :size="15" />导入服务器文件
        </button>
        <button class="button" @click="emit('refresh')"><AppIcon name="RefreshCw" :size="15" />刷新任务</button>
      </div>
    </div>
    <div v-if="canManage && operations" class="operations" aria-label="服务与队列">
      <div class="operations-services">
        <div v-for="(name, key) in serviceNames" :key="key" class="service-status">
          <strong>{{ name }}</strong>
          <span :class="['badge', serviceStates[operations.services[key]]?.[1] || 'neutral']">
            {{ serviceStates[operations.services[key]]?.[0] || '未知' }}
          </span>
        </div>
      </div>
      <dl class="operations-metrics">
        <div><dt>排队 / 运行</dt><dd>{{ number(operations.queue.queued) }} / {{ number(operations.queue.running) }}</dd></div>
        <div><dt>最久排队</dt><dd>{{ duration(operations.queue.oldest_seconds) }}</dd></div>
        <div><dt>推荐错误率</dt><dd>{{ operations.recommendations.requests
          ? `${(100 * operations.recommendations.errors / operations.recommendations.requests).toFixed(1)}%`
          : '—' }}</dd></div>
        <div><dt>推荐耗时 P95</dt><dd>{{ operations.recommendations.p95_ms == null ? '—' : `${number(operations.recommendations.p95_ms)} ms` }}</dd></div>
      </dl>
      <p v-if="operations.recommendations.window_seconds" class="muted small">
        推荐指标统计最近 {{ duration(operations.recommendations.window_seconds) }} · {{ number(operations.recommendations.requests) }} 次请求
      </p>
    </div>
    <p v-else-if="canManage && operationsUnavailable" class="section-note">服务状态暂时无法读取，仍可查看任务记录。</p>
    <div v-if="dataset" class="job-filter">
      <span class="badge progress">{{ displayDataset || '所选数据集' }}</span>
      <button class="text-button" @click="emit('clear-filter')">查看全部任务</button>
    </div>
    <ListStatus :loading="loading" :error="error" :empty="!jobs.length ? '暂无后台任务。提交导入、训练或导出后可在这里查看进度。' : ''" @retry="emit('refresh')" />

    <DataTable caption="后台任务" wide bounded sticky-actions class="job-table" v-if="jobs.length && !loading && !error">
      <thead>
        <tr><th scope="col">数据集与任务</th><th scope="col">阶段</th><th scope="col">处理进度</th><th scope="col">时间</th><th scope="col">详情与操作</th></tr>
      </thead>
      <tbody>
        <tr v-for="job in jobs" :key="job.id">
          <td>
            <button v-if="job.dataset_id" class="text-button job-dataset" @click="emit('filter', job.dataset_id)">
              {{ job.dataset_name || job.dataset_id.slice(0, 12) }}
            </button>
            <span v-else>—</span>
            <small>{{ kinds[job.kind] || job.kind }} · <span class="mono">{{ job.id.slice(0, 8) }}</span></small>
            <small v-if="job.related_job_id">关联任务 <span class="mono">{{ job.related_job_id.slice(0, 8) }}</span></small>
            <small v-if="job.retry_of">原任务 <span class="mono">{{ job.retry_of.slice(0, 8) }}</span></small>
          </td>
          <td><span :class="['badge', stateColors[job.status]]">{{ job.failure_code === 'interrupted' ? '服务中断' : (stageNames[job.stage] || stateNames[job.status] || job.status) }}</span></td>
          <td>
            <strong>{{ number(job.processed_rows || 0) }}{{ job.total_rows ? ` / ${number(job.total_rows)}` : '' }} 条</strong>
            <progress
              v-if="job.total_rows && job.status === 'running'"
              class="job-progress"
              :value="Math.min(job.processed_rows || 0, job.total_rows)"
              :max="job.total_rows"
              aria-label="任务处理进度"
            />
            <details v-if="job.import_report" class="import-report">
              <summary>读取 {{ number(job.import_report.read) }} · 跳过 {{ number(job.import_report.rejected) }}</summary>
              <p v-if="job.import_report.scan_complete === false" class="small">扫描提前终止。</p>
              <ul v-if="Object.keys(job.import_report.reason_counts || {}).length">
                <li v-for="(count, key) in job.import_report.reason_counts" :key="key">{{ reasonNames[key] || key }} · {{ number(count) }} 条</li>
              </ul>
              <ul v-if="job.import_report.examples?.length">
                <li v-for="(example, index) in job.import_report.examples" :key="index">{{ example }}</li>
              </ul>
            </details>
          </td>
          <td>
            <span>{{ job.created_at ? dateTime(job.created_at * 1000) : '—' }}</span>
            <small v-if="jobElapsed(job)">运行 {{ jobElapsed(job) }}</small>
          </td>
          <td class="job-actions-cell">
            <p v-if="job.error" class="error-message">{{ job.error }}</p>
            <div class="job-actions">
              <button v-if="job.import_report?.has_reject_file" class="text-button" @click="emit('rejects', job.id)">下载错误明细</button>
              <button v-if="job.kind === 'export' && job.status === 'ready'" class="text-button" @click="emit('download', job.id)">下载文件</button>
              <button v-if="job.kind === 'train' && job.status === 'ready' && canRecommend" class="text-button" @click="emit('recommend', job)">查看推荐</button>
              <button v-if="job.kind === 'train' && job.status === 'failed' && (canManage || canImport)" class="text-button" @click="emit('retry-training', job)">重试训练</button>
              <button v-if="job.retry_job_id" class="text-button" @click="emit('show-retry', job.retry_job_id)">查看重试任务</button>
              <button v-else-if="job.can_retry" class="text-button" :disabled="Boolean(retryingJob)" @click="emit('retry', job)">
                {{ retryingJob === job.id ? '正在提交…' : (job.kind === 'import' ? '重试导入' : '重试导出') }}
              </button>
              <button v-else-if="job.kind === 'import' && job.status === 'failed' && canImport" class="text-button" @click="emit('retry-import')">重新上传</button>
              <button v-if="job.status === 'running' && canManage && Date.now() / 1000 - job.updated_at > 600" class="text-button" @click="emit('recover', job)">结束中断任务</button>
            </div>
          </td>
        </tr>
      </tbody>
    </DataTable>
    <ListPager :page="page" :total="total" :loading="loading" @change="emit('page', $event)" />
  </div>
</template>
