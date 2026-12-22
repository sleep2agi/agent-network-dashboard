import { test, expect, type BrowserContext, type Page } from '@playwright/test';

const BASE = process.env.TEST_URL || 'http://localhost:3100';

// The fixture owns the Hub routes. A newly activated service worker can
// otherwise take over the first mobile chat request before page.route in WebKit.
test.use({ serviceWorkers: 'block' });

// Regression: chat-pane bottom clipped + "auto-jump to bottom".
//
// Symptom (Vincent, 07-31): on /nodes, select a node, scroll the left rail to
// its bottom — the right chat column did NOT reach the bottom of the window
// (composer below the fold, reachable only by scrolling the *page*), and after
// scrolling the thread to the top, a few seconds later the view snapped back
// to the bottom on its own.
//
// Two independent causes, both fixed:
//  A. Height chain. AppShell was `min-h-[100dvh]` (content-driven) with the
//     HealthBanner in flow, and NodesView sized itself to `h-[100dvh]`, so the
//     document was banners+100dvh tall → the page scrolled and the chat
//     composer sat below the fold. AppShell is now a fixed `h-[100dvh]` column
//     whose content wrapper is the scroll container; pages use `h-full`.
//  B. Auto-scroll used `messagesEndRef.scrollIntoView()`, which scrolls EVERY
//     scrollable ancestor — the 15 s history poll therefore dragged the
//     document (and the thread) to the bottom. It is container-relative now.

const HUB_STATUS = {
  sessions: [
    { alias: 'fit-1', status: 'idle', network_id: 'net_fit' },
    { alias: 'fit-2', status: 'working', network_id: 'net_fit' },
  ],
};
const HUB_NODES = {
  nodes: [{ alias: 'fit-1', team: null, tags: [] }, { alias: 'fit-2', team: null, tags: [] }],
};
const HUB_HEALTH = {
  ok: true,
  version: '0.9.0-test',
  sse_connections: 2,
  sse_sessions: { 'net_fit:fit-1': 1, 'net_fit:fit-2': 1 },
};
// A healthy hub is the exact state that reproduces the clip: the green
// HealthBanner renders in flow (~28px) and used to push the page past the fold.
const HUB_STATS = { nodes: { total: 2 }, tasks: { by_status: [] } };

function makeTasks(n: number, offset = 0) {
  const base = Date.now() - (n + offset) * 60_000;
  return Array.from({ length: n }, (_, i) => ({
    task_id: `fit-${offset + i}`,
    from_name: 'Dashboard',
    to_name: 'fit-1',
    status: 'replied',
    priority: 'normal',
    // Long enough that 12 bubbles overflow the column: the thread must be
    // scrollable for the auto-scroll assertions to mean anything.
    content: `filler message ${offset + i} — `.repeat(8),
    result: `filler reply ${offset + i} — `.repeat(8),
    created_at: new Date(base + i * 60_000).toISOString(),
  }));
}

let cachedSessionCookie: string | null = null;
async function login(context: BrowserContext) {
  if (!cachedSessionCookie) {
    const res = await context.request.post(`${BASE}/api/auth/login`, {
      data: { password: process.env.ANET_DASHBOARD_PASSWORD || 'admin123' },
    });
    const m = (res.headers()['set-cookie'] || '').match(/anet_dashboard_session=([^;]+)/);
    if (m) cachedSessionCookie = decodeURIComponent(m[1]);
  }
  if (cachedSessionCookie) {
    await context.addCookies([{
      name: 'anet_dashboard_session',
      value: cachedSessionCookie,
      domain: new URL(BASE).hostname,
      path: '/',
    }]);
  }
}

