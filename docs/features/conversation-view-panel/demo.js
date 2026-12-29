/* global ResizeObserver, clearTimeout, document, innerHeight, localStorage, location, setInterval, setTimeout, URL, window */
'use strict'
// 视图面板交互 Demo：全部为模拟数据，不连接 GoodBuddy。

const $ = (s) => document.querySelector(s)
function h(tag, props, ...kids) {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v)
    else e.setAttribute(k, v === true ? '' : v)
  }
  e.append(...kids.flat().filter((x) => x != null && x !== false))
  return e
}
const ICON = {
  chat: '<path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  files: '<path d="M4 4h5l2 3h9v13H4z"/>',
  diff: '<path d="M12 4v10M7 9h10M7 19h10"/>',
  term: '<path d="m5 7 5 5-5 5M13 18h6"/>',
  web: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18"/>',
  tasks: '<path d="m4 6 2 2 3-4M4 16l2 2 3-4M13 7h7M13 17h7"/>',
  // grid、store、settings 取自 Lucide（LayoutGrid、Store、Settings），与正式界面一致
  grid: '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',
  store: '<path d="M15 21v-5a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v5"/><path d="M17.774 10.31a1.12 1.12 0 0 0-1.549 0 2.5 2.5 0 0 1-3.451 0 1.12 1.12 0 0 0-1.548 0 2.5 2.5 0 0 1-3.452 0 1.12 1.12 0 0 0-1.549 0 2.5 2.5 0 0 1-3.77-3.248l2.889-4.184A2 2 0 0 1 7 2h10a2 2 0 0 1 1.653.873l2.895 4.192a2.5 2.5 0 0 1-3.774 3.244"/><path d="M4 10.95V19a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8.05"/>',
  settings: '<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"/><circle cx="12" cy="12" r="3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  min: '<path d="M5 18h14"/>',
  max: '<path d="M4 4h16v16H4z"/>',
  restore: '<path d="M8 8V4h12v12h-4M4 8h12v12H4z"/>',
  pop: '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>',
  splitR: '<path d="M3 4h18v16H3zM12 4v16"/>',
  splitD: '<path d="M3 4h18v16H3zM3 12h18"/>',
  more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  stop: '<path d="M7 7h10v10H7z" fill="currentColor"/>',
  clip: '<path d="m20 11-8.500 8.500a5 5 0 0 1-7-7L13 4a3.500 3.500 0 0 1 5 5l-8.500 8.500a2 2 0 0 1-3-3L14 7"/>',
  side: '<path d="M3 4h18v16H3zM9 4v16"/>'
}
function ic(name) {
  const t = document.createElement('template')
  t.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`
  return t.content.firstChild
}
const ib = (icon, label, fn, cls = '') =>
  h('button', { class: 'ib ' + cls, type: 'button', title: label, 'aria-label': label, onclick: fn }, ic(icon))

/* ---------- 模拟数据 ---------- */
const FILES = {
  goodbuddy: ['src/auth/token.ts', 'src/auth/session.ts', 'tests/token.test.ts', 'package.json'],
  官网改版: ['pages/index.html', 'pages/pricing.html', 'styles/main.css'],
  数据看板: ['jobs/daily.sql', 'jobs/export.py', 'README.md'],
  个人: ['周报.md', '待办.md']
}
const CONTENT = {
  'src/auth/token.ts': 'export async function refresh(token: Token) {\n  if (pending) return pending\n  pending = requestRefresh(token)\n  try {\n    return await pending\n  } finally {\n    pending = undefined\n  }\n}',
  '周报.md': '# 本周\n\n- 完成登录超时修复\n- 定价页改版进入评审'
}
const STATUS = { waiting: '待操作', failed: '失败', running: '运行中', done: '已完成', idle: '' }
const ORDER = { waiting: 0, failed: 0, running: 1, done: 2, idle: 3 }
const TABS = [['chat', '会话'], ['files', '文件'], ['diff', '变更'], ['term', '终端'], ['web', '浏览器'], ['tasks', '任务']]

const loop = (topic, file) => [
  `正在检查${topic}的相关实现，先确认调用关系和边界情况。\n`,
  { tool: '读取', file, ms: 8 },
  `这里的状态由两处同时写入，顺序不固定时会互相覆盖。我先收敛到一个入口，再补一条能复现问题的用例。\n`,
  { tool: '编辑', file, ms: 8, diff: true },
  { tool: '执行 npm test', ms: 18, term: ['$ npm test', ' ✓ 34 passed', ' Duration 2.1s'], step: true },
  `这一轮通过了，继续检查下一处。\n`,
  { loop: true }
]
const reply = (file) => [
  '收到，我先看一下相关内容。\n',
  { tool: '读取', file, ms: 8 },
  '已经定位到需要调整的位置，改动很小，不影响其他部分。\n',
  { tool: '编辑', file, ms: 8, diff: true },
  { tool: '执行检查', ms: 12, term: ['$ npm run check', ' ✓ 全部通过'], step: true },
  '处理完成。改动只涉及这一个文件，检查已通过。需要我继续的话直接说。'
]

let seq = 0
const convs = []
function addConv(title, project, status, blocks, extra) {
  const c = {
    id: ++seq, title, project, status, blocks, queue: [], diff: [], term: [], steps: ['定位问题', '修改实现', '补充测试', '运行检查'],
    stepDone: 0, tab: 'chat', tool: 'diff', stick: true, scroll: 0, ...extra
  }
  convs.push(c)
  return c
}
const U = (text) => ({ k: 'user', text })
const T = (text) => ({ k: 'text', text })
function seed() {
  const f = FILES.goodbuddy
  let c = addConv('修复登录偶发超时', 'goodbuddy', 'running', [U('登录偶尔会超时，查一下原因并修掉'), T('已定位到 token 刷新逻辑：并发请求会重复刷新。')], { diff: [[f[0], 12, 3]], stepDone: 1 })
  c.job = { steps: loop('登录刷新', f[0]), i: 0 }
  c = addConv('整理定价页文案', '官网改版', 'waiting', [U('把定价页文案改得更直接一些'), T('我整理了两种方向，需要你选一个。')])
  c.job = { steps: [{ ask: '定价页采用哪种写法？', opts: ['突出价格对比', '突出适用场景'] }, ...reply(FILES.官网改版[1])], i: 0 }
  c = addConv('导出上月订单数据', '数据看板', 'waiting', [U('导出上个月的订单明细'), T('查询已经写好，结果约 12 万行。')])
  c.job = { steps: [{ ask: '数据量较大，是否继续导出为 CSV？', opts: ['继续导出', '先只导出前 1000 行'] }, ...reply(FILES.数据看板[1])], i: 0 }
  addConv('同步日报任务', '数据看板', 'failed', [U('重新跑一次昨天的日报'), { k: 'tool', name: '执行 daily.sql', state: '失败' }, { k: 'err', text: '数据库连接超时，任务已停止。' }], { term: ['$ python jobs/export.py', 'TimeoutError: connect timed out'] })
  c = addConv('首页样式适配窄屏', '官网改版', 'running', [U('首页在窄屏下会横向滚动，处理一下')], { diff: [[FILES.官网改版[2], 28, 9]] })
  c.job = { steps: loop('首页布局', FILES.官网改版[2]), i: 0 }
  c = addConv('补充会话搜索测试', 'goodbuddy', 'running', [U('给会话搜索补几条测试')])
  c.job = { steps: loop('会话搜索', f[2]), i: 0 }
  addConv('分析启动日志', 'goodbuddy', 'done', [U('看看启动为什么变慢'), T('启动阶段多了一次同步读取，占了大部分耗时。\n建议改为首屏显示后再加载。')])
  addConv('起草本周周报', '个人', 'done', [U('根据本周记录写周报'), T('周报已写好，包含两项进展和一项风险。'), { k: 'tool', name: '编辑', file: '周报.md', state: '完成' }])
  addConv('升级依赖版本', 'goodbuddy', 'idle', [U('检查可以升级的依赖'), T('共有 6 个可升级，均为小版本。')])
  addConv('首页文案第一稿', '官网改版', 'idle', [U('写一版首页文案'), T('初稿已完成，主标题保留了两种备选。')])
  addConv('旅行清单', '个人', 'idle', [U('列一个三天出行清单'), T('衣物、证件、充电器、常用药。')])
}
seed()

/* ---------- 状态 ---------- */
const S = { mode: 'single', current: convs[0].id, focus: convs[0].id, root: null, zoom: null, webOwner: null, side: { single: true, panel: false } } // 两种界面各自记住会话列表是否展开
const byId = (id) => convs.find((c) => c.id === id)
const active = (c) => c.status !== 'idle'
const needs = (c) => c.status === 'waiting' || c.status === 'failed'
const leaf = (cid = null) => ({ t: 'leaf', cid, manual: false })
const split = (dir, children) => ({ t: 'split', dir, sizes: children.map(() => 1), children })
function preset(rows, cols) {
  const row = () => (cols === 1 ? leaf() : split('row', Array.from({ length: cols }, () => leaf())))
  return rows === 1 ? row() : split('col', Array.from({ length: rows }, row))
}
const leaves = (n = S.root) => (n.t === 'leaf' ? [n] : n.children.flatMap((k) => leaves(k)))
function parentOf(node, n = S.root) {
  if (n.t === 'leaf') return null
  if (n.children.includes(node)) return n
  for (const k of n.children) { const p = parentOf(node, k); if (p) return p }
  return null
}
S.root = preset(2, 2)
const leafOf = (c) => leaves().find((l) => l.cid === c.id)
const placeOf = (c) => (c.win ? 'win' : S.mode === 'panel' && leafOf(c) ? 'panel' : 'single')
// parked：用户放进面板或从格子移出的会话，即使没有状态也留在“未放入”
const tray = () => convs.filter((c) => (active(c) || c.parked) && !c.win && !leafOf(c)).sort((a, b) => ORDER[a.status] - ORDER[b.status])
const freeLeaf = () => leaves().find((l) => !l.cid && l.pick) || leaves().find((l) => !l.cid)

function autofill(next = tray()) {
  next = next.filter((c) => !c.dismissed && !c.win && !leafOf(c))
  let changed = false
  for (const l of leaves()) {
    // hold：分割出的格子等用户自己选会话
    if (l.cid || l.pick || l.hold || !next.length) continue
    l.cid = next.shift().id
    l.manual = false
    changed = true
  }
  return changed
}
function setStatus(c, status) {
  c.status = status
  if (S.mode === 'panel' && active(c) && !S.drag && autofill([c])) renderMain()
  refresh(c)
  renderSide()
  renderBar()
}
const visible = (c) => c.win || (S.mode === 'panel' ? leafOf(c) && (!S.zoom || S.zoom === leafOf(c)) : S.current === c.id)
function highlight(c) {
  if (S.focus === c.id) return
  S.focus = c.id
  document.querySelectorAll('.cell').forEach((e) => e.classList.toggle('focus', e.dataset.cid === String(c.id)))
}
function setFocus(c) {
  highlight(c)
  if (c.status === 'done') setStatus(c, 'idle')
}

/* ---------- 会话视图（三种位置共用同一个实例） ---------- */
function view(c) {
  if (c.v) return c.v.root
  const v = (c.v = {})
  v.dot = h('span')
  v.st = h('span')
  v.tabs = h('div', { class: 'tabs', role: 'tablist', 'aria-label': '会话内容', onkeydown: (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (!step || e.altKey) return
    e.preventDefault()
    const all = [...v.tabs.children].filter((t) => t.offsetParent)
    const to = all[(all.indexOf(e.target.closest('.tab')) + step + all.length) % all.length]
    setTab(c, to.dataset.tab)
    v.tabs.querySelector(`[data-tab="${to.dataset.tab}"]`).focus()
  } })
  v.va = h('div', { class: 'va' })
  v.msgs = h('div', { class: 'msgs', role: 'log', 'aria-label': '消息', onscroll: () => {
    if (!v.msgs.clientHeight) return
    c.scroll = v.msgs.scrollTop
    c.stick = v.msgs.scrollHeight - v.msgs.clientHeight - c.scroll < 24
  } })
  v.work = h('div', { class: 'work' })
  v.queue = h('div', { class: 'queue', hidden: true })
  v.input = h('textarea', { rows: 1, 'aria-label': `给“${c.title}”发送消息`, placeholder: '输入消息…', oninput: () => { grow(c); renderSend(c) }, onkeydown: (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(c) }
  } })
  v.send = h('button', { class: 'send', type: 'button', onclick: () => (c.job && !v.input.value.trim() ? stop(c) : submit(c)) })
  const composer = h('div', { class: 'composer' }, v.queue,
    h('div', { class: 'in' }, v.input, v.send),
    h('div', { class: 'extra' }, ib('clip', '添加附件', () => toast('Demo 不处理附件')),
      h('select', { 'aria-label': '模型' }, ['默认模型', '快速模型', '深度模型'].map((x) => h('option', {}, x))),
      h('select', { 'aria-label': 'Runtime' }, ['OpenCode', 'Continue', '直连模型'].map((x) => h('option', {}, x)))))
  v.head = h('div', { class: 'vh', ondblclick: (e) => { if (!e.target.closest('button') && placeOf(c) === 'panel') zoom(c) } },
    v.dot, h('div', { class: 'vt', title: `${c.title} · ${c.project}` }, h('strong', {}, c.title), v.st, h('span', { class: 'proj' }, c.project)), v.tabs, v.va)
  v.vg = h('div', { class: 'vg' }, v.head, v.msgs, v.work, composer)
  v.root = h('section', { class: 'view', 'aria-label': c.title, onpointerdown: () => highlight(c), onfocusin: () => highlight(c), onclick: () => setFocus(c) }, v.vg) // 重绘放到 click，避免按下时替换按钮
  c.blocks.forEach((b) => mount(c, b))
  new ResizeObserver(() => restoreScroll(c)).observe(v.msgs)
  refresh(c)
  return v.root
}
function restoreScroll(c) {
  const m = c.v.msgs
  if (m.clientHeight) m.scrollTop = c.stick ? m.scrollHeight : c.scroll
}
function grow(c) {
  const t = c.v.input
  t.style.height = '26px'
  if (t.scrollHeight > 26) t.style.height = Math.min(t.scrollHeight, 126) + 'px'
}
function mount(c, b) {
  if (!c.v) return
  if (b.k === 'user' || b.k === 'text' || b.k === 'note') b.el = h('div', { class: b.k }, b.text)
  if (b.k === 'tool') {
    b.r = h('span', { class: 'r' }, b.state)
    b.el = h('div', { class: 'tool' }, h('span', {}, b.name), b.file && h('button', { class: 'link', type: 'button', onclick: () => openFile(c, b.file) }, b.file), b.r)
  }
  if (b.k === 'err') b.el = h('div', { class: 'ask err' }, b.text, h('div', { class: 'line' }, h('button', { class: 'btn', type: 'button', onclick: (e) => { e.currentTarget.disabled = true; run(c, reply(FILES[c.project][0])) } }, '重试')))
  if (b.k === 'ask') {
    const line = h('div', { class: 'line' }, b.answer
      ? h('span', { class: 'note' }, `已选择：${b.answer}`)
      : b.opts.map((o) => h('button', { class: 'btn', type: 'button', onclick: () => answer(c, b, o) }, o)))
    b.el = h('div', { class: 'ask' }, b.text, line)
  }
  c.v.msgs.append(b.el)
  if (c.stick) restoreScroll(c)
}
function push(c, b) {
  c.blocks.push(b)
  while (c.blocks.length > 120) c.blocks.shift().el?.remove()
  mount(c, b)
  if (c.tab !== 'chat' && !c.unseen) { c.unseen = true; renderTabs(c) }
  return b
}
function answer(c, b, option) {
  b.answer = option
  b.el.querySelector('.line').replaceChildren(h('span', { class: 'note' }, `已选择：${option}`))
  c.job.hold = false
  c.job.i++
  setStatus(c, 'running')
}
function setTab(c, tab) {
  c.tab = tab
  if (tab === 'chat') c.unseen = false
  else c.tool = tab
  if (tab === 'web' && !S.webOwner) S.webOwner = c.id
  renderTabs(c)
  renderWork(c)
  if (tab === 'chat') restoreScroll(c)
}
function openFile(c, file) { c.file = file; setTab(c, 'files') }
function renderTabs(c) {
  const v = c.v
  if (!v) return
  v.vg.dataset.tab = c.tab
  const had = v.tabs.contains(v.tabs.ownerDocument.activeElement) && v.tabs.ownerDocument.activeElement.dataset.tab
  v.tabs.replaceChildren(...TABS.map(([id, name], i) => {
    const on = c.tab === id
    const cls = ['tab', 't-' + id, on && 'on', c.tool === id && 'tool-on', i > 3 && 'opt', (i === 1 || i === 3) && 'opt2'].filter(Boolean).join(' ')
    const mark = id === 'chat' && !on && (needs(c) ? 'mark warn' : c.unseen && 'mark')
    return h('button', { class: cls, type: 'button', role: 'tab', 'data-tab': id, 'aria-selected': String(on), tabindex: on ? 0 : -1, title: name, 'aria-label': name, onclick: () => setTab(c, id) },
      ic(id), h('span', { class: 'txt' }, name), id === 'diff' && c.diff.length > 0 && h('span', { class: 'n' }, `±${c.diff.length}`),
      mark && h('span', { class: mark }), id === 'term' && c.termBusy && h('span', { class: 'mark' }))
  }))
  if (had) v.tabs.querySelector(`[data-tab="${had}"]`)?.focus()
}
function renderActions(c) {
  const p = placeOf(c)
  const l = p === 'panel' && leafOf(c)
  c.v.root.classList.toggle('in-cell', p === 'panel' && S.zoom !== l)
  const items = []
  if (p === 'single') items.push(ib('grid', '添加到视图面板', () => addToPanel(c)), ib('pop', '在独立窗口中打开', () => popOut(c)))
  if (p === 'win') items.push(ib('grid', '放回视图面板', () => { closeWin(c); addToPanel(c) }))
  if (p === 'panel') {
    items.push(
      ib('splitR', '左右分割', () => splitLeaf(leafOf(c), 'row'), 'opt'), ib('splitD', '上下分割', () => splitLeaf(leafOf(c), 'col'), 'opt'),
      ib('pop', '弹出为独立窗口', () => popOut(c), 'opt2'), ib('min', '最小化（任务继续运行）', () => minimise(c)),
      ib(S.zoom === l ? 'restore' : 'max', S.zoom === l ? '还原' : '放大', () => zoom(c)))
  }
  items.push(ib('more', '更多', (e) => menu(e.currentTarget, [
    ...TABS.map(([id, name]) => ({ icon: id, label: name, fn: () => setTab(c, id) })),
    ...(p === 'panel' ? [null, { icon: 'chat', label: '单独打开', fn: () => openSingle(c) }, { icon: 'splitR', label: '左右分割', fn: () => splitLeaf(leafOf(c), 'row') }, { icon: 'splitD', label: '上下分割', fn: () => splitLeaf(leafOf(c), 'col') }, { icon: 'pop', label: '弹出为独立窗口', fn: () => popOut(c) }] : [])
  ])))
  c.v.va.replaceChildren(...items)
}
function renderSend(c) {
  const v = c.v
  const stopping = c.job && !v.input.value.trim()
  const label = stopping ? '停止' : c.job ? '加入队列' : '发送'
  v.send.replaceChildren(ic(stopping ? 'stop' : 'up'))
  v.send.title = label
  v.send.setAttribute('aria-label', label)
  v.send.disabled = !c.job && !v.input.value.trim()
  v.queue.hidden = !c.queue.length
  v.queue.textContent = `排队 ${c.queue.length} 条：${c.queue[0] || ''}`
}
function refresh(c) {
  if (!c.v) return
  c.v.dot.className = 'dot ' + c.status
  c.v.st.className = 'st ' + c.status
  c.v.st.textContent = STATUS[c.status]
  renderTabs(c)
  renderActions(c)
  renderSend(c)
  renderWork(c)
}

/* ---------- 工作区各 tab ---------- */
function renderWork(c) {
  const w = c.v?.work
  if (!w) return
  w.style.padding = c.tool === 'term' ? '0' : ''
  if (c.tool === 'term') {
    if (!c.v.term) {
      c.v.log = h('div', { class: 'log' })
      const input = h('input', { 'aria-label': '终端输入', onkeydown: (e) => {
        if (e.key !== 'Enter' || !input.value) return
        termLine(c, '$ ' + input.value)
        termLine(c, '（Demo 不执行真实命令）')
        input.value = ''
      } })
      c.v.term = h('div', { class: 'term' }, c.v.log, h('label', {}, '$', input))
    }
    c.v.log.textContent = c.term.join('\n')
    if (w.firstChild !== c.v.term) w.replaceChildren(c.v.term)
    c.v.log.scrollTop = c.v.log.scrollHeight
    return
  }
  let kids = []
  if (c.tool === 'files') {
    kids = c.file
      ? [h('button', { class: 'link', type: 'button', onclick: () => { c.file = null; renderWork(c) } }, '← 全部文件'), h('p', {}, c.file), h('pre', {}, CONTENT[c.file] || `// ${c.file}\n// Demo 占位内容`)]
      : FILES[c.project].map((f) => h('button', { class: 'row', type: 'button', onclick: () => openFile(c, f) }, ic('files'), h('span', { class: 'path' }, f)))
  }
  if (c.tool === 'diff') {
    kids = c.diff.length
      ? c.diff.map(([f, a, d]) => h('button', { class: 'row', type: 'button', onclick: () => openFile(c, f) }, h('span', { class: 'path' }, f), h('span', { class: 'add' }, '+' + a), h('span', { class: 'del' }, '-' + d)))
      : [h('div', { class: 'center' }, '还没有文件变更')]
  }
  if (c.tool === 'tasks') {
    kids = c.steps.map((s, i) => h('div', { class: 'row' }, h('span', {}, i < c.stepDone ? '✓' : i === c.stepDone && c.job ? '▸' : '○'), h('span', {}, s), h('span', { class: 'note' }, i < c.stepDone ? '已完成' : i === c.stepDone && c.job ? '进行中' : '待处理')))
  }
  if (c.tool === 'web') {
    if (S.webOwner && S.webOwner !== c.id) {
      kids = [h('div', { class: 'center' }, h('span', {}, `网页正显示在“${byId(S.webOwner).title}”`), h('button', { class: 'btn', type: 'button', onclick: () => {
        const old = byId(S.webOwner)
        S.webOwner = c.id
        renderWork(old)
        renderWork(c)
      } }, '点击在此显示'))]
    } else {
      kids = [h('div', { class: 'web' }, h('input', { 'aria-label': '地址', value: 'http://localhost:5173/', readonly: true }), h('div', { class: 'page' }, h('strong', {}, c.project), h('p', { class: 'note' }, '模拟网页。同一时间只有一处显示网页。')))]
    }
  }
  w.replaceChildren(...kids)
}
function termLine(c, line) {
  c.term.push(line)
  if (c.term.length > 200) c.term.shift()
  if (c.tool === 'term') renderWork(c)
}

