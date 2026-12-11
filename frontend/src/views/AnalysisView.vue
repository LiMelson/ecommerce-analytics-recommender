<script setup>
import DataTable from '../components/DataTable.vue';
import { computed, ref } from 'vue';
import AppIcon from '../components/AppIcon.vue';
import AppChart from '../components/LazyChart.js';
import ListPager from '../components/ListPager.vue';
import ListStatus from '../components/ListStatus.vue';
import FunnelSteps from '../components/FunnelSteps.vue';
import { number, labelCategory } from '../data/behavior.js';
import { trendOption, hourlyOption, rankingOption, segmentOption } from '../data/charts.js';
import { BEHAVIOR_PAGE_SIZES } from '../pagination.js';
import { useWorkspace } from '../workspaceContext.js';

const {
  loading,
  loadError,
  current,
  page,
  showData,
  stats,
  activeDataset,
  dateRange,
  hours,
  path,
  cohorts,
  categoryRank,
  productRank,
  segments,
  retentionAverage,
  rfmUsers,
  segmentFilter,
  rfPage,
  rfPageSize,
  rfTotal,
  listState,
  refreshPage,
  inspectUser,
  exportDaily,
  loadRF,
  changeListPage,
  changeSegment,
  changeRfmPageSize,
  percentage,
  retentionStyle,
} = useWorkspace();

const rfmSort = ref('default');
const retentionSort = ref('date');
const sortedRfm = computed(() => {
  if (rfmSort.value === 'recency') return [...rfmUsers.value].sort((a, b) => (a.recency ?? Infinity) - (b.recency ?? Infinity));
  if (rfmSort.value === 'frequency') return [...rfmUsers.value].sort((a, b) => b.frequency - a.frequency);
  return rfmUsers.value;
});
const sortedCohorts = computed(() => [...cohorts.value].sort((a, b) => {
  if (retentionSort.value === 'users') return b.users - a.users || a.day.localeCompare(b.day);
  return a.day.localeCompare(b.day);
}));
const trendChart = computed(() => current.value === 'daily'
  ? trendOption(stats.value.days, { detailed: true }) : hourlyOption(hours.value));
const segmentChart = computed(() => segmentOption(segments.value));
const rankChart = computed(() => current.value === 'categories'
  ? rankingOption(categoryRank.value, 'category', false, activeDataset.value?.is_demo)
  : rankingOption(productRank.value, 'item'));
const categoryLabel = (id) => labelCategory(id, activeDataset.value?.is_demo);
</script>

