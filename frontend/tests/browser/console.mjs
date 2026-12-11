import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const require = createRequire(import.meta.url);
const axePath = require.resolve('axe-core/axe.min.js');
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
const executablePath = process.env.COMMERCE_BROWSER_PATH;
const launch = executablePath ? { executablePath } : { channel: process.platform === 'win32' ? 'msedge' : undefined };
const shots = process.env.COMMERCE_VISUAL_DIR;
if (shots) await mkdir(shots, { recursive: true });
const capture = (page, name) => shots ? page.screenshot({ path: join(shots, `${name}.png`) }) : Promise.resolve();

const day = '2019-12-01';
const t = Date.parse(`${day}T12:00:00+08:00`);
const dataset = { id: 'demo', name: '演示样本', description: '', filename: 'demo.csv', source: '验收样本', status: 'ready', start_ms: t - 16 * 86400000, end_ms: t, row_count: 1079354, active: true };
const account = { id: 'example', name: '示例管理员', role: '管理员', role_id: 'admin', email: 'example@example.test', team: '课程验收', note: '', enabled: true, created_at: t / 1000 };
const permissions = ['数据概览', '行为分析', '推荐查看', '数据导入', '任务管理', '账号管理'];
const counts = { pv: 37, fav: 4, cart: 9, buy: 3 };
const event = { id: 'event-one', t, user: 'example-user', item: 'example-item', category: '音频设备', type: 'pv' };
const profile = { user: event.user, total: 23, itemCount: 4, counts, rows: [event], cats: [[event.category, 3]], recency: 1, frequency: 3, segment: '近期购买用户' };
const firstModel = { id: 'itemcf-initial-version-202612100001-very-long-identifier', name: 'ItemCF 当前模型', metrics: { evaluation_users: 12 } };
const candidate = { ...firstModel, id: 'itemcf-candidate-version-202612100002-very-long-identifier', name: 'ItemCF 候选模型' };
const recItems = Array.from({ length: 10 }, (_, index) => ({
  rank: index + 1, item_id: `example-product-${index + 1}`, item_name: `样本商品 ${index + 1}`,
  category_id: event.category, score: 0.5321 - index * 0.02, reason: '依据训练期二值交互的商品余弦相似度推荐',
}));
const entries = {
  'auth/me': { account, permissions, csrf_token: 'fixture' },
  'datasets/active': { dataset },
  overview: { dataset_id: dataset.id, counts, total: 53, users: 23, items: 16, categories: 9, days: [{ day, users: 23, ...counts }] },
  datasets: { total: 2, items: [dataset, { ...dataset, id: 'secondary', name: '第二份样本', active: false }] },
  'analytics/hourly': { items: Array.from({ length: 24 }, (_, hour) => ({ hour, ...counts })) },
  'analytics/funnel': { items: [{ name: '浏览商品', value: 36 }, { name: '浏览后加购', value: 9 }, { name: '加购后购买', value: 3 }] },
  'analytics/rf': { items: [{ name: '近期购买用户', value: 23 }] },
  'analytics/retention': { items: [{ day, users: 23, retention: [1, .41, .27, null, null, null, null, null] }] },
  'analytics/heatmap': { items: Array.from({ length: 24 }, (_, hour) => ({ day, hour, pv: 9, buy: 1 })) },
  'analytics/category': { items: [{ id: event.category, count: 3, users: 2 }] },
  'analytics/product': { items: [{ id: event.item, category: event.category, count: 3, users: 2 }] },
  users: { dataset_id: dataset.id, total: 1, page: 1, items: [profile] },
  'users/profile': profile,
  logs: { total: 2, items: ['成功', '失败'].map((status, id) => ({ id, status, module: '数据管理', action: '导入数据', created_at: t / 1000, detail: '样本记录' })) },
  messages: { total: 1, items: [{ id: 'msg', author_id: account.id, name: account.name, content: '试用留言', type: '功能建议', done: false, created_at: t / 1000 }] },
  accounts: { total: 2, items: [account, { ...account, id: 'other', name: '示例分析员', role: '分析员', role_id: 'analyst' }] },
  roles: { permissions, items: [account, { id: 'analyst', name: '分析员' }].map(({ id, name }) => ({ id, name, permissions })) },
  jobs: { total: 1, items: [{ id: 'job-one', kind: 'export', dataset_id: dataset.id, dataset_name: dataset.name, status: 'ready', stage: 'completed', created_at: t / 1000, updated_at: t / 1000, processed_rows: 53 }] },
  operations: { queue: { queued: 0, running: 0, oldest_seconds: 0 }, recommendations: { requests: 0 }, services: {} },
  'models/active': { status: 'training_required', model: null },
  'datasets/demo/models': { items: [] },
  'recommendations/history': { total: 0, items: [] },
  'recommendation-users': { items: [{ id: event.user, interactions: 4 }] },
};

