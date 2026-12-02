/* rwamarket.live — research workspace, entirely local user data. */
(() => {
'use strict';
const $=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
const read=(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}};
const save=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));return true}catch{return false}};
const usd=v=>Number.isFinite(v)?new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2}).format(v):'Unavailable';
const valid=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v));
const n=v=>valid(v)?Number(v):null;
const id=r=>`${r.exchange}|${r.market}|${r.symbol}`;
function mount(data,history=[]){
 const root=document.getElementById('institutional');if(!root)return;
 const rows=window.RWAMarketIntelligence.collect(data).filter(r=>['equity','commodity'].includes(r.class));
 const byId=new Map(rows.map(r=>[id(r),r]));
 root.replaceChildren();root.append($('h2','Research workspace'),$('p','Snapshot-based analytics • no trade execution • personal records stay in this browser.'));
 const nav=$('div');nav.className='intel-tools';root.append(nav);const panel=$('div');root.append(panel);
 let active=root.dataset.tab||'Pulse';
 function table(headers,values){const wrap=$('div');wrap.className='table-wrap';const t=$('table'),h=$('thead'),hr=$('tr');headers.forEach(v=>hr.append($('th',v)));h.append(hr);t.append(h);const b=$('tbody');values.forEach(row=>{const tr=$('tr');row.forEach(v=>{const td=$('td');if(v instanceof Node)td.append(v);else td.textContent=String(v??'—');tr.append(td)});b.append(tr)});t.append(b);wrap.append(t);panel.append(wrap)}
 function button(label,fn){const b=$('button',label);b.type='button';b.onclick=fn;return b}
 function selectMarket(spotOnly=false){const s=$('select');s.setAttribute('aria-label','Instrument');rows.filter(r=>!spotOnly||r.market==='spot').forEach(r=>{const o=$('option',`${r.symbol} · ${r.exchange} · ${r.market}`);o.value=id(r);s.append(o)});return s}
 function field(label,type='number'){const i=$('input');i.type=type;i.placeholder=label;i.setAttribute('aria-label',label);if(type==='number')i.step='any';return i}
 function draw(){root.dataset.tab=active;panel.replaceChildren();for(const b of nav.children)b.setAttribute('aria-pressed',String(b.textContent===active));
 if(active==='Pulse'){
 const ranked=rows.filter(r=>n(r.change_pct)!==null).sort((a,b)=>b.change_pct-a.change_pct);
 const total=rows.reduce((s,r)=>s+(n(r.volume_usd)||0),0);const up=ranked.filter(r=>r.change_pct>0).length;
 panel.append($('h3','Market pulse'),$('p',`${up} of ${ranked.length} classified ranking instruments rose over 24h. Published ranking volume: ${usd(total)}. These are deterministic observations, not AI forecasts.`));
 table(['Instrument','Venue','24h change','Volume'],[...ranked.slice(0,5),...ranked.slice(-5).reverse()].map(r=>[r.symbol,r.exchange,`${Number(r.change_pct).toFixed(2)}%`,usd(n(r.volume_usd))]));
 const fund=rows.filter(r=>n(r.funding_8h)!==null).sort((a,b)=>Math.abs(b.funding_8h)-Math.abs(a.funding_8h));panel.append($('h3','Funding pressure (8h)'));table(['Instrument','Venue','8h funding'],fund.slice(0,15).map(r=>[r.symbol,r.exchange,`${(r.funding_8h*100).toFixed(4)}%`]));
 }else if(active==='Portfolio'){
 const positions=read('rwa10.positions',[]);const s=selectMarket(true),q=field('Quantity'),cost=field('Entry price USD'),msg=$('p');panel.append($('h3','Spot portfolio simulator'),$('p','Manual hypothetical positions only. No wallet connection, futures P&L, fees or custody.'),s,q,cost,button('Add position',()=>{if(!s.value||!(Number(q.value)>0)||!(Number(cost.value)>0)){msg.textContent='Enter a positive quantity and entry price.';return}if(save('rwa10.positions',[...positions,{id:s.value,q:Number(q.value),cost:Number(cost.value)}]))draw();else msg.textContent='Browser storage unavailable.'}),msg);
 let total=0,missing=0;const values=positions.map((p,i)=>{const r=byId.get(p.id),price=n(r?.price),value=price===null?null:price*p.q;if(value===null)missing++;else total+=value;return [p.id,p.q,usd(p.cost),usd(value),usd(value===null?null:value-p.q*p.cost),button('Remove',()=>{save('rwa10.positions',positions.filter((_,j)=>j!==i));draw()})]});panel.append($('p',`Priced positions: ${usd(total)} · ${missing} unavailable`));table(['Instrument','Quantity','Entry','Value','Unrealized P&L','Action'],values);
 }else if(active==='Alerts'){
 const rules=read('rwa10.alerts',[]),s=selectMarket(),threshold=field('Target price USD'),direction=$('select'),msg=$('p');for(const v of ['above','below']){const o=$('option',v);o.value=v;direction.append(o)}direction.setAttribute('aria-label','Alert direction');panel.append($('h3','🔔 Snapshot price alerts'),$('p','Evaluated when this page loads or refreshes. No background notifications.'),s,direction,threshold,button('Save alert',()=>{if(!s.value||!(Number(threshold.value)>0)){msg.textContent='Select a market and positive target.';return}if(save('rwa10.alerts',[...rules,{id:s.value,direction:direction.value,target:Number(threshold.value)}]))draw();else msg.textContent='Browser storage unavailable.'}),msg);table(['Instrument','Condition','Current price','Status','Action'],rules.map((r,i)=>{const p=n(byId.get(r.id)?.price);return [r.id,`${r.direction} ${usd(r.target)}`,usd(p),p===null?'Unavailable':(r.direction==='above'?p>=r.target:p<=r.target)?'Threshold met':'Waiting',button('Remove',()=>{save('rwa10.alerts',rules.filter((_,j)=>j!==i));draw()})]}));
 }else if(active==='History'){
 panel.append($('h3','⏳ Market time machine'),$('p','Daily last available snapshot. Volume is rolling 24h, not cumulative daily turnover. Changes in exchange coverage affect comparisons.'));const days=new Map();for(const h of history){if(h?.t)days.set(h.t.slice(0,10),h)}table(['Date','Spot RWA volume','Futures RWA volume','Futures RWA OI (estimated where applicable)'],[...days.values()].slice(-30).reverse().map(h=>[h.t.slice(0,10),sum(h.agg?.spot,'volume'),sum(h.agg?.futures,'volume'),sum(h.agg?.futures,'oi')]));
 }else{
 panel.append($('h3','🛡️ Data quality & API'),$('p',`Snapshot: ${data.generated_at}. USD stablecoin quotes are approximate. Rankings are not total market capitalization or on-chain asset value.`));table(['Venue','Spot','Futures'],Object.entries(data.exchanges||{}).map(([k,v])=>[k,v.spot?'Collected':'Unavailable / not covered',v.futures?'Collected':'Unavailable / not covered']));for(const e of data.errors||[])panel.append($('p',String(e)));for(const [label,url] of [['Market JSON','data/data.json'],['Historical JSONL','data/history.jsonl']]){const a=$('a',label);a.href=url;panel.append(a,$('p','Public snapshot endpoint; no SLA or authentication.'))}
 }}
 function sum(s,key){const a=n(s?.[`equity_${key}_usd`]),b=n(s?.[`commodity_${key}_usd`]);return a===null||b===null?'Unavailable':usd(a+b)}
 for(const name of ['Pulse','Portfolio','Alerts','History','Data quality'])nav.append(button(name,()=>{active=name;draw()}));draw();
}
window.RWAInstitutional={mount};
})();