<template>
  <template v-if="current === 'daily' || current === 'hourly'">
    <div class="trend-layout" :class="{ 'with-data': showData }">
      <section class="panel chart-panel full-chart">
        <div class="panel-heading">
          <h2>
            {{ current === 'daily' ? '流量与用户行为走势' : '24 小时行为分布' }}
          </h2>
          <div class="inline-actions">
            <span class="muted small">{{ dateRange }}</span
            ><button
              v-if="current === 'daily'"
              class="icon-button"
              aria-label="导出每日统计数据"
              @click="exportDaily"
            >
              <AppIcon name="Download" :size="16" />
            </button>
          </div>
        </div>
        <AppChart
          :key="current"
          :option="trendChart"
          :height="440"
          :label="
            current === 'daily'
              ? '每日浏览、用户、收藏、加购与购买趋势'
              : '按北京时间统计的每小时用户行为分布'
          "
        />
        <div class="chart-footnote">
          {{
            current === 'daily'
              ? '浏览数使用左轴，用户数及其余行为使用右轴；点击图例可显隐系列。'
              : '按北京时间统计。浏览使用左轴，收藏、加购和购买使用右轴。图中只显示有记录的行为。'
          }}
        </div>
      </section>
      <section v-show="showData" id="trend-data-table" class="panel table-panel trend-data-panel">
        <div class="panel-heading">
          <h2>趋势数据明细</h2>
          <span class="muted small"
            >{{
              current === 'daily' ? stats.days.length : 24
            }}
            个时间分组</span
          >
        </div>
        <DataTable caption="趋势数据明细" class="dense-table" wide bounded>
          <thead>
            <tr>
              <th scope="col">{{ current === 'daily' ? '日期' : '小时' }}</th>
              <th scope="col" class="num">浏览数</th>
              <th scope="col" class="num" v-if="current === 'daily'">用户数</th>
              <th scope="col" class="num">收藏数</th>
              <th scope="col" class="num">加购数</th>
              <th scope="col" class="num">购买数</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="item in current === 'daily' ? stats.days : hours"
              :key="item.day || item.hour"
            >
              <td>
                {{
                  item.day || `${String(item.hour).padStart(2, '0')}:00`
                }}
              </td>
              <td class="num">{{ number(item.pv) }}</td>
              <td class="num" v-if="current === 'daily'">
                {{ number(item.users) }}
              </td>
              <td class="num">{{ number(item.fav) }}</td>
              <td class="num">{{ number(item.cart) }}</td>
              <td class="num">{{ number(item.buy) }}</td>
            </tr>
          </tbody>
        </DataTable>
      </section>
    </div>
  </template>

  <template v-else-if="current === 'funnel'">
    <div class="info-strip">
      <AppIcon name="Info" :size="16" /><span
        >以「同一用户 + 同一商品」为单位，按时间顺序识别浏览 → 加购 →
        购买。事件可以跳过其他行为，但不能颠倒顺序。</span
      >
    </div>
    <section class="mini-stats">
      <article class="panel">
        <span>进入浏览阶段</span
        ><strong
          >{{ number(path[0].value)
          }}<small>组用户商品对</small></strong
        >
      </article>
      <article class="panel">
        <span>浏览 → 加购</span
        ><strong>{{ percentage(path[1].value, path[0].value) }}</strong>
      </article>
      <article class="panel">
        <span>浏览 → 购买</span
        ><strong>{{ percentage(path[2].value, path[0].value) }}</strong>
      </article>
    </section>
    <div class="two-column">
      <section class="panel chart-panel">
        <div class="panel-heading">
          <h2>用户行为路径漏斗</h2>
          <span class="muted small">全样本观察窗口</span>
        </div>
        <FunnelSteps :stages="path" />
      </section>
      <section class="panel table-panel">
        <div class="panel-heading"><h2>转化明细</h2></div>
        <DataTable caption="转化明细" class="dense-table" wide>
          <thead>
            <tr>
              <th scope="col">阶段</th>
              <th scope="col" class="num">数量</th>
              <th scope="col" class="num">较上一阶段</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(item, index) in path" :key="item.name">
              <td>{{ item.name }}</td>
              <td class="num">{{ number(item.value) }}</td>
              <td>
                {{
                  index
                    ? percentage(item.value, path[index - 1].value)
                    : '100%'
                }}
              </td>
            </tr>
          </tbody>
        </DataTable>
        <p class="section-note">
          当前为样本范围内的顺序转化统计，不代表全平台长期转化率。首页漏斗展示的是事件总量，两者口径不同。
        </p>
      </section>
    </div>
  </template>

  <template v-else-if="current === 'rfm'">
    <div class="info-strip amber">
      <AppIcon name="Info" :size="16" /><span
        >当前行为数据没有订单金额，暂使用 R（最近购买间隔）和
        F（购买频次）分群，M 显示为缺失。接入订单金额后补齐完整
        RFM。</span
      >
    </div>
    <div class="two-column">
      <section class="panel chart-panel">
        <div class="panel-heading">
          <h2>用户价值分群</h2>
          <span class="badge teal">RF 分群</span>
        </div>
        <AppChart
          :option="segmentChart"
          :height="250"
          label="按最近购买时间和购买频次划分的用户分群"
        />
        <details v-if="segments.length" class="chart-data">
          <summary>查看分群数据</summary>
          <DataTable caption="用户分群人数">
            <thead><tr><th scope="col">分群</th><th scope="col" class="num">人数</th></tr></thead>
            <tbody><tr v-for="segment in segments" :key="segment.name"><th scope="row">{{ segment.name }}</th><td class="num">{{ number(segment.value) }}</td></tr></tbody>
          </DataTable>
        </details>
      </section>
      <section class="panel rule-panel">
        <div class="panel-heading">
          <h2>分群口径</h2>
          <AppIcon name="SlidersHorizontal" :size="17" />
        </div>
        <div class="rule-row">
          <span class="rule-letter">R</span>
          <div>
            <strong>最近购买间隔</strong>
            <p>距样本最后时刻的天数，≤ 2 天记为近期购买。</p>
          </div>
        </div>
        <div class="rule-row">
          <span class="rule-letter teal">F</span>
          <div>
            <strong>购买频次</strong>
            <p>样本内购买事件数量，≥ 12 次记为高频。</p>
          </div>
        </div>
        <div class="rule-row">
          <span class="rule-letter gold">M</span>
          <div>
            <strong
              >消费金额 <span class="muted small">待接入</span></strong
            >
            <p>不使用商品价格或行为次数替代真实金额。</p>
          </div>
        </div>
      </section>
    </div>
    <section class="panel table-panel">
      <div class="panel-heading">
        <h2>用户分群与画像</h2>
        <div class="inline-actions">
        <label class="compact-select"
          >分群<select :value="segmentFilter" @change="changeSegment($event.target.value)">
            <option>全部分群</option>
            <option v-for="segment in segments" :key="segment.name">
              {{ segment.name }}
            </option>
          </select></label
        >
        <label class="compact-select">本页排序<select v-model="rfmSort">
          <option value="default">默认顺序</option>
          <option value="recency">最近购买优先</option>
          <option value="frequency">购买次数从多到少</option>
        </select></label>
        </div>
      </div>
      <ListStatus v-bind="listState.rfm" :empty="!rfmUsers.length ? '没有符合分群条件的用户。' : ''" @retry="loadRF" />

      <DataTable caption="用户分群与画像" class="dense-table" wide bounded sticky-actions v-if="rfmUsers.length && !listState.rfm.loading && !listState.rfm.error">
        <thead>
          <tr>
            <th scope="col">用户 ID</th>
            <th scope="col" class="num">R / 天</th>
            <th scope="col" class="num">F / 次</th>
            <th scope="col" class="num">M / 元</th>
            <th scope="col">用户分群</th>
            <th scope="col">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="user in sortedRfm" :key="user.user">
            <td class="mono">{{ user.user }}</td>
            <td class="num">
              {{ user.recency === null ? '无购买' : user.recency }}
            </td>
            <td class="num">{{ user.frequency }}</td>
            <td class="muted num">—</td>
            <td>
              <span
                class="badge"
                :class="
                  user.segment.includes('活跃') ? 'teal' : 'blue'
                "
                >{{ user.segment }}</span
              >
            </td>
            <td>
              <button
                class="text-button"
                @click="inspectUser(user.user)"
              >
                查看画像<AppIcon name="ArrowUpRight" :size="13" />
              </button>
            </td>
          </tr>
        </tbody>
      </DataTable>
      <ListPager
        :page="rfPage"
        :total="rfTotal"
        :page-size="rfPageSize"
        :sizes="BEHAVIOR_PAGE_SIZES"
        :loading="listState.rfm.loading"
        @size="changeRfmPageSize"
        @change="changeListPage('rfm', $event)"
      />
    </section>
  </template>

  <template v-else-if="current === 'retention'">
    <section class="mini-stats">
      <article class="panel">
        <span>首次出现用户</span
        ><strong>{{ number(stats.users) }}</strong>
      </article>
      <article class="panel">
        <span>已观察到的次日留存</span
        ><strong>{{
          retentionAverage === null
            ? '—'
            : `${(retentionAverage * 100).toFixed(1)}%`
        }}</strong>
      </article>
      <article class="panel">
        <span>用户首现日期分组</span
        ><strong>{{ cohorts.length }}<small>组</small></strong>
      </article>
    </section>
    <section class="panel table-panel">
      <div class="panel-heading">
        <h2>用户留存矩阵</h2>
        <label class="compact-select">排序<select v-model="retentionSort">
          <option value="date">首现日期</option>
          <option value="users">用户数从多到少</option>
        </select></label>
      </div>
      <ListStatus :loading="loading" :error="loadError" :empty="!cohorts.length ? '当前数据集暂无可计算的留存记录。' : ''" @retry="refreshPage" />

      <DataTable caption="留存矩阵" class="dense-table" wide bounded sticky-first table-class="retention-table" v-if="cohorts.length && !loading && !loadError">
        <thead>
          <tr>
            <th scope="col">首次出现日期</th>
            <th scope="col" class="num">用户数</th>
            <th scope="col" class="num" v-for="d in 8" :key="d">
              {{ d === 1 ? '当日' : `第 ${d - 1} 天` }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="cohort in sortedCohorts" :key="cohort.day">
            <td>{{ cohort.day }}</td>
            <td class="num">{{ number(cohort.users) }}</td>
            <td class="num"
              v-for="(value, index) in cohort.retention"
              :key="index"
            >
              <span
                class="retention-cell"
                :style="retentionStyle(value)"
                >{{
                  value === null
                    ? '—'
                    : `${(value * 100).toFixed(0)}%`
                }}</span
              >
            </td>
          </tr>
        </tbody>
      </DataTable>
      <p class="section-note">
        “首次出现”指在当前样本中第一次被观察到，并非注册日期。—
        表示观察窗口尚未覆盖该天，不按 0% 计算。
      </p>
    </section>
  </template>

  <template
    v-else-if="current === 'categories' || current === 'products'"
  >
    <section class="panel chart-panel">
      <div class="panel-heading">
        <h2>
          {{
            current === 'categories'
              ? '热门购买类目 Top 8'
              : '热门购买商品 Top 8'
          }}
        </h2>
        <span class="muted small">按购买事件数降序</span>
      </div>
      <AppChart
        :key="current"
        :option="rankChart"
        :height="340"
        label="按购买事件数量统计的排行"
      />
    </section>
    <section class="panel table-panel">
      <div class="panel-heading">
        <h2>购买排名明细</h2>
        <span class="muted small">展示前 20 名</span>
      </div>
      <DataTable caption="购买排名明细" class="dense-table" wide bounded>
        <thead>
          <tr>
            <th scope="col">排名</th>
            <th scope="col">
              {{ current === 'categories' ? '类目 / ID' : '商品 ID' }}
            </th>
            <th scope="col" v-if="current === 'products'">类目 / ID</th>
            <th scope="col" class="num">购买事件</th>
            <th scope="col" class="num">购买用户数</th>
            <th scope="col" class="num">事件占比</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(item, index) in (current === 'categories'
              ? categoryRank
              : productRank
            ).slice(0, 20)"
            :key="item.id"
          >
            <td>
              <span
                class="rank-number"
                :class="{ 'rank-top': index < 3 }"
                >{{ String(index + 1).padStart(2, '0') }}</span
              >
            </td>
            <td :title="item.id">
              {{
                current === 'categories'
                  ? categoryLabel(item.id)
                  : item.id
              }}
            </td>
            <td v-if="current === 'products'" class="muted" :title="item.category">{{ categoryLabel(item.category) }}</td>
            <td class="num">{{ number(item.count) }}</td>
            <td class="num">{{ number(item.users) }}</td>
            <td class="num">{{ percentage(item.count, stats.counts.buy) }}</td>
          </tr>
          <tr
            v-if="
              !(current === 'categories' ? categoryRank : productRank)
                .length
            "
          >
            <td :colspan="current === 'categories' ? 5 : 6" class="empty-table">
              暂无购买记录，无法生成购买排行
            </td>
          </tr>
        </tbody>
      </DataTable>
    </section>
  </template>
</template>