/* ---------- 模拟运行 ---------- */
function run(c, steps) {
  c.job = { steps, i: 0 }
  c.stepDone = 0
  c.dismissed = false
  setStatus(c, 'running')
}
function submit(c) {
  const text = c.v.input.value.trim()
  if (!text) return
  c.v.input.value = ''
  grow(c)
  c.stick = true
  if (c.job) { c.queue.push(text); renderSend(c); return }
  if (c.title === '新会话') {
    c.title = text.slice(0, 20)
    c.v.head.querySelector('strong').textContent = c.title
    c.v.root.setAttribute('aria-label', c.title)
  }
  push(c, U(text))
  run(c, reply(FILES[c.project][0]))
}
function stop(c) {
  c.job = null
  c.termBusy = false
  c.queue = []
  c.blocks.forEach((b) => {
    if (b.k === 'ask' && !b.answer) { b.answer = '已停止'; b.el?.querySelector('.line').replaceChildren(h('span', { class: 'note' }, '已停止')) }
    if (b.state === '运行中') { b.state = '已停止'; if (b.r) b.r.textContent = b.state }
  })
  push(c, { k: 'note', text: '已停止' })
  setStatus(c, 'idle')
}
function finish(c) {
  c.job = null
  const next = c.queue.shift()
  if (next) { push(c, U(next)); run(c, reply(FILES[c.project][0])); return }
  c.stepDone = c.steps.length
  setStatus(c, S.focus === c.id && visible(c) ? 'idle' : 'done')
}
function tick(c) {
  const j = c.job
  if (!j || j.hold) return
  const s = j.steps[j.i]
  if (s === undefined) return finish(c)
  if (typeof s === 'string') {
    j.cur ||= push(c, T(''))
    j.pos = (j.pos || 0) + 3
    j.cur.text = s.slice(0, j.pos)
    if (j.cur.el) { j.cur.el.textContent = j.cur.text; if (c.stick) restoreScroll(c) }
    if (j.pos >= s.length) { j.cur = null; j.pos = 0; j.i++ }
    return
  }
  if (s.loop) { j.i = 0; return }
  if (s.ask) {
    j.hold = true
    push(c, { k: 'ask', text: s.ask, opts: s.opts })
    return setStatus(c, 'waiting')
  }
  if (!j.cur) {
    j.cur = push(c, { k: 'tool', name: s.tool, file: s.file, state: '运行中' })
    j.left = s.ms
    if (s.term) { c.termBusy = true; termLine(c, s.term[0]); renderTabs(c) }
  }
  if (--j.left > 0) return
  j.cur.state = '完成'
  if (j.cur.r) j.cur.r.textContent = '完成'
  j.cur = null
  j.i++
  if (s.term) { c.termBusy = false; s.term.slice(1).forEach((x) => termLine(c, x)) }
  if (s.step) c.stepDone = Math.min(c.stepDone + 1, c.steps.length - 1)
  if (s.diff) {
    const d = c.diff.find((x) => x[0] === s.file)
    if (d) d[1] += 2
    else c.diff.push([s.file, 6, 2])
  }
  renderTabs(c)
  if (c.v && c.tool !== 'term' && !(c.tool === 'files' && c.file)) renderWork(c)
}
setInterval(() => convs.forEach(tick), 120)

