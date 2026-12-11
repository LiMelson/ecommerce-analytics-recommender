import { watch } from 'vue';
import { pageMap } from './navigation.js';
import { behaviorLabels } from './data/behavior.js';
import { BEHAVIOR_PAGE_SIZES, DEFAULT_PAGE_SIZE, MAX_PAGE } from './pagination.js';

export function useWorkspaceNavigation({
  current, tabs, expanded, showData, canPage, isReady, accountId, dismissDialog, load,
  dataTab, dataTabs, datasetPage, dataPage, dataPageSize, defaultQuery, query, queryError, applied,
  jobDataset, jobPage, segmentFilter, rfPage, rfPageSize, logModule, logPage, messagePage, accountPage,
}) {
  let routeHash;
  const storageKey = () => `commerce-workspace-tabs:${accountId()}`;

  function startSession(restore) {
    let saved = [];
    if (restore) {
      try {
        const value = JSON.parse(sessionStorage.getItem(storageKey()) || '[]');
        if (Array.isArray(value)) saved = value;
      } catch { /* Storage can be disabled. */ }
    }
    tabs.value = [...new Set(['home', ...saved.filter((id) => typeof id === 'string' && Object.hasOwn(pageMap, id) && canPage(id))])];
  }

  function endSession() {
    routeHash = undefined;
    if (!accountId()) return;
    try { sessionStorage.removeItem(storageKey()); } catch { /* Storage can be disabled. */ }
  }

  watch(tabs, (values) => {
    if (!accountId()) return;
    try { sessionStorage.setItem(storageKey(), JSON.stringify(values)); } catch { /* Storage can be disabled. */ }
  }, { deep: true });

  function selectPage(id) {
    current.value = id;
    if (!tabs.value.includes(id)) tabs.value.push(id);
    if (pageMap[id].parent === '数据分析') expanded.analysis = true;
    if (pageMap[id].parent === '系统管理') expanded.system = true;
    showData.value = false;
  }
  function navigate(id) {
    if (!Object.hasOwn(pageMap, id) || !canPage(id)) return;
    selectPage(id);
    writeRoute();
    return load();
  }
  function readRoute() {
    const [id, search] = location.hash.slice(1).split('?', 2);
    const params = new URLSearchParams(search);
    const positivePage = () => {
      const page = Number(params.get('page'));
      return Number.isInteger(page) && page > 0 ? Math.min(page, MAX_PAGE) : 1;
    };
    const pageSize = (fallback) => {
      const size = Number(params.get('size'));
      return BEHAVIOR_PAGE_SIZES.includes(size) ? size : fallback;
    };
    selectPage(Object.hasOwn(pageMap, id) && canPage(id) ? id : 'home');
    if (current.value === 'data') {
      const tab = params.get('tab');
      dataTab.value = dataTabs.value.some((entry) => entry.id === tab) ? tab : dataTabs.value[0].id;
      if (dataTab.value === 'records') {
        const base = defaultQuery();
        const dates = ['from', 'to'].map((field) => {
          const value = params.get(field);
          if (params.get('range') === 'all') return '';
          if (params.get('range') === 'custom' && value === null) return '';
          return value === '' || /^\d{4}-\d\d-\d\d$/.test(value) ? value : base[field];
        });
        const type = params.get('type') || '';
        Object.assign(query, {
          keyword: params.get('q') || '',
          type: Object.hasOwn(behaviorLabels, type) ? type : '',
          from: dates[0], to: dates[1],
        });
        queryError.value = '';
        applied.value = { ...query };
        dataPage.value = positivePage();
        dataPageSize.value = pageSize(DEFAULT_PAGE_SIZE);
      }
      if (dataTab.value === 'datasets') datasetPage.value = positivePage();
      if (dataTab.value === 'jobs') {
        jobPage.value = positivePage();
        jobDataset.value = params.get('dataset') || '';
      }
    }
    if (current.value === 'rfm') {
      segmentFilter.value = params.get('segment') || '全部分群';
      rfPage.value = positivePage();
      rfPageSize.value = pageSize(50);
    }
    if (current.value === 'logs') {
      logModule.value = params.get('module') || '全部模块';
      logPage.value = positivePage();
    }
    if (current.value === 'messages') messagePage.value = positivePage();
    if (current.value === 'accounts') accountPage.value = positivePage();
  }
  function writeRoute(method = 'pushState') {
    const id = current.value;
    const params = new URLSearchParams();
    const setPage = (page) => { if (page > 1) params.set('page', page); };
    if (id === 'data') {
      const tab = dataTab.value;
      if (tab !== dataTabs.value[0].id) params.set('tab', tab);
      if (tab === 'records') {
        const base = defaultQuery();
        if (applied.value.keyword) params.set('q', applied.value.keyword);
        if (applied.value.type) params.set('type', applied.value.type);
        const { from, to } = applied.value;
        if (from !== base.from || to !== base.to) {
          params.set('range', from || to ? 'custom' : 'all');
          if (from) params.set('from', from);
          if (to) params.set('to', to);
        }
        if (dataPageSize.value !== DEFAULT_PAGE_SIZE) params.set('size', dataPageSize.value);
        setPage(dataPage.value);
      }
      if (tab === 'datasets') setPage(datasetPage.value);
      if (tab === 'jobs') {
        if (jobDataset.value) params.set('dataset', jobDataset.value);
        setPage(jobPage.value);
      }
    }
    if (id === 'rfm') {
      if (segmentFilter.value !== '全部分群') params.set('segment', segmentFilter.value);
      if (rfPageSize.value !== 50) params.set('size', rfPageSize.value);
      setPage(rfPage.value);
    }
    if (id === 'logs') {
      if (logModule.value !== '全部模块') params.set('module', logModule.value);
      setPage(logPage.value);
    }
    if (id === 'messages') setPage(messagePage.value);
    if (id === 'accounts') setPage(accountPage.value);
    const search = params.toString();
    const hash = `#${id}${search ? `?${search}` : ''}`;
    if (hash !== location.hash) history[method](null, '', hash);
    routeHash = location.hash;
  }
  function navigateFromHash() {
    if (!isReady() || location.hash === routeHash) return;
    dismissDialog();
    readRoute();
    writeRoute('replaceState');
    return load();
  }
  function closeTab(id) {
    const index = tabs.value.indexOf(id);
    tabs.value = tabs.value.filter((t) => t !== id);
    if (current.value === id)
      navigate(tabs.value[Math.max(0, index - 1)] || 'home');
  }
  function closeOtherTabs() {
    tabs.value = current.value === 'home' ? ['home'] : ['home', current.value];
  }
  return { startSession, endSession, readRoute, writeRoute, navigateFromHash, navigate, closeTab, closeOtherTabs };
}
