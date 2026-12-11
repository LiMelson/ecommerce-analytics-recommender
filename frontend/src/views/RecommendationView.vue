<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import AppIcon from '../components/AppIcon.vue';
import ModelEvaluation from '../components/ModelEvaluation.vue';
import RecommendationHistory from '../components/RecommendationHistory.vue';
import { formatModelScore, number, labelCategory } from '../data/behavior.js';
import { useWorkspace } from '../workspaceContext.js';

const {
  loading,
  busy,
  can,
  canManageJobs,
  run,
  activeDataset,
  recUser,
  recReady,
  recItems,
  recommendationRunId,
  resultModelVersion,
  selectedProfile,
  recommendationError,
  modelInfo,
  modelVersions,
  modelTrainingPending,
  trainingStatus,
  recommendationTitle,
  recommendationHint,
  canPrepareModel,
  prepareModel,
  confirmModel,
  openDialog,
  generateRecommendation,
  inspectUser,
  openJobCenter,
} = useWorkspace();

function productSource(item) {
  if (/补位/.test(item.reason)) return ['热门补位', 'warning'];
  if (/热门|热度/.test(item.reason)) return ['热门商品', 'warning'];
  return ['个性化推荐', 'progress'];
}

const recommendationReasonLabels = new Map([
  ['依据训练期二值交互的商品余弦相似度推荐', '与用户互动过的商品相似'],
  ['依据购买正反馈训练的BPR用户商品向量内积推荐', '根据购买行为推断用户偏好'],
  ['依据训练期商品购买事件次数推荐', '在样本中购买次数较多'],
]);
function safeProductImage(url) {
  return typeof url === 'string' && /^https:\/\//i.test(url) ? url : '';
}

const categoryLabel = (id) => labelCategory(id, activeDataset.value?.is_demo);
const narrow = window.matchMedia('(max-width: 430px)');
const narrowResults = ref(narrow.matches);
const updateLayout = (event) => { narrowResults.value = event.matches; };
onMounted(() => narrow.addEventListener('change', updateLayout));
onBeforeUnmount(() => narrow.removeEventListener('change', updateLayout));
const cardCategory = (id) => {
  const label = categoryLabel(id);
  if (label !== String(id)) return label;
  if (!/^[\w.-]+$/.test(label)) return label;
  return `类目 ${label.length > 12 ? `${label.slice(0, 5)}…${label.slice(-4)}` : label}`;
};
</script>

