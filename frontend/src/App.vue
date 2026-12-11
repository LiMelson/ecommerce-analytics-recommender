<script setup>
import { defineAsyncComponent, h, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import AppIcon from './components/AppIcon.vue';
import LoginPanel from './components/LoginPanel.vue';
import UserIdPicker from './components/UserIdPicker.vue';
import DashboardScreen from './components/DashboardScreen.vue';
import HomeOverview from './components/HomeOverview.vue';
import { guideHref } from './navigation.js';
import { trapTab } from './focus.js';
import { useConsole } from './useConsole.js';
import { provideWorkspace } from './workspaceContext.js';
import RecommendationView from './views/RecommendationView.vue';
import DataView from './views/DataView.vue';
import SystemView from './views/SystemView.vue';
import ConsoleDialogs from './views/ConsoleDialogs.vue';
import WorkspaceTabs from './components/WorkspaceTabs.vue';
import AsyncLoadState from './components/AsyncLoadState.vue';
import { productName } from './brand.js';

const analysisLoadState = (props) => h(AsyncLoadState, { ...props, subject: '分析页面', class: 'panel analysis-load-state' });
const AnalysisView = defineAsyncComponent({
  loader: () => import('./views/AnalysisView.vue').then(({ default: view }) => view),
  loadingComponent: analysisLoadState,
  errorComponent: analysisLoadState,
  delay: 120,
  timeout: 15_000,
});

const mobileNavOpen = ref(false);
const mobileNavButton = ref(null);
const workspaceSidebar = ref(null);
const mainContent = ref(null);

async function toggleMobileNav() {
  if (mobileNavOpen.value) {
    closeMobileNav();
    return;
  }
  mobileNavOpen.value = true;
  await nextTick();
  workspaceSidebar.value?.querySelector('.mobile-nav-close')?.focus();
}

async function closeMobileNav(restoreFocus = true) {
  if (!mobileNavOpen.value) return;
  mobileNavOpen.value = false;
  await nextTick();
  if (restoreFocus) mobileNavButton.value?.focus();
}

function navigateFromSidebar(id) {
  if (mobileNavOpen.value) {
    closeMobileNav(false);
    nextTick(() => focusMain());
  }
  navigate(id);
}

function focusMain(reveal = false) {
  const heading = mainContent.value?.querySelector('h1') || mainContent.value;
  heading?.setAttribute('tabindex', '-1');
  heading?.focus({ preventScroll: true });
  if (reveal) heading?.scrollIntoView({ block: 'start' });
}

const workspace = useConsole();
provideWorkspace(workspace);
const {
  authenticated,
  authReady,
  authBusy,
  authError,
  authenticate,
  logout,
  loading,
  loadError,
  busy,
  can,
  run,
  visibleNavigation,
  personal,
  current,
  collapsed,
  expanded,
  page,
  showData,
  stats,
  activeDataset,
  source,
  dateRange,
  kpis,
  screenMetrics,
  recUser,
  modelInfo,
  dialog,
  navigate,
  refreshPage,
  generateRecommendation,
  inspectUser,
  showImport,
  editAccount,
} = workspace;
const analysisPages = ['daily', 'hourly', 'funnel', 'rfm', 'retention', 'categories', 'products'];

watch([authenticated, current], ([signedIn]) => {
  document.title = `${signedIn ? page.value.title : '登录'} · ${productName}`;
  if (signedIn && !mobileNavOpen.value && !dialog.value) {
    window.scrollTo({ top: 0, behavior: 'instant' });
    focusMain();
  }
  if (!signedIn) closeMobileNav(false);
}, { flush: 'post' });
watch([dialog, mobileNavOpen], ([modal, drawer]) => {
  document.body.classList.toggle('workspace-scroll-locked', Boolean(modal || drawer));
}, { flush: 'post' });

function onResize() {
  if (window.innerWidth > 760) closeMobileNav(false);
}
onMounted(() => window.addEventListener('resize', onResize));
onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize);
  document.body.classList.remove('workspace-scroll-locked');
});
</script>