async function mockHub(page: Page, tasks = makeTasks(12)) {
  const previous = makeTasks(12, 100);
  await page.route('**/api/hub/networks**', r => r.fulfill({ json: {
    networks: [{ network_id: 'net_fit', network_name: 'Test' }],
  } }));
  await page.route('**/api/hub/status**', r => r.fulfill({ json: HUB_STATUS }));
  await page.route('**/api/hub/nodes**', r => r.fulfill({ json: HUB_NODES }));
  await page.route('**/api/hub/health', r => r.fulfill({ json: HUB_HEALTH }));
  await page.route('**/api/hub/stats**', r => r.fulfill({ json: HUB_STATS }));
  await page.route('**/api/hub/messages**', r => r.fulfill({ json: { messages: [] } }));
  await page.route('**/api/hub/tasks**', r => {
    const url = new URL(r.request().url());
    // `before=` is the scroll-to-top older page request; serve a full page so
    // the viewport-anchor path (not the exhausted path) is the one exercised.
    const body = { ok: true, tasks: url.searchParams.get('before') ? previous : tasks };
    return r.fulfill({ json: body });
  });
  // SSE is a long-lived stream; abort so the 15 s poll is the live-update path.
  await page.route('**/api/hub/events**', r => r.abort());
}

const pane = (page: Page) => page.locator('[data-testid="chat-pane"]');
const scroller = (page: Page) => page.locator('[data-testid="chat-messages-scroll"]');

