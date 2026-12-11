<script setup>
import DataTable from './DataTable.vue';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { api, queryString, saveBlob } from '../api.js';
import { dateTime, formatModelScore, number } from '../data/behavior.js';
import AppIcon from './AppIcon.vue';
import ListPager from './ListPager.vue';

const props = defineProps({
  datasetId: { type: String, required: true },
  latestRunId: { type: String, default: '' },
});
const pageSize = 10;
const page = ref(1);
const total = ref(0);
const rows = ref([]);
const loading = ref(false);
const listError = ref('');
const detail = ref(null);
const expanded = ref('');
const detailLoading = ref(false);
const actionError = ref('');
const saving = ref(false);
const downloading = ref('');
const updatedReview = ref(null);
let listSequence = 0;
let detailSequence = 0;
let active = true;

const labels = {
  helpful: { text: '符合预期', color: 'success' },
  unhelpful: { text: '不符合预期', color: 'danger' },
};
const reviewStatus = (value) => labels[value] || { text: '待复核', color: 'neutral' };
const runPath = (id) => `/recommendations/history/${encodeURIComponent(id)}`;
const formatTime = (seconds) => Number.isFinite(seconds) ? dateTime(seconds * 1000) : '—';
const latestReview = computed(() => {
  const id = props.latestRunId;
  const summary = updatedReview.value?.id === id
    ? updatedReview.value
    : rows.value.find((row) => row.id === id);
  return summary?.feedback ?? null;
});
const reviewTargets = computed(() => {
  const targets = [];
  if (props.latestRunId)
    targets.push({ id: props.latestRunId, label: '当前结果', feedback: latestReview.value });
  if (detail.value && detail.value.id !== props.latestRunId)
    targets.push({ id: detail.value.id, label: '历史结果', feedback: detail.value.feedback });
  return targets;
});

async function loadHistory(targetPage = page.value) {
  const sequence = ++listSequence;
  loading.value = true;
  listError.value = '';
  try {
    const result = await api('/recommendations/history' + queryString({
      dataset_id: props.datasetId, page: targetPage, page_size: pageSize,
    }));
    if (!active || sequence !== listSequence) return;
    rows.value = result.items;
    total.value = result.total;
    page.value = result.page;
  } catch (error) {
    if (active && sequence === listSequence) listError.value = error.message;
  } finally {
    if (active && sequence === listSequence) loading.value = false;
  }
}

async function toggleDetail(id) {
  const sequence = ++detailSequence;
  expanded.value = id === expanded.value ? '' : id;
  detail.value = null;
  actionError.value = '';
  detailLoading.value = Boolean(expanded.value);
  if (!expanded.value) return;
  try {
    const result = await api(runPath(id));
    if (active && sequence === detailSequence) detail.value = result;
  } catch (error) {
    if (active && sequence === detailSequence) actionError.value = error.message;
  } finally {
    if (active && sequence === detailSequence) detailLoading.value = false;
  }
}

async function saveReview(id, feedback) {
  if (saving.value) return;
  saving.value = true;
  actionError.value = '';
  try {
    const summary = await api(runPath(id), { method: 'PATCH', body: { feedback } });
    if (!active) return;
    if (detail.value?.id === id) detail.value = { ...detail.value, ...summary };
    if (props.latestRunId === id) updatedReview.value = summary;
    await loadHistory();
  } catch (error) {
    if (active) actionError.value = error.message;
  } finally {
    if (active) saving.value = false;
  }
}

async function exportRun(id) {
  if (downloading.value) return;
  downloading.value = id;
  actionError.value = '';
  try {
    const content = await api(`${runPath(id)}/export`, { blob: true });
    if (active) saveBlob(`推荐结果-${id.replace(/[^a-z0-9-]/gi, '').slice(0, 12)}.csv`, content);
  } catch (error) {
    if (active) actionError.value = error.message;
  } finally {
    if (active) downloading.value = '';
  }
}

watch(() => props.latestRunId, (runId, previous) => {
  if (previous === undefined || runId) loadHistory(1);
}, { immediate: true });
onBeforeUnmount(() => { active = false; });
</script>

