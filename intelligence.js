/* rwamarket.live — client-side market intelligence, no external dependencies. */
(() => {
  'use strict';
  const num = x => x == null || x === '' || !Number.isFinite(Number(x)) ? null : Number(x);
  const money = x => x == null ? '—' : new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',notation:'compact',maximumFractionDigits:2}).format(x);
  const price = x => x == null ? '—' : new Intl.NumberFormat('en-US',{maximumSignificantDigits:7}).format(x);
  const percent = x => x == null ? '—' : `${x.toFixed(2)}%`;
  const labels = {binance:'Binance',okx:'OKX',coinbase:'Coinbase',deribit:'Deribit',hyperliquid:'Hyperliquid'};
  function collect(data) {
    const map = new Map();
    for (const [exchange, markets] of Object.entries(data.exchanges || {})) for (const market of ['spot','futures']) {
      const section = markets[market]; if (!section) continue;
      for (const key of ['equity_ranking','commodity_ranking','top100','top100_oi']) for (const r of section[key] || []) {
        if (!r.symbol) continue;
        const id = `${exchange}|${market}|${r.symbol}`;
        const old = map.get(id) || {};
        map.set(id,{...old,...r,id,exchange,market, class:r.class || old.class || 'other'});
      }
    }
    return [...map.values()];
  }
  function assetKey(r) {
    let base = String(r.base || r.symbol).split(':').pop().toUpperCase().replace(/[-_]US(?:DT|DC|D)(?:[-_]PERPETUAL|[-_]SWAP)?$/,'');
    if (r.exchange === 'binance' && r.market === 'spot' && r.class === 'equity' && base.endsWith('B')) base = base.slice(0,-1);
    return base;
  }
  function read(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
  function save(key,value) { try { localStorage.setItem(key,JSON.stringify(value)); } catch {} }
  function el(tag, text, cls) { const n=document.createElement(tag); if(text != null)n.textContent=text; if(cls)n.className=cls; return n; }
  function mount(data) {
    const root=document.getElementById('intelligence'); if(!root)return;
    const rows=collect(data); const rwa=rows.filter(r=>['equity','commodity'].includes(r.class));
    const watch=new Set(read('rwamarket.watch',[]));
    const state={query:'',exchange:'all',market:'all',category:'rwa',sort:'volume_usd',direction:-1,watch:false,page:0};
    root.replaceChildren();
    const header=el('div',null,'intel-heading'); header.append(el('div','MARKET DIRECTORY','intel-kicker'),el('h2','Market explorer'),el('p','Search, compare and monitor published market rankings across five venues.')); root.append(header);
    const cards=el('div',null,'intel-cards');
    const agg=data.aggregate||{}; const total=(key)=>['spot','futures'].reduce((s,m)=>s+(num(agg[m]?.[key])||0),0);
    const metrics=[['Tracked 24h volume',money(total('total_volume_usd'))],['Classified RWA volume',money(total('equity_volume_usd')+total('commodity_volume_usd'))],['RWA instruments in rankings',String(rwa.length)],['Snapshot age',Math.max(0,Math.floor((Date.now()-Date.parse(data.generated_at))/60000))+' min']];
    for(const [label,value] of metrics){const c=el('div',null,'intel-card');c.append(el('small',label),el('strong',value));cards.append(c);}root.append(cards);
    const note=el('p', 'Coverage: published ranking rows, not every listed market. Futures are derivatives, not ownership of underlying assets. Open interest may be estimated; missing venues reduce totals.','intel-note');root.append(note);
    const tools=el('div',null,'intel-tools');root.append(tools);
    const search=el('input');search.type='search';search.placeholder='Search ticker or asset…';search.setAttribute('aria-label','Search markets');tools.append(search);
    function select(label,options,key){const s=el('select');s.setAttribute('aria-label',label);s.dataset.filter=key;for(const [v,t] of options){const o=el('option',t);o.value=v;s.append(o);}s.value=state[key];s.onchange=()=>{state[key]=s.value;state.page=0;draw();};tools.append(s);return s;}
    select('Exchange',[['all','All exchanges'],...Object.entries(labels)],'exchange');select('Market',[['all','All markets'],['spot','Spot'],['futures','Futures']],'market');select('Asset class',[['rwa','RWA only'],['all','All assets'],['equity','Equities'],['commodity','Commodities'],['other','Other']],'category');
    const watchBtn=el('button','☆ Watchlist');watchBtn.onclick=()=>{state.watch=!state.watch;watchBtn.setAttribute('aria-pressed',String(state.watch));state.page=0;draw();};tools.append(watchBtn);
    const exportBtn=el('button','Export CSV');tools.append(exportBtn);
    const theme=el('button','Toggle theme');theme.onclick=()=>{const d=document.documentElement;d.dataset.theme=d.dataset.theme==='dark'?'light':'dark';save('rwamarket.enterprise.theme',d.dataset.theme);};tools.append(theme);
    const storedTheme=read('rwamarket.enterprise.theme',null);if(['dark','light'].includes(storedTheme))document.documentElement.dataset.theme=storedTheme;
    const status=el('p',null,'intel-note');status.setAttribute('aria-live','polite');root.append(status);
    const wrap=el('div',null,'table-wrap');const table=el('table');const head=el('thead');const hr=el('tr');head.append(hr);table.append(head);const body=el('tbody');table.append(body);wrap.append(table);root.append(wrap);
    const columns=[['','Watch'],['symbol','Instrument'],['exchange','Venue'],['market','Market'],['class','Class'],['price','Price'],['change_pct','24h change'],['volume_usd','24h volume'],['oi_usd','Open interest'],['funding_8h','8h funding']];
    for(const [key,label] of columns){const th=el('th');if(key){const b=el('button',label);b.onclick=()=>{state.direction=state.sort===key?-state.direction:-1;state.sort=key;state.page=0;draw();};th.append(b);}else th.textContent=label;hr.append(th);}
    const nav=el('div',null,'intel-tools');const prev=el('button','Previous');const next=el('button','Next');const page=el('span');nav.append(prev,page,next);root.append(nav);prev.onclick=()=>{state.page--;draw();};next.onclick=()=>{state.page++;draw();};
    function filtered(){return rows.filter(r=>(!state.watch||watch.has(r.id))&&(state.exchange==='all'||r.exchange===state.exchange)&&(state.market==='all'||r.market===state.market)&&(state.category==='all'||(state.category==='rwa'?['equity','commodity'].includes(r.class):r.class===state.category))&&`${r.symbol} ${r.base||''}`.toLowerCase().includes(state.query)).sort((a,b)=>{const x=a[state.sort],y=b[state.sort];if(x==null)return y==null?0:1;if(y==null)return -1;return state.direction*(typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y)));});}
    function draw(){const list=filtered();body.replaceChildren();status.textContent=`${list.length} matching instruments · ${watch.size} saved locally`;const pages=Math.max(1,Math.ceil(list.length/25));state.page=Math.min(state.page,pages-1);page.textContent=`Page ${state.page+1} of ${pages}`;prev.disabled=state.page===0;next.disabled=state.page>=pages-1;
      for(const r of list.slice(state.page*25,state.page*25+25)){const tr=el('tr');const td=el('td');const star=el('button',watch.has(r.id)?'★':'☆');star.setAttribute('aria-label',`Watch ${r.symbol}`);star.setAttribute('aria-pressed',String(watch.has(r.id)));star.onclick=()=>{watch.has(r.id)?watch.delete(r.id):watch.add(r.id);save('rwamarket.watch',[...watch]);draw();};td.append(star);tr.append(td);for(const [i,value] of [r.symbol,labels[r.exchange]||r.exchange,r.market,r.class,price(num(r.price)),percent(num(r.change_pct)),money(num(r.volume_usd)),money(num(r.oi_usd)),percent(num(r.funding_8h)==null?null:num(r.funding_8h)*100)].entries()){const cell=el('td',value);if(i===5&&num(r.change_pct)!==null)cell.className=r.change_pct>0?'up':r.change_pct<0?'down':'';tr.append(cell);}body.append(tr);}
    }
    search.oninput=()=>{state.query=search.value.trim().toLowerCase();state.page=0;draw();};
    exportBtn.onclick=()=>{const keys=['exchange','market','symbol','base','class','price','change_pct','volume_usd','oi_usd','funding_8h'];const cell=v=>{let s=String(v??'');if(typeof v==='string'&&/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};const csv=[keys.join(','),...filtered().map(r=>keys.map(k=>cell(r[k])).join(','))].join('\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=el('a');a.href=url;a.download='rwamarket-live.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
    draw();
    const compare=el('section',null,'intel-compare');compare.append(el('h3','Cross-venue price comparison'),el('p','Indicative last-price dispersion among matching futures tickers. Not executable arbitrage; contract specifications, timing and fees can differ.','intel-note'));root.append(compare);
    const groups=new Map();for(const r of rwa.filter(r=>r.market==='futures'&&num(r.price)>0)){const k=assetKey(r);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r);}
    const pairs=[];for(const [asset,rs] of groups){if(new Set(rs.map(r=>r.exchange)).size<2)continue;const sorted=rs.slice().sort((a,b)=>a.price-b.price);const low=sorted[0],high=sorted[sorted.length-1];pairs.push({asset,low,high,spread:(high.price/low.price-1)*100});}pairs.sort((a,b)=>b.spread-a.spread);
    const ct=el('table');const ch=el('tr');for(const t of ['Asset','Lowest observed','Highest observed','Dispersion'])ch.append(el('th',t));const chead=el('thead');chead.append(ch);ct.append(chead);const cb=el('tbody');for(const p of pairs.slice(0,20)){const tr=el('tr');for(const t of [p.asset,`${labels[p.low.exchange]} ${price(p.low.price)}`,`${labels[p.high.exchange]} ${price(p.high.price)}`,percent(p.spread)])tr.append(el('td',t));cb.append(tr);}ct.append(cb);const cw=el('div',null,'table-wrap');cw.append(ct);compare.append(cw);if(!pairs.length)compare.append(el('p','No matching cross-venue tickers in this snapshot.'));
  }
  window.RWAMarketIntelligence={mount,collect,assetKey};
})();
