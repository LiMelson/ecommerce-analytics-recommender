<script setup>
import DataTable from '../components/DataTable.vue';
import AppIcon from '../components/AppIcon.vue';
import ListPager from '../components/ListPager.vue';
import ListStatus from '../components/ListStatus.vue';
import JobCenter from '../components/JobCenter.vue';
import { behaviorLabels, number, dateTime } from '../data/behavior.js';
import { BEHAVIOR_PAGE_SIZES } from '../pagination.js';
import { useWorkspace } from '../workspaceContext.js';

const {
  loading,
  busy,
  can,
  run,
  current,
  tabs,
  page,
  stats,
  activeDataset,
  datasetList,
  datasetPage,
  datasetTotal,
  sourceFile,
  dateRange,
  query,
  queryError,
  dataPage,
  dataPageSize,
  dataTab,
  dataTabs,
  visibleRows,
  behaviorTotal,
  listState,
  jobs,
  jobPage,
  jobTotal,
  jobDataset,
  retryingJob,
  operations,
  operationsUnavailable,
  inspectUser,
  showImport,
  showCatalog,
  confirmDataset,
  exportRows,
  downloadTemplate,
  applyQuery,
  resetQuery,
  showAllDates,
  loadBehaviors,
  selectDataTab,
  changeListPage,
  changeDataPageSize,
  loadDatasets,
  refreshJobs,
  openJobCenter,
  clearJobDataset,
  openDatasetRecommendations,
  downloadRejects,
  retryTraining,
  retryJob,
  showRetryJob,
  downloadJob,
  confirmRecovery,
  behaviorText,
  showServerImport,
} = useWorkspace();

const datasetStatuses = { queued: '待导入', running: '导入中', ready: '可用', failed: '导入失败' };
</script>