/* ---------- 视图面板 ---------- */
// 最矮一格：标题栏 + 约两行消息 + 一行输入框
const MIN_W = 280, MIN_H = 120, DIV = 6, SNAP = 6
const gridSize = () => {
  const r = ($('.grid') || $('#main')).getBoundingClientRect()
  return [r.width, r.height]
}
function togglePanel() {
  if (S.mode === 'panel') {
    // 返回打开面板之前的会话
    S.mode = 'single'
    if (!byId(S.current).win) setFocus(byId(S.current))
    return renderAll()
  }
  hideHint()
  S.mode = 'panel'
  S.zoom = null
  // 保留手动加入和仍需关注的格子，其余重新填充
  for (const l of leaves()) {
    const c = byId(l.cid)
    if (l.cid && !l.manual && (!c || !active(c))) l.cid = null
    l.pick = false
  }
  autofill()
  renderAll()
}
function openSingle(c) {
  if (c.win) return focusWin(c)
  S.mode = 'single'
  S.current = c.id
  c.parked = false
  setFocus(c)
  renderAll()
}
function toggleSide() {
  S.side[S.mode] = !S.side[S.mode]
  renderAll()
}
function setPreset(rows, cols) {
  const old = leaves().filter((l) => l.cid)
  S.root = preset(rows, cols)
  S.zoom = null
  leaves().forEach((l, i) => { if (old[i]) Object.assign(l, old[i]) })
  old.slice(rows * cols).forEach((l) => { byId(l.cid).parked = true })
  autofill()
  renderAll()
  if (old.length > rows * cols) toast(`${old.length - rows * cols} 个会话已移到“未放入”，任务继续运行`)
}
const leafBox = (l) => document.querySelector(`[data-leaf="${leaves().indexOf(l)}"]`).getBoundingClientRect()
const canSplit = (box, dir) => (dir === 'row' ? (box.width - DIV) / 2 >= MIN_W : (box.height - DIV) / 2 >= MIN_H)
function splitLeaf(l, dir) {
  if (S.zoom) return toast('请先还原再分割')
  if (!canSplit(leafBox(l), dir)) return toast(`这一格的${dir === 'row' ? '宽度' : '高度'}不够再分，可以先拖动分割线把它调大`)
  insertLeaf(l, dir)
  renderAll()
}
function insertLeaf(l, dir) {
  const p = parentOf(l), n = Object.assign(leaf(), { hold: true })
  if (p && p.dir === dir) {
    const i = p.children.indexOf(l)
    p.sizes[i] /= 2
    p.children.splice(i + 1, 0, n)
    p.sizes.splice(i + 1, 0, p.sizes[i])
  } else {
    const s = split(dir, [l, n])
    if (p) p.children[p.children.indexOf(l)] = s
    else S.root = s
  }
  return n
}
function removeLeaf(l) {
  const p = parentOf(l)
  if (!p) return
  const i = p.children.indexOf(l)
  const [size] = p.sizes.splice(i, 1)
  p.children.splice(i, 1)
  p.sizes[Math.max(0, i - 1)] += size
  if (p.children.length === 1) {
    const g = parentOf(p)
    if (g) g.children[g.children.indexOf(p)] = p.children[0]
    else S.root = p.children[0]
  }
  renderAll()
}
function minimise(c) {
  const l = leafOf(c)
  if (S.zoom === l) S.zoom = null
  Object.assign(l, { cid: null, manual: false })
  c.dismissed = c.parked = true
  renderAll()
}
function zoom(c) {
  S.zoom = S.zoom ? null : leafOf(c)
  setFocus(c)
  renderAll()
}
function place(l, c) {
  Object.assign(l, { cid: c.id, manual: true, pick: false, hold: false })
  c.dismissed = c.parked = false
}
function put(l, c) {
  place(l, c)
  if (S.zoom !== l) S.zoom = null
  setFocus(c)
  renderAll()
}
function addToPanel(c) {
  if (c.win) closeWin(c)
  let l = leafOf(c) || freeLeaf()
  // 先占位再打开，避免被自动填充抢走空格
  if (l) place(l, c)
  if (S.mode !== 'panel') togglePanel()
  l ||= freeLeaf()
  if (l) put(l, c)
  else park(c)
}
// 面板已满：布局不自动改变，由用户决定替换还是多分一格
function park(c) {
  c.dismissed = false
  c.parked = true
  renderBar()
  toast(`面板已满，“${c.title}”已放到“未放入”`, [['替换当前格', () => replaceFocused(c)], ['分出一格', () => splitFor(c)]])
}
function replaceFocused(c) {
  if (leafOf(c) || c.win) return
  const l = leaves().find((x) => x.cid === S.focus) || leaves()[0]
  const old = byId(l.cid)
  if (old) old.dismissed = old.parked = true
  put(l, c)
  if (old) toast(`已换下“${old.title}”，可从“未放入”找回`)
}
function splitFor(c) {
  if (leafOf(c) || c.win) return
  if (S.zoom) { S.zoom = null; renderMain() }
  // 优先分当前格，放不下再找最大的格子
  const all = leaves().map((l) => ({ l, box: leafBox(l) })).sort((a, b) => (b.l.cid === S.focus) - (a.l.cid === S.focus) || b.box.width * b.box.height - a.box.width * a.box.height)
  for (const { l, box } of all) {
    const dir = (box.width >= box.height ? ['row', 'col'] : ['col', 'row']).find((d) => canSplit(box, d))
    if (dir) return put(insertLeaf(l, dir), c)
  }
  toast('每一格都太小，不能再分；可以替换当前格，或先最小化一格')
}
function renderGrid() {
  const all = leaves()
  const node = (n) => {
    if (n.t === 'leaf') return renderCell(n, all.indexOf(n))
    const e = h('div', { class: 'split dir-' + n.dir })
    n.children.forEach((k, i) => {
      if (i) e.append(divider(n, i, e))
      const part = h('div', { class: 'part' }, node(k))
      part.style.flex = `${n.sizes[i]} 1 0`
      e.append(part)
    })
    return e
  }
  return h('div', { class: 'grid' }, S.zoom ? renderCell(S.zoom, all.indexOf(S.zoom)) : node(S.root))
}
// 一侧可能还有嵌套的格子，最小尺寸要按其中所有格子计算
function minSize(n, dir) {
  if (n.t === 'leaf') return dir === 'row' ? MIN_W : MIN_H
  const kids = n.children.map((k) => minSize(k, dir))
  return n.dir === dir ? kids.reduce((a, b) => a + b, DIV * (kids.length - 1)) : Math.max(...kids)
}
const allDividers = () => [...document.querySelectorAll('.div')]
// 指针附近的分割线：在交叉处会同时包含横线和竖线，一起拖动
function dividersNear(e, d) {
  const near = allDividers().filter((x) => {
    const r = x.getBoundingClientRect()
    return x === d || (e.clientX > r.left - 9 && e.clientX < r.right + 9 && e.clientY > r.top - 9 && e.clientY < r.bottom + 9)
  })
  return near.some((x) => x.row !== d.row) ? near : [d]
}
function dragDivider(e, d) {
  const group = dividersNear(e, d)
  const others = allDividers().filter((x) => !group.includes(x))
  // 记住按下时指针与分割线的偏移，避免一按就跳
  const off = new Map(group.map((x) => [x, (x.row ? e.clientX : e.clientY) - x.pos()]))
  S.drag = true
  d.setPointerCapture(e.pointerId)
  group.forEach((x) => x.classList.add('drag'))
  const move = (m) => {
    for (const row of [true, false]) {
      const same = group.filter((x) => x.row === row)
      if (!same.length) continue
      const want = (row ? m.clientX : m.clientY) - off.get(same[0])
      const stops = [same[0].middle(), ...others.filter((x) => x.row === row).map((x) => x.pos())]
      const stop = stops.sort((a, b) => Math.abs(a - want) - Math.abs(b - want))[0]
      const snap = Math.abs(stop - want) <= SNAP
      same.forEach((x) => { x.moveTo(snap ? stop : want); x.classList.toggle('snap', snap) })
    }
  }
  const end = () => {
    S.drag = false
    group.forEach((x) => x.classList.remove('drag', 'snap'))
    d.removeEventListener('pointermove', move)
    d.removeEventListener('pointerup', end)
    d.removeEventListener('pointercancel', end)
  }
  d.addEventListener('pointermove', move)
  d.addEventListener('pointerup', end)
  d.addEventListener('pointercancel', end)
}
function divider(n, i, box) {
  const row = n.dir === 'row'
  const parts = () => [...box.children].filter((x) => x.className === 'part')
  const apply = () => parts().forEach((x, k) => { x.style.flex = `${n.sizes[k]} 1 0` })
  const range = () => {
    const a = parts()[i - 1].getBoundingClientRect(), b = parts()[i].getBoundingClientRect()
    return row ? [a.left, b.right] : [a.top, b.bottom]
  }
  const clear = () => allDividers().forEach((x) => x.classList.remove('near', 'cross'))
  const d = h('div', { class: 'div', role: 'separator', tabindex: 0, title: '拖动调整大小，双击均分', 'aria-label': '调整格子大小', 'aria-orientation': row ? 'vertical' : 'horizontal',
    onpointerdown: (e) => { if (e.button === 0) dragDivider(e, d) },
    onpointermove: (e) => {
      if (S.drag) return
      const near = dividersNear(e, d)
      clear()
      if (near.length > 1) near.forEach((x) => x.classList.add('near', 'cross'))
    },
    onpointerleave: () => { if (!S.drag) clear() },
    ondblclick: (e) => dividersNear(e, d).forEach((x) => x.even()),
    onkeydown: (e) => {
      const step = (row ? { ArrowLeft: -20, ArrowRight: 20 } : { ArrowUp: -20, ArrowDown: 20 })[e.key]
      if (step && !e.altKey) { e.preventDefault(); d.moveTo(d.pos() + step) }
      if (e.key === 'Enter') d.even()
    } })
  return Object.assign(d, {
    row,
    pos: () => { const r = d.getBoundingClientRect(); return row ? r.left + DIV / 2 : r.top + DIV / 2 },
    middle: () => { const [a, b] = range(); return (a + b) / 2 },
    even: () => { n.sizes.fill(1); apply() },
    moveTo: (at) => {
      const [from, to] = range()
      const sum = to - from - DIV, total = n.sizes[i - 1] + n.sizes[i]
      const min = minSize(n.children[i - 1], n.dir), max = sum - minSize(n.children[i], n.dir)
      if (max < min) return
      n.sizes[i - 1] = (total * Math.min(max, Math.max(min, at - from - DIV / 2))) / sum
      n.sizes[i] = total - n.sizes[i - 1]
      apply()
    }
  })
}
function renderCell(l, index) {
  const c = byId(l.cid)
  const cell = h('div', { class: 'cell' + (c && S.focus === c.id ? ' focus' : ''), 'data-leaf': index, 'data-cid': c?.id })
  if (c) { cell.append(view(c)); return cell }
  const corner = h('div', { class: 'corner' }, ib('splitR', '左右分割', () => splitLeaf(l, 'row')), ib('splitD', '上下分割', () => splitLeaf(l, 'col')), parentOf(l) && ib('close', '关闭这一格', () => removeLeaf(l)))
  if (!l.pick) {
    cell.append(h('div', { class: 'empty' }, h('button', { class: 'plus', type: 'button', 'aria-label': '添加会话', onclick: () => { l.pick = true; renderAll() } }, ic('plus')), '新会话或已有会话'), corner)
    return cell
  }
  const project = h('select', { 'aria-label': '新会话所属项目' }, Object.keys(FILES).map((p) => h('option', {}, p)))
  const opts = h('div', { class: 'opts' })
  const search = h('input', { type: 'search', placeholder: '搜索已有会话…', 'aria-label': '搜索已有会话', oninput: () => fill() })
  const fill = () => {
    const q = search.value.trim()
    const hits = convs.filter((x) => !leafOf(x) && !x.win && (x.title + x.project).includes(q))
    opts.replaceChildren(...(hits.length ? hits.map((x) => h('button', { class: 'row', type: 'button', onclick: () => put(l, x) }, h('span', { class: 'dot ' + x.status }), h('span', { class: 'path' }, x.title), h('span', { class: 'note' }, [x.project, STATUS[x.status]].filter(Boolean).join(' · ')))) : [h('p', { class: 'note' }, '没有可添加的会话')]))
  }
  fill()
  cell.append(h('div', { class: 'pick' },
    h('div', { class: 'line' }, project, h('button', { class: 'btn primary', type: 'button', onclick: () => {
      const n = addConv('新会话', project.value, 'idle', [])
      put(l, n)
      n.v.input.focus()
    } }, '新会话'), ib('close', '取消', () => { l.pick = false; renderAll() })), search, opts))
  return cell
}

