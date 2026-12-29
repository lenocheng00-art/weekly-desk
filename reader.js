const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const gate = $('#gate'),
  desk = $('#desk'),
  dialog = $('#detail');
let fragment = /^#unlock=([A-Za-z0-9_-]{43})$/.exec(location.hash);
let supplied = fragment?.[1];
fragment = null;
if (location.hash) history.replaceState(null, '', location.pathname);
const endpoint = 'https://api.github.com/repos/lenocheng00-art/weekly-desk/releases/tags/snapshot';
let key,
  state,
  busy = false,
  failed = false,
  saved = false,
  lastAttempt = 0,
  epoch = 0;
let view = 'weekly',
  archive = 0,
  tab = 'open',
  filter = 'all',
  track = 'all',
  search = '',
  sort = 'profit',
  pf = 'all',
  tag = 'all',
  category = 'all',
  method = 'all',
  ordering = 'rank';
const views = {
  weekly: ['◈', '本周研究'],
  portfolio: ['▥', '自选与投入'],
  paper: ['◫', '模拟交易'],
  history: ['◷', '历史周报'],
  settings: ['⚙', '策略设置'],
  health: ['♥', '系统健康'],
};

function bytes(value) {
  const b64 = value.replaceAll('-', '+').replaceAll('_', '/');
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}
function storage(action, value) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('weekly-desk-v1', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('auth');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('auth', action === 'get' ? 'readonly' : 'readwrite');
      const store = tx.objectStore('auth');
      const op = action === 'put' ? store.put(value, 'key') : store[action]('key');
      tx.oncomplete = () => {
        db.close();
        resolve(op.result);
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}
function locked(message, retry = false) {
  desk.hidden = true;
  gate.hidden = false;
  $('#message').textContent = message;
  $('#enter').hidden = false;
  $('#retry').hidden = !retry;
}
async function refresh() {
  if (!key || busy) return;
  if (archive || dialog.open) return;
  const start = epoch;
  busy = true;
  lastAttempt = Date.now();
  $$('[data-refresh]').forEach((b) => (b.disabled = true));
  try {
    const res = await fetch(endpoint, {
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      signal: AbortSignal.timeout(18000),
    });
    if (!res.ok) throw Error('network');
    const payload = await res.json();
    if (payload.id !== 501849136 || !/^WS1\.[A-Za-z0-9_-]+$/.test(payload.body)) throw Error('missing');
    const box = bytes(payload.body.slice(4));
    const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: box.slice(0, 12) }, key, box.slice(12));
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
    const next = await new Response(stream).json();
    if (start !== epoch || next.version !== 1) return;
    if (!saved) {
      try {
        await storage('put', key);
        saved = true;
      } catch {}
    }
    if (start !== epoch) return;
    const changed = next.at !== state?.at;
    failed = false;
    gate.hidden = true;
    desk.hidden = false;
    if (changed && !dialog.open && !archive && document.activeElement?.id !== 'search') {
      const anchor = $$('#content section[id]')
        .filter((el) => el.id && el.getBoundingClientRect().top <= 130)
        .at(-1);
      const offset = anchor?.getBoundingClientRect().top;
      const opened = $$('#content details').map((x, i) => (x.open ? i : -1));
      const expanded = !!$('.focus-cards.expanded');
      state = next;
      render();
      const sections = $$('#content details');
      opened.forEach((i) => {
        if (i >= 0 && sections[i]) sections[i].open = true;
      });
      if (expanded) $('.expand-board')?.click();
      const target = anchor && document.getElementById(anchor.id);
      if (target) scrollBy(0, target.getBoundingClientRect().top - offset);
    }
    updateTime();
  } catch (err) {
    failed = true;
    if (start !== epoch) return;
    if (!state)
      locked(
        err.name === 'OperationError'
          ? '该授权无法解锁快照，请从私有看板重新进入。'
          : '无法获取快照。请检查网络，使用新版 Safari 或 Chrome 后重试。',
        true,
      );
    else updateTime();
  } finally {
    busy = false;
    $$('[data-refresh]').forEach((b) => (b.disabled = false));
  }
}
async function start() {
  try {
    key = supplied
      ? await crypto.subtle.importKey('raw', bytes(supplied), 'AES-GCM', false, ['decrypt'])
      : await storage('get');
  } catch {}
  supplied = null;
  if (!key)
    return locked(
      '首次访问，请登录 GitHub 并点击私有看板顶部的「打开网页版工作台」。解锁后，此浏览器会记住授权。',
    );
  await refresh();
}
$('#retry').onclick = refresh;
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('weekly-desk-lock') : null;
function closeSession() {
  epoch++;
  key = null;
  state = null;
  dialog.close();
  dialog.replaceChildren();
  $('#content').replaceChildren();
  locked('此浏览器已锁定。请从私有看板重新进入。');
}
if (channel) channel.onmessage = closeSession;
$('#lock').onclick = async () => {
  closeSession();
  try {
    await storage('delete');
  } catch {
    locked('请清除此网址的网站数据，确保移除保存的授权。');
  }
  channel?.postMessage('lock');
};
window.addEventListener('pageshow', (ev) => {
  if (ev.persisted) location.reload();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && Date.now() - lastAttempt > 180000) refresh();
});
setInterval(() => {
  if (!document.hidden && Date.now() - lastAttempt >= 300000) refresh();
  updateTime();
}, 30000);
const e = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const finite = Number.isFinite;
const money = (v) => (finite(v) ? v.toLocaleString('en-US', { style: 'currency', currency: 'USD' }) : '—');
const cents = (v) => (finite(v) ? +(100 * v).toFixed(3) + '¢' : '—');
const pct = (v) => (finite(v) ? +(100 * v).toFixed(2) + '%' : '—');
const diff = (x, y) => (finite(x) && finite(y) ? x - y : null);
const tint = (x) => (x > 0 ? 'gain' : x < 0 ? 'loss' : '');
const time = (v, year = false) =>
  v
    ? new Date(v).toLocaleString('zh-CN', {
        timeZone: 'Asia/Shanghai',
        ...(year ? { year: 'numeric' } : {}),
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : '—';
const badge = (v) =>
  ['Yes', 'No'].includes(v) ? '<span class="badge ' + v.toLowerCase() + '">' + v + '</span>' : '';
const age = (v) => Date.parse(state.at) - Date.parse(v);
const good = (v, ms = 300000) => age(v) >= -30000 && age(v) <= ms;
const stale = () => Date.now() - Date.parse(state.at) > 600000;
const group = (t) => (t === 'core' ? '主仓' : t === 'satellite' ? '卫星仓' : '观察');
const rows = (arr, fn) => arr.map(fn).join('') || '<div class="empty">暂无记录</div>';
const chips = (k, active, choices) =>
  Object.entries(choices)
    .map(
      ([v, title]) =>
        '<button class="chip ' +
        (active === v ? 'active' : '') +
        '" data-' +
        k +
        '="' +
        v +
        '">' +
        title +
        '</button>',
    )
    .join('');
const hero = (title, desc) =>
  '<section class="hero compact"><div><div class="eyebrow">WEEKLY SIGNALS / PERSONAL RESEARCH</div><h1>' +
  title +
  '</h1><p>' +
  desc +
  '</p></div></section>';
const panel = (title, body, sub = '', id = '') =>
  '<section class="panel" id="' +
  id +
  '"><div class="panel-head"><div><h2>' +
  title +
  '</h2>' +
  (sub ? '<p>' + sub + '</p>' : '') +
  '</div></div>' +
  body +
  '</section>';
const metric = (label, n, detail = '', cls = '') =>
  '<div class="metric ' +
  cls +
  '"><label>' +
  label +
  '</label><strong>' +
  n +
  '</strong><p>' +
  detail +
  '</p></div>';
const col = (label, val, cls = '') =>
  '<span class="col"><small>' + label + '</small><b class="' + cls + '">' + val + '</b></span>';
const row = (id, title, meta, cols, wide = false) =>
  '<button class="row ' +
  (wide ? 'wide' : '') +
  '" data-detail="' +
  id +
  '"><span class="row-title">' +
  title +
  '<span class="meta">' +
  meta +
  '</span></span>' +
  cols +
  '<span class="chev">›</span></button>';
const kv = (list) =>
  '<div class="list-body">' +
  list
    .map(([label, val]) => '<div class="strategy-row"><span>' + label + '</span><b>' + val + '</b></div>')
    .join('') +
  '</div>';
function updateTime() {
  if (!state) return;
  const issue = failed ? '刷新失败 · ' : stale() ? '历史快照 · ' : '只读 · ';
  $('#stamp').classList.toggle('stale', failed || stale());
  $('#stamp').textContent = issue + time(state.at) + ' 北京时间';
  $('#warning').hidden = !(failed || stale());
}
function account() {
  const s = state.settings,
    c = s.capital_cash_usdc,
    v = s.capital_positions_value;
  const total = finite(c) && finite(v) ? c + v : null;
  const r = state.risk;
  return (
    (s.issue || !good(s.holdings_at) || !good(s.capital_snapshot_at)
      ? '<div class="status-alert">资金或持仓同步异常、过期或缺失，请按历史记录查看。</div>'
      : '') +
    '<div class="metrics">' +
    metric('账户总额', money(total), time(s.capital_snapshot_at), 'blue') +
    metric('可用现金', money(c), 'pUSD') +
    metric('持仓市值', money(v), state.positions.length + ' 个方向') +
    metric('含费投入', money(r.total_used), total ? '占账户 ' + pct(r.total_used / total) : '—') +
    '</div>'
  );
}
function quote(f) {
  if (f.closed) return ['已结束', false, false];
  if (f.issue || !good(f.book_at, 180000) || !finite(f.ask)) return ['待核价', false, false];
  if (!finite(f.limit)) return ['仅评分', true, false];
  if (f.hit) return [f.enough ? '已到价，需复核' : '已到价，深度待核', true, true];
  return ['还差 ' + cents(f.ask - f.limit), true, false];
}
function board() {
  const alerts = state.alerts.map((f, i) => ({ f, i, q: quote(f) }));
  const hits = alerts.filter((a) => a.q[2]).length;
  const holdings = new Set(state.positions.map((x) => x.id));
  const filtered = alerts.filter(
    ({ f, q }) => filter === 'all' || (filter === 'hit' && q[2]) || (filter === 'held' && holdings.has(f.id)),
  );
  filtered.sort((a, b) => Number(b.q[2]) - Number(a.q[2]));
  const tiles = rows(filtered, ({ f, i, q }) => {
    const held = state.positions.find((p) => p.id === f.id);
    return (
      '<article class="focus-tile ' +
      (q[2] ? 'touched' : '') +
      '" data-detail="alert-' +
      i +
      '"><div><button class="case-name">' +
      e(f.label) +
      '</button>' +
      badge(f.direction) +
      '</div>' +
      '<div class="focus-numbers"><b>' +
      cents(q[1] ? f.ask : null) +
      '</b><span>' +
      (finite(f.limit) ? '提醒 ≤ <strong>' + cents(f.limit) + '</strong>' : '影评人评分') +
      '</span></div>' +
      '<div class="focus-context"><span>' +
      (held ? '持有 ' + e(held.entry_direction) + ' ' + e(held.shares) + ' 份' : '观察') +
      '</span><strong>' +
      q[0] +
      '</strong></div>' +
      '<div class="focus-context"><span>买一 ' +
      cents(q[1] ? f.bid : null) +
      '</span><span>' +
      time(f.book_at || f.at) +
      '</span></div>' +
      (f.source.summary ? '<div class="focus-data">' + e(f.source.summary) + '</div>' : '') +
      '</article>'
    );
  });
  const film = state.film;
  return (
    '<section id="focus" class="panel case-panel focus-board"><div class="case-head"><h2>到价、数据与公告提醒</h2><span>按快照卖一观察 · 到价仅触发复核</span></div>' +
    '<div class="filters">' +
    chips('filter', filter, { all: '全部 ' + alerts.length, hit: '已到价 ' + hits, held: '持有' }) +
    '</div><div class="focus-cards">' +
    tiles +
    '</div>' +
    (filtered.length > 3
      ? '<button class="btn expand-board mobile" aria-expanded="false">展开全部 ' +
        filtered.length +
        ' 项 ↓</button>'
      : '') +
    (finite(film.score)
      ? '<div class="focus-film"><b>' +
        e(state.alerts.find((f) => !finite(f.limit))?.label || '影评人评分') +
        '</b><b>' +
        film.score +
        '%</b><span>' +
        film.total +
        ' 条影评</span><small>' +
        time(film.at) +
        '</small></div>'
      : '') +
    (state.official.at
      ? '<div class="focus-official"><span>商务部公告 · ' +
        (state.official.ok ? e(state.official.count ?? 0) + ' 份待核' : '来源待核') +
        '</span><span>' +
        time(state.official.at) +
        '</span></div>'
      : '') +
    '</section>'
  );
}
function news() {
  const tiers = { take_profit: '止盈提醒', thesis_check: '浮亏复核', hard_stop: '硬止损提醒' };
  const events = [...state.events].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return panel(
    '近期提醒',
    '<div class="list-body">' +
      rows(events.slice(0, 4), event) +
      (events.length > 4
        ? '<details><summary>更多提醒 · ' +
          (events.length - 4) +
          '</summary>' +
          rows(events.slice(4), event) +
          '</details>'
        : '') +
      '</div>',
    '',
    'events',
  );
  function event(x) {
    return (
      '<p><span class="meta">' +
      time(x.at) +
      '</span> ' +
      e(x.title || (tiers[x.tier] || '持仓提醒') + ' · ' + x.market_title) +
      (x.body ? '<span class="meta">' + e(x.body) + '</span>' : '') +
      '</p>'
    );
  }
}
const fold = (title, body, open = false) =>
  '<details class="fold" ' + (open ? 'open' : '') + '><summary>' + title + '</summary>' + body + '</details>';
const note = (t) => '<p class="meta">' + t + '</p>';
const compact = (label, n) => '<span class="mini">' + label + ' <b>' + n + '</b></span>';
const liveItems = () => state.scans[0]?.items || [];
function readout() {
  const r = state.risk,
    s = state.settings,
    all = state.positions;
  const marked = all.filter((p) => finite(p.pnl) && !p.stale);
  const valid = all.filter((p) => finite(p.exit?.pnl));
  const pnl = valid.length === all.length ? valid.reduce((a, p) => a + p.exit.pnl, 0) : null;
  const delta = marked.length === all.length ? marked.reduce((a, p) => a + p.pnl, 0) : null;
  const groups = [...(r.by_week || []), ...(r.by_group || []), ...(r.events || [])];
  const over = groups.some((x) => x.exceeded) || r.total_exceeded || r.satellite_exceeded;
  const flags = all.filter((p) => p.flagged).length;
  return (
    account() +
    '<div class="metrics more-metrics">' +
    metric(
      '平台估值盈亏',
      money(delta),
      '未扣入场费 · ' + marked.length + '/' + all.length + ' 笔',
      tint(delta),
    ) +
    metric('全仓卖出预估盈亏', money(pnl), '含买卖费 · ' + valid.length + '/' + all.length + ' 笔', tint(pnl)) +
    metric(
      '组合风控水位',
      over ? '超限' : s.issue ? '待核对' : '合规',
      '总上限 ' + money(r.total_cap),
      over ? 'loss' : '',
    ) +
    metric('持仓预警', flags + ' 项', '持仓同步 ' + time(s.holdings_at), flags ? 'warn-text' : '') +
    '</div>' +
    fold(
      '资金分配与复核 · 快照时点',
      kv((state.funds || []).map(([k, v]) => [e(k), e(v)])) +
        '<div class="list-body">' +
        (state.fund_status || []).map((x) => note(e(x))).join('') +
        note('本周研究与自选共用额度。未成交挂单需另核，金额仅表示同步时的本地测算。') +
        '</div>',
    )
  );
}
function riskView() {
  const r = state.risk,
    s = state.settings;
  const bar = (label, x) =>
    '<div class="risk-line"><div class="strategy-row"><span>' +
    e(label) +
    (x.count ? ' · ' + x.count + ' 笔' : '') +
    '</span><b class="' +
    (x.exceeded ? 'loss' : '') +
    '">' +
    money(x.used) +
    ' / ' +
    money(x.cap) +
    '</b></div><progress max="100" value="' +
    (x.cap ? Math.min(100, (x.used / x.cap) * 100) : 0) +
    '"></progress></div>';
  return panel(
    '双轨组合风控上限',
    '<div class="list-body">' +
      bar('总仓 ' + pct(r.total_pct), { used: r.total_used, cap: r.total_cap, exceeded: r.total_exceeded }) +
      bar('卫星仓 ' + pct(r.satellite_pct), {
        used: r.satellite_used,
        cap: r.satellite_cap,
        exceeded: r.satellite_exceeded,
      }) +
      (r.events || []).map((x) => bar(x.title, x)).join('') +
      '<h3>按结算周分布 · ' +
      s.weekly_expiry_cap_pct +
      '%</h3>' +
      (r.by_week || []).map((x) => bar(x.label, x)).join('') +
      note('滚动 7 天最高 ' + money(r.rolling_7d_max) + ' · ' + e(r.rolling_7d_window)) +
      '<h3>按风险来源分布 · ' +
      s.risk_group_cap_pct +
      '%</h3>' +
      (r.by_group || []).map((x) => bar(x.group, x)).join('') +
      '</div>',
    '同事件上限 ' + s.event_cap_pct + '% · 条形图表示含费成本占各项上限的比例。',
    'limits',
  );
}
function movement(m) {
  if (!m.live || m.direction !== m.live.direction || m.live.expired) return null;
  return diff(m.live.ask, m.ask);
}
function distance(v) {
  return finite(v) ? (v > 0 ? '+' : '') + cents(v) : '—';
}
function movers() {
  const values = liveItems()
    .map((m, i) => ({ m, i, v: movement(m) }))
    .filter((x) => finite(x.v))
    .sort((a, b) => b.v - a.v);
  if (!values.length) return '';
  const max = Math.max(0.01, ...values.map((x) => Math.abs(x.v)));
  return fold(
    '相对本次入榜 · 卖一涨跌　↑ ' +
      values.filter((x) => x.v > 0.0005).length +
      '　↓ ' +
      values.filter((x) => x.v < -0.0005).length,
    '<div class="list-body">' +
      note('比较同一合约、同一方向的卖一，排除快照时已过期的盘口。') +
      rows(
        values,
        ({ m, i, v }) =>
          '<button class="move" data-detail="market-' +
          i +
          '"><span>' +
          badge(m.direction) +
          e(m.label || m.title) +
          '</span><svg viewBox="0 0 104 14" aria-hidden="true"><path d="M52 0V14" stroke="#bfcada"/><rect x="' +
          (52 + Math.min(0, (50 * v) / max)) +
          '" y="4" width="' +
          Math.abs((v / max) * 50) +
          '" height="6" rx="2" fill="' +
          (v >= 0 ? '#218376' : '#b44b4b') +
          '"/></svg><b class="' +
          tint(v) +
          '">' +
          distance(v) +
          '</b></button>',
      ) +
      '</div>',
  );
}
function trend(m, side) {
  const list = state.scans
    .map((s) => s.items.find((a) => a.id === m.id && a.direction === side))
    .filter((x) => finite(x?.ask) && x.quote_at);
  const current = liveItems().find((x) => x.id === m.id)?.live;
  if (current?.direction === side && finite(current.ask) && current.quote_at) list.unshift(current);
  const quotes = [...new Map(list.map((x) => [x.quote_at, x.ask])).entries()]
    .sort((a, b) => Date.parse(a[0]) - Date.parse(b[0]))
    .slice(-14);
  if (quotes.length < 2) return '';
  const prices = quotes.map((x) => x[1]),
    low = Math.min(...prices),
    high = Math.max(...prices);
  const xy = quotes.map(([, v], i) => [
    6 + (i * 288) / (quotes.length - 1),
    high === low ? 38 : 68 - (60 * (v - low)) / (high - low),
  ]);
  return (
    '<div class="panel"><b>' +
    e(side) +
    ' 卖一 · ' +
    quotes.length +
    ' 次记录</b>' +
    '<svg class="trend" viewBox="0 0 300 76" role="img" aria-label="卖一价格记录"><path d="M6 8H294M6 38H294M6 68H294" stroke="#d8e0ec" stroke-dasharray="4 3"/><polyline points="' +
    xy.map((a) => a.join(',')).join(' ') +
    '" fill="none" stroke="#2454df" stroke-width="2"/>' +
    xy.map(([x, y]) => '<circle cx="' + x + '" cy="' + y + '" r="2.5" fill="#2454df"/>').join('') +
    '</svg>' +
    note(time(quotes[0][0]) + ' 至 ' + time(quotes.at(-1)[0]) + ' · 按采样顺序排列，间隔不等。') +
    fold('逐次查看报价', kv([...quotes].reverse().map(([stamp, ask]) => [time(stamp, true), cents(ask)]))) +
    '</div>'
  );
}
function marketRows() {
  const list = state.scans[archive]?.items || [];
  const matching = list
    .map((m, i) => ({ m, i }))
    .filter(
      ({ m }) =>
        (track === 'all' || track === (m.live?.track || m.track)) &&
        (category === 'all' || category === m.category) &&
        (method === 'all' || m.live?.methods?.split(' · ').includes(method)) &&
        [m.label, m.title, m.category, m.focus, m.live?.methods, m.live?.status, m.live?.risk_group]
          .join(' ')
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
    );
  if (!archive)
    matching.sort((a, b) =>
      ordering === 'scan'
        ? a.i - b.i
        : ordering === 'up'
          ? (movement(b.m) ?? -2) - (movement(a.m) ?? -2)
          : ordering === 'down'
            ? (movement(a.m) ?? 2) - (movement(b.m) ?? 2)
            : ordering === 'expiry'
              ? Date.parse(a.m.end_date) - Date.parse(b.m.end_date)
              : a.m.live?.rank - b.m.live?.rank,
    );
  return rows(matching, ({ m, i }) => {
    const l = m.live;
    if (!l)
      return row(
        'market-' + i,
        badge(m.direction) + e(m.label || m.title),
        e(m.focus || m.category),
        col('轨道', group(m.track)) + col('入榜买一', cents(m.bid)) + col('入榜卖一', cents(m.ask)),
      );
    const held = state.positions.find((p) => p.id === m.id);
    const title = (m.direction === l.direction ? m.label : null) || l.title || m.title;
    const details = [
      group(l.track),
      m.category,
      l.status,
      held ? '持有 ' + held.entry_direction : '',
      l.expired ? '报价过期' : time(l.book_at),
    ].filter(Boolean);
    return row(
      'market-' + i,
      badge(l.direction) + e(title),
      e(details.join(' · ')),
      col('快照卖一', cents(l.ask)) +
        col(l.prob.reference ? '比较门槛' : '最低胜率', pct(l.prob.minimum)) +
        col('卖一保本', e(l.returns.be)) +
        '<span class="row-extra">' +
        compact('较入榜', distance(movement(m))) +
        compact('AI 保守胜率', finite(l.prob.ai) ? pct(l.prob.ai) : e(l.prob.aiReason)) +
        compact('胜出回报', e(l.returns.raw)) +
        compact('本地测算', money(l.amount)) +
        compact('截止', time(m.end_date)) +
        '</span>',
    );
  });
}
function marketList() {
  const s = state.scans[archive];
  if (!s) return '';
  const select = (id, label, choices, selected) =>
    '<select aria-label="' +
    label +
    '" id="' +
    id +
    '"><option value="all">' +
    label +
    '</option>' +
    choices
      .map(
        (v) => '<option ' + (selected === v ? 'selected' : '') + ' value="' + e(v) + '">' + e(v) + '</option>',
      )
      .join('') +
    '</select>';
  const cats = [...new Set(s.items.map((m) => m.category).filter(Boolean))];
  const methods = [...new Set(s.items.flatMap((m) => m.live?.methods?.split(' · ') || []).filter(Boolean))];
  const filters =
    select('category', '全部类别', cats, category) +
    (archive ? '' : select('method', '全部错价方法', methods, method));
  return panel(
    archive ? '历史市场列表' : view === 'portfolio' ? '本周自选与持仓对照' : '本周研究清单',
    '<div class="filters">' +
      chips('track', track, { all: '全部轨道', core: '主仓', satellite: '卫星仓' }) +
      '<input class="search" type="search" id="search" aria-label="搜索市场" value="' +
      e(search) +
      '" placeholder="搜索市场、类别或状态"></div>' +
      '<div class="filters">' +
      filters +
      '</div>' +
      (archive
        ? ''
        : '<div class="filters">' +
          chips('order', ordering, {
            rank: '签核与证据优先',
            scan: '扫描顺序',
            expiry: '临近截止',
            up: '涨幅优先',
            down: '跌幅优先',
          }) +
          '</div>') +
      '<div id="market-rows">' +
      marketRows() +
      '</div>',
    time(s.at, true) +
      ' · 扫描 ' +
      e(s.scanned) +
      ' 个市场 · 入选 ' +
      s.items.length +
      ' / ' +
      e(s.target) +
      ' 个。' +
      (archive ? '历史报价。' : '点击查看盘口、胜率依据和本地复核结果。'),
    'list',
  );
}
function comparisons() {
  const s = state.scans[0],
    c = s?.selection;
  if (!c) return '';
  const item = (k, title) => {
    const x = s.review[k];
    return [
      title + ' · 到期已结 / 到期',
      e(x.due_resolved) + ' / ' + e(x.due) + ' · ' + money(x.due_net) + ' · ' + pct(x.due_roi),
    ];
  };
  return fold(
    '选盘对照与首触模拟',
    kv([
      ['通过组合核查', e(c.qualified)],
      ['成本组 / 重合数', e(c.control_count) + ' / ' + e(c.overlap)],
      ['双边损耗中位数 · 成本组 / 入榜组', e(c.control_median_cents) + '¢ / ' + e(c.median_cents) + '¢'],
      item('old', '成本组'),
      item('new', '研究组'),
      item('watch', '首次触线'),
    ]) +
      '<div class="list-body">' +
      note('显示到期已结数量、净收益与回报率。分组有重叠，模拟结果不代表实际成交。') +
      '</div>',
  );
}
function appendix() {
  const gpu = rows(
    state.gpu || [],
    (g) =>
      '<div class="list-body"><h3>' +
      e(g.gpu) +
      ' · ' +
      e(g.date) +
      ' · ' +
      money(g.price) +
      '/小时</h3>' +
      note(
        e(g.month) +
          ' 已确认 ' +
          e(g.confirmed_days) +
          ' 天 · 模拟月均价 P5 / P50 / P95　' +
          [g.p5, g.p50, g.p95].map(e).join(' / '),
      ) +
      rows(
        g.strikes,
        (x) =>
          '<p>' +
          e(x.op) +
          ' ' +
          money(x.strike) +
          '　Yes ' +
          pct(x.ensemble_yes) +
          ' · No ' +
          pct(x.ensemble_no) +
          '</p>',
      ) +
      '</div>',
  );
  const matches = rows(
    state.kalshi || [],
    (x) =>
      '<div class="news-item"><b>' +
      e(x.poly) +
      '</b><p>' +
      e(x.title) +
      '</p>' +
      note(e(x.ticker) + ' · ' + e(x.grade) + ' · ' + e(x.reason)) +
      note(
        'Kalshi 买一 / 卖一　' +
          ['Yes', 'No'].map((k) => k + ' ' + cents(x.book[k].bid) + ' / ' + cents(x.book[k].ask)).join('　'),
      ) +
      '</div>',
  );
  return (
    '<div id="more">' +
    fold(
      '持仓新闻 · 最近 ' + (state.news?.length || 0) + ' 条',
      rows(
        state.news || [],
        (n) =>
          '<div class="news-item"><b>' +
          e(n.title) +
          '</b>' +
          note(e(n.source) + ' · ' + e(n.published)) +
          '<span>' +
          e(n.market) +
          '</span></div>',
      ),
    ) +
    fold(
      'Ornn 租价与月均价模拟',
      gpu + '<div class="list-body">' + note('仅用于影子预测。以下单时的合约口径和锁定日值为准。') + '</div>',
    ) +
    fold(
      'Kalshi 跨市场复核 · ' + (state.kalshi?.length || 0) + ' 组',
      '<div class="list-body">' +
        note('相关市场可能有不同结算条款，报价不能直接用于套利。') +
        '</div>' +
        matches,
    ) +
    '</div>'
  );
}
function weekly() {
  const s = state.settings;
  if (archive)
    return (
      hero('历史周报快照', '显示该次扫描保存的方向和盘口。') +
      '<div class="action-bar"><button class="btn small" data-view="history">← 历史周报</button><button class="btn small" data-view="weekly">返回本周</button></div>' +
      marketList()
    );
  const alerts = state.positions.filter((x) => x.flagged).length;
  const picks = liveItems().filter((m) => m.live?.case || m.focus);
  const review = picks
    .map((m) =>
      row(
        'market-' + liveItems().indexOf(m),
        badge(m.direction) + e(m.live?.case?.label || m.label || m.title),
        e(m.focus || m.live?.reason),
        col('卖一', cents(m.live?.ask)) +
          col('复核价', cents(m.live?.test?.ceiling ?? m.live?.watch)) +
          col('最低胜率', pct(m.live?.prob.minimum)),
      ),
    )
    .join('');
  const count = state.counter;
  return (
    hero(
      '本周市场研究',
      '主仓 ' +
        cents(s.min_price) +
        '–' +
        cents(s.max_price) +
        ' · 卫星仓 ' +
        cents(s.sat_min_price) +
        '–' +
        cents(s.sat_max_price) +
        ' · 按 ' +
        money(s.research_amount) +
        ' 试算',
    ) +
    '<div class="action-bar"><span class="action-bar-label">快速查看</span><button class="action-pill warn" data-jump="focus">到价提醒 ' +
    state.alerts.filter((f) => quote(f)[2]).length +
    '</button><button class="action-pill" data-jump="list">研究清单 ' +
    liveItems().length +
    '</button><button class="action-pill ' +
    (alerts ? 'alert' : '') +
    '" data-view="portfolio" data-flagged="' +
    (alerts > 0) +
    '">持仓预警 ' +
    alerts +
    '</button><button class="action-pill" data-jump="events">最近动态 ↓</button><button class="action-pill" data-jump="more">新闻与跨市场 ↓</button></div>' +
    board() +
    (review ? panel('本周重点复核', review, '到价仅触发复查，历史压力测试不代表预测胜率。') : '') +
    (count?.count
      ? fold(
          '持仓数据核查 · 美国麻疹',
          kv([
            ['统计截至', e(count.asof)],
            ['CDC 累计病例', e(count.count)],
            ['核查时间', time(count.at, true)],
          ]),
        )
      : '') +
    readout() +
    comparisons() +
    movers() +
    marketList() +
    panel(
      '最近研究结论',
      rows(state.summaries, (s, i) =>
        row('summary-' + i, e(s.title), time(s.at, true), col(e(s.researched_direction), e(s.verdict)), true),
      ),
      '历史判断仅对应当时的合约与方向。',
    ) +
    news() +
    appendix()
  );
}
function forecasts() {
  const fs = state.forecast || {};
  return (
    kv([
      ['累计预测', e(fs.total_forecasts)],
      ['已结算预测 / 市场', e(fs.resolved_forecasts) + ' / ' + e(fs.resolved_markets)],
    ]) +
    '<div class="list-body">' +
    note('Brier 分数越低越好。BSS 仅比较同轮配对预测，结算样本少时不宜推断长期表现。') +
    rows(
      fs.leaders || [],
      (a) =>
        '<h3>' +
        e(a.forecaster_label) +
        '</h3>' +
        note(
          '样本 ' +
            a.count +
            ' · Brier ' +
            e(a.avg_brier) +
            ' · 胜率 ' +
            pct(a.accuracy) +
            ' · BSS ' +
            pct(a.bss_vs_market),
        ),
    ) +
    '</div>' +
    fold(
      '分领域校准',
      rows(
        fs.domains || [],
        (x) =>
          '<div class="news-item">' +
          e(x.domain_label) +
          note(x.entries.map((a) => e(a.forecaster_label) + ' ' + e(a.avg_brier)).join(' · ') || '暂无样本') +
          '</div>',
      ),
    ) +
    fold(
      '最近预测流水',
      rows(
        fs.recent || [],
        (a) =>
          '<div class="news-item">' +
          e(a.market_title) +
          note(
            time(a.created_at) +
              ' · ' +
              e(a.forecaster_label) +
              ' · Yes ' +
              pct(a.probability_yes) +
              ' · Brier ' +
              e(a.brier ?? '—'),
          ) +
          '</div>',
      ),
    )
  );
}
function portfolio() {
  const p = state.positions,
    closed = state.closed,
    s = state.settings;
  const sortField = (x) =>
    sort === 'value' ? x.value : sort === 'net' ? x.exit?.pnl : sort === 'amount' ? x.pnl : x.pnl_pct;
  const sorted = p
    .map((x, i) => ({ x, i }))
    .filter(
      ({ x }) =>
        pf === 'all' ||
        (pf === 'up' && x.pnl > 0) ||
        (pf === 'down' && x.pnl < 0) ||
        (pf === 'flagged' && x.flagged),
    )
    .sort((a, b) => {
      const av = sortField(a.x),
        bv = sortField(b.x);
      return !finite(av) ? 1 : !finite(bv) ? -1 : sort === 'loss' ? av - bv : bv - av;
    });
  const filtered = closed
    .map((x, i) => ({ x, i }))
    .filter(
      ({ x }) =>
        (tab === 'closed' || x.kind === tab) &&
        (tag === 'all' ||
          (tag === 'version' && x.entry_version === s.strategy_version) ||
          (tag === 'strategy' && ['official', 'out_of_strategy'].includes(x.tag)) ||
          tag === x.tag),
    );
  const result = filtered.reduce((sum, { x }) => sum + x.proceeds - x.cost, 0),
    cost = filtered.reduce((sum, { x }) => sum + x.cost, 0);
  const wins = filtered.filter(({ x }) => x.proceeds > x.cost).length;
  const list =
    tab === 'forecasts'
      ? forecasts()
      : tab === 'open'
        ? '<div class="filters">' +
          chips('pf', pf, { all: '全部', flagged: '只看预警', up: '盈利', down: '亏损' }) +
          '</div>' +
          '<div class="filters">' +
          chips('sort', sort, {
            profit: '涨幅 ↓',
            loss: '跌幅 ↓',
            amount: '盈亏额 ↓',
            net: '净卖盈亏 ↓',
            value: '市值 ↓',
          }) +
          '</div>' +
          rows(sorted, ({ x, i }) =>
            row(
              'position-' + i,
              badge(x.entry_direction) + e(x.title),
              e(x.shares) + ' 份 · 均价 ' + cents(x.avg_price ?? x.buy_price_cents / 100) + ' · ' + time(x.at),
              col('含费成本', money(x.cost)) +
                col('市值', money(x.value)) +
                col('全仓净卖价', cents(x.exit?.net_price)) +
                '<span class="row-extra dual"><span>平台估值盈亏 · 未含费<b class="' +
                tint(x.pnl) +
                '">' +
                money(x.pnl) +
                '　' +
                pct(x.pnl_pct) +
                '</b></span><span>全仓卖出盈亏 · 含费<b class="' +
                tint(x.exit?.pnl) +
                '">' +
                money(x.exit?.pnl) +
                '　' +
                pct(x.exit?.pnl_pct) +
                '</b></span></span>' +
                '<span class="row-extra ' +
                (x.flagged ? 'flagged' : '') +
                '">' +
                e(x.locked ? '硬止损锁定 · ' : '') +
                e(x.signal) +
                ' · ' +
                e(x.plan?.action || '待复核') +
                '</span>',
            ),
          )
        : '<div class="filters">' +
          chips('tag', tag, {
            all: '全部标签',
            official: '正式',
            strategy: '正式及策略外',
            experiment: '实验',
            version: '当前策略版本',
          }) +
          '</div>' +
          kv([
            ['已实现盈亏 / 回报率', money(result) + ' / ' + pct(cost ? result / cost : null)],
            ['总成本 / 笔数', money(cost) + ' / ' + filtered.length],
            ['盈利笔数 / 占比', wins + ' / ' + pct(filtered.length ? wins / filtered.length : null)],
          ]) +
          rows(filtered, ({ x, i }) =>
            row(
              'closed-' + i,
              badge(x.side) + e(x.title),
              time(x.closed_at, true) + ' · ' + (x.kind === 'sell' ? '卖出' : '兑付'),
              col('成本', money(x.cost)) +
                col('净收', money(x.proceeds)) +
                col('已实现', money(diff(x.proceeds, x.cost)), tint(diff(x.proceeds, x.cost))),
            ),
          );
  return (
    hero('自选与投入记录', '点击持仓查看调仓复核、全仓逐档卖出费用和盈亏。') +
    '<div class="action-bar"><button class="action-pill" data-jump="positions">持仓与退出 ↓</button><button class="action-pill" data-jump="limits">组合风控 ↓</button><button class="action-pill" data-jump="list">本周自选 ↓</button><button class="action-pill" data-jump="focus">到价提醒 ↓</button></div>' +
    readout() +
    panel(
      tab === 'open' ? '持仓盈亏与退出提醒' : tab === 'forecasts' ? '预测校准 · Brier' : '收益与校准',
      '<div class="filters">' +
        chips('tab', tab, {
          open: '自选与持仓 ' + p.length,
          closed: '全部平仓 ' + closed.length,
          sell: '已卖出',
          redeem: '已兑付',
          forecasts: '预测校准',
        }) +
        '</div>' +
        list,
      '持仓 ' +
        time(s.holdings_at) +
        ' · 平仓 ' +
        time(s.history_at) +
        (s.historyIssue ? ' · 平仓同步异常' : ''),
      'positions',
    ) +
    riskView() +
    marketList() +
    board() +
    news()
  );
}
function reports() {
  return (
    hero('每次判断，都有来处。', '回看扫描时记录的合约、方向和价格。') +
    panel(
      '历史研究清单',
      rows(
        state.scans,
        (s, i) =>
          '<div class="history-item"><span class="avatar">◷</span><div><b>' +
          time(s.at, true) +
          '</b><p>扫描 ' +
          e(s.scanned) +
          ' 个 · 初筛 ' +
          e(s.qualified) +
          ' 个 · 入选 ' +
          s.items.length +
          ' 个</p></div><button class="btn small" data-archive="' +
          i +
          '">查看 →</button></div>',
      ),
    )
  );
}
function settings() {
  const s = state.settings;
  return (
    hero('策略设置', '展示本地工作台的当前参数。修改请在 Mac 上进行。') +
    panel(
      '双轨研究边界',
      kv([
        ['策略版本', e(s.strategy_version)],
        ['研究期限', s.min_days + '–' + s.max_days + ' 天'],
        ['主仓价格', cents(s.min_price) + '–' + cents(s.max_price)],
        ['卫星仓价格', cents(s.sat_min_price) + '–' + cents(s.sat_max_price)],
        ['最低优势 · 主仓 / 卫星仓', s.core_min_edge_pp + ' / ' + s.sat_min_edge_pp + ' 个百分点'],
        ['研究金额', money(s.research_amount)],
        ['凯利比例', pct(s.kelly_fraction)],
      ]),
    ) +
    panel(
      '组合约束',
      kv([
        ['单市场', s.market_cap_pct + '%'],
        ['同事件', s.event_cap_pct + '%'],
        ['总仓', s.portfolio_cap_pct + '%'],
        ['同结算周', s.weekly_expiry_cap_pct + '%'],
        ['同风险来源', s.risk_group_cap_pct + '%'],
        ['卫星仓池', s.sat_pool_cap_pct + '%'],
      ]),
    )
  );
}
function paper() {
  return (
    hero('模拟交易', '独立模拟账户，不计入真实资金。') +
    rows(state.paper, (a) =>
      panel(
        e(a.label),
        kv([
          ['初始资金', money(a.initial_cash)],
          ['现金', money(a.cash)],
          ['权益', money(a.equity)],
          ['已实现盈亏', money(a.realized_pnl)],
          ['持仓数', a.open_count],
          ['更新时间', time(a.updated_at, true)],
        ]),
      ),
    )
  );
}
function health() {
  return (
    hero('系统健康', '仅显示本次快照中的同步状态。') +
    panel(
      '数据时间',
      kv([
        ['网页快照', time(state.at, true)],
        ['账户资金', time(state.settings.capital_snapshot_at, true)],
        ['持仓同步', time(state.settings.holdings_at, true)],
        ['最近周榜', time(state.scans[0]?.at, true)],
        ['浏览器授权', saved ? '已保存在本浏览器' : '仅限本次访问'],
      ]),
    ) +
    panel(
      '只读访问',
      '<div class="list-body">电脑休眠或离线时保留最后一次快照。请勿分享私有仓库中的解锁链接。使用完毕后，可点击上方「锁定」清除此浏览器的授权。</div>',
    )
  );
}
function render() {
  const nav = $('nav');
  nav.innerHTML = Object.entries(views)
    .map(
      ([id, [icon, label]]) =>
        '<button data-view="' +
        id +
        '" class="nav ' +
        (view === id ? 'active' : '') +
        '" ' +
        (view === id ? 'aria-current="page"' : '') +
        '>' +
        icon +
        ' <span>' +
        label +
        '</span>' +
        (id === 'weekly' ? '<em>' + (state.scans[0]?.items.length || 0) + '</em>' : '') +
        '</button>',
    )
    .join('');
  const active = nav.querySelector('.active');
  if (
    active.offsetLeft + active.offsetWidth > nav.scrollLeft + nav.clientWidth ||
    active.offsetLeft < nav.scrollLeft
  )
    nav.scrollLeft = active.offsetLeft - 12;
  $('#breadcrumb').textContent = '工作台 / ' + views[view][1];
  $('#content').innerHTML =
    '<div hidden class="status-alert" id="warning">当前显示上次快照，报价和提醒可能已过期。请核对数据时间。</div>' +
    (!saved ? '<div class="status-alert">当前浏览器无法保存授权，下次需从私有看板进入。</div>' : '') +
    { weekly, portfolio, history: reports, settings, health, paper }[view]();
  updateTime();
}
function show(id) {
  const [kind, i] = id.split('-');
  const m = {
    market: state.scans[archive]?.items,
    alert: state.alerts,
    position: state.positions,
    closed: state.closed,
    summary: state.summaries,
  }[kind][i];
  const list = [];
  let extra = '';
  const summary = state.summaries.find(
    (s) => s.id === m.id && s.researched_direction === (m.direction || m.entry_direction),
  );
  if (kind === 'market') {
    const l = m.live;
    if (l) {
      const q = l.prob;
      list.push(
        ['本地研究状态', e(l.status)],
        ['快照买一 / 卖一', cents(l.bid) + ' / ' + cents(l.ask)],
        ['卖一份数', e(l.ask_size ?? '—')],
        ['盘口时间', time(l.book_at, true) + (l.expired ? ' · 报价过期' : '')],
        ['卖一保本 / 胜出回报', e(l.returns.be) + ' / ' + e(l.returns.raw)],
        ['双边损耗', cents(l.execution.drag_cents / 100)],
        ['AI 保守胜率', finite(q.ai) ? pct(q.ai) : e(q.aiReason)],
        ['胜率区间', e(q.range || '—')],
        [q.reference ? '比较门槛' : '最低买入胜率', finite(q.minimum) ? pct(q.minimum) : e(q.priceReason)],
        ['历史压力测试', pct(q.stress) + (q.n ? ' · ' + e(q.hits) + '/' + e(q.n) : '')],
        ['当前优势缺口', finite(q.gap) ? q.gap.toFixed(2) + ' 个百分点' : '—'],
      );
      extra =
        '<h3>本地测算 · ' +
        time(state.at) +
        '</h3><div class="panel">' +
        kv([
          ['快照建议新增', money(l.amount)],
          ['条件预算', money(l.conditional)],
          ['已用 / 上限', money(l.limits.used) + ' / ' + money(l.limits.cap)],
          ['同事件已用 / 上限', money(l.limits.event_used) + ' / ' + money(l.limits.event_cap)],
          ['复核价', cents(l.watch ?? l.test?.ceiling)],
          ['本地复核', e(l.reason || '—')],
        ]) +
        '</div>';
      extra +=
        '<h3>研究依据</h3>' +
        kv([
          ['错价方法', e(l.methods)],
          ['风险来源', e(l.risk_group)],
          ['24 小时成交额', money(l.volume24h)],
          ['流动性', money(l.liquidity)],
          ['催化日', e(l.catalyst.date || '—')],
          ['深研结论', e(l.deep.verdict || '—')],
        ]) +
        note(e(l.deep.title));
      if (l.case) extra += note(e(l.case.label) + ' · 情景截止 ' + time(l.case.expires_at, true));
      if (l.test)
        extra += kv([
          ['含费成本 / 胜率门槛', cents(l.test.cost) + ' / ' + pct(l.test.hurdle)],
          ['压力余量', e(l.test.stress_gap_pp) + ' 个百分点'],
        ]);
    }
    list.push(
      ['轨道 / 类别', group(l?.track || m.track) + ' · ' + e(m.category)],
      ['入榜 ' + e(m.direction) + ' 买一 / 卖一', cents(m.bid) + ' / ' + cents(m.ask)],
      ['入榜报价时间', time(m.quote_at, true)],
      ['平台结束时间', time(m.end_date, true)],
    );
    if (m.focus)
      extra +=
        '<h3>研究重点</h3><p>' + e(m.focus) + '</p><small>参考截止 ' + time(m.expires_at, true) + '</small>';
  } else if (kind === 'alert') {
    const q = quote(m);
    list.push(
      ['本次快照', q[0]],
      ['提醒线', cents(m.limit)],
      ['买一 / 卖一', q[1] ? cents(m.bid) + ' / ' + cents(m.ask) : '—'],
      ['卖一份数', e(m.size ?? '—')],
      ['试算金额', money(m.amount)],
      ['盘口时间', time(m.book_at, true)],
      ['平台结束时间', time(m.end_date, true)],
    );
    if (m.source.summary)
      extra +=
        '<h3>数据复核</h3><p>' +
        e(m.source.summary) +
        '</p><p>' +
        e(m.source.impact) +
        '</p><small>' +
        time(m.source.at, true) +
        '</small>';
  } else if (kind === 'position') {
    const x = m.exit || {},
      h = m.plan || {},
      s = state.settings;
    const leg = x.track === 'satellite' ? 'sat' : 'core';
    list.push(
      ['持有份数 / 买入均价', e(m.shares) + ' / ' + cents(m.avg_price ?? m.buy_price_cents / 100)],
      ['未含费投入 / 买入费', money(m.amount) + ' / ' + money(m.entry_fees)],
      ['含费持仓成本', money(m.cost)],
      ['估值价 / 市值', cents(m.price) + ' / ' + money(m.value)],
      ['平台估值盈亏（未含费）', money(m.pnl) + ' · ' + pct(m.pnl_pct)],
      ['估值来源', e(m.source) + (m.stale ? ' · 已过期' : '')],
      ['买一 / 卖一', cents(m.bid) + ' / ' + cents(m.ask)],
      ['净卖价 / 份', cents(x.net_price)],
      ['全仓卖出预计净收', money(x.proceeds)],
      ['全仓卖出盈亏（含费）', money(x.pnl) + ' · ' + pct(x.pnl_pct)],
      ['盘口时间', time(x.book_at || m.book_at, true)],
      ['平台结束时间', time(m.end_date, true)],
    );
    extra =
      '<h3>' +
      e(m.locked ? '硬止损锁定 · ' : '') +
      e(m.signal) +
      '</h3>' +
      note(
        group(x.track) +
          ' · 浮亏复核 ' +
          s[leg + '_soft_loss_pct'] +
          '% · 硬止损 ' +
          s[leg + '_hard_loss_pct'] +
          '%（连续两次确认）',
      ) +
      '<div class="panel">' +
      kv([
        ['本地复核动作', e(h.action || '待复核')],
        ['依据', e(h.reason || '—')],
        ['变动份数 / 限价', e(h.shares ?? '—') + ' / ' + cents(h.limit)],
        ['快照测算有效至', time(h.expires_at, true)],
        ['续持胜率门槛', pct(x.net_price)],
        ['若胜多得 / 若败少得', money(diff(m.shares, x.proceeds)) + ' / ' + money(x.proceeds)],
      ]) +
      '</div>' +
      note('胜负差额相对快照中的全仓净卖出金额计算。续持门槛不代表预测胜率，过期测算请重新核价。');
    if (x.levels?.length)
      extra += fold(
        '逐档卖出 · ' + x.levels.length + ' 档',
        kv([
          ...x.levels.map(([price, n], i) => ['第 ' + (i + 1) + ' 档', n + ' 份 × ' + cents(price)]),
          ['毛额 / 预估卖出费', money(x.gross) + ' / $' + Number(x.exit_fee || 0).toFixed(4)],
        ]),
        true,
      );
  } else if (kind === 'closed') {
    list.push(
      ['退出时间', time(m.closed_at, true)],
      ['退出方式', m.kind === 'sell' ? '卖出' : '兑付'],
      ['份数', e(m.shares)],
      ['成本', money(m.cost)],
      ['净收', money(m.proceeds)],
      ['已实现盈亏', money(diff(m.proceeds, m.cost))],
      ['入场版本', e(m.entry_version)],
      ['标签', { experiment: '实验', out_of_strategy: '策略外', official: '正式' }[m.tag] || '—'],
    );
  } else list.push(['研究时间', time(m.at, true)], ['当时判断', e(m.verdict)]);
  if (summary && !archive)
    extra += '<h3>历史研究 · ' + time(summary.at, true) + '</h3><p>' + e(summary.title) + '</p>';
  if (!archive && ['market', 'position', 'alert'].includes(kind))
    extra += trend(m, m.live?.direction || m.direction || m.entry_direction);
  const url = /^https:\/\/polymarket\.com\/event\/[a-zA-Z0-9_/-]+$/.test(m.url)
    ? '<a href="' +
      e(m.url) +
      '" target="_blank" rel="noopener noreferrer" class="btn primary">查看合约原文 ↗</a>'
    : '';
  dialog.innerHTML =
    '<div class="drawer-head"><b>市场详情 · 只读</b><button class="btn small" id="close-detail">关闭 ✕</button></div><div class="drawer-content"><h2 id="detail-title">' +
    badge(m.live?.direction || m.direction || m.entry_direction || m.side || m.researched_direction) +
    e(m.live?.title || m.title || m.label) +
    '</h2><div class="panel">' +
    kv(list) +
    '</div>' +
    extra +
    url +
    '</div>';
  dialog.showModal();
  dialog.scrollTop = 0;
}
document.addEventListener('click', (ev) => {
  const btn = ev.target.closest('button,[data-detail]');
  if (!btn || !state) return;
  if (btn.classList.contains('expand-board')) {
    const open = btn.previousElementSibling.classList.toggle('expanded');
    btn.setAttribute('aria-expanded', String(open));
    btn.textContent = open ? '收起 ↑' : '展开全部 ↓';
    if (!open) $('#focus').scrollIntoView();
    return;
  }
  if (btn.id === 'close-detail') return dialog.close();
  const d = btn.dataset;
  if ('refresh' in d) {
    if (archive) {
      archive = 0;
      render();
    }
    return refresh();
  }
  if (d.jump) return document.getElementById(d.jump)?.scrollIntoView({ behavior: 'smooth' });
  const target = btn.closest('[data-detail]');
  if (target) return show(target.dataset.detail);
  if (d.view || d.archive) {
    const flagged = btn.dataset.flagged;
    view = d.view || 'weekly';
    archive = Number(d.archive || 0);
    category = method = pf = tag = filter = track = 'all';
    search = '';
    tab = 'open';
    if (flagged === 'true') pf = 'flagged';
    render();
    window.scrollTo(0, 0);
    if (flagged === 'true') $('#positions').scrollIntoView();
    return;
  }
  const parent = btn.closest('section[id]'),
    before = parent?.getBoundingClientRect().top;
  if (d.filter) filter = d.filter;
  else if (d.tab) tab = d.tab;
  else if (d.sort) sort = d.sort;
  else if (d.track) track = d.track;
  else if (d.pf) pf = d.pf;
  else if (d.tag) tag = d.tag;
  else if (d.order) ordering = d.order;
  else return;
  render();
  if (parent?.id) window.scrollBy(0, document.getElementById(parent.id).getBoundingClientRect().top - before);
});
document.addEventListener('change', (ev) => {
  if (ev.target.id === 'category') category = ev.target.value;
  else if (ev.target.id === 'method') method = ev.target.value;
  else return;
  $('#market-rows').innerHTML = marketRows();
});
document.addEventListener('input', (ev) => {
  if (ev.target.id === 'search') {
    search = ev.target.value;
    $('#market-rows').innerHTML = marketRows();
  }
});
dialog.onclick = (ev) => {
  if (ev.target === dialog) dialog.close();
};
window.addEventListener('hashchange', () => {
  if (/^#unlock=[A-Za-z0-9_-]{43}$/.test(location.hash)) location.reload();
});
start();
