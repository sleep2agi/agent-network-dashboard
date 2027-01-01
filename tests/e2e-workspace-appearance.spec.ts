import { test, expect, type Page } from '@playwright/test';

const base = process.env.TEST_URL || 'http://localhost:3100';
const network = 'net_appearance';
const sessions = ['林澈', '小安', '明月'].map((alias, i) => ({
  alias, network_id: network, node_id: 'fixture-' + i, status: i === 0 ? 'working' : 'idle',
  task: i === 0 ? '整理项目进展' : '', agent: 'Codex', progress: i === 0 ? 60 : 0,
  updated_at: new Date().toISOString(), version: '1.0', model: 'example-model',
}));
const tasks = Array.from({ length: 10 }, (_, i) => ({
  task_id: 'task-' + i, to_node_id: sessions[0].node_id, network_id: network, from_name: 'Dashboard',
  to_name: sessions[0].alias, content: '进度记录 ' + i, priority: 'normal',
  status: i === 9 ? 'queued' : 'replied', result: i === 9 ? '' : '完成本次检查',
  created_at: new Date(Date.now() - (10 - i) * 120_000).toISOString(),
  completed_at: i === 9 ? null : new Date(Date.now() - (10 - i) * 120_000 + 30_000).toISOString(),
}));

test.use({ locale: 'zh-CN', serviceWorkers: 'block', contextOptions: { reducedMotion: 'reduce' } });

async function workspace(page: Page) {
  // No live Hub or user data. The isolated browser only sees these fixtures.
  await page.context().addCookies([{ name: 'anet_dashboard_session', value: 'ui-fixture', url: base }]);
  await page.addInitScript(id => sessionStorage.setItem('anet_network_id', id), network);
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/hub/', '');
    const json: Record<string, unknown> = { ok: true };
    if (path === 'networks') json.networks = [{ network_id: network, network_name: '测试组' }];
    if (path === 'health') Object.assign(json, {
      sse_connections: 2, sse_sessions: { [network + ':林澈']: 1, [network + ':小安']: 1 },
    });
    if (path === 'overview') Object.assign(json, { online: 2, total: 3, presence: 'ready' });
    if (path === 'status' || path === 'session-status') json.sessions = sessions;
    if (path === 'nodes') json.nodes = sessions;
    if (path === 'stats') json.tasks = { by_status: [{ status: 'replied', count: 9 }] };
    if (path === 'tasks') {
      const status = url.searchParams.get('status');
      json.tasks = tasks.filter(task => !status || task.status === status);
    }
    if (path === 'events') return route.fulfill({ status: 200, contentType: 'text/event-stream', body: '' });
    if (path.endsWith('/parallel')) {
      json.capacity = { live: true, enabled: true, limit: 3, slots: [], waiting: 1 };
    }
    if (path === 'messages') json.messages = [];
    if (path === 'task-events') json.events = [];
    if (path === 'departments') json.departments = [];
    if (path === 'servers') json.servers = [];
    return route.fulfill({ json });
  });
}

test('login follows the OS without a saved style and switches form in place', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(base + '/login');
  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-skin', 'warm-glow');
  await expect(root).toHaveAttribute('data-theme', 'cyber');
  await page.getByRole('button', { name: '没有账号？注册' }).click();
  await expect(page.getByRole('heading')).toHaveText('创建 ANet 账号');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(root).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('input[autocomplete="new-password"]')).toBeVisible();
  expect(await root.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
});