/* ---------- 独立窗口 ---------- */
function popOut(c) {
  const l = leafOf(c)
  if (l) { if (S.zoom === l) S.zoom = null; Object.assign(l, { cid: null, manual: false }) }
  const n = convs.filter((x) => x.win).length
  let w = null
  try { w = window.open('', `gb-demo-${c.id}`, `popup,width=960,height=640,left=${120 + n * 40},top=${100 + n * 40}`) } catch { /* 被拦截时使用页内浮窗 */ }
  if (w && w.document) {
    const d = w.document
    d.title = `${c.title} · GoodBuddy`
    d.documentElement.dataset.theme = document.documentElement.dataset.theme || ''
    d.head.replaceChildren(d.createElement('style'), d.createElement('title'))
    d.title = `${c.title} · GoodBuddy`
    d.head.firstChild.textContent = cssText
    const host = d.createElement('div')
    host.className = 'winhost'
    d.body.replaceChildren(host)
    c.win = { w }
    host.append(view(c))
    w.addEventListener('pagehide', () => { if (c.win?.w === w) { detach(c); toast(`“${c.title}”的窗口已关闭，任务不受影响`) } })
    w.addEventListener('keydown', onKey)
  } else {
    const box = h('div', { class: 'float', role: 'dialog', 'aria-label': c.title }, view(c))
    box.style.left = 200 + n * 40 + 'px'
    box.style.top = 90 + n * 40 + 'px'
    document.body.append(box)
    c.win = { box }
    let from = null
    const head = c.v.head
    const down = (e) => { if (!e.target.closest('button')) { from = [e.clientX - box.offsetLeft, e.clientY - box.offsetTop]; head.setPointerCapture(e.pointerId) } }
    const move = (e) => { if (from) { box.style.left = e.clientX - from[0] + 'px'; box.style.top = e.clientY - from[1] + 'px' } }
    const up = () => { from = null }
    head.addEventListener('pointerdown', down)
    head.addEventListener('pointermove', move)
    head.addEventListener('pointerup', up)
    c.win.off = () => { head.removeEventListener('pointerdown', down); head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up) }
    toast('浏览器拦截了弹窗，这里用页内浮窗代替')
  }
  setFocus(c)
  renderAll()
}
function detach(c) {
  document.adoptNode(c.v.root)
  c.win.off?.()
  c.win.box?.remove()
  c.win = null
  c.dismissed = true
  renderAll()
}
function closeWin(c) {
  const w = c.win?.w
  detach(c)
  w?.close()
}
function focusWin(c) {
  setFocus(c)
  if (c.win.w) c.win.w.focus()
  else document.body.append(c.win.box)
}
window.addEventListener('pagehide', () => convs.forEach((c) => c.win?.w?.close()))

