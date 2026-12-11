import {
  ref,
  reactive,
  computed,
  watch,
  nextTick,
  onMounted,
  onBeforeUnmount,
} from 'vue';
import { navigation, pageMap } from './navigation.js';
import { api, queryString, saveBlob, setSession } from './api.js';
import { behaviorLabels, dateTime, dayOf, number } from './data/behavior.js';
import { toCSV } from './data/csv.js';
import { useDialog } from './useDialog.js';
import { useWorkspaceNavigation } from './useWorkspaceNavigation.js';
import { DEFAULT_PAGE_SIZE } from './pagination.js';

const emptyStats = () => ({
  counts: { pv: 0, fav: 0, cart: 0, buy: 0 },
  total: 0,
  users: 0,
  items: 0,
  categories: 0,
  days: [],
});
const pagePermissions = {
  home: '数据概览',
  screen: '数据概览',
  daily: '行为分析',
  hourly: '行为分析',
  funnel: '行为分析',
  rfm: '行为分析',
  retention: '行为分析',
  categories: '行为分析',
  products: '行为分析',
  recommend: '推荐查看',
  accounts: '账号管理',
  roles: '账号管理',
};

const importFields = [
  { key: 'user_id', label: '用户 ID', required: true },
  { key: 'item_id', label: '商品 ID', required: true },
  { key: 'category_id', label: '类目 ID', required: false },
  { key: 'behavior_type', label: '行为类型', required: true },
  { key: 'timestamp', label: '时间戳', required: true },
];

