import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, nextTick } from 'vue';
import App from '../../src/App.vue';
import { dayOf } from '../../src/data/behavior.js';

vi.mock('../../src/components/LazyChart.vue', () => ({
  default: { props: ['label'], template: '<div class="app-chart" role="img" :aria-label="label"></div>' },
}));
vi.mock('../../src/components/AppIcon.vue', () => ({
  default: { template: '<span></span>' },
}));
const perms = [
  '数据概览',
  '行为分析',
  '推荐查看',
  '数据导入',
  '任务管理',
  '账号管理',
];
const dataset = {
  id: 'a'.repeat(32),
  name: '测试行为数据',
  filename: 'fixture.csv',
  source: '测试数据',
  status: 'ready',
  start_ms: 1793462400000,
  end_ms: 1793462520000,
};
const account = {
  id: 'admin',
  name: '测试管理员',
  role: '管理员',
  role_id: 'admin',
  email: '',
  team: '',
  note: '',
};
const behavior = {
  id: 1,
  user: 'u1',
  item: 'p1',
  category: 'c1',
  type: 'buy',
  t: 1793462520000,
};
const profile = {
  user: 'u1',
  total: 3,
  itemCount: 1,
  counts: { pv: 1, fav: 0, cart: 1, buy: 1 },
  recency: 0,
  frequency: 1,
  segment: '近期购买用户',
  cats: [['c1', 3]],
  rows: [behavior],
};
const evaluatedModel = {
  id: 'itemcf_test',
  name: 'ItemCF 测试模型',
  metrics: {
    evaluation_users: 2, itemcf_ndcg_at_10: 0.061, popular_ndcg_at_10: 0.053,
    snapshot_bytes: 2048, snapshot_seconds: 0.4, snapshot_read_seconds: 0.1,
  },
};
const runId = 'b'.repeat(32);
const oldRun = {
  id: 'c'.repeat(32), dataset_id: dataset.id, user_id: '历史用户', model_version: '原模型',
  created_at: 1793462390, item_count: 1, feedback: null, reviewed_at: null,
};
const recommendations = [
  { item_id: 'p1', item_name: '商品目录样品', rank: 1, score: 0.5321, reason: '依据商品余弦相似度推荐' },
  { item_id: 'p2', rank: 2, reason: '相似候选不足，按购买热度补位' },
];
let app, host, fetchMock, guest, allowed, imported, deployed, runs, failedJob, retryAttempt;
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
const button = (name, scope = document) =>
  [...scope.querySelectorAll('button')].find(
    (b) => (b.getAttribute('aria-label') || b.textContent.trim()) === name,
  );
async function settle(check) {
  await vi.waitFor(check, { timeout: 3000 });
  await nextTick();
}
async function mount() {
  host = document.createElement('div');
  document.body.append(host);
  app = createApp(App);
  app.mount(host);
  await nextTick();
}
async function navigate(name) {
  button(name, document.querySelector('.side-nav')).click();
  await nextTick();
}
async function input(selector, value) {
  const el = document.querySelector(selector);
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
}