/* ---------- 菜单与提示 ---------- */
let closeMenu = null
function menu(anchor, items, title) {
  closeMenu?.()
  const d = anchor.ownerDocument
  const box = h('div', { class: 'menu', role: 'menu' }, title && h('div', { class: 'note' }, title), items.map((it) => it
    ? h('button', { type: 'button', role: 'menuitem', disabled: it.disabled, onclick: () => { close(); it.fn() } }, it.dot ? h('span', { class: 'dot ' + it.dot }) : it.icon && ic(it.icon), h('span', { class: 'name' }, it.label), it.note && h('span', { class: 'note' }, it.note))
    : h('hr')))
  const outside = (e) => { if (!box.contains(e.target)) close() }
  const keys = (e) => {
    if (e.key === 'Escape') { close(); anchor.focus?.(); return }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (!step) return
    e.preventDefault()
    const all = [...box.querySelectorAll('button:enabled')]
    all[(all.indexOf(d.activeElement) + step + all.length) % all.length]?.focus()
  }
  const close = () => { box.remove(); d.removeEventListener('pointerdown', outside, true); d.removeEventListener('keydown', keys, true); closeMenu = null }
  closeMenu = close
  const r = anchor.getBoundingClientRect(), rail = anchor.closest('.rail')
  d.body.append(box)
  box.style.left = Math.max(8, Math.min(rail ? r.right + 8 : r.left, d.documentElement.clientWidth - box.offsetWidth - 8)) + 'px'
  box.style.top = Math.max(8, Math.min(rail ? r.bottom - box.offsetHeight : r.bottom + 4, d.documentElement.clientHeight - box.offsetHeight - 8)) + 'px'
  d.addEventListener('pointerdown', outside, true)
  d.addEventListener('keydown', keys, true)
  box.querySelector('button:enabled')?.focus()
}
let toastTimer
function toast(text, actions = []) {
  const t = $('#toast')
  const hide = () => { t.hidden = true }
  t.replaceChildren(h('span', {}, text), ...actions.map(([label, fn]) => h('button', { class: 'btn', type: 'button', onclick: () => { hide(); fn() } }, label)), ib('close', '关闭提示', hide))
  t.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(hide, actions.length ? 10000 : 3500)
}