<template>
  <section class="panel recommendation-history" aria-label="推荐记录与人工复核">
    <div class="panel-heading history-heading">
      <div>
        <h2><span class="heading-mark"></span>推荐记录与人工复核</h2>
        <p class="muted small">查看当前数据集生成过的推荐结果，记录人工判断或下载 CSV。</p>
      </div>
      <button class="button" :disabled="loading" @click="loadHistory()">
        <AppIcon name="RefreshCw" :size="15" />刷新记录
      </button>
    </div>
    <p v-if="actionError" class="error-message" role="alert">{{ actionError }}</p>
    <div v-for="target in reviewTargets" :key="target.id" class="history-review">
      <div class="history-review-label">
        <strong>{{ target.label }}</strong>
        <span :class="['badge', reviewStatus(target.feedback).color]" aria-live="polite">{{ reviewStatus(target.feedback).text }}</span>
      </div>
      <div class="history-actions">
        <button
          v-for="(label, key) in labels" :key="key" class="button small-button"
          :disabled="saving" :aria-pressed="target.feedback === key" @click="saveReview(target.id, key)"
        >{{ label.text }}</button>
        <button v-if="target.feedback" class="text-button" :disabled="saving" @click="saveReview(target.id, null)">撤销复核</button>
        <button class="button small-button" :disabled="Boolean(downloading)" @click="exportRun(target.id)">导出 CSV</button>
      </div>
    </div>

    <DataTable caption="推荐历史" wide bounded sticky-actions class="history-table"  :aria-busy="loading">
      <thead><tr><th scope="col">用户 ID</th><th scope="col">模型版本</th><th scope="col">生成时间</th><th scope="col">商品数</th><th scope="col">人工复核</th><th scope="col">操作</th></tr></thead>
      <tbody>
        <tr v-for="row in rows" :key="row.id">
          <td class="mono history-identifier">{{ row.user_id }}</td>
          <td class="mono history-identifier">{{ row.model_version || '—' }}</td>
          <td>{{ formatTime(row.created_at) }}</td>
          <td>{{ number(row.item_count) }}</td>
          <td><span :class="['badge', reviewStatus(row.feedback).color]">{{ reviewStatus(row.feedback).text }}</span></td>
          <td><div class="history-actions">
            <button class="text-button" :aria-expanded="expanded === row.id" @click="toggleDetail(row.id)">{{ expanded === row.id ? '收起结果' : '查看结果' }}</button>
            <button class="text-button" :disabled="Boolean(downloading)" @click="exportRun(row.id)">导出 CSV</button>
          </div></td>
        </tr>
        <tr v-if="!rows.length && !listError"><td colspan="6" class="empty-table" role="status">{{ loading ? '正在加载推荐记录…' : '暂无推荐记录' }}</td></tr>
      </tbody>
    </DataTable>
    <p v-if="listError" class="error-message" role="alert">{{ listError }} <button type="button" class="text-button" @click="loadHistory()">重试</button></p>
    <ListPager v-if="total > pageSize" :page="page" :total="total" :page-size="pageSize" :loading="loading" @change="loadHistory" />
    <p v-if="detailLoading" class="section-note" role="status">正在读取已保存结果…</p>
    <section v-if="detail" class="history-detail" aria-label="已保存的推荐结果">
      <div class="history-review-label">
        <h3>已保存的推荐结果</h3>
        <span class="muted small">{{ detail.user_id }} · {{ formatTime(detail.created_at) }}</span>
      </div>
      <DataTable caption="已保存的推荐商品" v-if="detail.items.length">
        <thead><tr><th scope="col">排名</th><th scope="col">商品</th><th scope="col">模型分数</th><th scope="col">推荐理由</th></tr></thead>
        <tbody>
          <tr v-for="item in detail.items" :key="item.rank">
            <td>{{ item.rank }}</td>
            <td>{{ item.item_name || `商品 ${item.item_id}` }}</td>
            <td>{{ formatModelScore(item.score) }}</td>
            <td>{{ item.reason || '—' }}</td>
          </tr>
        </tbody>
      </DataTable>
      <p v-else class="section-note">本次推荐没有匹配的商品。</p>
    </section>
  </section>
</template>

<style scoped>
.recommendation-history { padding: clamp(16px, 2.6vw, 24px); }
.history-heading { align-items: flex-start; gap: 12px; }
.history-heading p { margin-top: 5px; }
.history-review {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 18px;
  margin: 12px 0;
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: var(--primary-light);
}
.history-review-label, .history-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.history-actions button[aria-pressed='true'] { border-color: var(--primary); color: var(--primary-dark); }
.history-table table { min-width: 650px; }
.history-identifier { max-width: 230px; overflow-wrap: anywhere; }
.history-detail { margin-top: 16px; }
.history-detail h3 { font-size: 14px; margin: 0; }
.history-detail .table-scroll { margin-top: 8px; }
.history-detail table { min-width: 420px; }
@media (max-width: 540px) {
  .history-heading { flex-wrap: wrap; }
  .history-review { align-items: flex-start; flex-direction: column; }
}
</style>
