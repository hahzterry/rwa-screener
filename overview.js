/* Data-first overview; all values originate in the published snapshot. */
(() => {
 const $=id=>document.getElementById(id);
 const root=document.documentElement;
 try {root.dataset.theme=JSON.parse(localStorage.getItem('rwamarket.enterprise.theme'))==='dark'?'dark':'light';} catch {root.dataset.theme='light';}
 $('theme-switch')?.addEventListener('click',()=>{root.dataset.theme=root.dataset.theme==='dark'?'light':'dark';try{localStorage.setItem('rwamarket.enterprise.theme',JSON.stringify(root.dataset.theme));}catch{}});
 const money=v=>v==null?'—':new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',notation:'compact',maximumFractionDigits:2}).format(v);
 const sum=(a,keys)=>{const vals=['spot','futures'].flatMap(m=>keys.map(k=>a?.[m]?.[k])).filter(v=>typeof v==='number'&&Number.isFinite(v));return vals.length?vals.reduce((a,b)=>a+b,0):null;};
 const keys=['equity_volume_usd','commodity_volume_usd'];
 function mount(data,history){
  $('overview-rwa').textContent=money(sum(data.aggregate,keys));
  for(const m of ['spot','futures']) $('overview-'+m).textContent=money(data.aggregate?.[m]?.total_volume_usd);
  const venues=Object.entries(data.exchanges||{}).filter(([,v])=>v.spot||v.futures);$('overview-venues').textContent=String(venues.length).padStart(2,'0');
  const list=$('overview-exchanges');list.replaceChildren();for(const [k] of venues){const s=document.createElement('span');s.textContent=({okx:'OKX',hyperliquid:'Hyperliquid'})[k]||k[0].toUpperCase()+k.slice(1);list.append(s);}
  const end=Date.parse(data.generated_at), days=new Map();for(const h of [...history,{t:data.generated_at,agg:data.aggregate}].sort((a,b)=>Date.parse(a.t)-Date.parse(b.t))){const t=Date.parse(h.t),v=sum(h.agg,keys);if(Number.isFinite(t)&&t<=end&&t>=end-7*86400000&&v!==null)days.set(new Date(t).toISOString().slice(0,10),{t,v});}
  const points=[...days.values()],chart=$('overview-chart');chart.replaceChildren();const caption=$('overview-chart-caption');if(points.length<2){caption.textContent='Not enough recent history for a trend chart.';return;}
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 640 92');svg.setAttribute('role','img');svg.setAttribute('aria-label','Classified RWA daily snapshot volume trend');const max=Math.max(...points.map(p=>p.v),1),min=Math.min(...points.map(p=>p.v)),range=Math.max(max-min,max*.08);const coords=points.map((p,i)=>[8+i*624/(points.length-1),82-(p.v-min)/range*70]);const line=coords.map(([x,y],i)=>`${i?'L':'M'}${x} ${y}`).join(' ');for(const [d,cls] of [[line+' L632 90 L8 90 Z','overview-area'],[line,'overview-line']]){const path=document.createElementNS(ns,'path');path.setAttribute('d',d);path.setAttribute('class',cls);svg.append(path);}chart.append(svg);caption.textContent='Last 7 days · daily snapshots · coverage may vary';
 }
 document.querySelectorAll('.market-categories a').forEach(a=>a.addEventListener('click',()=>{const key=a.dataset.category?'category':'market';const select=document.querySelector(`[data-filter="${key}"]`);if(select){select.value=a.dataset[key];select.dispatchEvent(new Event('change'));}}));
 window.RWAOverview={mount};
})();