async function addFixtures(page, { signedIn = true, withRecommendations = false } = {}) {
  let activeModel = firstModel;
  let training = true;
  let runs = [];
  await page.route('**/api/v1/**', (route) => {
    const url = new URL(route.request().url());
    const key = url.pathname.slice('/api/v1/'.length);
    if (!signedIn && key === 'auth/me') return route.fulfill({ status: 401, json: { error: { message: '请先登录' } } });
    if (key === 'behaviors') {
      const total = url.searchParams.has('from_day') ? 106420 : dataset.row_count;
      return route.fulfill({ json: { total, dataset_id: dataset.id, items: [event] } });
    }
    if (withRecommendations) {
      if (key === 'models/active') return route.fulfill({ json: {
        status: 'registered', model: activeModel, training_job: training ? { status: 'running' } : null,
      } });
      if (key === 'datasets/demo/models') return route.fulfill({ json: { items: [firstModel, candidate] } });
      if (key === `models/${candidate.id}/activate` && route.request().method() === 'POST') {
        activeModel = candidate;
        training = false;
        return route.fulfill({ json: { ok: true } });
      }
      if (key === 'recommendations') {
        const run = {
          id: `run-${runs.length + 1}`, user_id: url.searchParams.get('user_id'), dataset_id: dataset.id,
          model_version: activeModel.id, created_at: t / 1000, item_count: recItems.length, feedback: null,
        };
        runs = [run, ...runs];
        return route.fulfill({ json: { ...run, run_id: run.id, items: recItems } });
      }
      if (key === 'recommendations/history') return route.fulfill({ json: { total: runs.length, items: runs } });
    }
    return Object.hasOwn(entries, key) ? route.fulfill({ json: entries[key] }) : route.fulfill({ status: 404, json: { error: { message: `Missing fixture for ${key}` } } });
  });
}

const desktopPages = {
  home: '用户行为概览', screen: '电商用户行为数据大屏', daily: '每日趋势分析', hourly: '每时趋势分析',
  funnel: '漏斗转化分析', rfm: 'RFM客户分析', retention: '用户留存分析', categories: '购买类目排名',
  products: '购买商品排名', recommend: '智能推荐', data: '数据管理', 'data?tab=datasets': '数据管理',
  'data?tab=schema': '数据管理', 'data?tab=jobs': '数据管理', logs: '日志管理', messages: '系统留言',
  accounts: '用户管理', roles: '角色权限', personal: '个人信息',
};
const mobilePages = ['data', 'data?tab=datasets', 'data?tab=schema', 'data?tab=jobs', 'logs', 'accounts', 'roles', 'funnel'];
const violations = [];