// 首次提示：四宫格原来是“应用”，现在是视图面板
const HINT = 'gb-demo-view-panel-hint'
function hideHint() {
  $('.hint')?.remove()
  try { localStorage.setItem(HINT, '1') } catch { /* 无法保存时下次再提示 */ }
}
function showHint() {
  try { if (localStorage.getItem(HINT)) return } catch { /* 读不到就显示 */ }
  const box = h('div', { class: 'hint', role: 'note' }, h('strong', {}, '这里是视图面板'), h('p', {}, '同时查看和操作多个会话。“应用”移到了下方，换成了商店图标。'), h('button', { class: 'btn', type: 'button', onclick: hideHint }, '知道了'))
  document.body.append(box)
  box.style.bottom = innerHeight - rail.panel.getBoundingClientRect().bottom + 'px'
}

/* ---------- 外壳 ---------- */
function convMenu(anchor, c) {
  const l = leafOf(c)
  menu(anchor, [
    { icon: 'chat', label: '单独打开', fn: () => openSingle(c), disabled: Boolean(c.win) },
    { icon: 'grid', label: l ? '在视图面板中查看' : c.win ? '放回视图面板' : '添加到视图面板', fn: () => addToPanel(c) },
    { icon: 'pop', label: c.win ? '切换到独立窗口' : '在独立窗口中打开', fn: () => (c.win ? focusWin(c) : popOut(c)) }
  ])
}
const rail = {
  chat: h('button', { type: 'button', title: '对话', 'aria-label': '对话', onclick: () => {
    if (S.mode === 'panel') togglePanel()
    else if (!S.side.single) toggleSide()
  } }, ic('chat')),
  panel: h('button', { type: 'button', onclick: togglePanel }, ic('grid'), h('span', { class: 'badge' })),
  apps: h('button', { type: 'button', title: '应用', 'aria-label': '应用', 'aria-haspopup': 'menu', onclick: () => menu(rail.apps, [
    { icon: 'files', label: '知识库', fn: () => toast('Demo 不包含这个页面') }, null,
    { icon: 'store', label: '管理应用与工具', fn: () => toast('Demo 不包含这个页面') }]) }, ic('store')),
  settings: h('button', { type: 'button', title: '设置', 'aria-label': '设置', onclick: () => toast('Demo 不包含这个页面') }, ic('settings'))
}
$('#rail').append(rail.chat, h('span', { class: 'grow' }), rail.panel, h('hr'), rail.apps, rail.settings)
function renderRail() {
  const count = (s) => convs.filter((c) => c.status === s).length
  const n = convs.filter(needs).length, badge = rail.panel.querySelector('.badge')
  const label = ['视图面板', ...['waiting', 'failed', 'running'].filter(count).map((s) => `${count(s)} 个${STATUS[s]}`), 'Ctrl+G'].join(' · ')
  rail.panel.title = label
  rail.panel.setAttribute('aria-label', label)
  badge.textContent = n
  badge.hidden = !n
  for (const [k, on] of [['chat', S.mode === 'single'], ['panel', S.mode === 'panel']]) {
    rail[k].classList.toggle('on', on)
    if (on) rail[k].setAttribute('aria-current', 'page')
    else rail[k].removeAttribute('aria-current')
  }
}
function renderSide() {
  renderRail()
  $('#nav').replaceChildren(
    h('button', { type: 'button', onclick: () => { const c = addConv('新会话', 'goodbuddy', 'idle', []); openSingle(c); c.v.input.focus() } }, ic('plus'), '新对话'))
  $('#list').replaceChildren(...Object.keys(FILES).flatMap((p) => [h('h4', {}, p), ...convs.filter((c) => c.project === p).map((c) => {
    const where = c.win ? ['pop', '在独立窗口中'] : leafOf(c) ? ['grid', '在视图面板中'] : null
    const row = h('div', { class: 'item' + ((S.mode === 'single' ? S.current : S.focus) === c.id ? ' on' : ''), oncontextmenu: (e) => { e.preventDefault(); convMenu(row.lastChild, c) } },
      h('button', { type: 'button', title: [c.title, STATUS[c.status]].filter(Boolean).join(' · '), onclick: () => (S.mode === 'panel' && !c.win ? addToPanel(c) : openSingle(c)) },
        h('span', { class: 'dot ' + c.status }), h('span', { class: 'name' }, c.title), where && h('span', { class: 'where', title: where[1] }, ic(where[0]))),
      ib('more', '会话操作', (e) => convMenu(e.currentTarget, c), 'more'))
    return row
  })]))
}
function renderBar() {
  const bar = $('.bar')
  if (!bar) return
  const [w, hgt] = gridSize()
  const all = leaves(), t = tray(), alert = t.filter(needs).length
  const shape = S.root.t === 'leaf' ? '1x1' : S.root.dir === 'row' ? `1x${S.root.children.length}` : `${S.root.children.length}x${S.root.children[0].children?.length || 1}`
  bar.replaceChildren(
    ib('side', `${S.side.panel ? '收起' : '展开'}会话列表（Ctrl+B）`, toggleSide),
    h('strong', {}, '视图面板'),
    h('div', { class: 'seg', role: 'group', 'aria-label': '布局' }, [[1, 2], [2, 2], [3, 3]].map(([r, k]) => {
      const small = w / k < MIN_W || hgt / r < MIN_H
      const on = shape === `${r}x${k}` && all.length === r * k
      return h('button', { type: 'button', class: on ? 'on' : '', 'aria-pressed': String(on), disabled: small, title: small ? '窗口太小，放不下这个布局' : '', onclick: () => setPreset(r, k) }, `${r}×${k}`)
    })),
    h('span', { class: 'grow' }),
    h('button', { class: 'btn', type: 'button', onclick: (e) => menu(e.currentTarget, t.map((c) => ({ dot: c.status, label: c.title, note: STATUS[c.status], fn: () => addToPanel(c) })), t.length ? '点击放入空格；没有空格时可选替换或分格' : '所有需要关注的会话都已放入') }, `未放入 ${t.length}`, alert > 0 && h('span', { class: 'badge', title: `${alert} 个需要处理` }, alert)))
}
function renderMain() {
  const main = $('#main')
  $('#app').classList.toggle('no-side', !S.side[S.mode])
  const old = document.activeElement
  const wasInput = convs.find((c) => c.v?.input === old)
  if (S.mode === 'panel') {
    main.replaceChildren(h('header', { class: 'bar' }), renderGrid())
    renderBar()
  } else {
    const c = byId(S.current)
    main.replaceChildren(c.win
      ? h('div', { class: 'center' }, '这个会话正在独立窗口中', h('div', {}, h('button', { class: 'btn', type: 'button', onclick: () => focusWin(c) }, '切换过去'), ' ', h('button', { class: 'btn', type: 'button', onclick: () => { closeWin(c); openSingle(c) } }, '收回到这里')))
      : view(c))
  }
  convs.forEach((c) => { if (c.v) { renderActions(c); restoreScroll(c) } })
  if (wasInput?.v.root.isConnected && !wasInput.win) wasInput.v.input.focus({ preventScroll: true })
}
function renderAll() { renderMain(); renderSide() }