<template>
  <LoginPanel
    v-if="!authenticated"
    :ready="authReady"
    :busy="authBusy"
    :error="authError"
    @authenticate="authenticate"
    @clear-error="authError = ''"
  />
  <div
    v-else
    class="application"
    :class="{ 'sidebar-collapsed': collapsed, 'mobile-nav-open': mobileNavOpen }"
  >
    <a class="skip-link" href="#main-content" :inert="Boolean(dialog || mobileNavOpen)" @click.prevent="focusMain(true)">跳到主内容</a>
    <button
      v-if="mobileNavOpen"
      class="mobile-nav-scrim"
      type="button"
      aria-label="关闭导航菜单"
      tabindex="-1"
      @click="closeMobileNav()"
    ></button>
    <aside
      id="workspace-sidebar"
      ref="workspaceSidebar"
      class="sidebar"
      aria-label="主导航"
      :role="mobileNavOpen ? 'dialog' : undefined"
      :aria-modal="mobileNavOpen ? 'true' : undefined"
      :inert="Boolean(dialog)"
      @keydown.esc.stop="closeMobileNav()"
      @keydown.tab="mobileNavOpen && trapTab($event, workspaceSidebar)"
    >
      <button v-if="mobileNavOpen" class="icon-button mobile-nav-close" type="button" aria-label="关闭导航" @click="closeMobileNav()"><AppIcon name="X" /></button>
      <a class="brand" href="#home" @click.prevent="navigateFromSidebar('home')"
        ><span class="brand-logo"
          ><AppIcon name="ChartNoAxesCombined" :size="26" /></span
        ><span class="brand-name"
          >{{ productName }}<span lang="en">COMMERCE INSIGHTS</span></span
        ></a
      >
      <div class="sidebar-section-label">工作空间</div>
      <nav class="side-nav">
        <template v-for="item in visibleNavigation" :key="item.id">
          <button
            v-if="!item.children"
            class="nav-item"
            :class="{ active: current === item.id }"
            :aria-current="current === item.id ? 'page' : undefined"
            :aria-label="item.title"
            @click="navigateFromSidebar(item.id)"
          >
            <AppIcon :name="item.icon" /><span>{{ item.title }}</span>
          </button>
          <template v-else>
            <button
              class="nav-item nav-parent"
              :class="{
                'parent-active': item.children.some((c) => c.id === current),
              }"
              :aria-expanded="expanded[item.id]"
              :aria-label="item.title"
              @click="
                expanded[item.id] = !expanded[item.id];
                if (collapsed) collapsed = false;
              "
            >
              <AppIcon :name="item.icon" /><span>{{ item.title }}</span
              ><AppIcon
                name="ChevronDown"
                class="nav-chevron"
                :class="{ rotated: expanded[item.id] }"
                :size="14"
              />
            </button>
            <div v-if="expanded[item.id] && (!collapsed || mobileNavOpen)" class="nav-children">
              <button
                v-for="child in item.children"
                :key="child.id"
                class="nav-item nav-child"
                :class="{ active: current === child.id }"
                :aria-current="current === child.id ? 'page' : undefined"
                @click="navigateFromSidebar(child.id)"
              >
                <span class="nav-child-dot"></span>{{ child.title }}
              </button>
            </div>
          </template>
        </template>
      </nav>
      <div class="sidebar-foot">
        <span class="live-dot" :class="{ 'status-neutral': !activeDataset || loadError }"></span>
        <span>{{ loadError ? '数据读取异常' : activeDataset ? '数据集就绪' : '暂无活动数据集' }}</span>
      </div>
    </aside>

    <div class="workspace" :inert="Boolean(dialog || mobileNavOpen)">
      <header class="topbar">
        <nav class="breadcrumb" aria-label="页面位置">
          <button
            class="icon-button desktop-nav-toggle"
            aria-label="折叠或展开侧栏"
            aria-controls="workspace-sidebar"
            :aria-expanded="!collapsed"
            @click="collapsed = !collapsed"
          >
            <AppIcon name="PanelLeft" />
          </button>
          <button
            ref="mobileNavButton"
            class="icon-button mobile-nav-toggle"
            type="button"
            aria-label="打开导航菜单"
            aria-controls="workspace-sidebar"
            :aria-expanded="mobileNavOpen"
            @click="toggleMobileNav"
          >
            <AppIcon name="PanelLeft" />
          </button>
          <span v-if="current === 'home'" class="breadcrumb-current mobile-home-label" aria-hidden="true">首页</span>
          <button :aria-current="current === 'home' ? 'page' : undefined" @click="navigate('home')">首页</button
          ><template v-if="current !== 'home'"
            ><span>/</span><span v-if="page.parent">{{ page.parent }}</span
            ><span v-if="page.parent">/</span
            ><span class="breadcrumb-current" aria-current="page">{{ page.title }}</span></template
          >
        </nav>
        <div class="topbar-actions">
          <a class="icon-button" :href="guideHref" aria-label="使用教程（新标签页）" title="使用教程" target="_blank" rel="noopener">
            <AppIcon name="CircleHelp" :size="17" />
          </a>
          <button
            class="icon-button"
            aria-label="刷新当前视图"
            @click="refreshPage"
          >
            <AppIcon name="RefreshCw" :size="17" /></button
          ><span class="topbar-divider"></span
          ><button class="account-button" :aria-label="`${personal.name}，个人信息`" @click="navigate('personal')">
            <span class="avatar avatar-small" aria-hidden="true"><AppIcon name="UserRound" :size="16" /></span
            ><span>{{ personal.name }}</span></button
          ><button class="text-button" @click="run(logout)">退出登录</button>
        </div>
      </header>
      <WorkspaceTabs />

      <main
        id="main-content"
        ref="mainContent"
        tabindex="-1"
        class="main-content"
        :class="{ 'screen-content': current === 'screen' }"
      >
        <div v-if="loadError && current !== 'retention'" class="info-strip list-error" role="alert">
          <AppIcon name="Info" :size="16" /><span>{{ loadError }}</span
          ><button class="text-button" @click="refreshPage">重试</button>
        </div>
        <div v-if="loading" class="loading-notice" role="status">
          正在读取数据库…
        </div>
        <div v-if="!activeDataset && !loading && !loadError" class="info-strip">
          <AppIcon name="Database" :size="16" /><span
            >还没有可用数据集。导入数据完成后，这里会展示统计与画像。</span
          ><button
            v-if="can('数据导入')"
            class="text-button"
            @click="showImport"
          >
            导入数据
          </button>
        </div>
        <!-- 首页 -->
        <HomeOverview
          v-if="current === 'home'"
          :name="personal.name"
          :dataset="activeDataset"
          :date-range="dateRange"
          :stats="stats"
          :kpis="kpis"
          :can-analyze="can('行为分析')"
          :can-recommend="can('推荐查看')"
          :can-import="can('数据导入')"
          @navigate="navigate"
          @import="showImport"
        />

        <!-- 数据大屏 -->
        <DashboardScreen
          v-else-if="current === 'screen'"
          :stats="stats"
          :metrics="screenMetrics"
          :dataset="activeDataset"
          :date-range="dateRange"
          :can-analyze="can('行为分析')"
          :loading="loading"
          @navigate="navigate"
        />

        <!-- 通用页面标题 -->
        <template v-else>
          <section class="page-heading" :class="{ 'recommend-heading': current === 'recommend' }">
            <div>
              <h1>{{ page.title }}</h1>
              <p>{{ page.description }}</p>
            </div>
            <div v-if="current === 'recommend'" class="recommend-controls">
              <div class="recommend-user-field">
                <label for="recommend-user">用户 ID</label>
                <UserIdPicker v-model="recUser" :dataset-id="activeDataset?.id" />
              </div>
              <div>
                <button
                  class="button primary"
                  :disabled="busy || !recUser.trim() || modelInfo.status !== 'registered'"
                  @click="generateRecommendation"
                >
                  <AppIcon name="Sparkles" :size="15" />{{ busy ? '正在查询…' : '生成推荐' }}
                </button>
                <button
                  v-if="can('行为分析')"
                  class="button"
                  :disabled="!recUser"
                  @click="inspectUser(recUser)"
                >
                  用户画像
                </button>
              </div>
            </div>
            <div v-else class="page-heading-actions">
              <button
                v-if="['daily', 'hourly'].includes(current)"
                class="button"
                :aria-expanded="showData"
                aria-controls="trend-data-table"
                @click="showData = !showData"
              >
                <AppIcon
                  :name="showData ? 'ChartColumn' : 'Layers'"
                  :size="15"
                />{{ showData ? '收起数据' : '展开数据' }}</button
              ><button
                v-if="current === 'data' && can('数据导入')"
                class="button primary"
                @click="showImport"
              >
                <AppIcon name="Upload" :size="15" />导入数据</button
              ><button
                v-if="current === 'accounts'"
                class="button primary"
                @click="editAccount()"
              >
                <AppIcon name="Plus" :size="15" />添加账号
              </button>
            </div>
          </section>

          <AnalysisView v-if="analysisPages.includes(current)" />
          <RecommendationView v-else-if="current === 'recommend'" />
          <DataView v-else-if="current === 'data'" />
          <SystemView v-else />
        </template>
        <footer class="page-footer">
          <span>{{ productName }}</span><span>{{ source }}</span>
        </footer>
      </main>
    </div>

    <ConsoleDialogs />
  </div>
</template>