<template>
  <section class="panel recommendation-context" aria-label="当前推荐配置">
    <div class="model-context-main">
      <span class="context-icon"><AppIcon name="Database" :size="20" /></span>
      <div>
        <span>当前数据集</span>
        <strong>{{ activeDataset?.name || '尚未选择数据集' }}</strong>
      </div>
    </div>
    <div class="model-context-version">
      <span>已启用模型</span>
      <strong>{{ modelInfo.model?.name || '暂无可用模型' }}</strong>
      <small v-if="modelInfo.model" class="mono">{{ modelInfo.model.id }}</small>
    </div>
    <div class="model-context-state">
      <span>推荐状态</span>
      <strong :class="['badge', { success: modelInfo.status === 'registered', danger: modelInfo.status === 'failed', progress: modelTrainingPending && modelInfo.status !== 'registered', neutral: !modelTrainingPending && !['registered', 'failed'].includes(modelInfo.status) }]">{{ trainingStatus }}</strong>
      <small v-if="modelInfo.status === 'registered' && modelTrainingPending">候选版本正在后台训练</small>
      <small v-else-if="modelInfo.status === 'registered' && modelInfo.training_job?.status === 'failed'">候选版本训练失败</small>
    </div>
    <button v-if="activeDataset && canManageJobs" class="button" @click="openJobCenter(activeDataset.id)">
      查看任务<AppIcon name="ArrowUpRight" :size="14" />
    </button>
  </section>
  <section class="panel recommendation-panel">
    <aside v-if="selectedProfile && selectedProfile.user === recUser.trim()" class="recommendation-profile" aria-label="用户画像摘要">
      <span class="context-icon"><AppIcon name="UserRound" :size="19" /></span>
      <div class="recommendation-profile-user">
        <strong>{{ selectedProfile.user }}</strong>
        <span>交互 {{ number(selectedProfile.itemCount) }} 件商品</span>
      </div>
      <div v-if="selectedProfile.cats?.length" class="recommendation-interests">
        <span>兴趣类目</span>
        <span v-for="[category, count] in selectedProfile.cats.slice(0, 3)" :key="category" class="recommendation-interest">
          {{ categoryLabel(category) }} <small>{{ number(count) }} 次</small>
        </span>
      </div>
      <button class="button" @click="inspectUser(recUser)">查看画像</button>
    </aside>
    <div class="panel-heading">
      <div>
        <h2><span class="heading-mark"></span>商品推荐结果</h2>
        <p v-if="recReady && resultModelVersion" class="result-model">生成版本 · {{ resultModelVersion }}</p>
      </div>
      <span class="badge blue">{{
        recReady ? `推荐 ${recItems.length} 件商品` : '等待生成'
      }}</span>
    </div>
    <div
      v-if="recReady && recItems.length"
      class="recommendation-grid"
    >
      <article
        v-for="item in recItems"
        :key="item.id"
        class="recommendation-card"
        :class="`top-${item.rank}`"
      >
        <div class="recommendation-card-copy">
          <div class="recommendation-card-top">
            <span class="rank-badge">TOP {{ String(item.rank).padStart(2, '0') }}</span>
            <span :class="['badge', productSource(item)[1]]">{{ productSource(item)[0] }}</span>
          </div>
          <div class="recommendation-card-body">
            <img
              v-if="safeProductImage(item.image_url)"
              class="recommendation-image"
              :src="safeProductImage(item.image_url)"
              loading="lazy"
              decoding="async"
              referrerpolicy="no-referrer"
              alt=""
              @error="$event.currentTarget.hidden = true"
            />
            <div>
              <h3>{{ item.item_name || `商品 ${item.id}` }}</h3>
              <p>{{ recommendationReasonLabels.get(item.reason) ?? item.reason }}</p>
            </div>
          </div>
        </div>
        <div class="recommendation-card-bottom">
          <span v-if="item.category" class="category-id" :title="item.category">{{ cardCategory(item.category) }}</span>
          <span v-else class="product-id muted small" :title="item.id">ID {{ item.id }}</span>
          <span v-if="Number.isFinite(item.score)" class="recommendation-score" :aria-label="`模型分数 ${formatModelScore(item.score)}`">{{ formatModelScore(item.score) }}</span>
          <button type="button" class="recommendation-detail-link" :aria-label="`查看商品 ${item.item_name || item.id} 详情`" @click="openDialog({ kind: 'recommendation', title: '推荐商品明细', item })"><AppIcon name="ArrowUpRight" :size="15" /></button>
        </div>
      </article>
    </div>
    <div v-else class="empty-state">
      <span class="empty-icon"
        ><AppIcon name="Sparkles" :size="30"
      /></span>
      <h3>{{ recommendationTitle }}</h3>
      <p>{{ recommendationHint }}</p>
      <button
        v-if="canPrepareModel"
        class="button primary"
        :disabled="busy"
        @click="prepareModel()"
      >
        {{ modelInfo.status === 'failed' ? '重试训练' : '训练此数据集' }}
      </button>
      <button
        v-else-if="!recReady && recommendationError && modelInfo.status === 'registered'"
        class="button primary"
        :disabled="busy || !recUser || !activeDataset"
        @click="generateRecommendation"
      >
        重试
      </button>
    </div>
    <div class="recommendation-disclaimer">
      <AppIcon name="Info" :size="15" />
      <p>
        卡片显示模型分数（原值 × 100），分数用于排序。点击商品查看详情。
      </p>
    </div>
  </section>
  <details v-if="activeDataset" class="recommendation-extras" :open="!narrowResults">
    <summary>推荐记录与模型评估</summary>
    <div class="recommendation-extras-content">
      <RecommendationHistory
        v-if="can('推荐查看')"
        :key="activeDataset.id"
        :dataset-id="activeDataset.id"
        :latest-run-id="recommendationRunId"
      />
      <ModelEvaluation
        :model="modelInfo.model"
        :versions="modelVersions"
        :pending="modelTrainingPending"
        :can-train="canManageJobs"
        :can-activate="canManageJobs"
        :busy="busy"
        @train="prepareModel(true)"
        @activate="confirmModel"
      />
    </div>
  </details>
</template>