function onKey(e) {
  if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'g') {
    e.preventDefault()
    togglePanel()
    window.focus()
  }
  if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b' && e.view === window) {
    e.preventDefault()
    toggleSide()
  }
  // Alt+方向键：切换到相邻的格子
  if (e.altKey && e.key.startsWith('Arrow') && S.mode === 'panel' && !S.zoom && e.view === window) {
    e.preventDefault()
    const cells = [...document.querySelectorAll('.cell[data-cid]')]
    const from = (cells.find((x) => x.classList.contains('focus')) || cells[0])?.getBoundingClientRect()
    if (!from) return
    const x = { ArrowLeft: -1, ArrowRight: 1 }[e.key] || 0, y = { ArrowUp: -1, ArrowDown: 1 }[e.key] || 0
    const mid = (r) => [r.left + r.width / 2, r.top + r.height / 2]
    const [fx, fy] = mid(from)
    const best = cells.map((el) => {
      const [cx, cy] = mid(el.getBoundingClientRect())
      const along = (cx - fx) * x + (cy - fy) * y
      return { el, along, cost: along + 3 * Math.abs(x ? cy - fy : cx - fx) }
    }).filter((k) => k.along > 5).sort((a, b) => a.cost - b.cost)[0]
    if (best) byId(Number(best.el.dataset.cid)).v.input.focus()
  }
}
window.addEventListener('keydown', onKey)
window.addEventListener('resize', renderBar)