export function useConsole() {
  const authenticated = ref(false),
    authReady = ref(false),
    authBusy = ref(false),
    authError = ref('');
  const allowed = ref([]),
    loading = ref(false),
    loadError = ref(''),
    busy = ref(false);
  const personal = reactive({
    id: '',
    name: '',
    email: '',
    team: '',
    note: '',
    role: '',
  });
  const current = ref('home');
  const tabs = ref(['home']),
    collapsed = ref(false),
    expanded = reactive({ analysis: false, system: false });
  const can = (permission) => allowed.value.includes(permission);
  const canManageJobs = computed(() => can('数据导入') || can('任务管理'));
  const canPage = (id) => id === 'data'
    ? can('行为分析') || canManageJobs.value
    : !pagePermissions[id] || can(pagePermissions[id]);
  const visibleNavigation = computed(() =>
    navigation.flatMap((item) => {
      if (!item.children) return canPage(item.id) ? [item] : [];
      const children = item.children.filter((child) => canPage(child.id));
      return children.length ? [{ ...item, children }] : [];
    }),
  );
  const page = computed(() => pageMap[current.value]);
  const showData = ref(false),
    toast = ref(null);
  let toastTimer,
    taskTimer,
    sessionSequence = 0,
    workspaceSequence = 0,
    pageSequence = 0,
    profileSequence = 0,
    hydrated = false;
  const stats = ref(emptyStats()),
    activeDataset = ref(null),
    datasetList = ref([]),
    datasetPage = ref(1),
    datasetTotal = ref(0);
  const source = computed(() => activeDataset.value?.source || '尚未导入数据');
  const sourceFile = computed(
    () => activeDataset.value?.filename || '尚未选择数据集',
  );
  const dateRange = computed(() =>
    activeDataset.value?.start_ms
      ? `${dayOf(activeDataset.value.start_ms)} 至 ${dayOf(activeDataset.value.end_ms)}`
      : '暂无日期',
  );
  const kpis = computed(() => [
    {
      key: 'pv',
      label: '浏览量',
      value: stats.value.counts.pv,
      icon: 'Eye',
      color: 'blue',
      note: '浏览事件累计',
    },
    {
      key: 'users',
      label: '活跃用户',
      value: stats.value.users,
      icon: 'UserRound',
      color: 'teal',
      note: '按用户 ID 去重',
    },
    {
      key: 'cart',
      label: '加购量',
      value: stats.value.counts.cart,
      icon: 'ShoppingCart',
      color: 'gold',
      note: '加购事件累计',
    },
    {
      key: 'buy',
      label: '购买量',
      value: stats.value.counts.buy,
      icon: 'ShoppingBag',
      color: 'purple',
      note: '购买事件累计',
    },
  ]);
  const hours = ref([]),
    path = ref([
      { name: '浏览商品', value: 0 },
      { name: '浏览后加购', value: 0 },
      { name: '加购后购买', value: 0 },
    ]);
  const cohorts = ref([]),
    categoryRank = ref([]),
    productRank = ref([]),
    segments = ref([]);
  const screenMetrics = ref(null);
  const retentionAverage = computed(() => {
    const available = cohorts.value.filter((c) => c.retention[1] !== null),
      total = available.reduce((sum, c) => sum + c.users, 0);
    return total
      ? available.reduce((sum, c) => sum + c.users * c.retention[1], 0) / total
      : null;
  });
  const rfmUsers = ref([]),
    segmentFilter = ref('全部分群'),
    rfPage = ref(1),
    rfPageSize = ref(50),
    rfTotal = ref(0);
  const recUser = ref(''),
    recReady = ref(false),
    recItems = ref([]),
    recommendationRunId = ref(''),
    resultModelVersion = ref(''),
    selectedProfile = ref(null),
    recommendationError = ref('');
  const modelInfo = ref({ status: 'not_connected', model: null });
  const modelVersions = ref([]);
  const trainingLabels = {
    not_connected: '请选择数据集',
    training_required: '待训练',
    queued: '等待训练',
    running: '正在训练',
    failed: '训练失败',
    registered: '可推荐',
  };
  const trainingStatus = computed(() => trainingLabels[modelInfo.value.status]);
  const recommendationTitle = computed(() => {
    if (modelInfo.value.status !== 'registered') return trainingStatus.value;
    if (recommendationError.value) return '查询推荐失败';
    return recReady.value ? '暂无可推荐商品' : '准备查询推荐';
  });
  const recommendationHint = computed(() => {
    const hints = {
      not_connected: '先在数据管理中导入或切换到可用数据集。',
      training_required: '已有数据集可以使用系统预设参数生成推荐模型。',
      queued: '训练任务已进入后台队列。',
      running: '后台正在为当前数据集训练模型，完成后即可生成推荐。',
      failed: '可在后台任务中查看失败原因。',
    };
    return modelInfo.value.training_job?.error || hints[modelInfo.value.status] || recommendationError.value ||
      (recReady.value ? '当前用户没有可推荐商品，可尝试其他用户。' : '选择或填写用户 ID 后，点击“生成推荐”。');
  });
  const canPrepareModel = computed(() =>
    activeDataset.value && canManageJobs.value &&
      ['training_required', 'failed'].includes(modelInfo.value.status),
  );
  const modelTrainingPending = computed(() =>
    ['queued', 'running'].includes(modelInfo.value.training_job?.status || modelInfo.value.status),
  );
  const { dialog, modalElement, dialogError, confirming, openDialog, closeDialog, dismissDialog, askConfirmation, confirmDialog } =
    useDialog({ busy, dismissToast });
  const dialogUser = ref(null), dialogLoading = ref(false);
  const importPreview = ref(null),
    importError = ref(''),
    importName = ref(''),
    importInput = ref(null),
    pasteCSV = ref('');
  const importMapping = reactive({});
  const importInspecting = ref(false);
  const importSettings = reactive({ name: '', activate: true });
  const importSkipInvalid = ref(false);
  const importLimits = reactive({ rows: 100, percent: 5 });
  const importLimitsValid = computed(() => !importSkipInvalid.value || (
    Number.isInteger(importLimits.rows) && importLimits.rows >= 0 && importLimits.rows <= 10000 &&
    Number.isFinite(importLimits.percent) && importLimits.percent >= 0 && importLimits.percent <= 100
  ));
  const importMappingValid = computed(() => {
    if (!importPreview.value) return false;
    const selected = Object.values(importMapping).filter(Boolean);
    return importFields.every((field) => !field.required || importMapping[field.key]) &&
      new Set(selected).size === selected.length;
  });
  const importMapReady = computed(() => importMappingValid.value && importLimitsValid.value);
  let importInspectSequence = 0;
  const serverFiles = ref([]),
    serverForm = reactive({ relative_path: '' });
  const catalogFile = ref(null),
    catalogError = ref('');
  const query = reactive({ keyword: '', type: '', from: '', to: '' }),
    queryError = ref(''),
    applied = ref({ ...query });
  const dataPage = ref(1),
    dataPageSize = ref(DEFAULT_PAGE_SIZE),
    dataTab = ref('records'),
    visibleRows = ref([]),
    behaviorTotal = ref(0);
  const dataTabs = computed(() => [
    ...(can('行为分析') ? [{ id: 'records', name: '行为明细' }] : []),
    { id: 'datasets', name: '我的数据集' },
    { id: 'schema', name: '字段说明' },
    ...(canManageJobs.value ? [{ id: 'jobs', name: '后台任务' }] : []),
  ]);
  const jobs = ref([]),
    jobPage = ref(1),
    jobTotal = ref(0),
    jobDataset = ref(''),
    retryingJob = ref(''),
    operations = ref(null),
    operationsUnavailable = ref(false);
  const pendingImports = new Set();
  let checkingImports = false;
  const logs = ref([]),
    logModule = ref('全部模块'),
    logPage = ref(1),
    logTotal = ref(0);
  const filteredLogs = computed(() => logs.value);
  const messages = ref([]),
    messagePage = ref(1),
    messageTotal = ref(0),
    messageError = ref(''),
    messagePosting = ref(false),
    messageForm = reactive({ content: '', type: '功能建议' });
  const accounts = ref([]),
    accountPage = ref(1),
    accountTotal = ref(0),
    accountError = ref(''),
    invalidAccountFields = ref([]);
  const accountForm = reactive({
    id: '',
    name: '',
    role_id: 'analyst',
    enabled: true,
    password: '',
  });
  const passwordForm = reactive({ password: '', current_password: '' });
  const permissions = ref([]),
    rolePermissions = reactive({}),
    roleIds = reactive({}),
    roleEditing = ref(false);
  const listState = reactive(Object.fromEntries(
    ['records', 'rfm', 'datasets', 'jobs', 'logs', 'messages', 'accounts', 'roles'].map(
      (key) => [key, { loading: false, error: '' }],
    ),
  ));
  const listSequences = {};

  const {
    startSession: restoreNavigation, endSession: clearNavigation, readRoute, writeRoute, navigateFromHash,
    navigate, closeTab, closeOtherTabs,
  } = useWorkspaceNavigation({
    current, tabs, expanded, showData, canPage,
    isReady: () => authenticated.value && hydrated,
    accountId: () => authenticated.value ? personal.id : '',
    dismissDialog, load: () => run(loadPage), dataTab, dataTabs, datasetPage, dataPage, dataPageSize,
    defaultQuery, query, queryError, applied, jobDataset, jobPage, segmentFilter, rfPage, rfPageSize,
    logModule, logPage, messagePage, accountPage,
  });

  function dismissToast() {
    clearTimeout(toastTimer);
    toast.value = null;
  }
  function notify(message, type = 'success') {
    if (!authenticated.value) return;
    dismissToast();
    toast.value = { message, type };
    if (type !== 'error') toastTimer = setTimeout(dismissToast, 5000);
  }
  function loseSession(expired = false) {
    if (expired && authenticated.value) authError.value = '登录已过期，请重新登录。';
    clearNavigation();
    authenticated.value = false;
    hydrated = false;
    sessionSequence++;
    workspaceSequence++;
    pageSequence++;
    profileSequence++;
    allowed.value = [];
    setSession('');
    dismissToast();
    closeDialog();
    stats.value = emptyStats();
    screenMetrics.value = null;
    loading.value = false;
    datasetList.value = [];
    datasetPage.value = 1;
    datasetTotal.value = 0;
    rfmUsers.value = [];
    selectedProfile.value = null;
    visibleRows.value = [];
    behaviorTotal.value = 0;
    Object.assign(query, { keyword: '', type: '', from: '', to: '' });
    queryError.value = '';
    applied.value = { ...query };
    dataPage.value = 1;
    dataPageSize.value = DEFAULT_PAGE_SIZE;
    dataTab.value = 'records';
    rfPage.value = 1;
    rfPageSize.value = 50;
    segmentFilter.value = '全部分群';
    logs.value = [];
    logModule.value = '全部模块';
    logPage.value = 1;
    logTotal.value = 0;
    messages.value = [];
    messageForm.content = '';
    messageError.value = '';
    messagePosting.value = false;
    messagePage.value = 1;
    messageTotal.value = 0;
    accounts.value = [];
    accountPage.value = 1;
    accountTotal.value = 0;
    roleEditing.value = false;
    jobs.value = [];
    jobPage.value = 1;
    jobTotal.value = 0;
    jobDataset.value = '';
    operations.value = null;
    modelVersions.value = [];
    pendingImports.clear();
    resetImportPreview();
    catalogFile.value = null;
    serverFiles.value = [];
    recItems.value = [];
    recUser.value = '';
    recReady.value = false;
    recommendationRunId.value = '';
    resultModelVersion.value = '';
    for (const [key, state] of Object.entries(listState)) {
      listSequences[key] = (listSequences[key] || 0) + 1;
      Object.assign(state, { loading: false, error: '' });
    }
    activeDataset.value = null;
  }
  function acceptSession(session, restoreTabs = false) {
    sessionSequence++;
    setSession(session.csrf_token, () => loseSession(true));
    Object.assign(personal, session.account);
    allowed.value = session.permissions;
    if (!dataTabs.value.some(({ id }) => id === dataTab.value)) dataTab.value = dataTabs.value[0].id;
    authenticated.value = true;
    restoreNavigation(restoreTabs);
  }
  async function authenticate(action, body) {
    authBusy.value = true;
    authError.value = '';
    try {
      acceptSession(await api(`/auth/${action}`, { method: 'POST', body }));
      await hydrate();
    } catch (error) {
      authError.value = error.message;
    } finally {
      authBusy.value = false;
    }
  }
  async function logout() {
    try {
      await api('/auth/logout', { method: 'POST' });
    } finally {
      loseSession();
    }
  }
  async function hydrate() {
    const sequence = ++workspaceSequence;
    const isCurrent = () => sequence === workspaceSequence && authenticated.value;
    pageSequence++;
    loadError.value = '';
    loading.value = true;
    try {
      const previousId = activeDataset.value?.id;
      const { dataset } = await api('/datasets/active');
      if (!isCurrent()) return;
      activeDataset.value = dataset;
      if (dataset?.id !== previousId) {
        recUser.value = '';
        selectedProfile.value = null;
        recItems.value = [];
        recReady.value = false;
        recommendationRunId.value = '';
        resultModelVersion.value = '';
        recommendationError.value = '';
        modelInfo.value = { status: 'not_connected', model: null };
        modelVersions.value = [];
        hours.value = [];
        cohorts.value = [];
        categoryRank.value = [];
        productRank.value = [];
        segments.value = [];
        screenMetrics.value = null;
        rfmUsers.value = [];
        rfPage.value = 1;
        segmentFilter.value = '全部分群';
        stats.value = emptyStats();
        visibleRows.value = [];
        behaviorTotal.value = 0;
        Object.assign(query, defaultQuery());
        queryError.value = '';
        applied.value = { ...query };
        dataPage.value = 1;
      }
      if (!hydrated) {
        hydrated = true;
        readRoute();
      }
      writeRoute('replaceState');
      const overview = dataset ? await api('/overview' + queryString({ dataset_id: dataset.id })) : emptyStats();
      if (!isCurrent()) return;
      stats.value = overview;
      await loadPage();
    } catch (error) {
      if (isCurrent()) loadError.value = error.message;
    } finally {
      if (isCurrent()) loading.value = false;
    }
  }
  function defaultQuery() {
    const end = activeDataset.value?.end_ms;
    return { keyword: '', type: '', from: end ? dayOf(end - 6 * 86400000) : '', to: end ? dayOf(end) : '' };
  }
  async function run(action) {
    try {
      await action();
    } catch (error) {
      notify(error.message, 'error');
    }
  }
  async function refreshPage() {
    await hydrate();
    const list = listState[current.value === 'data' ? dataTab.value : current.value];
    if (!loadError.value && !list?.error) notify('已从数据库刷新当前视图。');
  }
  async function loadPage() {
    const id = current.value,
      sequence = ++pageSequence;
    loading.value = true;
    loadError.value = '';
    try {
      const dataset = activeDataset.value;
      const metricRefs = {
        hourly: [hours, 'hourly'],
        funnel: [path, 'funnel'],
        retention: [cohorts, 'retention'],
        categories: [categoryRank, 'category'],
        products: [productRank, 'product'],
      };
      if (dataset && metricRefs[id]) {
        const [target, metric] = metricRefs[id];
        const result = await api(`/analytics/${metric}${datasetQuery()}`);
        if (sequence === pageSequence) target.value = result.items;
      }
      if (dataset && id === 'screen' && can('行为分析')) {
        const metrics = ['hourly', 'funnel', 'rf', 'retention', 'category', 'product', 'heatmap'];
        const query = queryString({ dataset_id: dataset.id });
        const isCurrentScreen = () => sequence === pageSequence && activeDataset.value?.id === dataset.id;
        screenMetrics.value = {};
        await Promise.all(metrics.map(async (metric) => {
          try {
            const result = await api(`/analytics/${metric}${query}`);
            if (isCurrentScreen()) screenMetrics.value[metric] = result.items;
          } catch {
            if (isCurrentScreen()) {
              screenMetrics.value[metric] = null;
              loadError.value = '部分分析图表暂不可用，请刷新重试。';
            }
          }
        }));
      }
      if (id === 'rfm' && dataset) {
        const result = await api(`/analytics/rf${datasetQuery()}`);
        if (sequence !== pageSequence || activeDataset.value?.id !== dataset.id) return;
        segments.value = result.items;
        await loadRF();
      }
      if (id === 'recommend') {
        await Promise.all([
          loadModelInfo().then(loadModelVersions),
          dataset && can('行为分析') ? loadDefaultUser(dataset.id) : null,
        ]);
      }
      if (id === 'data') await loadDataTab();
      if (id === 'logs') await loadLogs();
      if (id === 'messages') await loadMessages();
      if (id === 'accounts') await loadAccounts();
      if (id === 'roles') await loadRoles();
    } catch (error) {
      if (sequence === pageSequence) loadError.value = error.message;
    } finally {
      if (sequence === pageSequence) loading.value = false;
    }
  }
  const datasetQuery = () =>
    queryString({ dataset_id: activeDataset.value?.id });
  const profilePath = (id, datasetId) => '/users/profile' + queryString({ user_id: id, dataset_id: datasetId });
  async function loadDefaultUser(datasetId) {
    if (recUser.value) return;
    const result = await readAccountData('/users' + queryString({ dataset_id: datasetId, page_size: 1 }));
    if (result && activeDataset.value?.id === datasetId && !recUser.value && result.items.length)
      recUser.value = result.items[0].user;
  }
  function loadRF() {
    const datasetId = activeDataset.value?.id;
    if (!datasetId) return;
    return readList('rfm',
      '/users' +
        queryString({
          dataset_id: datasetId,
          page: rfPage.value,
          page_size: rfPageSize.value,
          segment:
            segmentFilter.value === '全部分群' ? '' : segmentFilter.value,
        }), (result) => {
        rfmUsers.value = result.items;
        rfTotal.value = result.total;
      }, { datasetId },
    );
  }
  function loadBehaviors() {
    const datasetId = activeDataset.value?.id;
    if (!datasetId || !can('行为分析')) return;
    return readList('records',
      '/behaviors' + behaviorQuery({ page: dataPage.value, page_size: dataPageSize.value }),
      (result) => {
        visibleRows.value = result.items;
        behaviorTotal.value = result.total;
      }, { datasetId },
    );
  }
  function loadDataTab() {
    if (!authenticated.value || current.value !== 'data') return;
    if (dataTab.value === 'jobs' && canManageJobs.value) return refreshJobs();
    if (dataTab.value === 'records') return loadBehaviors();
    if (dataTab.value === 'datasets') return loadDatasets();
  }
  async function readAccountData(path) {
    const sequence = sessionSequence;
    const result = await api(path);
    return sequence === sessionSequence && authenticated.value ? result : null;
  }
  async function readList(key, path, update, { datasetId, background = false } = {}) {
    const state = listState[key];
    if (background && state.loading) return;
    const sequence = (listSequences[key] || 0) + 1;
    listSequences[key] = sequence;
    const session = sessionSequence;
    const isCurrent = () => session === sessionSequence && sequence === listSequences[key] && authenticated.value;
    const matchesDataset = () => !datasetId || datasetId === activeDataset.value?.id;
    if (!background) Object.assign(state, { loading: true, error: '' });
    try {
      const result = await api(path);
      if (isCurrent() && matchesDataset()) {
        update(result);
        state.error = '';
      }
    } catch (error) {
      if (isCurrent() && matchesDataset()) state.error = error.message;
    } finally {
      if (isCurrent()) state.loading = false;
    }
  }
  function behaviorQuery(extra = {}) {
    return queryString({
      dataset_id: activeDataset.value?.id,
      keyword: applied.value.keyword,
      behavior: applied.value.type,
      from_day: applied.value.from,
      to_day: applied.value.to,
      ...extra,
    });
  }
  function loadDatasets() {
    return readList('datasets', '/datasets' + queryString({ page: datasetPage.value }), (result) => {
      datasetList.value = result.items;
      datasetTotal.value = result.total;
    });
  }
  function loadJobs(background = false) {
    return readList('jobs', '/jobs' + queryString({
      page: jobPage.value, dataset_id: jobDataset.value,
    }), (result) => {
      jobs.value = result.items;
      jobTotal.value = result.total;
    }, { background });
  }
  async function loadOperations() {
    if (!can('任务管理')) return;
    try {
      const result = await readAccountData('/operations');
      if (!result) return;
      operations.value = result;
      operationsUnavailable.value = false;
    } catch {
      operations.value = null;
      operationsUnavailable.value = true;
    }
  }
  function refreshJobs(background = false) {
    return Promise.all([loadJobs(background), loadOperations()]);
  }
  function openJobCenter(datasetId = '') {
    jobDataset.value = datasetId;
    jobPage.value = 1;
    dataTab.value = 'jobs';
    navigate('data');
  }
  function clearJobDataset() {
    jobDataset.value = '';
    jobPage.value = 1;
    writeRoute();
    return loadJobs();
  }
  function loadLogs() {
    return readList('logs',
      '/logs' +
        queryString({
          page: logPage.value,
          module: logModule.value === '全部模块' ? '' : logModule.value,
        }), (result) => {
        logs.value = result.items.map((log) => ({ ...log, time: dateTime(log.created_at * 1000) }));
        logTotal.value = result.total;
      },
    );
  }
  function loadMessages() {
    return readList('messages', '/messages' + queryString({ page: messagePage.value }), (result) => {
      messages.value = result.items.map((message) => ({ ...message, time: dateTime(message.created_at * 1000) }));
      messageTotal.value = result.total;
    });
  }
  function loadAccounts() {
    return readList('accounts', '/accounts' + queryString({ page: accountPage.value, page_size: DEFAULT_PAGE_SIZE }), (result) => {
      accounts.value = result.items.map((account) => ({ ...account, created: dayOf(account.created_at * 1000) }));
      accountTotal.value = result.total;
    });
  }
  function loadRoles() {
    return readList('roles', '/roles', (result) => {
      permissions.value = result.permissions;
      for (const key of Object.keys(rolePermissions)) delete rolePermissions[key];
      for (const role of result.items) {
        rolePermissions[role.name] = role.permissions.slice();
        roleIds[role.name] = role.id;
      }
    });
  }
  const pagedLists = {
    records: [dataPage, loadBehaviors], rfm: [rfPage, loadRF], datasets: [datasetPage, loadDatasets],
    jobs: [jobPage, loadJobs], logs: [logPage, loadLogs], messages: [messagePage, loadMessages], accounts: [accountPage, loadAccounts],
  };
  function changeListPage(key, value) {
    const [page, load] = pagedLists[key];
    page.value = value;
    writeRoute();
    return run(load);
  }
  function selectDataTab(id) {
    if (dataTab.value === id) return;
    dataTab.value = id;
    writeRoute();
    return run(loadDataTab);
  }
  function changeSegment(value) {
    segmentFilter.value = value;
    return changeListPage('rfm', 1);
  }
  function changeLogModule(value) {
    logModule.value = value;
    return changeListPage('logs', 1);
  }
  function changeDataPageSize(value) {
    dataPageSize.value = value;
    return changeListPage('records', 1);
  }
  function changeRfmPageSize(value) {
    rfPageSize.value = value;
    return changeListPage('rfm', 1);
  }
  function inspectUser(id) {
    if (!activeDataset.value || !id.trim()) return;
    dialogUser.value = null;
    openDialog({ kind: 'user', title: '用户画像', user: id });
    return loadDialogUser();
  }
  async function loadDialogUser() {
    const datasetId = activeDataset.value?.id;
    const openedDialog = dialog.value;
    if (!datasetId || openedDialog?.kind !== 'user') return;
    dialogError.value = '';
    dialogLoading.value = true;
    const isCurrent = () => dialog.value === openedDialog && activeDataset.value?.id === datasetId;
    try {
      const result = await api(profilePath(openedDialog.user, datasetId));
      if (isCurrent()) dialogUser.value = result;
    } catch (error) {
      if (isCurrent() && error.status !== 404) dialogError.value = error.message;
    } finally {
      if (dialog.value === openedDialog) dialogLoading.value = false;
    }
  }
  async function loadModelInfo() {
    const datasetId = activeDataset.value?.id;
    if (!datasetId) return;
    const result = await api('/models/active' + queryString({ dataset_id: datasetId }));
    if (authenticated.value && activeDataset.value?.id === datasetId) modelInfo.value = result;
  }
  async function loadModelVersions() {
    const datasetId = activeDataset.value?.id;
    if (!datasetId) return;
    try {
      const result = await api(`/datasets/${datasetId}/models`);
      if (authenticated.value && activeDataset.value?.id === datasetId) modelVersions.value = result.items;
    } catch (error) {
      if (error.status !== 403) notify(error.message, 'error');
    }
  }
  async function prepareModel(candidate = false) {
    if ((!candidate && !canPrepareModel.value) || !activeDataset.value || busy.value || modelTrainingPending.value) return;
    busy.value = true;
    try {
      const suffix = candidate ? '?candidate=true' : '';
      await api(`/datasets/${activeDataset.value.id}/train${suffix}`, { method: 'POST' });
      await loadModelInfo();
      if (!modelTrainingPending.value) await loadModelVersions();
      notify('训练任务已提交。', 'info');
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      busy.value = false;
    }
  }
  async function enableModel(id) {
    if (busy.value) return;
    busy.value = true;
    try {
      await api(`/models/${id}/activate`, { method: 'POST' });
      recItems.value = [];
      recReady.value = false;
      recommendationRunId.value = '';
      resultModelVersion.value = '';
      recommendationError.value = '';
      await Promise.all([loadModelInfo(), loadModelVersions()]);
      notify('推荐模型版本已切换。');
    } finally {
      busy.value = false;
    }
  }
  function confirmModel(version) {
    askConfirmation({
      title: '启用模型版本', label: '确认启用',
      message: `启用「${version.name}」（${version.id}）后，当前数据集的新推荐将使用该版本，已保存的推荐记录仍关联原版本。`,
    }, () => enableModel(version.id));
  }
  async function generateRecommendation() {
    if (busy.value || !activeDataset.value || modelInfo.value.status !== 'registered') return;
    if (!recUser.value.trim()) {
      recommendationError.value = '请先填写或选择用户 ID。';
      return;
    }
    const enteredId = recUser.value,
      user = enteredId.trim(),
      dataset = activeDataset.value?.id;
    busy.value = true;
    recommendationError.value = '';
    try {
      const result = await api(
        '/recommendations' + queryString({ user_id: user, dataset_id: dataset }),
      );
      if (recUser.value !== enteredId || activeDataset.value?.id !== dataset) return;
      recItems.value = result.items.map((i) => ({
        ...i,
        id: i.item_id,
        category: i.category_id,
      }));
      recommendationRunId.value = result.run_id || '';
      resultModelVersion.value = result.model_version || '';
      recReady.value = true;
    } catch (error) {
      if (recUser.value !== enteredId || activeDataset.value?.id !== dataset) return;
      recItems.value = [];
      recReady.value = false;
      recommendationRunId.value = '';
      resultModelVersion.value = '';
      recommendationError.value = error.message;
    } finally {
      busy.value = false;
    }
  }
  async function recommendForUser(id) {
    const datasetId = activeDataset.value?.id;
    closeDialog();
    recUser.value = id;
    await navigate('recommend');
    if (current.value === 'recommend' && activeDataset.value?.id === datasetId && recUser.value === id)
      await generateRecommendation();
  }
  function resetImportPreview() {
    importInspectSequence++;
    importInspecting.value = false;
    importPreview.value = null;
    importError.value = '';
    importName.value = '';
  }
  function resetImportForm() {
    resetImportPreview();
    Object.assign(importSettings, { name: '', activate: true });
    importSkipInvalid.value = false;
    Object.assign(importLimits, { rows: 100, percent: 5 });
  }
  function showImport() {
    resetImportForm();
    pasteCSV.value = '';
    openDialog({ kind: 'import', title: '导入用户行为数据' });
  }
  async function showServerImport() {
    const result = await readAccountData('/datasets/inbox');
    if (!result) return;
    resetImportForm();
    serverForm.relative_path = '';
    serverFiles.value = result.items;
    openDialog({ kind: 'server-import', title: '导入服务器上的数据文件' });
  }
  function checkText(text, name) {
    return inspectImportFile(new File([text], name, { type: 'text/csv' }));
  }
  function readFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) return inspectImportFile(file);
  }
  function inspectImportFile(file) {
    resetImportPreview();
    if (file.size > 100 * 1024 * 1024) {
      importError.value = '网页上传上限 100 MB；更大文件请使用服务器文件导入。';
      return;
    }
    const body = new FormData();
    body.append('file', file);
    return loadImportPreview(file.name, '/datasets/inspect', { method: 'POST', body });
  }
  function inspectServerSource() {
    const name = serverForm.relative_path.trim();
    return loadImportPreview(name, '/datasets/inbox/inspect' + queryString({ relative_path: name }));
  }
  async function loadImportPreview(name, route, options) {
    resetImportPreview();
    const sequence = importInspectSequence;
    importInspecting.value = true;
    try {
      const preview = await api(route, options);
      if (sequence !== importInspectSequence) return;
      importName.value = name;
      importPreview.value = preview;
      for (const { key } of importFields) importMapping[key] = preview.mapping[key] || '';
    } catch (error) {
      if (sequence === importInspectSequence) importError.value = error.message;
    } finally {
      if (sequence === importInspectSequence) importInspecting.value = false;
    }
  }
  function importPolicy() {
    return {
      name: importSettings.name,
      activate: importSettings.activate,
      mapping: { ...importMapping },
      skip_invalid: importSkipInvalid.value,
      ...(importSkipInvalid.value ? {
        max_bad_rows: importLimits.rows,
        max_bad_ratio: importLimits.percent / 100,
      } : {}),
    };
  }
  async function submitImport(route, body) {
    if (!importMapReady.value || busy.value) return;
    busy.value = true;
    importError.value = '';
    try {
      const result = await api(route, { method: 'POST', body });
      pendingImports.add(result.job.id);
      closeDialog();
      openJobCenter(result.dataset.id);
      notify('导入任务已提交，可在后台任务查看进度。', 'info');
    } catch (error) {
      importError.value = error.message;
    } finally {
      busy.value = false;
    }
  }
  function applyImport() {
    if (!importPreview.value?.upload_id) return;
    return submitImport('/datasets/import-staged', {
      upload_id: importPreview.value.upload_id,
      ...importPolicy(),
    });
  }
  function applyServerImport() {
    return submitImport('/datasets/import-local', {
      relative_path: importName.value, clean: true,
      ...importPolicy(),
    });
  }
  async function updatePendingImports() {
    if (checkingImports || pendingImports.size === 0) return;
    checkingImports = true;
    try {
      let imported = false;
      for (const id of pendingImports) {
        const job = await readAccountData(`/jobs/${id}`);
        if (!job) return;
        if (job.status === 'ready') {
          pendingImports.delete(id);
          imported = true;
        } else if (job.status === 'failed') {
          pendingImports.delete(id);
          notify('导入失败，详情请查看后台任务。', 'error');
        }
      }
      if (imported) {
        await hydrate();
        notify('数据已入库，推荐模型已排队训练。');
      }
    } finally {
      checkingImports = false;
    }
  }
  function showCatalog(dataset) {
    catalogError.value = '';
    catalogFile.value = null;
    openDialog({ kind: 'catalog', title: '导入商品目录', dataset });
  }
  async function applyCatalog() {
    if (!catalogFile.value || busy.value) return;
    busy.value = true;
    catalogError.value = '';
    try {
      const body = new FormData();
      body.append('file', catalogFile.value);
      const result = await api(`/datasets/${dialog.value.dataset.id}/catalog`, { method: 'POST', body });
      closeDialog();
      notify(`已更新 ${number(result.items)} 件商品的目录信息。`);
    } catch (error) {
      catalogError.value = error.message;
    } finally {
      busy.value = false;
    }
  }
  async function activateDataset(id) {
    if (busy.value) return false;
    busy.value = true;
    const sequence = sessionSequence;
    try {
      await api(`/datasets/${id}/activate`, { method: 'POST' });
      if (sequence !== sessionSequence) return false;
      await hydrate();
      if (loadError.value || activeDataset.value?.id !== id) return false;
      notify('已切换数据集。');
      return true;
    } finally {
      busy.value = false;
    }
  }
  function confirmDataset(dataset, afterSwitch) {
    askConfirmation({
      title: '切换当前数据集', label: '确认切换',
      message: `切换到「${dataset.name}」后，首页、分析和推荐将使用该数据集。当前筛选与未保存的推荐视图会重置。`,
    }, async () => {
      if (await activateDataset(dataset.id)) await afterSwitch?.();
    });
  }
  async function downloadJob(id) {
    saveBlob(
      '用户行为数据.csv',
      await api(`/jobs/${id}/download`, { blob: true }),
    );
  }
  async function downloadRejects(id) {
    saveBlob(`导入错误-${id.slice(0, 8)}.csv`, await api(`/jobs/${id}/rejects`, { blob: true }));
  }
  function openDatasetRecommendations(job) {
    const id = job.dataset_id;
    if (activeDataset.value?.id === id) return navigate('recommend');
    confirmDataset({ id, name: job.dataset_name || id }, () => navigate('recommend'));
  }
  async function exportRows() {
    if (busy.value) return;
    busy.value = true;
    const datasetId = activeDataset.value?.id;
    try {
      await api('/behaviors/export' + behaviorQuery(), {
        method: 'POST',
      });
      if (!authenticated.value) return;
      notify('导出任务已提交，完成后可在后台任务下载。', 'info');
      openJobCenter(datasetId);
    } finally {
      busy.value = false;
    }
  }
  function exportDaily() {
    saveBlob(
      '每日趋势统计.csv',
      toCSV(stats.value.days, [
        { label: '日期', value: (r) => r.day },
        ...[
          ['浏览数', 'pv'],
          ['用户数', 'users'],
          ['收藏数', 'fav'],
          ['加购数', 'cart'],
          ['购买数', 'buy'],
        ].map(([label, key]) => ({ label, value: (r) => r[key] })),
      ]),
    );
  }
  async function downloadTemplate() {
    saveBlob(
      '行为数据导入模板.csv',
      await api('/datasets/template', { blob: true }),
    );
  }
  async function applyQuery() {
    queryError.value = '';
    if (query.from && query.to && query.from > query.to) {
      queryError.value = '开始日期不能晚于结束日期。';
      return;
    }
    applied.value = { ...query, keyword: query.keyword.trim() };
    await changeListPage('records', 1);
  }
  async function resetQuery() {
    Object.assign(query, defaultQuery());
    await applyQuery();
  }
  async function showAllDates() {
    Object.assign(query, { from: '', to: '' });
    await applyQuery();
  }
  async function postMessage() {
    if (messagePosting.value) return;
    messageError.value = '';
    const content = messageForm.content.trim();
    if (!content) {
      messageError.value = '请输入留言内容。';
      return;
    }
    const sequence = sessionSequence;
    messagePosting.value = true;
    try {
      await api('/messages', { method: 'POST', body: { ...messageForm, content } });
      if (sequence !== sessionSequence) return;
      messageForm.content = '';
      await changeListPage('messages', 1);
      notify('留言已保存。');
    } catch (error) {
      if (sequence === sessionSequence) messageError.value = error.message;
    } finally {
      if (sequence === sessionSequence) messagePosting.value = false;
    }
  }
  async function toggleMessage(message) {
    await api(`/messages/${message.id}`, {
      method: 'PATCH',
      body: { done: !message.done },
    });
    await loadMessages();
  }
  function editAccount(account) {
    clearAccountError();
    Object.assign(
      accountForm,
      account
        ? {
            id: account.id,
            name: account.name,
            role_id: account.role_id,
            enabled: account.enabled,
            password: '',
          }
        : { id: '', name: '', role_id: 'analyst', enabled: true, password: '' },
    );
    openDialog({
      kind: 'account',
      title: account ? '编辑账号' : '创建系统账号',
      editing: Boolean(account),
    });
  }
  async function saveAccount() {
    if (busy.value) return;
    busy.value = true;
    clearAccountError();
    try {
      const editing = dialog.value.editing,
        body = {
          name: accountForm.name,
          role_id: accountForm.role_id,
          enabled: accountForm.enabled,
        };
      if (!editing)
        Object.assign(body, {
          username: accountForm.id,
          password: accountForm.password,
        });
      const result = await api(
        editing
          ? `/accounts/${encodeURIComponent(accountForm.id)}`
          : '/accounts',
        { method: editing ? 'PATCH' : 'POST', body },
      );
      if (result.id === personal.id) Object.assign(personal, result);
      closeDialog();
      await loadAccounts();
      notify('系统账号已保存。');
    } catch (error) {
      showAccountError(error);
    } finally {
      busy.value = false;
    }
  }
  async function toggleAccount(account) {
    await api(`/accounts/${encodeURIComponent(account.id)}`, {
      method: 'PATCH',
      body: {
        name: account.name,
        role_id: account.role_id,
        enabled: !account.enabled,
      },
    });
    await loadAccounts();
    notify(account.enabled ? '账号已停用。' : '账号已启用。');
  }
  function confirmAccount(account) {
    const label = account.enabled ? '停用账号' : '启用账号';
    askConfirmation({
      title: label, label: `确认${label.slice(0, 2)}`, danger: account.enabled,
      message: account.enabled
        ? `停用「${account.name}」（${account.id}）会立即结束该账号的登录会话。`
        : `启用「${account.name}」（${account.id}）后，该账号可以按其角色权限登录。`,
    }, () => toggleAccount(account));
  }
  function toggleRoleEditing() {
    if (!roleEditing.value) {
      roleEditing.value = true;
      return;
    }
    askConfirmation({
      title: '保存角色权限', label: '确认保存', danger: true,
      message: '权限修改保存后会立即影响使用这些角色的账号。',
    }, saveRolePermissions);
  }
  async function saveRolePermissions() {
    for (const [name, allowed] of Object.entries(rolePermissions))
      if (!['admin', 'developer'].includes(roleIds[name]))
        await api(`/roles/${roleIds[name]}`, {
          method: 'PATCH',
          body: { permissions: allowed },
        });
    roleEditing.value = false;
    await loadRoles();
    notify('角色权限已保存，后端立即执行。');
  }
  async function savePersonal() {
    Object.assign(
      personal,
      await api('/auth/me', {
        method: 'PATCH',
        body: {
          name: personal.name,
          email: personal.email,
          team: personal.team,
          note: personal.note,
        },
      }),
    );
    notify('个人资料已保存。');
  }
  function showPassword(account = null) {
    passwordForm.password = '';
    passwordForm.current_password = '';
    clearAccountError();
    openDialog({
      kind: 'password',
      title: account ? `重置 ${account.id} 的密码` : '修改登录密码',
      account: account?.id,
    });
  }
  async function savePassword() {
    if (busy.value) return;
    busy.value = true;
    clearAccountError();
    try {
      const id = dialog.value.account;
      await api(
        id ? `/accounts/${encodeURIComponent(id)}/password` : '/auth/password',
        {
          method: 'POST',
          body: id ? { password: passwordForm.password } : { ...passwordForm },
        },
      );
      closeDialog();
      notify('密码已修改，该账号需要重新登录。');
      if (!id || id === personal.id) loseSession();
    } catch (error) {
      showAccountError(error, error.message === '当前密码不正确' ? 'current_password' : undefined);
    } finally {
      busy.value = false;
    }
  }
  function clearAccountError() {
    accountError.value = '';
    invalidAccountFields.value = [];
  }
  function showAccountError(error, field) {
    if (!dialog.value) return;
    const details = Array.isArray(error.details) ? error.details : [];
    invalidAccountFields.value = field ? [field] : details.map((detail) => detail.field?.split('.').at(-1));
    accountError.value = details.map((detail) => detail.message).join('；') || error.message;
    nextTick(() => {
      const modal = modalElement.value;
      (modal?.querySelector('[aria-invalid="true"]:not(:disabled)') || modal?.querySelector('#modal-form-error'))?.focus();
    });
  }
  async function recoverJob(job) {
    await api(`/jobs/${job.id}/recover`, { method: 'POST' });
    await loadJobs();
    notify('中断任务已结束。');
  }
  function confirmRecovery(job) {
    askConfirmation({
      title: '结束中断任务', label: '确认结束', danger: true,
      message: `任务 ${job.id.slice(0, 8)} 将标记为失败。查看失败原因后可重新提交任务。`,
    }, () => recoverJob(job));
  }
  async function showRetryJob(id) {
    const attempt = jobs.value.find((job) => job.id === id) || await api(`/jobs/${id}`);
    openJobCenter(attempt.dataset_id);
  }
  async function retryJob(job) {
    if (retryingJob.value) return;
    retryingJob.value = job.id;
    try {
      const attempt = await api(`/jobs/${job.id}/retry`, { method: 'POST' });
      if (!authenticated.value) return;
      if (attempt.kind === 'import' && ['queued', 'running'].includes(attempt.status)) pendingImports.add(attempt.id);
      openJobCenter(attempt.dataset_id);
      notify('重试任务已提交，可在后台任务查看进度。', 'info');
    } finally {
      retryingJob.value = '';
    }
  }
  async function retryTraining(job) {
    await api(`/datasets/${job.dataset_id}/train?candidate=true`, { method: 'POST' });
    await loadJobs();
    notify('训练任务已重新提交。', 'info');
  }
  function retentionStyle(value) {
    return value === null
      ? {}
      : {
          background: `rgba(50, 148, 164, ${0.07 + value * 0.31})`,
        };
  }
  const percentage = (n, d) => (d ? `${((n / d) * 100).toFixed(1)}%` : '—');
  const behaviorText = (type) => behaviorLabels[type] || type;
  watch(recUser, async (id, _, onCleanup) => {
    recReady.value = false;
    recommendationRunId.value = '';
    resultModelVersion.value = '';
    recItems.value = [];
    recommendationError.value = '';
    selectedProfile.value = null;
    const sequence = ++profileSequence;
    const dataset = activeDataset.value?.id;
    if (!id.trim() || !dataset || !can('行为分析')) return;
    const timer = setTimeout(async () => {
      try {
        const result = await api(profilePath(id.trim(), dataset));
        if (sequence === profileSequence && activeDataset.value?.id === dataset)
          selectedProfile.value = result;
      } catch (error) {
        if (sequence === profileSequence && error.status !== 404) notify(error.message, 'error');
      }
    }, 250);
    onCleanup(() => clearTimeout(timer));
  });
  onMounted(async () => {
    window.addEventListener('hashchange', navigateFromHash);
    window.addEventListener('popstate', navigateFromHash);
    setSession('', () => loseSession(true));
    try {
      acceptSession(await api('/auth/me'), true);
      await hydrate();
    } catch (error) {
      if (error.status !== 401) authError.value = error.message;
    } finally {
      authReady.value = true;
    }
    taskTimer = setInterval(() => {
      if (
        authenticated.value &&
        current.value === 'data' &&
        dataTab.value === 'jobs' &&
        canManageJobs.value
      )
        run(() => refreshJobs(true));
      if (authenticated.value && current.value === 'recommend' && modelTrainingPending.value)
        run(async () => {
          await loadModelInfo();
          if (!modelTrainingPending.value) await loadModelVersions();
        });
      if (authenticated.value && pendingImports.size) run(updatePendingImports);
    }, 5000);
  });
  onBeforeUnmount(() => {
    window.removeEventListener('hashchange', navigateFromHash);
    window.removeEventListener('popstate', navigateFromHash);
    clearTimeout(toastTimer);
    clearInterval(taskTimer);
    authenticated.value = false;
  });

  return {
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
    canManageJobs,
    run,
    visibleNavigation,
    personal,
    current,
    tabs,
    collapsed,
    expanded,
    page,
    showData,
    toast,
    dismissToast,
    stats,
    activeDataset,
    datasetList,
    datasetPage,
    datasetTotal,
    source,
    sourceFile,
    dateRange,
    kpis,
    hours,
    path,
    cohorts,
    categoryRank,
    productRank,
    segments,
    screenMetrics,
    retentionAverage,
    rfmUsers,
    segmentFilter,
    rfPage,
    rfPageSize,
    rfTotal,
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
    dialog,
    modalElement,
    dialogUser,
    dialogLoading,
    dialogError,
    confirming,
    dismissDialog,
    confirmDialog,
    importPreview,
    importFields,
    importMapping,
    importMapReady,
    importMappingValid,
    importInspecting,
    importSettings,
    importSkipInvalid,
    importLimits,
    importLimitsValid,
    importError,
    importName,
    importInput,
    pasteCSV,
    catalogFile,
    catalogError,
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
    filteredLogs,
    logModule,
    logPage,
    logTotal,
    messages,
    messagePage,
    messageTotal,
    messageForm,
    messagePosting,
    messageError,
    accounts,
    accountPage,
    accountTotal,
    accountError,
    invalidAccountFields,
    accountForm,
    passwordForm,
    permissions,
    rolePermissions,
    roleIds,
    roleEditing,
    navigate,
    closeTab,
    closeOtherTabs,
    refreshPage,
    openDialog,
    closeDialog,
    generateRecommendation,
    inspectUser,
    loadDialogUser,
    recommendForUser,
    showImport,
    checkText,
    readFile,
    applyImport,
    showCatalog,
    applyCatalog,
    confirmDataset,
    exportRows,
    exportDaily,
    downloadTemplate,
    postMessage,
    toggleMessage,
    editAccount,
    saveAccount,
    confirmAccount,
    toggleRoleEditing,
    savePersonal,
    showPassword,
    savePassword,
    applyQuery,
    resetQuery,
    showAllDates,
    loadRF,
    loadBehaviors,
    selectDataTab,
    changeListPage,
    changeSegment,
    changeLogModule,
    changeDataPageSize,
    changeRfmPageSize,
    loadRoles,
    loadDatasets,
    loadJobs,
    refreshJobs,
    openJobCenter,
    clearJobDataset,
    openDatasetRecommendations,
    downloadRejects,
    retryTraining,
    retryJob,
    showRetryJob,
    loadLogs,
    loadMessages,
    loadAccounts,
    downloadJob,
    confirmRecovery,
    behaviorText,
    percentage,
    retentionStyle,
    serverFiles,
    serverForm,
    showServerImport,
    inspectServerSource,
    resetImportPreview,
    applyServerImport,
  };
}
