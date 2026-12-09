import { chromium, devices } from 'playwright';
import assert from 'node:assert/strict';
import {unitNames} from '../assets/sbs/translations.js';
import {reportDate} from '../assets/sbs/archive-utils.js';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.woff':'font/woff'};
const root=process.cwd();
const server=createServer(async(req,res)=>{
  try{const path=resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
    if(!path.startsWith(root+'/')&&path!==root)throw Error('path');
    const file=path===root?resolve(root,'index.html'):path;
    res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream');res.end(await readFile(file));
  }catch{res.statusCode=404;res.end('not found');}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,args:['--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const fixtures=[
 ['leaflet.css',require.resolve('leaflet/dist/leaflet.css'),'text/css'],
 ['leaflet.js',require.resolve('leaflet/dist/leaflet.js'),'text/javascript'],
 ['turf.min.js',resolve(root,'node_modules/@turf/turf/turf.min.js'),'text/javascript'],
 ['leaflet-image.js',resolve(root,'node_modules/leaflet-image/leaflet-image.js'),'text/javascript']
];
const errors=[];
try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  page.on('pageerror',e=>{errors.push(e.message);console.error('Browser pageerror:',e.message)});
  page.on('console',m=>{if(m.type()==='warning'||m.text().includes('Using CSS glass fallback'))console.log('Browser:',m.text())});
  await page.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin===url)return route.continue();
    const item=fixtures.find(([suffix])=>u.pathname.endsWith(suffix));
    if(item)return route.fulfill({path:item[1],contentType:item[2]});
    if(route.request().resourceType()==='image')return route.fulfill({status:200,contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lWQAAAAASUVORK5CYII=','base64')});
    return route.fulfill({status:200,body:''});
  });
  await page.goto(url+'/?embed=1');
  assert.equal(await page.evaluate(()=>typeof window.mgrs?.forward),'function','local MGRS library must load');
  await page.waitForFunction(()=>/^\d{4}-\d{2}-\d{2}$/.test(document.querySelector('#current-date').textContent),{},{timeout:30000});
  await page.waitForFunction(()=>document.querySelector('#workspace-shell')&&document.querySelector('#workspace-pane'));
  assert.equal(await page.locator('#workspace-shell #sidebar').count(),1);
  assert.equal(await page.locator('.top-panel .control-panel').count(),1);
  await page.locator('#open-calendar').click();
  await page.waitForFunction(()=>document.querySelector('#calendar-popup').dataset.motion==='open',{},{timeout:15000});
  assert.equal(await page.locator('#calendar-popup').getAttribute('data-popup-mode'),'workspace');
  assert.equal(await page.locator('#workspace-pane > #calendar-popup').count(),1);
  assert.equal(await page.locator('#calendar-popup > canvas').count(),0);
  const frame=await page.locator('#workspace-pane').boundingBox();
  const calendarBox=await page.locator('#calendar-popup').boundingBox();
  assert.ok(Math.abs(frame.x-calendarBox.x)<2&&Math.abs(frame.y-calendarBox.y)<2,'calendar must be flush with shared frame');
  assert.equal(await page.locator('.cal-day').count(),42);
  assert.equal(await page.locator('input[type=date]').count(),0);
  assert.ok(await page.locator('.cal-day.available').count()>0);
  await page.locator('#cal-month-label').click();assert.ok(await page.locator('.cal-month-option').count()>0);
  await page.locator('.cal-month-option').last().click();assert.equal(await page.locator('.cal-day').count(),42);
  const day=page.locator('.cal-day.available').first();const date=await day.getAttribute('data-date');
  await day.click();await page.waitForFunction(d=>document.querySelector('#current-date').textContent===d,date);
  assert.equal(await page.locator('#calendar-popup').isVisible(),true);
  await page.locator('#close-calendar').click();
  await page.locator('#calendar-popup').waitFor({state:'hidden'});
  // Track actual rendered panel count through the entire transition, not just classes at the end.
  await page.evaluate(()=>{
    const ids=['geo-panel','update-panel','info-panel','basemap-panel','ruler-panel','draw-panel','calendar-popup'];
    window.motionTrace=[];
    const sample=()=>window.motionTrace.push(ids.filter(id=>getComputedStyle(document.getElementById(id)).display!=='none'));
    window.panelPhases=[];
    window.addEventListener('kalyna-panel-phase',e=>{
      sample();
      window.panelPhases.push({...e.detail,visible:window.motionTrace.at(-1)});
    });
    window.motionObserver=new MutationObserver(sample);
    for(const id of ids)window.motionObserver.observe(document.getElementById(id),{attributes:true,attributeFilter:['class','data-motion']});
    sample();
  });
  await page.locator('#btn-geo').click();
  await page.waitForFunction(()=>document.getElementById('geo-panel').dataset.motion==='open');
  // Read phase and both rendered boxes in one browser task, immediately after requesting a switch.
  // Separate Playwright round trips can straddle a real spring's completion.
  const initialSwitch=await page.evaluate(()=>{
    const old=document.getElementById('geo-panel'),next=document.getElementById('update-panel');
    document.getElementById('btn-updates').click();
    return {oldPhase:old.dataset.motion,oldVisible:getComputedStyle(old).display!=='none',nextVisible:getComputedStyle(next).display!=='none'};
  });
  assert.deepEqual(initialSwitch,{oldPhase:'closing',oldVisible:true,nextVisible:false});
  await page.waitForFunction(()=>document.getElementById('update-panel').dataset.motion==='open');
  assert.equal(await page.locator('#geo-panel').isVisible(),false);
  assert.equal(await page.locator('#update-panel').getAttribute('data-popup-mode'),'workspace');
  assert.equal(await page.locator('#workspace-pane > #update-panel').count(),1);
  assert.equal(await page.locator('#update-panel > canvas').count(),0);
  const switchedFrame=await page.locator('#workspace-pane').boundingBox();
  assert.deepEqual(switchedFrame,frame,'desktop workspace frame must stay in place across tools');
  // While one panel is closing, the last requested destination wins.
  await page.evaluate(()=>{
    document.getElementById('btn-geo').click();
    document.getElementById('btn-info').click();
    document.getElementById('btn-basemap').click();
  });
  await page.waitForFunction(()=>document.getElementById('basemap-panel').dataset.motion==='open');
  assert.equal(await page.locator('#geo-panel').isVisible(),false);
  assert.equal(await page.locator('#info-panel').isVisible(),false);
  const trace=await page.evaluate(()=>{window.motionObserver.disconnect();return {samples:window.motionTrace,phases:window.panelPhases}});
  assert.ok(trace.samples.every(v=>v.length<=1),'panels must never overlap: '+JSON.stringify(trace.samples));
  const oldClosed=trace.phases.findIndex(e=>e.id==='geo-panel'&&e.phase==='closed');
  const nextOpening=trace.phases.findIndex(e=>e.id==='update-panel'&&e.phase==='opening');
  assert.ok(oldClosed>=0&&nextOpening>oldClosed,'serial close/open order: '+JSON.stringify(trace.phases));
  console.log('Shared workspace and serial switching verified');
  await page.locator('#btn-basemap').click();
  await page.waitForFunction(()=>document.getElementById('basemap-panel').dataset.motion==='closed');
  await page.locator('#btn-updates').click();
  const updates=page.locator('.update-item');assert.ok(await updates.count()>0);
  await updates.first().click();assert.equal(await page.locator('.update-lens').count(),1);
  assert.ok(await page.locator('#update-list').evaluate(el=>el.scrollHeight>el.clientHeight));
  assert.ok(await page.locator('#update-list').evaluate(el=>{el.scrollTop=100;return el.scrollTop>0}));
  await page.locator('#btn-basemap').click();
  await page.locator('.bm-item[data-key=standard]').click();
  assert.equal(await page.locator('.bm-item[data-key=standard]').getAttribute('aria-checked'),'true');
  await page.locator('.bm-item[data-key=satellite]').click();
  await page.locator('.bm-grid[data-lens-ready]').waitFor();
  assert.equal(await page.locator('.bm-grid .segment-lens').count(),1);
  assert.equal(await page.locator('.bm-grid canvas').count(),0);
  const from=await page.locator('.bm-item[data-key=satellite]').boundingBox(),to=await page.locator('.bm-item[data-key=topo]').boundingBox();
  await page.mouse.move(from.x+from.width/2,from.y+from.height/2);
  await page.mouse.down();
  await page.mouse.move(to.x+to.width/2,to.y+to.height/2,{steps:8});
  assert.equal(await page.locator('.bm-thumb-topo').evaluate(el=>getComputedStyle(el).opacity),'1');
  await page.mouse.up();
  assert.equal(await page.locator('.bm-item[data-key=topo]').getAttribute('aria-checked'),'true');
  await page.locator('#btn-geo').click();
  await page.waitForFunction(()=>document.getElementById('geo-panel').dataset.motion==='open');
  await page.locator('#geo-input').fill('invalid');
  assert.equal(await page.locator('#geo-input').inputValue(),'invalid');
  await page.locator('#geo-go').click();
  assert.equal(await page.locator('#geo-input').getAttribute('aria-invalid'),'true');
  await page.locator('#geo-input').fill('');
  assert.equal(await page.locator('#geo-input').inputValue(),'');
  await page.waitForFunction(()=>!document.getElementById('geo-input').hasAttribute('aria-invalid'));
  await page.locator('#btn-draw').click();
  await page.waitForFunction(()=>document.querySelector('#draw-panel').dataset.motion==='open');
  assert.equal(await page.locator('#draw-panel').getAttribute('data-popup-mode'),'workspace');
  assert.equal(await page.locator('#draw-panel').evaluate(el=>getComputedStyle(el).overflowY),'hidden');
  assert.equal(await page.locator('#draw-panel .panel-scroll').count(),1);
  await page.locator('.draw-tool[data-tool=line]').click();assert.equal(await page.locator('.draw-tool[data-tool=line]').getAttribute('aria-checked'),'true');
  await page.locator('#draw-colors button').nth(3).click();assert.equal(await page.locator('#draw-colors button').nth(3).getAttribute('aria-checked'),'true');
  await page.locator('#draw-weight').focus();await page.keyboard.press('End');
  await page.waitForFunction(()=>document.querySelector('#draw-weight-val').textContent==='12');
  await page.waitForFunction(()=>Number(getComputedStyle(document.querySelector('#draw-range-host')).getPropertyValue('--fraction'))>.98);
  await page.keyboard.press('Escape');
  await page.locator('#btn-info').click();
  await page.locator('.info-row').first().waitFor({state:'visible',timeout:30000});
  await page.locator('[data-stats-view=sbs]').click();
  await page.locator('.sbs-table tbody tr').first().waitFor({state:'visible',timeout:15000});
  assert.equal(await page.locator('#sbs-scope .sbs-unit').count(),13);
  assert.equal(await page.locator('.sbs-table tbody tr').count(),28);
  assert.equal(await page.locator('#sbs-content').getAttribute('data-cache-mode'),'local','both unavailable remote caches must fall back to local archive');
  assert.equal(await page.locator('[data-stats-view=sbs]').innerText(),'无人系统部队');
  assert.equal(await page.locator('#sbs-selected-unit').innerText(),'全部单位');
  assert.equal(await page.locator('#sbs-period-toggle .sbs-picker-icon').count(),0);
  assert.equal(await page.locator('#sbs-selected-icon.sbs-usf-mark').count(),1);
  assert.equal(await page.locator('[data-unit=all] .sbs-usf-mark').count(),1);
  assert.equal(await page.locator('#sbs-period-toggle').getAttribute('aria-expanded'),'false');
  assert.equal(await page.locator('#sbs-unit-toggle').getAttribute('aria-expanded'),'false');
  assert.equal(await page.locator('#sbs-scope').isVisible(),false);
  assert.match(await page.locator('#sbs-period-label').innerText(),/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  const initialClock=await page.locator('#sbs-period-label').innerText();
  await page.waitForFunction(before=>document.getElementById('sbs-period-label').textContent!==before,initialClock,{timeout:5000});
  assert.match(await page.locator('#sbs-period-caption').innerText(),/北京时间/);
  assert.match(await page.locator('.sbs-table').innerText(),/Geran及 Gerbera 无人机/);
  await page.locator('#sbs-period-toggle').click();
  await page.locator('#sbs-period-menu').waitFor({state:'visible'});
  await page.waitForFunction(()=>getComputedStyle(document.getElementById('sbs-period-menu')).opacity==='1');
  assert.equal(await page.locator('#sbs-last-update').innerText(),'—');
  assert.equal(await page.locator('#sbs-time-picker canvas').count(),0,'nested canvas must not obscure labels or add overflow');
  assert.ok(await page.locator('#sbs-period-label').isVisible());
  assert.equal(await page.locator('#sbs-content').evaluate(e=>getComputedStyle(e).scrollbarWidth),'none');
  assert.ok(await page.locator('#sbs-content').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'statistics should not overflow horizontally');
  assert.ok(await page.locator('#sbs-period-menu').evaluate(e=>getComputedStyle(e).overflowY==='visible'),'menu has no independent scroll area');
  await page.locator('#sbs-unit-toggle').click();
  await page.locator('#sbs-period-menu').waitFor({state:'hidden'});
  await page.locator('#sbs-scope').waitFor({state:'visible'});
  await page.waitForFunction(()=>getComputedStyle(document.getElementById('sbs-scope')).opacity==='1');
  assert.equal(await page.locator('#sbs-unit-picker canvas').count(),0);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#sbs-unit-toggle').getAttribute('aria-expanded'),'false');
  assert.equal(await page.locator('#sbs-scope').getAttribute('hidden'),null,'closing menu stays mounted during shrink');
  await page.locator('#sbs-scope').waitFor({state:'hidden'});

  await page.locator('#sbs-period-toggle').click();
  await page.locator('[data-period=yesterday]').click();
  assert.match(await page.locator('.sbs-empty').innerText(),/不代表数值为零/);
  await page.locator('#sbs-period-toggle').click();
  await page.locator('[data-period="month:2026-11"]').click();
  await page.locator('.sbs-table').waitFor({state:'visible'});
  assert.equal(await page.locator('#sbs-period-label').innerText(),'2026年11月');
  assert.match(await page.locator('.sbs-range-gap').innerText(),/1 \/ 30 天/);
  await page.locator('#sbs-period-toggle').click();
  await page.locator('[data-period="month:2026-10"]').click();
  await page.locator('.sbs-table').waitFor({state:'visible'});
  assert.equal(await page.locator('.sbs-table tbody tr').count(),43);
  assert.equal(await page.locator('.sbs-range-gap').count(),0);
  assert.equal(await page.locator('.sbs-usf-card').isVisible(),true);
  assert.ok(await page.locator('#sbs-usf-card').evaluate(e=>e.previousElementSibling.classList.contains('sbs-metrics')&&e.nextElementSibling.matches('table.sbs-table')),'card goes after summary metrics and before detail table');
  assert.ok(await page.locator('#sbs-exports').evaluate(e=>e===e.parentElement.lastElementChild),'exports are the last element');
  await page.waitForFunction(()=>!document.getElementById('sbs-report').hasAttribute('data-counting'));
  assert.ok(await page.locator('#sbs-report [data-count-target]').evaluateAll(els=>els.length>0&&els.every(e=>e.textContent===Number(e.dataset.countTarget).toLocaleString('zh-CN'))),'animation reaches exact target');
  await page.locator('#sbs-period-toggle').click();
  await page.locator('[data-period="month:2026-11"]').click();
  await page.locator('#sbs-period-toggle').click();
  await page.locator('[data-period="month:2026-10"]').evaluate(e=>{e.click();const report=document.getElementById('sbs-report');if(!report.hasAttribute('data-counting')&&!matchMedia('(prefers-reduced-motion: reduce)').matches)throw Error('count animation did not start');if(!matchMedia('(prefers-reduced-motion: reduce)').matches&&report.querySelector('[data-count-target]').textContent!=='0')throw Error('count did not start at zero');});
  await page.waitForFunction(()=>!document.getElementById('sbs-report').hasAttribute('data-counting'));
  const csv=page.waitForEvent('download');
  await page.getByRole('button',{name:'导出 CSV',exact:true}).click();
  assert.match((await csv).suggestedFilename(),/\.csv$/);
  await page.locator('#sbs-period-toggle').click();
  await page.locator('[data-period=latest]').click();
  await page.locator('#sbs-unit-toggle').click();
  await page.locator('[data-unit=rarog]').click();
  assert.equal(await page.locator('#sbs-selected-unit').innerText(),unitNames.rarog);
  assert.match(await page.locator('.sbs-empty').innerText(),/尚无已核验/);
  assert.equal(await page.locator('.sbs-empty a').getAttribute('href'),'https://sbs-group.army/en/subdivision/rarog/');
  // Mock a published cache, not the upstream service. The independent unit must render only its own snapshot.
  const scope='nemesis',reportDay=reportDate(),fake={scope,period:'latest',from:reportDay,to:reportDay,date:reportDay,status:'official-period-snapshot',sourceUpdatedAt:new Date().toISOString(),source:'https://sbs-group.army/api/public/statistics/test',summary:{hit:7,destroyed:0,personnel:0,killed:0,wounded:0,strike:0,recon:0},rows:[['class_1',7,0]]};
  await page.route('https://stats.kalyna.homes/periods.json?scope=nemesis',route=>route.fulfill({json:{schema:1,scope,periods:[fake],available:['latest']},headers:{'Access-Control-Allow-Origin':'*'}}));
  let hiddenRequests=0;
  await page.route('https://stats.kalyna.homes/periods.json?scope=1-cus',route=>{hiddenRequests++;return route.abort();});
  await page.locator('#sbs-unit-toggle').click();
  await page.locator('[data-unit=nemesis]').click();
  await page.locator('.sbs-table tbody tr').first().waitFor({state:'visible'});
  assert.equal(await page.locator('#sbs-selected-unit').innerText(),unitNames.nemesis);
  assert.equal(await page.locator('.sbs-table tbody tr').count(),1);
  await page.waitForFunction(()=>!document.getElementById('sbs-report').hasAttribute('data-counting'));
  assert.match(await page.locator('.sbs-table tbody tr').innerText(),/7/);
  await page.locator('#sbs-unit-toggle').click();
  await page.locator('[data-unit="1-cus"]').click();
  assert.match(await page.locator('.sbs-empty').innerText(),/不代表数值为零/);
  assert.equal(await page.locator('.sbs-table').count(),0);
  assert.equal(hiddenRequests,0);
  await page.locator('#sbs-unit-toggle').click();
  await page.locator('[data-unit=all]').click();
  await page.locator('.sbs-table').waitFor({state:'visible'});
  await page.locator('[data-stats-view=territory]').click();
  assert.ok(await page.locator('.info-row').first().isVisible());
  await page.waitForFunction(()=>document.getElementById('info-panel').dataset.motion==='open');
  const empty=await page.evaluate(()=>{
    for(let y=120;y<innerHeight-100;y+=30)for(let x=innerWidth-70;x>innerWidth/2;x-=30){
      const el=document.elementFromPoint(x,y);if(el?.closest('#map')&&!el.closest('.leaflet-control,.leaflet-popup,.leaflet-marker-icon,.leaflet-note'))return {x,y};
    }return null;
  });
  assert.ok(empty);await page.mouse.click(empty.x,empty.y);
  await page.waitForFunction(()=>document.getElementById('info-panel').dataset.motion==='closed');
  await page.setViewportSize({width:375,height:812});
  await page.locator('#open-calendar').click();
  await page.waitForFunction(()=>document.getElementById('calendar-popup').dataset.motion==='open');
  const r=await page.locator('#calendar-popup').boundingBox();assert.ok(r.x>=0&&r.x+r.width<=376&&r.y>=0&&r.y+r.height<=813);
  await page.close();
  const {defaultBrowserType,...mobileOptions}=devices['iPhone 13'];
  const mobile=await browser.newPage(mobileOptions);
  mobile.on('pageerror',e=>{errors.push(e.message);console.error('Mobile pageerror:',e.message)});
  let hubBannerRequested=false;
  await mobile.route('**/*',async route=>{
    if(route.request().url().includes('/assets/hub-banner.js'))hubBannerRequested=true;
    const u=new URL(route.request().url());if(u.origin===url)return route.continue();
    const item=fixtures.find(([suffix])=>u.pathname.endsWith(suffix));if(item)return route.fulfill({path:item[1],contentType:item[2]});
    if(route.request().resourceType()==='image')return route.fulfill({status:200,contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lWQAAAAASUVORK5CYII=','base64')});
    return route.fulfill({status:200,body:''});
  });
  await mobile.goto(url+'/');
  await mobile.waitForFunction(()=>/^\d{4}-\d{2}-\d{2}$/.test(document.querySelector('#current-date').textContent),{},{timeout:30000});
  const checkBounds=async(sel)=>{if(sel.startsWith('#')&&sel!=='#sidebar')await mobile.waitForFunction(id=>document.getElementById(id)?.dataset.motion==='open',sel.slice(1));const r=await mobile.locator(sel).boundingBox(),v=mobile.viewportSize();assert.ok(r&&r.x>=-1&&r.y>=-1&&r.x+r.width<=v.width+1&&r.y+r.height<=v.height+1,sel+' out of viewport '+JSON.stringify(r));};
  for(const sel of ['.logo-bar','.control-panel','#sidebar'])await checkBounds(sel);
  assert.equal(await mobile.locator('#sidebar .dock-label:visible').count(),7);
  const rail=await mobile.locator('#sidebar').boundingBox(),timeline=await mobile.locator('.control-panel').boundingBox();
  assert.ok(rail.height>rail.width&&rail.x<20);
  const header=await mobile.locator('.top-panel').boundingBox();
  assert.ok(Math.abs(rail.y-(header.y+header.height))<2,'rail must connect to header');
  assert.equal(hubBannerRequested,false,'no automatic update banner on mobile');
  assert.equal(await mobile.locator('.leaflet-control-scale').count(),0);
  assert.equal(await mobile.locator('.leaflet-control-attribution').evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
  assert.ok(timeline.y<header.y+header.height,'date controls must be inside the header');
  await mobile.locator('#open-calendar').tap();await checkBounds('#calendar-popup');
  await mobile.locator('#close-calendar').tap();
  await mobile.locator('#btn-geo').tap();await checkBounds('#geo-panel');
  // Emulated Chromium has no OS keyboard: drive the real visualViewport resize
  // listener with a synthetic occlusion, then restore it. Physical iOS/Android
  // still needs visual acceptance.
  await mobile.locator('#geo-input').tap();
  const beforeGeo=await mobile.locator('#geo-panel').boundingBox();
  await mobile.evaluate(()=>{
    const vv=window.visualViewport;Object.defineProperty(vv,'height',{configurable:true,value:innerHeight-280});vv.dispatchEvent(new Event('resize'));
  });
  await mobile.waitForFunction(()=>document.body.classList.contains('keyboard-open'));

  const keyboardGeo=await mobile.locator('#geo-panel').boundingBox();
  assert.ok(keyboardGeo.y+keyboardGeo.height<=mobile.viewportSize().height-270);
  // The keyboard layout is applied on a viewport frame; the chrome fades asynchronously.
  // Wait for the real final state, not a fixed delay or a relaxed opacity threshold.
  await mobile.waitForFunction(()=>{
    const rail=document.getElementById('sidebar'),header=document.querySelector('.top-panel');
    return getComputedStyle(rail).opacity==='0'&&getComputedStyle(rail).visibility==='hidden'&&rail.inert&&getComputedStyle(header).opacity==='0'&&header.inert;
  });
  assert.equal(await mobile.locator('#sidebar').evaluate(el=>getComputedStyle(el).opacity),'0');
  await mobile.evaluate(()=>{const vv=window.visualViewport;delete vv.height;document.getElementById('geo-input').blur();vv.dispatchEvent(new Event('resize'));});
  await mobile.waitForFunction(()=>!document.body.classList.contains('keyboard-open'));
  await mobile.waitForFunction(()=>!document.getElementById('geo-panel').hasAttribute('data-keyboard-motion'));
  const restored=await mobile.locator('#geo-panel').boundingBox();
  assert.ok(Math.abs(restored.x-beforeGeo.x)<2&&Math.abs(restored.y-beforeGeo.y)<2);
  await mobile.waitForFunction(()=>getComputedStyle(document.getElementById('sidebar')).opacity==='1');
  await mobile.locator('#close-geo-panel').tap();
  await mobile.locator('#btn-basemap').tap();await checkBounds('#basemap-panel');
  assert.equal(await mobile.locator('#basemap-panel').getAttribute('data-popup-mode'),'workspace');
  assert.equal(await mobile.locator('#workspace-pane > #basemap-panel').count(),1);
  const cdp=await mobile.context().newCDPSession(mobile);
  const touch=async(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y,id:1}]});
  const drag=async(from,to)=>{
    const a=await mobile.locator(from).boundingBox(),b=await mobile.locator(to).boundingBox();assert.ok(a&&b);
    const x=a.x+a.width/2,y=a.y+a.height/2,x2=b.x+b.width/2,y2=b.y+b.height/2;
    await touch('touchStart',x,y);
    for(let i=1;i<=8;i++)await touch('touchMove',x+(x2-x)*i/8,y+(y2-y)*i/8);
    await touch('touchEnd',x2,y2);
  };
  await mobile.locator('.bm-item[data-key=standard]').tap();
  await drag('.bm-item[data-key=standard]','.bm-item[data-key=topo]');
  assert.equal(await mobile.locator('.bm-item[data-key=topo]').getAttribute('aria-checked'),'true','touch drag selects another tab');
  const blank=await mobile.evaluate(()=>{
    for(let y=innerHeight-110;y>100;y-=20)for(let x=innerWidth-25;x>80;x-=20){
      const el=document.elementFromPoint(x,y);if(el?.closest('#map')&&!el.closest('.leaflet-control,.leaflet-popup,.leaflet-marker-icon,.leaflet-note'))return {x,y};
    }return null;
  });
  assert.ok(blank);await mobile.touchscreen.tap(blank.x,blank.y);
  await mobile.waitForFunction(()=>document.getElementById('basemap-panel').dataset.motion==='closed');
  await mobile.locator('#btn-draw').tap();await checkBounds('#draw-panel');
  assert.equal(await mobile.locator('#touch-pan').getAttribute('aria-pressed'),'true');
  assert.equal(await mobile.locator('#draw-weight').evaluate(el=>getComputedStyle(el).opacity),'0');
  assert.ok(await mobile.locator('.draw-toolbar').isVisible());
  assert.equal(await mobile.locator('.mobile-draw-switch').evaluate(el=>el.nextElementSibling.className),'draw-actions');
  await mobile.locator('#touch-draw').tap();assert.equal(await mobile.locator('#touch-draw').getAttribute('aria-pressed'),'true');
  assert.equal(await mobile.locator('.draw-toolbar').isVisible(),false);
  assert.ok(await mobile.locator('#draw-undo').isVisible());
  assert.equal(await mobile.locator('#map').evaluate(el=>el.classList.contains('touch-ink')),true);
  // Pick a genuinely unobstructed strip of map after the sheet has settled.
  await mobile.waitForFunction(()=>{const r=document.querySelector('#draw-panel').getBoundingClientRect();return r.height>40&&r.bottom<innerHeight-50;});
  const points=await mobile.evaluate(()=>{
    const hit=(x,y)=>{const e=document.elementFromPoint(x,y);return !!e?.closest('#map')&&!e.closest('.leaflet-control,.leaflet-popup,.leaflet-note');};
    const w=innerWidth,h=innerHeight;
    for(let y=90;y<h-80;y+=12)for(let x=20;x<w-65;x+=12)if(hit(x,y)&&hit(x+45,y+20))return [x,y,x+45,y+20];
    return null;
  });
  assert.ok(points,'drawing sheet must leave usable map space');
  const [x,y,x2,y2]=points;
  const count=await mobile.evaluate(()=>shapes.length);
  await touch('touchStart',x,y);
  await mobile.waitForFunction(()=>drawing&&!!tempLayer,{}, {timeout:5000});
  await touch('touchMove',x2,y2);await touch('touchEnd',x2,y2);
  await mobile.waitForFunction(n=>shapes.length>n,count,{timeout:5000});
  await mobile.locator('#touch-pan').tap();assert.equal(await mobile.locator('#map').evaluate(el=>el.classList.contains('touch-ink')),false);
  assert.ok(await mobile.locator('.draw-toolbar').isVisible());
  await mobile.locator('#close-draw-panel').tap();
  await mobile.setViewportSize({width:320,height:568});for(const sel of ['.logo-bar','.control-panel','#sidebar'])await checkBounds(sel);
  await mobile.locator('#open-calendar').tap();await checkBounds('#calendar-popup');await mobile.locator('#close-calendar').tap();
  await mobile.setViewportSize({width:844,height:390});for(const sel of ['.logo-bar','.control-panel','#sidebar'])await checkBounds(sel);
  await mobile.locator('#btn-draw').tap();await checkBounds('#draw-panel');await mobile.locator('#close-draw-panel').tap();
  assert.deepEqual(errors,[]);
  console.log('Browser smoke passed: desktop, iPhone touch, drawing, 320px portrait and landscape bounds');
}finally{await browser.close();await new Promise(r=>server.close(r));}