beforeEach(() => {
  guest = false;
  allowed = perms.slice();
  imported = false;
  deployed = null;
  runs = [];
  failedJob = null;
  retryAttempt = null;
  sessionStorage.clear();
  history.replaceState(null, '', '/#home');
  fetchMock = vi.fn(async (path, options = {}) => {
    const url = new URL(path, 'http://localhost');
    const route = url.pathname.replace('/api/v1', '');
    if (route === '/auth/me')
      return guest
        ? json({ error: { message: '请先登录' } }, 401)
        : json({ account, permissions: allowed, csrf_token: 'csrf-test' });
    if (route === '/auth/login')
      return json({ error: { message: '账号或密码不正确' } }, 401);
    if (route === '/auth/register') {
      const registration = JSON.parse(options.body);
      if (registration.username === 'taken') return json({ error: { message: '该账号已被使用，请换一个账号' } }, 409);
      return json({ account: { ...account, id: registration.username, name: registration.name, role_id: 'analyst' }, permissions: perms.slice(0, 4), csrf_token: 'csrf-test' }, 201);
    }
    if (route === '/datasets/active') return json({ dataset });
    if (route === '/overview')
      return json({
        dataset_id: dataset.id,
        counts: { pv: 1, fav: 0, cart: 1, buy: 1 },
        total: 3,
        users: 1,
        items: 1,
        categories: 1,
        days: [{ day: '2026-11-01', pv: 1, users: 1, fav: 0, cart: 1, buy: 1 }],
      });
    if (route === '/models/active')
      return json({ status: deployed ? 'registered' : 'training_required', model: deployed });
    if (route === `/datasets/${dataset.id}/models`)
      return json({ items: deployed ? [deployed] : [], active_model_id: deployed?.id });
    if (route === '/datasets') return json({ items: [dataset], total: 1 });
    if (route === '/behaviors')
      return json({
        items: [behavior],
        total: 3,
        page: 1,
        dataset_id: dataset.id,
      });
    if (route === '/jobs') {
      const items = imported ? [{
        id: 'job1', kind: 'import', stage: 'loading', status: 'running',
        dataset_name: dataset.name, dataset_id: dataset.id, created_at: 1793462400,
        updated_at: 1793462400, processed_rows: 1,
      }] : [retryAttempt, failedJob].filter(Boolean);
      return json({ items, total: items.length });
    }
    if (route === '/jobs/interrupted-export/retry') {
      retryAttempt = {
        id: 'retry-export', kind: 'export', stage: 'queued', status: 'queued',
        dataset_name: dataset.name, dataset_id: dataset.id, retry_of: failedJob.id,
      };
      failedJob = { ...failedJob, retry_job_id: retryAttempt.id, can_retry: false };
      return json(retryAttempt, 202);
    }
    if (route === '/operations') return json({
      services: { mysql: 'ready', clickhouse: 'ready', recommendation: 'ready', import_worker: 'ready', training_worker: 'ready' },
      queue: { queued: 0, running: 1, ready: 0, failed: 0, oldest_seconds: null },
      recommendations: { requests: 1, errors: 0, p95_ms: 8, window_seconds: 900 },
    });
    if (route === '/analytics/rf')
      return json({ items: [{ name: '近期购买用户', value: 1 }] });
    if (route === '/analytics/hourly')
      return json({ items: [{ hour: 0, pv: 1, fav: 0, cart: 1, buy: 1 }] });
    if (route === '/analytics/heatmap')
      return json({ items: [{ day: '2026-11-01', hour: 0, pv: 8, buy: 1 }] });
    if (route === '/analytics/category')
      return json({ items: [{ id: 'c1', count: 1, users: 1 }] });
    if (route === '/analytics/product')
      return json({ items: [{ id: 'p1', category: 'c1', count: 1, users: 1 }] });
    if (route === '/analytics/funnel')
      return json({
        items: [
          { name: '浏览商品', value: 8 },
          { name: '浏览后加购', value: 4 },
          { name: '加购后购买', value: 1 },
        ],
      });
    if (route === '/analytics/retention')
      return json({
        items: [
          {
            day: '2026-11-01',
            users: 1,
            retention: [1, null, null, null, null, null, null, null],
          },
        ],
      });
    if (route === '/users')
      return json({
        items: [profile],
        total: 1,
        page: 1,
        dataset_id: dataset.id,
      });
    if (route === '/users/profile') return json({ ...profile, user: url.searchParams.get('user_id') });
    if (route === '/recommendation-users')
      return json({ items: (url.searchParams.get('keyword') || '') === '20' ? [{ id: '2001', interactions: 4 }] : [{ id: 'u1', interactions: 3 }] });
    if (route === '/recommendations') {
      runs.unshift({
        id: runId, dataset_id: dataset.id, user_id: 'u1', model_version: deployed.id,
        created_at: 1793462400, item_count: recommendations.length, feedback: null, reviewed_at: null,
      });
      return json({ run_id: runId, items: recommendations });
    }
    if (route === '/recommendations/history') return json({ items: runs, total: runs.length, page: 1, page_size: 10 });
    if (route.startsWith('/recommendations/history/')) {
      const [, , , id, exportAction] = route.split('/');
      const run = runs.find((row) => row.id === id);
      if (options.method === 'PATCH') {
        run.feedback = JSON.parse(options.body).feedback;
        return json(run);
      }
      if (exportAction) return new Response('item_id,rank\np1,1', { headers: { 'Content-Type': 'text/csv' } });
      return json({ ...run, items: id === runId ? recommendations : [{ item_id: 'old-product', rank: 1, score: 0.5321, reason: '原推荐理由' }] });
    }
    if (route === '/datasets/inspect') {
      const columns = ['user_id', 'item_id', 'behavior_type', 'timestamp'];
      return json({ columns, mapping: Object.fromEntries(columns.map((column) => [column, column])), sample: [], upload_id: 'b'.repeat(32) });
    }
    if (route === '/datasets/import-staged') {
      imported = true;
      return json({ dataset, job: { id: 'job1', status: 'queued' } }, 202);
    }
    if (route === '/jobs/job1')
      return json({ id: 'job1', status: 'ready', processed_rows: 2 });
    throw new Error(`Unexpected request: ${route} ${options.method}`);
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  app?.unmount();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('真实 API 页面接入', () => {
  it('浏览器前进和后退恢复工作台页面', async () => {
    await mount();
    await settle(() => expect(document.querySelector('.overview')).not.toBeNull());
    await navigate('数据管理');
    await navigate('日志管理');
    expect(location.hash).toBe('#logs');
    history.back();
    await settle(() => expect(document.querySelector('.data-panel')).not.toBeNull());
    expect(location.hash).toBe('#data');
    history.forward();
    await settle(() => expect(document.title).toContain('日志管理'));
  });

  it('页签刷新恢复、按权限过滤，关闭其他页签保留首页和当前页', async () => {
    sessionStorage.setItem('commerce-workspace-tabs:admin', JSON.stringify(['home', 'screen', 'data', 'logs', 'accounts', 'unknown']));
    allowed = perms.filter((permission) => permission !== '账号管理');
    history.replaceState(null, '', '#logs');
    await mount();
    await settle(() => expect(document.querySelectorAll('.workspace-tab')).toHaveLength(4));
    const strip = document.querySelector('.tabs-bar');
    const selected = strip.querySelector('.selected');
    vi.spyOn(strip, 'getBoundingClientRect').mockReturnValue({ left: 0, right: 200 });
    vi.spyOn(selected, 'getBoundingClientRect').mockReturnValue({ left: 225, right: 290 });
    window.dispatchEvent(new Event('resize'));
    expect(strip.scrollLeft).toBe(98);
    button('关闭其他页签').click();
    await settle(() => expect(document.querySelectorAll('.workspace-tab')).toHaveLength(2));
    expect(JSON.parse(sessionStorage.getItem('commerce-workspace-tabs:admin'))).toEqual(['home', 'logs']);
  });

  it('停用账号前确认，取消时不会提交账号修改', async () => {
    const original = fetchMock.getMockImplementation();
    fetchMock.mockImplementation((path, options) => {
      if (new URL(path, 'http://localhost').pathname.endsWith('/accounts'))
        return json({ total: 1, items: [{ ...account, id: 'other', name: '验收账号', enabled: true, created_at: 1793462400 }] });
      return original(path, options);
    });
    await mount();
    await settle(() => expect(button('系统管理')).toBeDefined());
    button('系统管理').click();
    await nextTick();
    await navigate('用户管理');
    await settle(() => expect(button('停用')).toBeDefined());
    button('停用').click();
    await settle(() => expect(document.querySelector('.confirm-description')?.textContent).toContain('验收账号'));
    button('取消').click();
    await settle(() => expect(document.querySelector('.modal')).toBeNull());
    expect(fetchMock.mock.calls.some(([path, options]) => path.endsWith('/accounts/other') && options?.method === 'PATCH')).toBe(false);
  });

  it('每页条数和跳页写入 URL，刷新后按原参数请求', async () => {
    const original = fetchMock.getMockImplementation();
    fetchMock.mockImplementation((path, options) => {
      if (new URL(path, 'http://localhost').pathname.endsWith('/behaviors'))
        return json({ total: 501, items: [behavior], dataset_id: dataset.id });
      return original(path, options);
    });
    history.replaceState(null, '', '#data');
    await mount();
    await settle(() => expect(button('跳转')).toBeDefined());
    const select = document.querySelector('[aria-label="每页条数"]');
    select.value = '50';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(() => expect(button('跳转').disabled).toBe(false));
    await input('[aria-label="跳转页码"]', '3');
    document.querySelector('.pagination-jump').dispatchEvent(new Event('submit', { cancelable: true }));
    expect(location.hash).toBe('#data?size=50&page=3');
    app.unmount();
    fetchMock.mockClear();
    await mount();
    await settle(() => expect(fetchMock.mock.calls.some(([path]) => path.includes('/behaviors?') && path.includes('page=3&page_size=50'))).toBe(true));
  });

  it('不限日期是显式选择，重置恢复样本最近七天且清理 URL', async () => {
    history.replaceState(null, '', '#data?from=&to=');
    await mount();
    await settle(() => expect(location.hash).toBe('#data?range=all'));
    button('重置').click();
    await settle(() => expect(location.hash).toBe('#data'));
    expect(document.querySelector('[aria-label="开始日期"]').value).toBe(dayOf(dataset.end_ms - 6 * 86400000));
    expect(document.querySelector('[aria-label="结束日期"]').value).toBe(dayOf(dataset.end_ms));
    button('不限日期').click();
    await settle(() => expect(location.hash).toBe('#data?range=all'));
  });

  it('导入映射为冲突字段关联错误，点击遮罩保留导入内容', async () => {
    history.replaceState(null, '', '#data');
    await mount();
    await settle(() => expect(button('导入数据')).toBeDefined());
    button('导入数据').click();
    await nextTick();
    await input('.modal textarea', 'user_id,item_id,behavior_type,timestamp\nu1,p1,pv,1793462520');
    document.querySelector('.modal textarea').dispatchEvent(new Event('change', { bubbles: true }));
    button('使用此内容').click();
    await settle(() => expect(document.querySelectorAll('.import-map-row select').length).toBeGreaterThan(0));
    const [user, item] = document.querySelectorAll('.import-map-row select');
    item.value = user.value;
    item.dispatchEvent(new Event('change', { bubbles: true }));
    await nextTick();
    expect(item.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(item.getAttribute('aria-describedby')).textContent).toContain('已映射');
    document.querySelector('.modal-backdrop').click();
    await nextTick();
    expect(item.isConnected).toBe(true);
    expect(item.value).toBe(user.value);
  });
  it('失败提示保持可见且使用警报语义，失败日志显示危险状态', async () => {
    const originalFetch = fetchMock.getMockImplementation();
    fetchMock.mockImplementation((path, options) => {
      if (path.endsWith('/datasets/template')) return json({ error: { message: '模板读取失败' } }, 500);
      if (new URL(path, 'http://localhost').pathname.endsWith('/logs'))
        return json({ total: 1, items: [{ id: 1, created_at: 1793462400, module: '数据管理', action: '导入', detail: '格式错误', status: '失败' }] });
      return originalFetch(path, options);
    });
    await mount();
    await settle(() => expect(document.querySelector('.application')).not.toBeNull());
    await navigate('数据管理');
    button('我的数据集').click();
    await settle(() => expect(button('下载导入模板')).toBeDefined());
    vi.useFakeTimers();
    try {
      button('下载导入模板').click();
      await vi.advanceTimersByTimeAsync(0);
      expect(document.querySelector('.toast-error[role="alert"]')?.textContent).toContain('模板读取失败');
      await vi.advanceTimersByTimeAsync(5200);
      expect(document.querySelector('.toast-error')).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await settle(() => expect(document.querySelector('.toast-error')).toBeNull());
    await navigate('日志管理');
    await settle(() => expect(document.querySelector('.badge.danger')?.textContent).toBe('失败'));
  });

  it('画像服务异常显示重试入口，重试成功后显示画像', async () => {
    const originalFetch = fetchMock.getMockImplementation();
    let failProfile = true;
    fetchMock.mockImplementation((path, options) => {
      if (path.includes('/users/profile?') && failProfile) {
        failProfile = false;
        return json({ error: { message: '画像服务暂不可用' } }, 500);
      }
      return originalFetch(path, options);
    });
    await mount();
    await settle(() => expect(document.querySelector('.application')).not.toBeNull());
    await navigate('数据管理');
    await settle(() => expect(button('查看用户')).toBeDefined());
    button('查看用户').click();
    await settle(() => expect(document.querySelector('.modal [role="alert"]')?.textContent).toContain('画像服务暂不可用'));
    expect(document.querySelector('.modal').textContent).not.toContain('暂无历史行为');
    button('重试', document.querySelector('.modal')).click();
    await settle(() => expect(document.querySelector('.user-profile-header')?.textContent).toContain('u1'));
  });
  it('从登录页注册，检查密码是否一致和账号是否重复后进入工作台', async () => {
    guest = true;
    await mount();
    await settle(() => expect(button('注册新账号')?.disabled).toBe(false));
    expect(document.querySelector('.signin-guide').getAttribute('href')).toBe('/guide/');
    button('注册新账号').click();
    await nextTick();
    expect(document.querySelector('#signin-title').textContent).toBe('注册新账号');
    await input('#login-username', 'taken');
    await input('#register-name', '新同学');
    await input('#login-password', 'test-signup-password');
    await input('#register-confirmation', 'another-password');
    button('注册并登录').click();
    await settle(() => expect(document.querySelector('[role="alert"]').textContent).toContain('密码不一致'));
    expect(fetchMock.mock.calls.some(([path]) => path.endsWith('/auth/register'))).toBe(false);
    await input('#register-confirmation', 'test-signup-password');
    button('注册并登录').click();
    await settle(() => expect(document.querySelector('[role="alert"]').textContent).toContain('账号已被使用'));
    await input('#login-username', 'new-analyst');
    button('注册并登录').click();
    await settle(() => expect(document.querySelector('.application')).not.toBeNull());
    expect(document.querySelector('.topbar-actions a[href="/guide/"]').target).toBe('_blank');
    const [path, options] = fetchMock.mock.calls.filter(([url]) => url.endsWith('/auth/register')).at(-1);
    expect(path).toBe('/api/v1/auth/register');
    expect(options.method).toBe('POST');
    expect(JSON.parse(options.body)).toEqual({ username: 'new-analyst', name: '新同学', password: 'test-signup-password' });
  });

  it('在首页切换日报指标，并从常用操作进入数据大屏', async () => {
    await mount();
    await settle(() => expect(document.querySelector('.overview-chart .app-chart')).not.toBeNull());
    const purchases = [...document.querySelectorAll('.overview-metric')].find(node => node.textContent.includes('购买量'));
    purchases.click();
    await settle(() => expect(purchases.getAttribute('aria-pressed')).toBe('true'));
    expect(document.querySelector('#overview-trend-title').textContent).toBe('每日购买量趋势');
    expect(document.querySelector('.overview-chart .app-chart').getAttribute('aria-label')).toBe('按日期显示购买量');
    host.querySelector('.overview-link[aria-label^="打开数据大屏"]').click();
    await settle(() => expect(document.querySelector('.analytics-screen')).not.toBeNull());
  });

  it('在已登录页面内打开大屏链接时导航到对应视图', async () => {
    await mount();
    await settle(() => expect(document.querySelector('.overview')).not.toBeNull());
    history.replaceState(null, '', '#screen');
    window.dispatchEvent(new Event('hashchange'));
    await settle(() => expect(document.querySelector('.analytics-screen')).not.toBeNull());
  });

  it('登录失败显示后端错误，不退回虚构数据', async () => {
    guest = true;
    await mount();
    await settle(() => expect(button('登录工作台')).toBeTruthy());
    await input('input[type="password"]', 'wrong-password');
    document
      .querySelector('form')
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle(() =>
      expect(document.body.textContent).toContain('账号或密码不正确'),
    );
    expect(document.querySelector('.application')).toBeNull();
  });

  it('明细表显示服务器记录、筛选请求和用户画像', async () => {
    await mount();
    await settle(() =>
      expect(document.body.textContent).toContain('测试管理员'),
    );
    await navigate('数据管理');
    await settle(() =>
      expect(document.querySelector('tbody')?.textContent).toContain('u1'),
    );
    expect(document.querySelector('tbody').textContent).toContain('购买');
    expect(document.body.textContent).toContain('共 3 条');
    button('查看用户').click();
    await settle(() =>
      expect(document.querySelector('.modal-body')?.textContent).toContain(
        '3 条行为',
      ),
    );
    expect(document.querySelector('.modal-body').textContent).toContain('购买');
  });

  it('分群、漏斗与留存能渲染服务端统计', async () => {
    await mount();
    await settle(() =>
      expect(document.querySelector('.application')).not.toBeNull(),
    );
    document.querySelector('[aria-label="数据分析"]').click();
    await nextTick();
    await navigate('RFM客户分析');
    await settle(() =>
      expect(document.querySelector('tbody')?.textContent).toContain(
        '近期购买用户',
      ),
    );
    await navigate('漏斗转化分析');
    await settle(() =>
      expect(document.querySelector('tbody')?.textContent).toContain('25.0%'),
    );
    await navigate('用户留存分析');
    await settle(() =>
      expect(document.querySelector('.retention-cell')?.textContent).toBe(
        '100%',
      ),
    );
    expect(document.querySelectorAll('.retention-cell')[1].textContent).toBe(
      '—',
    );
  });

  it('粘贴导入只上传一次文件，可命名并选择保留当前数据集', async () => {
    await mount();
    await settle(() =>
      expect(document.querySelector('.application')).not.toBeNull(),
    );
    host.querySelector('.overview-link[aria-label^="导入行为数据"]').click();
    await nextTick();
    const raw =
      'user_id,item_id,behavior_type,timestamp\nu1,p1,pv,1793462400000\nu1,p1,pv,1793462400000';
    await input('textarea', raw);
    button('使用此内容').click();
    await settle(() => expect(button('确认导入').disabled).toBe(false));
    await input('.import-mapping input[maxlength="100"]', '临时分析样本');
    const [activate, skipInvalid] = document.querySelectorAll('.import-mapping input[type="checkbox"]');
    activate.click();
    skipInvalid.click();
    await nextTick();
    button('确认导入').click();
    await settle(() => expect(imported).toBe(true));
    const [, preview] = fetchMock.mock.calls.find(([path]) =>
      path.endsWith('/datasets/inspect'),
    );
    const [, options] = fetchMock.mock.calls.find(([path]) =>
      path.endsWith('/datasets/import-staged'),
    );
    expect(options.headers['X-CSRF-Token']).toBe('csrf-test');
    expect(options.credentials).toBe('include');
    expect(await preview.body.get('file').text()).toBe(raw);
    expect(fetchMock.mock.calls.filter(([, opts]) => opts.body instanceof FormData)).toHaveLength(1);
    expect(JSON.parse(options.body)).toMatchObject({
      upload_id: 'b'.repeat(32), name: '临时分析样本', activate: false,
      skip_invalid: true, max_bad_rows: 100, max_bad_ratio: 0.05,
    });
    await settle(() => expect(document.querySelector('.modal')).toBeNull());
    await settle(() => expect(document.querySelector('.job-center')?.textContent).toContain('写入数据'));
    expect(document.querySelector('.job-center').textContent).toContain('推荐耗时 P95');
  });

  it('只授予数据导入时允许打开数据集和任务，隐藏行为明细', async () => {
    allowed = ['数据概览', '数据导入'];
    await mount();
    await settle(() => expect(document.querySelector('.overview')).not.toBeNull());
    await navigate('数据管理');
    await settle(() => expect(button('我的数据集')?.classList.contains('active')).toBe(true));
    expect(button('行为明细')).toBeUndefined();
    button('后台任务').click();
    await settle(() => expect(button('导入服务器文件')).toBeTruthy());
    expect(fetchMock.mock.calls.some(([url]) => new URL(url, 'http://localhost').pathname.endsWith('/behaviors'))).toBe(false);
  });

  it('从行为明细的画像跳转推荐时先读取模型状态', async () => {
    await mount();
    await settle(() => expect(document.querySelector('.application')).not.toBeNull());
    await navigate('数据管理');
    await settle(() => expect(button('查看用户')).toBeTruthy());
    button('查看用户').click();
    await settle(() => expect(button('为该用户生成推荐')).toBeTruthy());
    button('为该用户生成推荐').click();
    await settle(() => expect(document.querySelector('.recommendation-panel')?.textContent).toContain('待训练'));
    expect(fetchMock.mock.calls.some(([url]) => new URL(url, 'http://localhost').pathname.endsWith('/recommendations'))).toBe(false);
  });

  it('在同一数据集显示推荐来源、商品目录和离线对照指标', async () => {
    deployed = evaluatedModel;
    await mount();
    await settle(() => expect(document.querySelector('.application')).not.toBeNull());
    await navigate('智能推荐');
    await settle(() => expect(button('生成推荐').disabled).toBe(false));
    button('生成推荐').click();
    await settle(() => expect(document.querySelector('.recommendation-grid')?.textContent).toContain('商品目录样品'));
    await settle(() => expect(document.querySelector('.recommendation-profile')?.textContent).toContain('c1'));
    expect(document.querySelector('.recommendation-card.top-1').textContent).toContain('商品目录样品');
    expect(document.querySelector('.recommendation-grid').textContent).toContain('热门补位');
    expect(document.querySelector('.model-evaluation').textContent).toContain('6.10%');
    expect(document.querySelector('.model-evaluation').textContent).toContain('2.00 KiB');
  });

  it('每日趋势在同一个布局中展开和收起明细', async () => {
    await mount();
    await settle(() => expect(document.querySelector('.application')).not.toBeNull());
    await navigate('数据分析');
    await navigate('每日趋势分析');
    await settle(() => expect(document.querySelector('#trend-data-table')).not.toBeNull());
    const table = document.querySelector('#trend-data-table');
    expect(table.style.display).toBe('none');
    button('展开数据').click();
    await settle(() => expect(table.parentElement.classList.contains('with-data')).toBe(true));
    expect(table.textContent).toContain('2026-11-01');
    expect(button('收起数据').getAttribute('aria-expanded')).toBe('true');
    button('收起数据').click();
    await settle(() => expect(table.style.display).toBe('none'));
  });

  it('显示当前数据集的推荐记录，支持人工复核、查看旧结果和下载 CSV', async () => {
    allowed = ['数据概览', '行为分析', '推荐查看'];
    deployed = evaluatedModel;
    runs = [{ ...oldRun }];
    await mount();
    await settle(() => expect(document.querySelector('.application')).not.toBeNull());
    await navigate('智能推荐');
    await settle(() => expect(button('生成推荐').disabled).toBe(false));
    button('生成推荐').click();

    await settle(() => expect(document.querySelector('.history-table tbody')?.textContent).toContain(deployed.id));
    expect(document.querySelector('.recommendation-card .recommendation-score')?.textContent).toBe('53.2');
    const [, historyRequest] = fetchMock.mock.calls.find(([path]) => path.includes(`/recommendations/history?dataset_id=${dataset.id}`));
    expect(historyRequest.credentials).toBe('include');
    const currentReview = document.querySelector('.history-review');
    button('符合预期', currentReview).click();
    await settle(() => expect(button('符合预期', currentReview).getAttribute('aria-pressed')).toBe('true'));
    const [, reviewRequest] = fetchMock.mock.calls.find(([path, options]) => path.endsWith(`/history/${runId}`) && options.method === 'PATCH');
    expect(JSON.parse(reviewRequest.body)).toEqual({ feedback: 'helpful' });
    expect(reviewRequest.headers['X-CSRF-Token']).toBe('csrf-test');
    await settle(() => expect(button('撤销复核', currentReview).disabled).toBe(false));
    button('撤销复核', currentReview).click();
    await settle(() => expect(currentReview.textContent).toContain('待复核'));
    const olderRow = [...document.querySelectorAll('.history-table tbody tr')].find((row) => row.textContent.includes('历史用户'));
    button('查看结果', olderRow).click();
    await settle(() => expect(document.querySelector('.history-detail')?.textContent).toContain('原推荐理由'));
    expect(document.querySelector('.history-detail').textContent).toContain('53.2');
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    button('导出 CSV', olderRow).click();
    await settle(() => expect(download).toHaveBeenCalledOnce());
    expect(download.mock.instances[0].download).toBe(`推荐结果-${oldRun.id.slice(0, 12)}.csv`);
    expect(fetchMock.mock.calls.some(([path]) => path.endsWith(`/history/${oldRun.id}/export`))).toBe(true);
  });

  it('在后台任务中重试服务中断的导出并显示新任务来源', async () => {
    failedJob = {
      id: 'interrupted-export', kind: 'export', stage: 'failed', status: 'failed',
      dataset_name: dataset.name, dataset_id: dataset.id, failure_code: 'interrupted', can_retry: true,
    };
    await mount();
    await settle(() => expect(document.querySelector('.application')).not.toBeNull());
    await navigate('数据管理');
    button('后台任务').click();
    await settle(() => expect(button('重试导出')).toBeDefined());
    expect(document.querySelector('.job-center').textContent).toContain('服务中断');
    button('重试导出').click();
    await settle(() => expect(document.querySelector('.job-center').textContent).toContain('原任务'));
    await settle(() => expect(button('查看重试任务')).toBeDefined());
    expect(fetchMock.mock.calls.some(([path, options]) => path.endsWith('/jobs/interrupted-export/retry') && options.method === 'POST')).toBe(true);
  });

  it('推荐用户可以展开候选，也可以按输入前缀查询并选择', async () => {
    await mount();
    await settle(() => expect(document.querySelector('.application')).not.toBeNull());
    await navigate('智能推荐');
    await settle(() => expect(document.querySelector('#recommend-user')?.value).toBe('u1'));
    button('显示候选用户').click();
    await settle(() => expect(document.querySelector('[role="option"]')?.textContent).toContain('u1'));
    await input('#recommend-user', '20');
    await settle(() => expect(document.querySelector('[role="option"]')?.textContent).toContain('2001'));
    document.querySelector('[role="option"]').click();
    await nextTick();
    expect(document.querySelector('#recommend-user').value).toBe('2001');
    expect(document.querySelector('#recommend-user').getAttribute('aria-expanded')).toBe('false');
  });

  it('权限控制导航，待训练时不发送推荐请求或显示训练管理入口', async () => {
    allowed = ['数据概览', '行为分析', '推荐查看'];
    await mount();
    await settle(() =>
      expect(document.querySelector('.application')).not.toBeNull(),
    );
    expect(document.querySelector('[aria-label="系统管理"]')).toBeNull();
    await navigate('智能推荐');
    await settle(() =>
      expect(document.querySelector('#recommend-user')?.value).toBe('u1'),
    );
    await settle(() =>
      expect(document.body.textContent).toContain('待训练'),
    );
    expect(button('生成推荐').disabled).toBe(true);
    expect(button('训练此数据集')).toBeUndefined();
    expect(document.body.textContent).not.toContain('重新训练模型');
    expect(document.querySelector('.recommendation-card')).toBeNull();
  });

  it('数据大屏显示所选数据集的指标和排行，排行可打开完整分析', async () => {
    await mount();
    await settle(() => expect(button('数据大屏', document.querySelector('.side-nav'))).toBeDefined());
    await navigate('数据大屏');
    await settle(() => expect(document.querySelector('.screen-detail-grid')?.textContent).toContain('商品 p1'));
    const dashboard = document.querySelector('.analytics-screen');
    expect(dashboard.querySelectorAll('.screen-metric')).toHaveLength(4);
    expect(dashboard.querySelector('.screen-metric dd').textContent).toBe('1');
    expect(dashboard.querySelector('.screen-metric:last-child dd').textContent).toBe('12.50%');
    expect(dashboard.querySelector('.funnel-transition.is-lowest').textContent).toContain('25.0%');
    expect(dashboard.querySelector('.screen-peak')?.textContent).toContain('2026-11-01');
    expect(dashboard.textContent).toContain('暂无次日及后续留存数据');
    button('购买', dashboard.querySelector('.screen-card-heatmap')).click();
    await settle(() => expect(dashboard.querySelector('.screen-card-heatmap [role="img"]').getAttribute('aria-label')).toContain('购买'));
    for (const metric of ['hourly', 'funnel', 'rf', 'retention', 'category', 'product', 'heatmap']) {
      expect(fetchMock.mock.calls.some(([path]) => path.endsWith(`/analytics/${metric}?dataset_id=${dataset.id}`))).toBe(true);
    }
    button('查看购买商品排行', dashboard).click();
    await settle(() => expect(location.hash).toBe('#products'));
  });

  it('只有数据概览权限时可打开大屏，无需请求受限的行为分析接口', async () => {
    allowed = ['数据概览'];
    await mount();
    await settle(() => expect(button('数据大屏', document.querySelector('.side-nav'))).toBeDefined());
    await navigate('数据大屏');
    await settle(() => expect(document.querySelector('.analytics-screen')?.textContent).toContain('每日行为趋势'));
    expect(document.querySelector('.screen-chart-grid').children).toHaveLength(1);
    expect(document.querySelector('.screen-detail-grid')).toBeNull();
    expect(fetchMock.mock.calls.some(([path]) => path.includes('/analytics/'))).toBe(false);
  });
});