async function audit(page, name) {
  await page.addScriptTag({ path: axePath });
  const result = await page.evaluate(async () => {
    const wcag = await window.axe.run({ runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
    const tiny = [];
    for (const node of document.querySelectorAll('.application *, .signin-card *, .modal *')) {
      if (!node.getClientRects().length || node.closest('.sr-only,.brand-name > span,.footer-dot,[aria-hidden="true"]')) continue;
      const text = [...node.childNodes].find((child) => child.nodeType === 3 && child.textContent.trim())?.textContent.trim();
      if (text && text !== '/' && parseFloat(getComputedStyle(node).fontSize) < 12)
        tiny.push(`${node.tagName}.${node.className} ${text.slice(0, 30)}`);
    }
    const missingCaptions = [...document.querySelectorAll('table')].filter((table) => !table.caption?.textContent.trim()).length;
    return { tiny: [...new Set(tiny)], missingCaptions, axe: wcag.violations.map((rule) => [rule.id, rule.impact, rule.nodes.map((node) => node.target.join(' '))]) };
  });
  for (const [id, impact, nodes] of result.axe) {
    if (id === 'color-contrast' || ['serious', 'critical'].includes(impact)) violations.push([name, id, nodes]);
  }
  if (result.tiny.length) violations.push([name, 'font-size', result.tiny]);
  if (result.missingCaptions) violations.push([name, 'missing-table-caption', result.missingCaptions]);
}

async function visit(page, hash) {
  await page.goto(`${origin}/#${hash}`);
  await page.getByRole('heading', { level: 1, name: desktopPages[hash], exact: true }).waitFor();
  await page.locator('.loading-notice, .list-status[role="status"]').filter({ hasText: '正在' }).first().waitFor({ state: 'hidden' });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Viewport overflow on ${hash}`);
}

let browser;
try {
  browser = await chromium.launch(launch);
  const desktop = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  desktop.on('pageerror', (error) => errors.push(error.message));
  await addFixtures(desktop);
  for (const hash of Object.keys(desktopPages)) {
    await visit(desktop, hash);
    await audit(desktop, `1440:${hash}`);
  }
  await visit(desktop, 'rfm');
  const numericCell = desktop.locator('.dense-table td.num').first();
  assert.equal(await numericCell.evaluate((cell) => getComputedStyle(cell).textAlign), 'right');
  assert(await desktop.locator('.page-heading').evaluate((node) => node.offsetHeight <= 96));
  await capture(desktop, '1440-rfm');
  await visit(desktop, 'screen');
  await desktop.getByText('查看每日数据', { exact: true }).click();
  await desktop.getByText('查看每时数据', { exact: true }).click();
  assert.equal(await desktop.getByRole('table', { name: '每时行为趋势' }).locator('tbody tr').count(), 24);
  await visit(desktop, 'data');
  await desktop.getByRole('button', { name: '不限日期', exact: true }).click();
  await desktop.getByText('可查看前 10,000 页。缩小筛选范围后可继续查看。').waitFor();
  await desktop.getByRole('button', { name: '重置', exact: true }).click();
  await desktop.getByText('共 106,420 条').first().waitFor();
  assert.equal(await desktop.getByLabel('开始日期').inputValue(), '2019-11-25');
  assert.equal(new URL(desktop.url()).hash, '#data');
  assert.deepEqual(errors, []);

  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  mobile.on('pageerror', (error) => errors.push(error.message));
  await addFixtures(mobile);
  for (const hash of mobilePages) {
    await visit(mobile, hash);
    await mobile.locator('.table-scroll table').first().waitFor();
    await mobile.getByText('左右滑动查看更多列').first().waitFor();
    const edges = await mobile.locator('.sticky-actions tbody td:last-child').evaluateAll((cells) => cells.map((cell) => cell.getBoundingClientRect().right));
    assert(edges.every((edge) => edge <= 390), `Hidden action column on ${hash}`);
    await audit(mobile, `390:${hash}`);
  }
  await mobile.getByRole('button', { name: '打开导航菜单' }).click();
  await mobile.getByRole('dialog', { name: '主导航' }).waitFor();
  assert(await mobile.locator('.workspace').evaluate((node) => node.inert));
  await mobile.keyboard.press('Escape');
  assert(await mobile.getByRole('button', { name: '打开导航菜单' }).evaluate((node) => document.activeElement === node));
  assert.deepEqual(errors, []);
  await visit(mobile, 'screen');
  await mobile.getByRole('navigation', { name: '大屏章节' }).getByRole('button', { name: '排行' }).click();
  assert(await mobile.locator('[data-screen-section="ranking"]').evaluate((node) => document.activeElement === node));

  const anonymous = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await addFixtures(anonymous, { signedIn: false });
  await anonymous.goto(origin);
  await anonymous.getByRole('heading', { name: '登录分析工作台' }).waitFor();
  await audit(anonymous, '390:登录');
  await capture(anonymous, '390-login');
  await anonymous.setViewportSize({ width: 1920, height: 1080 });
  await anonymous.getByRole('region', { name: '工作台功能' }).waitFor();
  assert(await anonymous.evaluate(() => document.documentElement.scrollWidth === innerWidth));
  await capture(anonymous, '1920-login');

  const tablet = await browser.newPage({ viewport: { width: 768, height: 1024 } });
  tablet.on('pageerror', (error) => errors.push(error.message));
  await addFixtures(tablet, { withRecommendations: true });
  await visit(tablet, 'recommend');
  await tablet.getByText('候选版本正在后台训练').waitFor();
  await tablet.getByRole('button', { name: '生成推荐', exact: true }).click();
  await tablet.getByText('推荐 10 件商品').waitFor();
  assert.equal(await tablet.locator('.recommendation-card').count(), 10);
  assert.equal(await tablet.locator('.recommendation-score').first().textContent(), '53.2');
  await tablet.getByRole('button', { name: '刷新当前视图' }).click();
  await tablet.getByText('已从数据库刷新当前视图。').waitFor();
  assert.equal(await tablet.locator('.recommendation-card').count(), 10);
  for (const [width, height, columns] of [[390, 844, 1], [768, 1024, 2], [1024, 768, 3], [1440, 900, 4], [1920, 1080, 4]]) {
    await tablet.setViewportSize({ width, height });
    await tablet.waitForFunction((open) => document.querySelector('.recommendation-extras')?.open === open, width > 430);
    const layout = await tablet.locator('.recommendation-grid').evaluate((node) => ({
      columns: getComputedStyle(node).gridTemplateColumns.split(' ').length,
      pageWidth: document.documentElement.scrollWidth,
      pageHeight: document.documentElement.scrollHeight,
      scoresSingleLine: [...node.querySelectorAll('.recommendation-score')].every((score) => getComputedStyle(score).whiteSpace === 'nowrap'),
    }));
    assert.equal(layout.columns, columns, `Unexpected recommendation grid at ${width}px`);
    assert(layout.pageWidth <= width && layout.scoresSingleLine, JSON.stringify(layout));
    if (width === 390) {
      assert(layout.pageHeight <= 2600, `Tall mobile recommendation page: ${layout.pageHeight}px`);
      console.log(`手机推荐页面高度 ${layout.pageHeight}px`);
    }
    await capture(tablet, `${width}-recommend`);
    if (width === 390) {
      await tablet.getByText('推荐记录与模型评估', { exact: true }).click();
      await tablet.getByRole('heading', { name: '模型评估与版本' }).waitFor();
    }
  }
  await tablet.setViewportSize({ width: 768, height: 1024 });
  await tablet.locator('.model-history summary').click();
  const tasksButton = tablet.getByRole('button', { name: '查看任务', exact: true });
  const widths = [];
  for (const width of [761, 768, 799, 800]) {
    await tablet.setViewportSize({ width, height: 1024 });
    const { pageWidth, viewportWidth, left, right } = await tasksButton.evaluate((node) => {
      const rect = node.getBoundingClientRect();
      return { pageWidth: document.documentElement.scrollWidth, viewportWidth: innerWidth, left: rect.left, right: rect.right };
    });
    assert(pageWidth <= viewportWidth && left >= 0 && right <= viewportWidth, `Recommendation overflow at ${width}px: ${pageWidth}px, action ends at ${right}px`);
    widths.push(`${width}/${pageWidth}`);
  }
  await tablet.setViewportSize({ width: 768, height: 1024 });
  await audit(tablet, '768:动态推荐与候选模型');
  await tablet.getByRole('button', { name: '启用此版本' }).click();
  await tablet.getByRole('dialog').getByRole('button', { name: '确认启用' }).click();
  await tablet.locator('.model-context-version').getByText(candidate.id, { exact: true }).waitFor();
  assert.equal(await tablet.locator('.recommendation-card').count(), 0);
  await tablet.getByRole('button', { name: '生成推荐', exact: true }).click();
  await tablet.locator('.result-model').filter({ hasText: candidate.id }).waitFor();
  await tasksButton.click();
  await tablet.getByRole('heading', { name: '后台任务' }).waitFor();
  assert.deepEqual(errors, []);

  const failure = await browser.newPage();
  await addFixtures(failure);
  await failure.route('**/AppChart-*.js', (route) => route.abort());
  await visit(failure, 'home');
  await failure.getByRole('alert').filter({ hasText: '图表加载失败' }).waitFor();
  assert(await failure.locator('.chart-frame').first().evaluate((node) => node.offsetHeight >= 250));
  await failure.unroute('**/AppChart-*.js');
  await failure.getByRole('button', { name: '重新加载页面' }).click();
  await failure.locator('.app-chart canvas').first().waitFor();
  await failure.route('**/AnalysisView-*.js', (route) => route.abort());
  await visit(failure, 'rfm');
  await failure.getByRole('alert').filter({ hasText: '分析页面加载失败' }).waitFor();
  await failure.unroute('**/AnalysisView-*.js');
  await failure.getByRole('button', { name: '重新加载页面' }).click();
  await failure.getByRole('heading', { name: '用户分群与画像' }).waitFor();
  assert.deepEqual(violations, []);
  console.log(`推荐页视口/页面宽度（px） ${widths.join(' · ')}`);
  console.log(`浏览器通过，桌面 ${Object.keys(desktopPages).length} 个视图，手机 ${mobilePages.length} 个业务视图及登录页，另覆盖 761/768/799/800px 的智能推荐、模型切换与异步加载失败回退。`);
} finally {
  await browser?.close();
  await server.close();
}
