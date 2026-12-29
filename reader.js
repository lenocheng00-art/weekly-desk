const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const gate = $('#gate'), desk = $('#desk'), dialog = $('#detail');
const fragment = /^#unlock=([A-Za-z0-9_-]{43})$/.exec(location.hash);
let supplied = fragment?.[1];
if (location.hash) history.replaceState(null, '', location.pathname);
const endpoint = 'https://api.github.com/repos/lenocheng00-art/weekly-desk/releases/tags/snapshot';
let key, state, busy=false, failed=false, saved=false, lastAttempt=0, epoch=0;
let view='weekly', archive=0, tab='open', filter='all', track='all', search='', sort='value';
const views = {weekly:['◈','本周研究'],portfolio:['▥','自选与投入'],paper:['◫','模拟交易'],history:['◷','历史周报'],settings:['⚙','策略设置'],health:['♥','系统健康']};

function bytes(value) {
  const b64 = value.replaceAll('-', '+').replaceAll('_', '/');
  return Uint8Array.from(atob(b64), c=>c.charCodeAt(0));
}
function storage(action, value) {
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('weekly-desk-v1',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('auth');
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{
      const db=req.result;
      const tx=db.transaction('auth',action==='get'?'readonly':'readwrite');
      const store=tx.objectStore('auth');
      const op=action==='put'?store.put(value,'key'):store[action]('key');
      tx.oncomplete=()=>{db.close();resolve(op.result)};
      tx.onabort=()=>{db.close();reject(tx.error)};
    };
  });
}
function locked(message, retry=false) {
  desk.hidden=true;
  gate.hidden=false;
  $('#message').textContent=message;
  $('#enter').hidden=false;
  $('#retry').hidden=!retry;
}
async function refresh(){
  if(!key || busy) return;
  const start=epoch;
  busy=true; lastAttempt=Date.now();
  $$('[data-refresh]').forEach(b=>b.disabled=true);
  try {
    const res=await fetch(endpoint,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(18000)});
    if (!res.ok) throw Error('network');
    const payload=await res.json();
    if(payload.id!==501849136 || !/^WS1\.[A-Za-z0-9_-]+$/.test(payload.body))throw Error('missing');
    const box=bytes(payload.body.slice(4));
    const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:box.slice(0,12)},key,box.slice(12));
    const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
    const next=await new Response(stream).json();
    if(start!==epoch || next.version!==1) return;
    if(!saved) {
      try {await storage('put',key); saved=true} catch {}
    }
    if(start!==epoch)return;
    const changed=next.at!==state?.at;
    failed=false; gate.hidden=true; desk.hidden=false;
    if(changed && !dialog.open && !archive && document.activeElement?.id!=='search'){
      state=next;
      render();
    }
    updateTime();
  } catch(err){
    failed=true;
    if(start!==epoch)return;
    if(!state) locked(err.name==='OperationError'?'该授权无法解锁快照，请从私有看板重新进入。':'无法获取快照。请检查网络，使用新版 Safari 或 Chrome 后重试。',true);
    else updateTime();
  } finally {
    busy=false;
    $$('[data-refresh]').forEach(b=>b.disabled=false);
  }
}
async function start(){
  try {
    key=supplied?await crypto.subtle.importKey('raw',bytes(supplied),'AES-GCM',false,['decrypt']):await storage('get');
  } catch {}
  supplied=null;
  if(!key) return locked('首次访问，请登录 GitHub 并点击私有看板顶部的「打开网页版工作台」。解锁后，此浏览器会记住授权。');
  await refresh();
}
$('#retry').onclick=refresh;
const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('weekly-desk-lock'):null;
function closeSession(){
  epoch++; key=null; state=null;
  dialog.close(); dialog.replaceChildren(); $('#content').replaceChildren();
  locked('此浏览器已锁定。请从私有看板重新进入。');
}
if(channel)channel.onmessage=closeSession;
$('#lock').onclick=async()=>{
  closeSession();
  try {await storage('delete')}catch{locked('请清除此网址的网站数据，确保移除保存的授权。')}
  channel?.postMessage('lock');
};
window.addEventListener('pageshow',ev=>{if(ev.persisted) location.reload()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden && Date.now()-lastAttempt>180000)refresh()});
setInterval(()=>{if(!document.hidden && Date.now()-lastAttempt>=300000)refresh();updateTime()},30000);
const e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const finite=Number.isFinite;
const money=v=>finite(v)?v.toLocaleString('en-US',{style:'currency',currency:'USD'}):'—';
const cents=v=>finite(v)?+(100*v).toFixed(3)+'¢':'—';
const pct=v=>finite(v)?+(100*v).toFixed(2)+'%':'—';
const diff=(x,y)=>finite(x)&&finite(y)?x-y:null;
const tint=x=>x>0?'gain':x<0?'loss':'';
const time=(v,year=false)=>v?new Date(v).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',...(year?{year:'numeric'}:{}),month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):'—';
const badge=v=>['Yes','No'].includes(v)?'<span class="badge '+v.toLowerCase()+'">'+v+'</span>':'';
const age=v=>Date.parse(state.at)-Date.parse(v);
const good=(v,ms=300000)=>age(v)>=-30000&&age(v)<=ms;
const stale=()=>Date.now()-Date.parse(state.at)>600000;
const group=t=>t==='core'?'主仓':t==='satellite'?'卫星仓':'观察';
const rows=(arr,fn)=>arr.map(fn).join('')||'<div class="empty">暂无记录</div>';
const chips=(k,active,choices)=>Object.entries(choices).map(([v,title])=>'<button class="chip '+(active===v?'active':'')+'" data-'+k+'="'+v+'">'+title+'</button>').join('');
const hero=(title,desc)=>'<section class="hero compact"><div><div class="eyebrow">WEEKLY SIGNALS / PERSONAL RESEARCH</div><h1>'+title+'</h1><p>'+desc+'</p></div></section>';
const panel=(title,body,sub='',id='')=>'<section class="panel" id="'+id+'"><div class="panel-head"><div><h2>'+title+'</h2>'+(sub?'<p>'+sub+'</p>':'')+'</div></div>'+body+'</section>';
const metric=(label,n,detail='',cls='')=>'<div class="metric '+cls+'"><label>'+label+'</label><strong>'+n+'</strong><p>'+detail+'</p></div>';
const col=(label,val,cls='')=>'<span class="col"><small>'+label+'</small><b class="'+cls+'">'+val+'</b></span>';
const row=(id,title,meta,cols,wide=false)=>'<button class="row '+(wide?'wide':'')+'" data-detail="'+id+'"><span class="row-title">'+title+'<span class="meta">'+meta+'</span></span>'+cols+'<span class="chev">›</span></button>';
const kv=list=>'<div class="list-body">'+list.map(([label,val])=>'<div class="strategy-row"><span>'+label+'</span><b>'+val+'</b></div>').join('')+'</div>';
function updateTime(){
  if(!state)return;
  const issue=failed?'刷新失败 · ':stale()?'历史快照 · ':'只读 · ';
  $('#stamp').classList.toggle('stale',failed||stale());
  $('#stamp').textContent=issue+time(state.at)+' 北京时间';
  $('#warning').hidden=!(failed||stale());
}
function account(){
  const s=state.settings,c=s.capital_cash_usdc,v=s.capital_positions_value;
  const total=finite(c)&&finite(v)?c+v:null;
  const r=state.risk;
  return (s.issue||!good(s.holdings_at)||!good(s.capital_snapshot_at)?'<div class="status-alert">资金或持仓同步异常、过期或缺失，请按历史记录查看。</div>':'')+
    '<div class="metrics">'+metric('账户总额',money(total),time(s.capital_snapshot_at),'blue')+
    metric('可用现金',money(c),'pUSD')+metric('持仓市值',money(v),state.positions.length+' 个方向')+
    metric('含费投入',money(r.total_used),total?'占账户 '+pct(r.total_used/total):'—')+'</div>';
}
function quote(f){
  if(f.closed)return ['已结束',false,false];
  if(f.issue||!good(f.book_at,180000)||!finite(f.ask))return ['待核价',false,false];
  if(!finite(f.limit))return ['仅评分',true,false];
  if(f.hit)return [f.enough?'已到价，需复核':'已到价，深度待核',true,true];
  return ['还差 '+cents(f.ask-f.limit),true,false];
}
function board(){
  const alerts=state.alerts.map((f,i)=>({f,i,q:quote(f)}));
  const hits=alerts.filter(a=>a.q[2]).length;
  const holdings=new Set(state.positions.map(x=>x.id));
  const filtered=alerts.filter(({f,q})=>filter==='all'||filter==='hit'&&q[2]||filter==='held'&&holdings.has(f.id));
  const tiles=rows(filtered,({f,i,q})=>{
    const held=state.positions.find(p=>p.id===f.id);
    return '<article class="focus-tile '+(q[2]?'touched':'')+'" data-detail="alert-'+i+'"><div><button class="case-name">'+e(f.label)+'</button>'+badge(f.direction)+'</div>'+
      '<div class="focus-numbers"><b>'+cents(q[1]?f.ask:null)+'</b><span>'+(finite(f.limit)?'提醒 ≤ <strong>'+cents(f.limit)+'</strong>':'影评人评分')+'</span></div>'+
      '<div class="focus-context"><span>'+(held?'持有 '+e(held.entry_direction)+' '+e(held.shares)+' 份':'观察')+'</span><strong>'+q[0]+'</strong></div>'+
      '<div class="focus-context"><span>买一 '+cents(q[1]?f.bid:null)+'</span><span>'+time(f.book_at||f.at)+'</span></div>'+
      (f.source.summary?'<div class="focus-data">'+e(f.source.summary)+'</div>':'')+'</article>';
  });
  const film=state.film;
  return '<section id="focus" class="panel case-panel focus-board"><div class="case-head"><h2>到价、数据与公告提醒</h2><span>按快照卖一观察 · 到价仅触发复核</span></div>'+
    '<div class="filters">'+chips('filter',filter,{all:'全部 '+alerts.length,hit:'已到价 '+hits,held:'持有'})+'</div><div class="focus-cards">'+tiles+'</div>'+
    (finite(film.score)?'<div class="focus-film"><b>《Artificial》影评人</b><b>'+film.score+'%</b><span>'+film.total+' 条影评</span><small>'+time(film.at)+'</small></div>':'')+
    (state.official.at?'<div class="focus-official"><span>商务部公告 · '+(state.official.ok?e(state.official.count??0)+' 份待核':'来源待核')+'</span><span>'+time(state.official.at)+'</span></div>':'')+'</section>';
}
function news(){
  const tiers={take_profit:'止盈提醒',thesis_check:'浮亏复核',hard_stop:'硬止损提醒'};
  const events=[...state.events].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
  return panel('近期提醒', '<div class="list-body">'+rows(events.slice(0,4),event)+
    (events.length>4?'<details><summary>更多提醒 · '+(events.length-4)+'</summary>'+rows(events.slice(4),event)+'</details>':'')+'</div>','','events');
  function event(x){return '<p><span class="meta">'+time(x.at)+'</span> '+e(x.title||((tiers[x.tier]||'持仓提醒')+' · '+x.market_title))+'</p>'}
}
function marketRows(){
  const list=state.scans[archive]?.items||[];
  return rows(list.map((m,i)=>({m,i})).filter(({m})=>(track==='all'||track===m.track)&&[m.label,m.title,m.category,m.focus].join(' ').toLowerCase().includes(search.trim().toLowerCase())),
    ({m,i})=>row('market-'+i,badge(m.direction)+e(m.label||m.title),e(m.focus||m.category),col('轨道',group(m.track))+col('入榜买一',cents(m.bid))+col('入榜卖一',cents(m.ask))));
}
function marketList(){
  const s=state.scans[archive];
  if(!s)return '';
  return panel(archive?'历史市场列表':'本周研究清单',
    '<div class="filters">'+chips('track',track,{all:'全部轨道',core:'主仓',satellite:'卫星仓'})+
    '<input class="search" type="search" id="search" aria-label="搜索市场" value="'+e(search)+'" placeholder="搜索市场关键词"></div><div id="market-rows">'+marketRows()+'</div>',
    time(s.at,true)+' · 扫描 '+e(s.scanned)+' 个市场 · 入选 '+s.items.length+' 个，报价为扫描时记录。','list');
}
function weekly(){
  const s=state.settings;
  if(archive)return hero('历史周报快照','显示该次扫描保存的方向和盘口。')+'<div class="action-bar"><button class="btn small" data-view="history">← 历史周报</button><button class="btn small" data-view="weekly">返回本周</button></div>'+marketList();
  return hero('本周市场研究','主仓 '+cents(s.min_price)+'–'+cents(s.max_price)+' · 卫星仓 '+cents(s.sat_min_price)+'–'+cents(s.sat_max_price)+' · 按 '+money(s.research_amount)+' 试算')+
    '<div class="action-bar"><span class="action-bar-label">快速查看</span><button class="action-pill warn" data-jump="focus">到价提醒 '+state.alerts.filter(f=>quote(f)[2]).length+'</button><button class="action-pill" data-jump="list">研究清单 '+(state.scans[0]?.items.length||0)+'</button><button class="action-pill" data-view="portfolio">持仓 '+state.positions.length+'</button><button class="action-pill" data-jump="events">最近动态 ↓</button></div>'+
    board()+account()+marketList()+panel('最近研究结论',rows(state.summaries,(s,i)=>row('summary-'+i,e(s.title),time(s.at,true),col(e(s.researched_direction),e(s.verdict)),true)),'历史判断仅对应当时的合约与方向。')+news();
}
function portfolio(){
  const p=state.positions,closed=state.closed,r=state.risk;
  const pnl=x=>diff(x.value,x.cost);
  const sorted=p.map((x,i)=>({x,i})).sort((a,b)=>sort==='value'?b.x.value-a.x.value:(sort==='profit'?1:-1)*(pnl(b.x)-pnl(a.x)));
  const result=closed.reduce((sum,x)=>sum+x.proceeds-x.cost,0);
  const list=tab==='open'?'<div class="filters">'+chips('sort',sort,{value:'市值优先',profit:'盈利优先',loss:'亏损优先'})+'</div>'+
    rows(sorted,({x,i})=>row('position-'+i,badge(x.entry_direction)+e(x.title),e(x.shares)+' 份 · '+time(x.at),col('含费成本',money(x.cost))+col('市值',money(x.value))+col('估值净差',money(pnl(x)),tint(pnl(x))))):
    '<div class="list-body">已平仓合计 <b class="'+tint(result)+'">'+money(result)+'</b></div>'+
    rows(closed,(x,i)=>row('closed-'+i,badge(x.side)+e(x.title),time(x.closed_at,true),col('成本',money(x.cost))+col('净收',money(x.proceeds))+col('已实现',money(diff(x.proceeds,x.cost)),tint(diff(x.proceeds,x.cost)))));
  return hero('自选与投入记录','持仓估值与净卖出金额分开显示，点击合约查看详情。')+account()+
    panel('持仓与投入','<div class="filters">'+chips('tab',tab,{open:'持仓中 '+p.length,closed:'已平仓 '+closed.length})+'</div>'+list,'持仓同步 '+time(state.settings.holdings_at,true)+' · 估值净差为市值减含费成本。')+
    panel('组合风控',kv([['总仓投入 / 上限',money(r.total_used)+' / '+money(r.total_cap)],['卫星仓投入 / 上限',money(r.satellite_used)+' / '+money(r.satellite_cap)]]))+board();
}
function reports(){
  return hero('每次判断，都有来处。','回看扫描时记录的合约、方向和价格。')+
    panel('历史研究清单',rows(state.scans,(s,i)=>'<div class="history-item"><span class="avatar">◷</span><div><b>'+time(s.at,true)+'</b><p>扫描 '+e(s.scanned)+' 个 · 初筛 '+e(s.qualified)+' 个 · 入选 '+s.items.length+' 个</p></div><button class="btn small" data-archive="'+i+'">查看 →</button></div>'));
}
function settings(){
  const s=state.settings;
  return hero('策略设置','展示本地工作台的当前参数。修改请在 Mac 上进行。')+
    panel('双轨研究边界',kv([['策略版本',e(s.strategy_version)],['研究期限',s.min_days+'–'+s.max_days+' 天'],['主仓价格',cents(s.min_price)+'–'+cents(s.max_price)],['卫星仓价格',cents(s.sat_min_price)+'–'+cents(s.sat_max_price)],['最低优势 · 主仓 / 卫星仓',s.core_min_edge_pp+' / '+s.sat_min_edge_pp+' 个百分点'],['研究金额',money(s.research_amount)],['凯利比例',pct(s.kelly_fraction)]]))+
    panel('组合约束',kv([['单市场',s.market_cap_pct+'%'],['同事件',s.event_cap_pct+'%'],['总仓',s.portfolio_cap_pct+'%'],['同结算周',s.weekly_expiry_cap_pct+'%'],['同风险来源',s.risk_group_cap_pct+'%'],['卫星仓池',s.sat_pool_cap_pct+'%']]));
}
function paper(){
  return hero('模拟交易','独立模拟账户，不计入真实资金。')+rows(state.paper,a=>panel(e(a.label),kv([['初始资金',money(a.initial_cash)],['现金',money(a.cash)],['权益',money(a.equity)],['已实现盈亏',money(a.realized_pnl)],['持仓数',a.open_count],['更新时间',time(a.updated_at,true)]])));
}
function health(){
  return hero('系统健康','仅显示本次快照中的同步状态。')+panel('数据时间',kv([['网页快照',time(state.at,true)],['账户资金',time(state.settings.capital_snapshot_at,true)],['持仓同步',time(state.settings.holdings_at,true)],['最近周榜',time(state.scans[0]?.at,true)],['浏览器授权',saved?'已保存在本浏览器':'仅限本次访问']]))+
    panel('只读访问','<div class="list-body">电脑休眠或离线时保留最后一次快照。请勿分享私有仓库中的解锁链接。使用完毕后，可点击上方「锁定」清除此浏览器的授权。</div>');
}
function render(){
  const nav=$('nav');
  nav.innerHTML=Object.entries(views).map(([id,[icon,label]])=>'<button data-view="'+id+'" class="nav '+(view===id?'active':'')+'" '+(view===id?'aria-current="page"':'')+'>'+icon+' <span>'+label+'</span>'+(id==='weekly'?'<em>'+(state.scans[0]?.items.length||0)+'</em>':'')+'</button>').join('');
  const active=nav.querySelector('.active');
  if(active.offsetLeft+active.offsetWidth>nav.scrollLeft+nav.clientWidth || active.offsetLeft<nav.scrollLeft) nav.scrollLeft=active.offsetLeft-12;
  $('#breadcrumb').textContent='工作台 / '+views[view][1];
  $('#content').innerHTML='<div hidden class="status-alert" id="warning">当前显示上次快照，报价和提醒可能已过期。请核对数据时间。</div>'+
    (!saved?'<div class="status-alert">当前浏览器无法保存授权，下次需从私有看板进入。</div>':'')+
    ({weekly,portfolio,history:reports,settings,health,paper})[view]();
  updateTime();
}
function show(id){
  const [kind,i]=id.split('-');
  const m=({market:state.scans[archive]?.items,alert:state.alerts,position:state.positions,closed:state.closed,summary:state.summaries})[kind][i];
  const list=[];
  let extra='';
  const summary=state.summaries.find(s=>s.id===m.id && s.researched_direction===(m.direction||m.entry_direction));
  if(kind==='market'){
    list.push(['轨道 / 类别',group(m.track)+' · '+e(m.category)],['入榜买一 / 卖一',cents(m.bid)+' / '+cents(m.ask)],['报价时间',time(m.quote_at,true)],['平台结束时间',time(m.end_date,true)]);
    if(m.focus)extra+='<h3>研究重点</h3><p>'+e(m.focus)+'</p><small>参考截止 '+time(m.expires_at,true)+'</small>';
  }else if(kind==='alert'){
    const q=quote(m);
    list.push(['本次快照',q[0]],['提醒线',cents(m.limit)],['买一 / 卖一',q[1]?cents(m.bid)+' / '+cents(m.ask):'—'],['试算金额',money(m.amount)],['盘口时间',time(m.book_at,true)],['平台结束时间',time(m.end_date,true)]);
    if(m.source.summary)extra+='<h3>数据复核</h3><p>'+e(m.source.summary)+'</p><p>'+e(m.source.impact)+'</p><small>'+time(m.source.at,true)+'</small>';
  }else if(kind==='position'){
    const exit=m.exit&&good(m.exit.book_at)?m.exit:{};
    list.push(['持有份数',e(m.shares)],['含费成本',money(m.cost)],['估值价 / 市值',cents(m.price)+' / '+money(m.value)],['估值净差',money(diff(m.value,m.cost))],['买一 / 卖一',cents(m.bid)+' / '+cents(m.ask)],['全仓卖出预计净收',money(exit.proceeds)],['全仓卖出预计盈亏',money(exit.pnl)],['盘口时间',time(m.book_at,true)]);
    extra='<p>预计净收按当时买盘深度扣除退出费。缺失或过期的卖出估算显示为 —。</p>';
  }else if(kind==='closed'){
    list.push(['退出时间',time(m.closed_at,true)],['成本',money(m.cost)],['净收',money(m.proceeds)],['已实现盈亏',money(diff(m.proceeds,m.cost))]);
  }else list.push(['研究时间',time(m.at,true)],['当时判断',e(m.verdict)]);
  if(summary&&!archive)extra+='<h3>历史研究 · '+time(summary.at,true)+'</h3><p>'+e(summary.title)+'</p>';
  const url=/^https:\/\/polymarket\.com\/event\/[a-zA-Z0-9_/-]+$/.test(m.url)?'<a href="'+e(m.url)+'" target="_blank" rel="noopener noreferrer" class="btn primary">查看合约原文 ↗</a>':'';
  dialog.innerHTML='<div class="drawer-head"><b>市场详情 · 只读</b><button class="btn small" id="close-detail">关闭 ✕</button></div><div class="drawer-content"><h2 id="detail-title">'+badge(m.direction||m.entry_direction||m.side||m.researched_direction)+e(m.title||m.label)+'</h2><div class="panel">'+kv(list)+'</div>'+extra+url+'</div>';
  dialog.showModal();dialog.scrollTop=0;
}
document.addEventListener('click',ev=>{
  const btn=ev.target.closest('button,[data-detail]');
  if(!btn||!state)return;
  if(btn.id==='close-detail')return dialog.close();
  const d=btn.dataset;
  if('refresh' in d)return refresh();
  if(d.jump)return document.getElementById(d.jump)?.scrollIntoView({behavior:'smooth'});
  const target=btn.closest('[data-detail]');
  if(target)return show(target.dataset.detail);
  if(d.view||d.archive){
    view=d.view||'weekly';archive=Number(d.archive||0);filter=track='all';search='';tab='open';
    render();window.scrollTo(0,0);return;
  }
  if(d.filter)filter=d.filter;
  else if(d.tab)tab=d.tab;
  else if(d.sort)sort=d.sort;
  else if(d.track)track=d.track;
  else return;
  render();
});
document.addEventListener('input',ev=>{
  if(ev.target.id==='search'){search=ev.target.value;$('#market-rows').innerHTML=marketRows()}
});
dialog.onclick=ev=>{if(ev.target===dialog)dialog.close()};
start();