<template>
  <section class="panel data-panel">
    <nav class="local-tabs" aria-label="数据管理视图">
      <button
        v-for="tab in dataTabs"
        :key="tab.id"
        :class="{ active: dataTab === tab.id }"
        :aria-current="dataTab === tab.id ? 'page' : undefined"
        @click="selectDataTab(tab.id)"
      >
        {{ tab.name }}
      </button>
    </nav>
    <template v-if="dataTab === 'records'"
      ><form class="filter-bar" @submit.prevent="applyQuery">
        <label class="search-field"
          ><AppIcon name="Search" :size="16" /><input
            v-model="query.keyword"
            aria-label="搜索用户或商品ID"
            placeholder="精确查询用户 / 商品 ID" /></label
        ><select v-model="query.type" aria-label="行为类型">
          <option value="">全部行为类型</option>
          <option
            v-for="(label, type) in behaviorLabels"
            :key="type"
            :value="type"
          >
            {{ label }}
          </option></select
        ><label class="date-field"
          ><span>起</span
          ><input
            v-model="query.from"
            type="date"
            :aria-invalid="Boolean(queryError)"
            :aria-describedby="queryError ? 'query-error' : undefined"
            aria-label="开始日期" /></label
        ><label class="date-field"
          ><span>止</span
          ><input
            v-model="query.to"
            type="date"
            :aria-invalid="Boolean(queryError)"
            :aria-describedby="queryError ? 'query-error' : undefined"
            aria-label="结束日期" /></label
        ><button class="button primary" type="submit">查询</button
        ><button class="button" type="button" @click="resetQuery">
          重置
        </button><button class="text-button" type="button" @click="showAllDates">不限日期</button>
      </form>
      <p v-if="queryError" id="query-error" class="list-status list-error" role="alert">{{ queryError }}</p>
      <div class="table-toolbar">
        <span
          >行为明细
          <span class="muted small"
            >共 {{ number(behaviorTotal) }} 条</span
          ></span
        ><button
          v-if="can('数据导入')"
          class="button small-button"
          :disabled="busy || !activeDataset"
          @click="run(exportRows)"
        >
          <AppIcon name="Download" :size="14" />导出结果
        </button>
      </div>
      <ListStatus v-bind="listState.records" :empty="!visibleRows.length ? '没有符合条件的行为记录，请调整筛选条件。' : ''" @retry="loadBehaviors" />

      <DataTable caption="行为明细" wide bounded sticky-actions v-if="visibleRows.length && !listState.records.loading && !listState.records.error">
        <thead>
          <tr>
            <th scope="col">用户 ID</th>
            <th scope="col">商品 ID</th>
            <th scope="col">类目 ID</th>
            <th scope="col">行为类型</th>
            <th scope="col">行为时间</th>
            <th scope="col">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="record in visibleRows" :key="record.id">
            <td class="mono">{{ record.user }}</td>
            <td class="mono">{{ record.item }}</td>
            <td class="mono muted">{{ record.category }}</td>
            <td>
              <span class="badge" :class="record.type">{{
                behaviorText(record.type)
              }}</span>
            </td>
            <td class="muted">{{ dateTime(record.t) }}</td>
            <td>
              <button
                class="text-button"
                @click="inspectUser(record.user)"
              >
                查看用户
              </button>
            </td>
          </tr>
        </tbody>
      </DataTable>
      <ListPager :page="dataPage" :total="behaviorTotal" :page-size="dataPageSize" :sizes="BEHAVIOR_PAGE_SIZES" :loading="listState.records.loading" @size="changeDataPageSize" @change="changeListPage('records', $event)" />
    </template>
    <div v-else-if="dataTab === 'datasets'" class="dataset-content">
      <div v-if="activeDataset" class="dataset-file">
        <span class="dataset-icon"
          ><AppIcon name="FileSpreadsheet" :size="30"
        /></span>
        <div>
          <h2>{{ activeDataset.name }}</h2>
          <p>
            {{ sourceFile }} · {{ number(stats.total) }} 条行为 ·
            {{ stats.users }} 位用户 · {{ stats.items }} 件商品
          </p>
        </div>
        <span class="badge teal">当前使用</span>
      </div>
      <div v-if="activeDataset" class="description-grid">
        <span>日期范围</span><strong>{{ dateRange }}</strong
        ><span>数据存储</span
        ><strong>服务器数据库，刷新或重启后仍保留</strong
        ><span>数据版本</span
        ><strong class="mono">{{
          activeDataset?.id || '暂无'
        }}</strong
        ><span>时间口径</span><strong>北京时间 UTC+8</strong>
      </div>
      <div class="panel-heading">
        <h2>数据集版本</h2>
        <button
          v-if="can('数据导入')"
          class="button"
          @click="run(downloadTemplate)"
        >
          下载导入模板
        </button>
      </div>
      <ListStatus v-bind="listState.datasets" :empty="!datasetList.length ? '暂无数据集。导入 CSV 后即可查看数据集版本。' : ''" @retry="loadDatasets" />
      <DataTable caption="我的数据集" wide bounded sticky-actions v-if="datasetList.length && !listState.datasets.loading && !listState.datasets.error">
        <thead>
          <tr>
            <th scope="col">名称 / 版本</th>
            <th scope="col">状态</th>
            <th scope="col">行为数</th>
            <th scope="col">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="dataset in datasetList" :key="dataset.id">
            <td>
              {{ dataset.name
              }}<small class="dataset-version">{{
                dataset.id
              }}</small>
            </td>
            <td>
              {{ datasetStatuses[dataset.status] || dataset.status
              }}<span v-if="dataset.is_demo" class="badge gold"
                >虚构样本</span
              >
            </td>
            <td>{{ number(dataset.row_count) }}</td>
            <td>
              <span v-if="dataset.active" class="badge teal"
                >当前使用</span
              ><button
                v-else-if="
                  dataset.status === 'ready'
                "
                class="text-button"
                :disabled="busy"
                @click="confirmDataset(dataset)"
              >
                切换使用
              </button>
              <button v-if="dataset.status === 'ready' && can('数据导入')" class="text-button" @click="showCatalog(dataset)">
                导入商品目录
              </button>
            </td>
          </tr>
        </tbody>
      </DataTable>
      <ListPager
        :page="datasetPage"
        :total="datasetTotal"
        :loading="listState.datasets.loading"
        @change="changeListPage('datasets', $event)"
      />
    </div>
    <JobCenter
      v-else-if="dataTab === 'jobs'"
      :jobs="jobs"
      :page="jobPage"
      :total="jobTotal"
      v-bind="listState.jobs"
      :dataset="jobDataset"
      :retrying-job="retryingJob"
      :operations="operations"
      :operations-unavailable="operationsUnavailable"
      :can-manage="can('任务管理')"
      :can-import="can('数据导入')"
      :can-recommend="can('推荐查看')"
      @refresh="run(refreshJobs)"
      @server-import="run(showServerImport)"
      @filter="openJobCenter"
      @clear-filter="run(clearJobDataset)"
      @page="changeListPage('jobs', $event)"
      @download="(id) => run(() => downloadJob(id))"
      @rejects="(id) => run(() => downloadRejects(id))"
      @recommend="openDatasetRecommendations"
      @recover="confirmRecovery"
      @retry-training="(job) => run(() => retryTraining(job))"
      @retry-import="showImport"
      @retry="(job) => run(() => retryJob(job))"
      @show-retry="(id) => run(() => showRetryJob(id))"
    />
    <div v-else class="schema-content">
      <DataTable caption="行为数据字段说明" wide>
        <thead>
          <tr>
            <th scope="col">字段</th>
            <th scope="col">含义</th>
            <th scope="col">示例 / 说明</th>
            <th scope="col">要求</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="mono">user_id</td>
            <td>用户标识</td>
            <td>1003707</td>
            <td>必填</td>
          </tr>
          <tr>
            <td class="mono">item_id</td>
            <td>商品标识</td>
            <td>1325619，字符串 ID</td>
            <td>必填</td>
          </tr>
          <tr>
            <td class="mono">category_id</td>
            <td>商品类目</td>
            <td>982926</td>
            <td>可选</td>
          </tr>
          <tr>
            <td class="mono">behavior_type</td>
            <td>行为类型</td>
            <td>pv / fav / cart / buy</td>
            <td>必填</td>
          </tr>
          <tr>
            <td class="mono">timestamp</td>
            <td>发生时间</td>
            <td>10 位秒、13 位毫秒或带时区的 ISO 时间</td>
            <td>必填</td>
          </tr>
        </tbody>
      </DataTable>
      <p class="section-note">
        支持带表头的 UTF-8 CSV 和 Parquet。导入时可映射源列，系统会规范已知行为和时间格式，并保留重复事件。明细默认显示数据集最后七天，全量统计使用整个版本。
      </p>
    </div>
  </section>
</template>