for (const width of [390, 1440]) {
  test(`#499 wide tables stay usable in both bubbles at ${width}px`, async ({ page, context }) => {
    const table = [
      '| 生产工单编号 | 加工车间 | 产线负责人 | 本班计划完成量 | 本班实际完成量 | 一次检验合格率 | 预计交付时间 |',
      '|:---|:---|:---|---:|---:|---:|:---|',
      ...Array.from({ length: 19 }, (_, i) =>
        `| MO-${i + 1} | 精工一车间 | 第一小组 | 13,600 | 13,200 | 98.9% | 12 月 22 日 15:00 |`),
    ].join('\n');
    await page.setViewportSize({ width, height: 844 });
    await login(context);
    await mockHub(page, [{ ...makeTasks(1)[0], content: table, result: `结果\n\n${table}\n\n备注` }]);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async (s: string) => { document.documentElement.dataset.copied = s; } },
      });
    });
    await page.goto(`${BASE}/nodes`);
    if (width < 640) await page.getByText('fit-1', { exact: true }).first().click();
    const reply = pane(page).locator('[data-ev="fit-0:reply"]');
    for (const kind of ['reply', 'task']) {
      const bubble = pane(page).locator(`[data-ev="fit-0:${kind}"]`);
      await expect(bubble.locator('tbody tr:visible')).toHaveCount(5);
      await expect(bubble.locator('[style*="mask-image"] table')).toHaveCount(0);
    }
    const region = reply.getByRole('region');
    const overflow = () => region.evaluate(el => el.scrollWidth - el.clientWidth - el.scrollLeft);
    if (width === 390) {
      expect(await overflow()).toBeGreaterThan(0);
      const right = reply.getByRole('button', { name: /向右滚动表格|Scroll table right/ });
      await expect(right).toBeEnabled();
      await expect(async () => {
        if (await right.isEnabled()) await right.click();
        expect(await overflow()).toBeLessThanOrEqual(1);
      }).toPass({ timeout: 4000 });
      await expect(right).toBeDisabled();
    } else {
      expect(await overflow()).toBeLessThanOrEqual(1);
    }
    await reply.getByRole('button', { name: /Markdown/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-copied', table);
    await reply.getByRole('button', { name: /CSV/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-copied', /MO-19,.*"13,600"/);
    const open = reply.getByRole('button', { name: /全屏查看表格|View table full screen/ });
    await open.click();
    const dialog = page.getByRole('dialog', { name: /表格预览|Table preview/ });
    await expect(dialog.locator('tbody tr:visible')).toHaveCount(19);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    expect(await overflow()).toBeLessThanOrEqual(1);
    await reply.getByRole('button', { name: /展开全部|Show all/ }).click();
    await expect(reply.locator('tbody tr:visible')).toHaveCount(19);
  });
}

const geometry = (page: Page) => page.evaluate(() => {
  const doc = document.documentElement;
  const chat = document.querySelector('[data-testid="chat-pane"]')!.getBoundingClientRect();
  const composer = document.querySelector('[data-testid="chat-pane"] textarea')!.getBoundingClientRect();
  const list = document.querySelector('[data-testid="node-list-scroll"]')!;
  const msgs = document.querySelector('[data-testid="chat-messages-scroll"]')!;
  return {
    innerHeight: window.innerHeight,
    docScrollHeight: doc.scrollHeight,
    docScrollTop: doc.scrollTop,
    paneBottom: Math.round(chat.bottom),
    composerBottom: Math.round(composer.bottom),
    railScrollable: list.scrollHeight > list.clientHeight,
    threadScrollable: msgs.scrollHeight > msgs.clientHeight,
  };
});

test.describe('#chat-pane viewport fit + no auto-jump', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('the chat column fills to the window bottom — the page itself does not scroll', async ({ page, context }) => {
    await login(context);
    await mockHub(page);
    await page.goto(`${BASE}/nodes`);
    // Desktop auto-selects the first conversation (#Vincent 07-31).
    await expect(pane(page)).toBeVisible({ timeout: 15_000 });
    await expect(scroller(page)).toBeVisible();
    // History landed (spinner replaced by bubbles) — the thread must overflow.
    await scroller(page).locator('[data-ev]').first().waitFor({ timeout: 15_000 });
    await page.waitForTimeout(600); // let the ResizeObserver height clamp settle

    const g = await geometry(page);
    expect(g.threadScrollable).toBe(true);
    // A: no document overflow → nothing below the fold.
    expect(g.docScrollHeight).toBeLessThanOrEqual(g.innerHeight + 1);
    // The column reaches the window bottom, and the composer is inside it.
    expect(g.paneBottom).toBeGreaterThanOrEqual(g.innerHeight - 2);
    expect(g.composerBottom).toBeLessThanOrEqual(g.innerHeight + 1);
  });

  test('scrolling the thread to the top is not undone by the 15s history poll', async ({ page, context }) => {
    test.setTimeout(45_000);
    await login(context);
    await mockHub(page);
    await page.goto(`${BASE}/nodes`);
    await expect(pane(page)).toBeVisible({ timeout: 15_000 });
    await scroller(page).locator('[data-ev]').first().waitFor({ timeout: 15_000 });
    await page.waitForTimeout(600);

    // Park in the middle of the thread: the poll must not pull us to the
    // bottom, and the older-page anchor must not shove us anywhere.
    const mid = await scroller(page).evaluate(el => { el.scrollTop = el.clientHeight * 2; return el.scrollTop; });
    expect(mid).toBeGreaterThan(0);

    // The old page adds a full page of height *above* the reader. Measure
    // the original message's screen position instead of absolute scrollTop.
    const first = scroller(page).locator('[data-ev="fit-0:task"]');
    const anchor = () => first.evaluate(el => el.getBoundingClientRect().top);
    const original = await scroller(page).evaluate(el => {
      el.scrollTop = 0;
      return el.querySelector('[data-ev="fit-0:task"]')!.getBoundingClientRect().top;
    });
    await expect(scroller(page).locator('[data-ev="fit-100:task"]')).toHaveCount(1);
    await page.waitForTimeout(20_000);

    const after = await anchor();
    const doc = await page.evaluate(() => ({
      top: document.documentElement.scrollTop,
      height: document.documentElement.scrollHeight,
      inner: window.innerHeight,
    }));
    expect(Math.abs(after - original)).toBeLessThanOrEqual(2);
    expect(doc.top).toBe(0);                          // the page never scrolls
    expect(doc.height).toBeLessThanOrEqual(doc.inner + 1);
  });
});