test('style persists across mode changes, Slack and reload', async ({ page }) => {
  await workspace(page);
  await page.goto(base + '/settings#appearance');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  const root = page.locator('html');
  const group = page.locator('#appearance');
  for (const style of ['neutral', 'warm-glow', 'mist', 'dusk', 'sage']) {
    const button = group.locator(`[data-style-choice="${style}"]`);
    await button.click();
    await expect(root).toHaveAttribute('data-skin', style);
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    const preview = await button.locator('[data-swatch]').evaluate(el => getComputedStyle(el).getPropertyValue('--accent'));
    expect(await root.evaluate(el => getComputedStyle(el).getPropertyValue('--accent'))).toBe(preview);
  }
  await group.getByRole('button', { name: 'Slack 紫' }).click();
  await expect(root).toHaveAttribute('data-skin', 'slack');
  await group.getByRole('button', { name: '深色', exact: true }).click();
  await page.reload();
  await expect(root).toHaveAttribute('data-theme', 'cyber');
  await expect(root).toHaveAttribute('data-skin', 'sage');
  await expect(group.locator('[data-style-choice=sage]')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: /切换主题/ }).click();
  await expect(group.getByRole('button', { name: '浅色', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('desktop graph and team filters survive phone navigation and resize', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await workspace(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(base);
  const graph = page.locator('[data-topo-wrapper]');
  const members = page.getByTestId('home-members');
  await expect(graph).toBeVisible();
  await expect(members.locator('article')).toHaveCount(3);
  expect((await graph.boundingBox())!.x).toBeLessThan((await members.boundingBox())!.x);
  await page.getByRole('button', { name: '隐藏拓扑' }).click();
  await expect(graph).toHaveCount(0);
  await page.getByRole('button', { name: '显示拓扑' }).click();
  await page.getByRole('group', { name: '筛选成员' }).getByRole('button', { name: '空闲' }).click();
  await expect(members.locator('article')).toHaveCount(1);
  await expect(members).toContainText('小安');
  await page.getByTestId('sidebar-mode-cycle').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(graph).toHaveCount(0);
  const menu = page.locator('[data-app-shell-nav=menu]');
  await menu.click();
  await expect(page.locator('#dashboard-menu')).toHaveAttribute('data-sidebar-mode', 'expanded');
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(graph).toBeVisible();
  await expect(page.locator('#dashboard-menu')).toHaveAttribute('data-sidebar-mode', 'collapsed');
  expect(errors).toEqual([]);
});

for (const width of [320, 390, 900, 1440]) {
  test(`composer actions stay clear of text and the latest message at ${width}px`, async ({ page }) => {
    await workspace(page);
    if (width === 320) await page.addInitScript(() => localStorage.setItem('anet-font-scale', 'xlarge'));
    await page.setViewportSize({ width, height: 800 });
    await page.goto(base + '/nodes/林澈');
    const pane = page.getByTestId('chat-pane');
    await expect(pane.getByTestId('next-message')).toBeVisible();
    await expect(pane.getByRole('button', { name: /会话内搜索|搜索会话/ })).toHaveCount(1);
    const history = pane.getByTestId('chat-messages-scroll');
    const gap = () => history.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight);
    await expect.poll(gap).toBeLessThan(2);
    const editor = pane.locator('textarea');
    await editor.fill('第一行\n第二行\n第三行');
    await expect.poll(gap).toBeLessThan(2);
    const tools = [
      pane.getByTestId('chat-voice-toggle'), pane.getByLabel('优先级'),
      pane.getByRole('button', { name: '发送消息' }),
    ];
    const box = (await editor.boundingBox())!;
    for (const control of tools) {
      await expect(control).toBeVisible();
      const target = (await control.boundingBox())!;
      expect(target.y).toBeGreaterThanOrEqual(box.y + box.height - 1);
      expect(target.x + target.width).toBeLessThanOrEqual(width);
    }
    expect(await pane.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
    await pane.getByTestId('chat-pane-search').click();
    await expect(pane.getByPlaceholder('搜索会话…')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(editor).toHaveValue('第一行\n第二行\n第三行');
  });
}

test('task summary and queue chip open the same scoped task', async ({ page }) => {
  await workspace(page);
  await page.goto(base + '/tasks');
  const summary = page.getByTestId('task-detail-empty');
  await expect(summary).toContainText('当前列表共 10 条');
  await summary.getByRole('button', { name: /进度记录 9/ }).click();
  await expect(page.getByTestId('task-detail-pane')).toHaveAttribute('data-task-id', 'task-9');
  await page.getByTestId('task-detail-close').click();
  await page.getByRole('group', { name: '任务状态' }).getByRole('button', { name: /排队中/ }).click();
  await expect(page.locator('[data-task-row]')).toHaveCount(1);
  await expect(summary).toContainText('当前列表共 1 条');
});

test('a second tab picks up style, explicit mode and reset without reloading', async ({ page, context }) => {
  await workspace(page);
  await page.goto(base + '/settings#appearance');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  const login = await context.newPage();
  await login.emulateMedia({ colorScheme: 'light' });
  // The signed-in browser can still visit the public sign-in shell.
  await login.goto(base + '/login');
  const html = login.locator('html');
  await expect(html).toHaveAttribute('lang', 'zh-CN');
  await expect(html).toHaveAttribute('data-theme-mode', 'system');
  await page.locator('[data-style-choice=mist]').click();
  await expect(html).toHaveAttribute('data-skin', 'mist');
  await page.locator('#appearance').getByRole('button', { name: '深色', exact: true }).click();
  await expect(html).toHaveAttribute('data-theme', 'cyber');
  await page.evaluate(() => {
    localStorage.removeItem('anet-theme');
    localStorage.removeItem('anet-theme-style');
  });
  await expect(html).toHaveAttribute('data-theme', 'light');
  await expect(html).toHaveAttribute('data-skin', 'warm-glow');
});

test('phone search has room for large text and its own close control', async ({ page }) => {
  await workspace(page);
  await page.addInitScript(() => localStorage.setItem('anet-font-scale', 'xlarge'));
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto(base + '/nodes/林澈');
  const navigation = page.locator('[data-app-shell-nav="mobile"]');
  await expect(navigation.getByRole('link')).toHaveCount(6);
  expect(await navigation.getByRole('link').evaluateAll(links =>
    links.every(link => link.scrollWidth <= link.clientWidth))).toBe(true);
  await page.getByRole('button', { name: '全局搜索' }).click();
  const dialog = page.getByRole('dialog', { name: '命令面板' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox', { name: '全局搜索' }).fill('任务');
  await expect(dialog.locator('[data-command-id=go-tasks]')).toBeVisible();
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  await dialog.getByRole('button', { name: '关闭搜索' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('chat-pane-search')).toBeVisible();
});

test('dismissing a scoped health alert restores the mobile header above the conversation', async ({ page }) => {
  await workspace(page);
  await page.route('**/api/hub/health*', route =>
    route.fulfill({ json: { ok: true, sse_connections: 10 } }));
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(base + '/nodes/林澈');
  const alert = page.locator('.anet-health-banner');
  await expect(alert).toContainText('暂时读不到节点在线状态', { timeout: 12000 });
  const editor = page.getByTestId('chat-pane').locator('textarea');
  await editor.fill('草稿保留');
  await alert.getByRole('button', { name: '关闭提示条' }).click();
  await expect(page.getByRole('button', { name: '全局搜索' })).toBeVisible();
  await expect(editor).toHaveValue('草稿保留');
  const bottom = (await page.locator('[data-app-shell-nav="mobile"]').boundingBox())!.y;
  const box = (await editor.boundingBox())!;
  expect(box.y + box.height).toBeLessThan(bottom);
});