$('#lab').append(
  h('strong', {}, 'Demo · 模拟数据'),
  h('button', { type: 'button', onclick: () => {
    const c = convs.find((x) => x.status === 'running' && x.id !== S.focus) || convs.find((x) => x.status === 'running')
    if (!c) return toast('没有运行中的会话')
    c.job.steps = ['检查完成，没有发现新的问题。']
    Object.assign(c.job, { i: 0, cur: null, pos: 0 })
  } }, '模拟：任务完成'),
  h('button', { type: 'button', onclick: () => {
    const c = convs.find((x) => x.status === 'running')
    if (!c) return toast('没有运行中的会话')
    const rest = c.job.steps
    c.job = { steps: [{ ask: '需要修改配置文件，是否允许？', opts: ['允许', '跳过'] }, ...rest.filter((s) => !s.ask)], i: 0 }
  } }, '模拟：需要操作'),
  h('button', { type: 'button', onclick: () => convs.filter((c) => !c.job && !c.win).slice(0, 9).forEach((c) => run(c, loop(c.title, FILES[c.project][0]))) }, '模拟：全部运行'),
  h('button', { type: 'button', onclick: () => {
    const dark = document.documentElement.dataset.theme !== 'dark'
    ;[document, ...convs.map((c) => c.win?.w?.document).filter(Boolean)].forEach((d) => { d.documentElement.dataset.theme = dark ? 'dark' : 'light' })
  } }, '切换主题'),
  h('button', { type: 'button', onclick: () => { try { localStorage.removeItem(HINT) } catch { /* 忽略 */ } location.reload() } }, '重置'),
  h('span', { class: 'tip' }, 'Ctrl+G 打开或返回 · Ctrl+B 会话列表 · Alt+方向键换格 · 双击标题栏放大 · 拖动分割线调整，双击均分'))

// 独立窗口引用同一份样式文件
const cssText = `@import url("${new URL('demo.css', location.href).href}");`
renderAll()
showHint()
