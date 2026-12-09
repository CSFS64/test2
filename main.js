/* ===================== 基础引用与状态 ===================== */
const currentDateEl = document.getElementById('current-date');
const datePicker     = document.getElementById('date-picker');
const calendarPopup  = document.getElementById('calendar-popup');

let latestDate = null;          // 最新可用日期（UTC 零点）
let currentLayer = null;        // 当前地图图层
let availableDates = [];        // Date[]（保留用）
let availableDateStrs = [];     // "YYYY-MM-DD" 字符串数组（用于相邻跳转）
let serverLatestStr = null;     // 来自 latest.json 的 YYYY-MM-DD
const LATEST_SEEN_KEY = 'kalyna_latest_seen_date_v1';

/* ===================== 地图初始化 ===================== */
const map = L.map('map', { tap: false, zoomControl: false, preferCanvas: true }).setView([48.6, 37.9], 10);
window.map = map;
// 共享 Canvas 渲染器
const vecRenderer = L.canvas({ padding: 0.5 });

/* ===================== 底图切换（🛠️） ===================== */
// 1) 定义底图集合（无需密钥）
const BASEMAPS = {
  standard: L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    crossOrigin: true,
    attribution: '© OpenStreetMap contributors'
  }),
  topo: L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
    maxZoom: 17,
    crossOrigin: true,
    attribution: '© OpenTopoMap (CC-BY-SA), © OSM contributors'
  }),
  satellite: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19,
    crossOrigin: true,
    attribution: 'Tiles © Esri'
  })
};

// 2) 保持一个指针到当前底图层
let baseLayer = null;

// 3) 注记覆盖层（你已有的那层，确保始终在上）
const labelsOverlay = L.tileLayer(
  'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
  { pane: 'overlayPane', crossOrigin: true, attribution: 'Labels © Esri' }
);

// 4) 切换函数
function setBasemap(key){
  const next = BASEMAPS[key];
  if (!next) return;

  // 换底图
  if (baseLayer !== next) { if (baseLayer) map.removeLayer(baseLayer); baseLayer = next.addTo(map); }

  // 确保注记覆盖层在上方（如果你希望某些底图不要注记，可在这里按需控制）
  if (!map.hasLayer(labelsOverlay)) labelsOverlay.addTo(map);

  // 更新 UI 选中态
  document.querySelectorAll('#basemap-panel .bm-item').forEach(el => el.classList.remove('selected'));
  const sel = document.querySelector(`#basemap-panel .bm-item[data-key="${key}"]`);
  if (sel) sel.classList.add('selected');
  document.querySelectorAll('#basemap-panel .bm-item').forEach(el => el.setAttribute('aria-pressed', String(el === sel)));
}

// 5) 初始化：把你原来的底图替换成我们管理的 baseLayer
//    先不要直接 addTo(map) 旧的那条 Esri 影像，在这里统一设定默认（比如 satellite）
if (baseLayer) map.removeLayer(baseLayer);
setBasemap('satellite'); // 默认影像

// 6) 构建面板 DOM（示例结构，配合你的 CSS）
const toolIcon = document.querySelector('.icon-group .icon.tools'); // 🛠️按钮，请给它加上 .tools 类
let basemapPanel = document.getElementById('basemap-panel');
if (!basemapPanel) {
  basemapPanel = document.createElement('div');
  basemapPanel.id = 'basemap-panel';
  basemapPanel.className = 'panel hidden'; // 复用你的面板通用样式
  basemapPanel.innerHTML = `
    <div class="panel-header">
      <div class="panel-title">底图设置</div>
      <button id="close-basemap" class="close-btn" aria-label="关闭" title="关闭"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
    </div>
    <div class="panel-body">
      <div class="section-title">地图样式</div>
      <div class="bm-grid" data-liquid-segment data-glass-host role="radiogroup" aria-label="地图样式">
        <button type="button" class="bm-item" data-key="standard" title="标准" aria-label="标准">
          <div class="bm-thumb bm-thumb-standard"></div>
          <div class="bm-label">标准</div></button>
        <button type="button" class="bm-item" data-key="topo" title="地形" aria-label="地形">
          <div class="bm-thumb bm-thumb-topo"></div>
          <div class="bm-label">地形</div></button>
        <button type="button" class="bm-item" data-key="satellite" title="卫星" aria-label="卫星">
          <div class="bm-thumb bm-thumb-sat"></div>
          <div class="bm-label">卫星</div></button>
      </div>
    </div>
  `;
  document.body.appendChild(basemapPanel);
  setBasemap('satellite');

  // 简单交互绑定

  basemapPanel.querySelectorAll('.bm-item').forEach(el => {
    el.addEventListener('click', () => setBasemap(el.dataset.key));
    // Native button and shared radio keyboard handling.
  });
}

// Desktop keeps its scale; phone layout does not mount the Leaflet scale at all.
const mobileUI=matchMedia('(max-width: 700px), (pointer: coarse) and (max-width: 1024px)');
const mapScale=L.control.scale({position:'bottomleft',imperial:true,metric:true,maxWidth:100,updateWhenIdle:true});
let scaleMounted=false;
function syncMapScale(){
  if(mobileUI.matches&&scaleMounted){mapScale.remove();scaleMounted=false}
  if(!mobileUI.matches&&!scaleMounted){mapScale.addTo(map);scaleMounted=true}
}
mobileUI.addEventListener('change',syncMapScale);syncMapScale();

/* ===================== 日期工具（统一使用 UTC） ===================== */
function formatDate(date) {
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = date.getUTCFullYear();
  return `${yyyy}-${mm}-${dd}`; // YYYY-MM-DD
}
function parseDate(str) {
  const [yyyy, mm, dd] = str.split('-');
  return new Date(Date.UTC(Number(yyyy), Number(mm) - 1, Number(dd)));
}
function toIsoDate(date){
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth()+1).padStart(2,'0')}-${String(date.getUTCDate()).padStart(2,'0')}`;
}

/* ===================== 通用工具：无缓存 fetch JSON ===================== */
function fetchJsonNoCache(url) {
  const sep = url.includes('?') ? '&' : '?';
  const full = `${url}${sep}_=${Date.now()}`;
  return fetch(full, { cache: 'no-store' }).then(res => {
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  });
}

// 本地存储安全读写（防止隐身/禁用 localStorage 报错）
function safeGetLatestSeen() {
  try {
    return localStorage.getItem(LATEST_SEEN_KEY) || null;
  } catch {
    return null;
  }
}
function safeSetLatestSeen(dateStr) {
  try {
    localStorage.setItem(LATEST_SEEN_KEY, dateStr);
  } catch {
    // 忽略
  }
}

/* ===================== “新更新”提示（高亮 🔔 按钮） ===================== */
function setUpdateBadge(on) {
  const bell = document.getElementById('btn-updates');
  if (!bell) return;
  if (on) bell.classList.add('has-new-update');
  else bell.classList.remove('has-new-update');
}

/* ===================== 轻提示 ===================== */
let toastTimer;
function showMessage(msg, kind = 'info') {
  const el = document.getElementById('map-toast');
  if (!el) return;
  const type = ['info','success','error'].includes(kind) ? kind : 'info';
  el.dataset.kind = type;
  el.querySelector('.toast-text').textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), type === 'error' ? 5200 : 3000);
}

/* ===================== 加载某天前线图层 ===================== */
let frontlineRequest = 0;
let frontlineController = null;
async function loadDataForDate(dateStr) {
  const url = `data/frontline-${dateStr}.json`;

  const id = ++frontlineRequest;
  frontlineController?.abort();
  const controller = new AbortController();
  frontlineController = controller;
  return fetch(url, {signal:controller.signal})
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then(data => {
      if (id !== frontlineRequest) return false;
      if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features)) throw new Error('Invalid GeoJSON');
      const nextLayer = L.geoJSON(data, {
        renderer: vecRenderer,
        style: feature => {
          const name = feature.properties?.Name?.toLowerCase();
          if (name === 'dpr')       return { color: 'purple',   fillOpacity: 0.25, weight: 2   };
          if (name === 'red')       return { color: '#E60000',  fillOpacity: 0.2,  weight: 1.5 };
          if (name === 'lib')       return { color: '#00A2E8',  fillOpacity: 0.2,  weight: 1.5 };
          if (name === 'libed')       return { color: '#33CC00',  fillOpacity: 0.2,  weight: 1.5 };
          if (name === 'contested') return { color: 'white',    fillOpacity: 0.25, weight: 0   };
          return { color: 'black',  fillOpacity: 0.3 };
        }
      });
      nextLayer.addTo(map);
      if (currentLayer) map.removeLayer(currentLayer);
      currentLayer = nextLayer;
      return true;
    })
    .catch(err => {
      if (id === frontlineRequest && err.name !== 'AbortError') showMessage('无法加载该日期，已保留原地图','error');
      return false;
    });
}

/* Date state: commit only after successful rendering. */
let dateRequest = 0;
let loadedDateStr = null;
let requestedDateStr = null;
function validDateStr(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(parseDate(value).getTime()) && formatDate(parseDate(value)) === value;
}
async function loadAvailableDates() {
  const [latest, list] = await Promise.allSettled([
    fetchJsonNoCache('data/latest.json'), fetchJsonNoCache('data/available-dates.json')
  ]);
  const fileDates = list.status === 'fulfilled' && Array.isArray(list.value) ? list.value.filter(validDateStr) : [];
  const declared = latest.status === 'fulfilled' ? latest.value?.date : null;
  const candidates = (fileDates.length ? fileDates : updates.map(u => u.date)).filter(validDateStr).sort();
  serverLatestStr = validDateStr(declared) ? declared : candidates.at(-1) || null;
  if (!serverLatestStr) { showMessage('无法读取历史日期','error'); return; }
  latestDate = parseDate(serverLatestStr);
  availableDateStrs = [...new Set([...candidates, serverLatestStr])].filter(d => d <= serverLatestStr).sort();
  availableDates = availableDateStrs.map(parseDate);
  datePicker.dataset.min = availableDateStrs[0]; datePicker.dataset.max = serverLatestStr;
  const seen = safeGetLatestSeen();
  const initial = validDateStr(seen) && availableDateStrs.includes(seen) && seen < serverLatestStr ? seen : serverLatestStr;
  setUpdateBadge(initial !== serverLatestStr);
  const ok = await updateDate(parseDate(initial));
  if (!ok && initial !== serverLatestStr && !loadedDateStr && !requestedDateStr) await updateDate(latestDate);
}
async function updateDate(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return false;
  const formatted = formatDate(date);
  if (!validDateStr(formatted) || (serverLatestStr && formatted > serverLatestStr)) return false;
  const id = ++dateRequest;
  requestedDateStr = formatted;
  currentDateEl.setAttribute('aria-busy','true');
  syncDateControls();
  setSelectedUpdateItem(formatted,false);
  const ok = await loadDataForDate(formatted);
  if (id !== dateRequest) return false;
  requestedDateStr = null;
  currentDateEl.removeAttribute('aria-busy');
  if (!ok) { if (datePicker) datePicker.value = loadedDateStr || ''; setSelectedUpdateItem(loadedDateStr,false); syncDateControls(); return false; }
  loadedDateStr = formatted;
  if (currentDateEl) currentDateEl.textContent = formatted;
  if (datePicker) datePicker.value = formatted;
  setSelectedUpdateItem(formatted,false);
  if (!calendarPopup.classList.contains('hidden')) renderCalendar();
  syncDateControls();
  if (formatted === serverLatestStr) { safeSetLatestSeen(formatted); setUpdateBadge(false); }
  if (infoPanel && !infoPanel.classList.contains('hidden')) renderInfoPanel(formatted);
  return true;
}

/* ===================== 相邻“有更新”的日期跳转 ===================== */
function ensureAvailableDateStrsReady(){
  if (availableDateStrs && availableDateStrs.length) return;
  const fromUpdates = (typeof updates !== 'undefined' && Array.isArray(updates)) ? updates.map(u => u.date) : [];
  const addLatest   = latestDate ? [formatDate(latestDate)] : [];
  availableDateStrs = Array.from(new Set([...fromUpdates, ...addLatest])).sort();
}

function findAdjacentDate(currentStr, direction /* -1=前一天, +1=后一天 */){
  if (!availableDateStrs || availableDateStrs.length === 0) return null;

  const idx = availableDateStrs.indexOf(currentStr);
  if (idx !== -1) {
    const nextIdx = idx + direction;
    if (nextIdx >= 0 && nextIdx < availableDateStrs.length) {
      return availableDateStrs[nextIdx];
    }
    return null; // 已到边界
  }
  // 当前日不在表里：就近查找
  if (direction > 0) {
    for (let i = 0; i < availableDateStrs.length; i++) {
      if (availableDateStrs[i] > currentStr) return availableDateStrs[i];
    }
  } else {
    for (let i = availableDateStrs.length - 1; i >= 0; i--) {
      if (availableDateStrs[i] < currentStr) return availableDateStrs[i];
    }
  }
  return null;
}

/* 左右箭头（仅在相邻有更新的日期间跳转） */
const prevBtn = document.getElementById('prev-day');
const nextBtn = document.getElementById('next-day');

if (prevBtn) prevBtn.onclick = () => {
  ensureAvailableDateStrsReady();
  const cur  = requestedDateStr || loadedDateStr || currentDateEl.textContent.trim();
  const prev = findAdjacentDate(cur, -1);
  if (prev) updateDate(parseDate(prev));
  else showMessage('已经是最早一日');
};
if (nextBtn) nextBtn.onclick = () => {
  ensureAvailableDateStrsReady();
  const cur  = requestedDateStr || loadedDateStr || currentDateEl.textContent.trim();
  const next = findAdjacentDate(cur, +1);
  if (next) updateDate(parseDate(next));
  else showMessage('已经是最新一日');
};

/* ===================== 日历/今天/关闭 ===================== */
const openCalBtn   = document.getElementById('open-calendar');
const todayBtn     = document.getElementById('today-button');
const closeCalBtn  = document.getElementById('close-calendar');
const jumpLatestBtn= document.getElementById('jump-latest');
function syncDateControls(){
  const date = requestedDateStr || loadedDateStr;
  prevBtn.disabled = !date || !findAdjacentDate(date,-1);
  nextBtn.disabled = !date || !findAdjacentDate(date,1);
  jumpLatestBtn.disabled = !latestDate || date === serverLatestStr;
  openCalBtn.disabled = !latestDate;
  const state=document.getElementById('date-state');
  if(state){state.textContent=requestedDateStr?'加载中…':!loadedDateStr?'地图日期':loadedDateStr===serverLatestStr?'最新更新':'历史记录';state.dataset.status=requestedDateStr?'loading':loadedDateStr===serverLatestStr&&loadedDateStr?'latest':'history';}
}
syncDateControls();

// Custom calendar: UTC only, fixed 6-week layout, enabled dates come from the existing index.
let calendarMonth = '';
let calendarMonths = [];
const calGrid=document.getElementById('cal-grid');
const calMonths=document.getElementById('cal-months');
const calLabel=document.getElementById('cal-month-label');
const calPrev=document.getElementById('cal-prev'),calNext=document.getElementById('cal-next');
function setMonthMenu(open){
  calMonths.classList.toggle('hidden',!open);calGrid.classList.toggle('hidden',open);
  document.getElementById('cal-week').classList.toggle('hidden',open);calLabel.setAttribute('aria-expanded',String(open));
}
function openCalendarView(){
  calendarMonths=[...new Set(availableDateStrs.map(d=>d.slice(0,7)))];
  const preferred=(requestedDateStr||loadedDateStr||serverLatestStr||'').slice(0,7);
  calendarMonth=calendarMonths.includes(preferred)?preferred:calendarMonths.at(-1)||'';
  setMonthMenu(false);renderCalendar();
}
function renderCalendar(){
  if(!calendarMonth)return;
  const [year,month]=calendarMonth.split('-').map(Number);
  const idx=calendarMonths.indexOf(calendarMonth);
  calPrev.disabled=idx<=0;calNext.disabled=idx>=calendarMonths.length-1;
  calLabel.firstElementChild.textContent=year+' 年 '+month+' 月';
  const dates=new Set(availableDateStrs),first=new Date(Date.UTC(year,month-1,1)),start=(first.getUTCDay()+6)%7;
  const selected=requestedDateStr||loadedDateStr;
  const frag=document.createDocumentFragment();
  for(let i=0;i<42;i++){
    const date=new Date(Date.UTC(year,month-1,1+i-start)),key=formatDate(date);
    const day=document.createElement('button');day.type='button';day.className='cal-day';
    day.textContent=String(date.getUTCDate());day.dataset.date=key;day.setAttribute('aria-label',key);
    const same=date.getUTCMonth()===month-1,enabled=same&&dates.has(key);
    day.disabled=!enabled;day.classList.toggle('outside',!same);day.classList.toggle('available',enabled);
    day.setAttribute('aria-pressed',String(key===selected&&enabled));
    if(enabled)day.onclick=()=>{updateDate(parseDate(key));};
    frag.appendChild(day);
  }
  calGrid.replaceChildren(frag);
  const mf=document.createDocumentFragment();
  for(const key of calendarMonths.slice().reverse()){
    const btn=document.createElement('button');btn.type='button';btn.className='cal-month-option';btn.textContent=key.replace('-',' 年 ')+' 月';
    btn.setAttribute('aria-pressed',String(key===calendarMonth));
    btn.onclick=()=>{calendarMonth=key;setMonthMenu(false);renderCalendar();calLabel.focus({preventScroll:true});};mf.appendChild(btn);
  }
  calMonths.replaceChildren(mf);
}
function stepCalendarMonth(n){
  const next=calendarMonths[calendarMonths.indexOf(calendarMonth)+n];
  if(next){calendarMonth=next;setMonthMenu(false);renderCalendar();}
}
calPrev.onclick=()=>stepCalendarMonth(-1);calNext.onclick=()=>stepCalendarMonth(1);
calLabel.onclick=()=>setMonthMenu(calMonths.classList.contains('hidden'));
calGrid.addEventListener('keydown',e=>{
  const step={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[e.key];if(!step)return;
  const buttons=[...calGrid.children],i=buttons.indexOf(document.activeElement);if(i<0)return;
  e.preventDefault();for(let n=i+step;n>=0&&n<buttons.length;n+=Math.sign(step)){if(!buttons[n].disabled){buttons[n].focus();break;}}
});
if (todayBtn) {
  todayBtn.onclick = () => { if (latestDate) updateDate(latestDate); };
}
if (jumpLatestBtn) jumpLatestBtn.onclick = () => { if (latestDate) updateDate(latestDate); };

/* ===================== 更新面板（打开/关闭） ===================== */
const bellButton        = document.getElementById('btn-updates');
const updatePanel       = document.getElementById('update-panel');
const closeUpdatePanel  = document.getElementById('close-update-panel');
const updateList        = document.getElementById('update-list');

// ℹ️ 信息按钮
const infoIcon    = document.getElementById('btn-info');
const infoPanel   = document.getElementById('info-panel');
const closeInfoBtn= document.getElementById('close-info-panel');

// 🌐 经纬度搜索按钮与面板
const globeIcon   = document.getElementById('btn-geo');
const geoPanel    = document.getElementById('geo-panel');
const closeGeoBtn = document.getElementById('close-geo-panel');
const geoInput    = document.getElementById('geo-input');
const geoGoBtn    = document.getElementById('geo-go');

// ===== Trench 分片懒加载 + 仅视窗渲染 =====
// 依赖：Leaflet、turf（全局可用）
// 特性：每次打开显示加载遮罩；图层 attribution 仅在可见时显示；支持预览页自动打开

(() => {
  // === 外部配置（可选） ===
  // 预览页：在引入本文件前写 <script>window.TrenchConfig={autoShow:true}</script>
  const CFG = Object.assign({ autoShow: new URLSearchParams(location.search).get('autoShow') === '1' }, window.TrenchConfig || {});

  // === 配置 ===
  const CHUNK_URLS = [
    'data/trench_1.json',
    'data/trench_2.json',
    'data/trench_3.json',
  ];
  // 可选：{ "chunks":[{ "url":"data/trench_1.json", "bbox":[minX,minY,maxX,maxY] }, ... ] }
  const CHUNK_MANIFEST_URL = 'data/trench.manifest.json'; // 没有可留空或者指向不存在
  const RENDER_DELAY   = 120;   // ms 移动/缩放结束后延迟渲染
  const PREFETCH_PAD   = 0.15;  // 视窗判交放大边距
  const MIN_SPINNER_MS = 900;   // 遮罩最小显示时间

  // === 状态 ===
  let trenchVisible = false;
  let renderTimer = null;
  let trenchLayer = null;       // L.GeoJSON（Canvas）
  let manifest = null;          // { chunks: [{url, bbox}] } 可为空
  const chunkState = new Map(); // url -> { loaded, features, bbox }

  // === 工具 ===
  const looksJson = s => !!s && /^\s*[\[{]/.test(s);

  async function fetchJson(url) {
    const resp = await fetch(url, { cache: 'no-store' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${url}`);
    const text = await resp.text();
    if (!looksJson(text)) throw new Error(`Not JSON at ${url}`);
    return JSON.parse(text);
  }

  function featureStyle(f) {
    const color   = String(f?.properties?.color   || '#ffff8d').toLowerCase();
    const weight  = Number(f?.properties?.weight  ?? 2);
    const opacity = Number(f?.properties?.opacity ?? 1);
    return { color, weight, opacity };
    window.TrenchStyle = { featureStyle };
  }

  function ensureLayer() {
    if (!trenchLayer) {
      trenchLayer = L.geoJSON([], {
        renderer: L.canvas({ padding: 0.25 }),
        style: featureStyle,
        filter: f => ['LineString','MultiLineString','Polygon','MultiPolygon'].includes(f?.geometry?.type),
        attribution: 'Trench © Playfra · <a href="https://x.com/Playfra0" target="_blank" rel="noopener">Source</a>'
      });
      // 确保有 attribution 控件
      if (!document.querySelector('.leaflet-control-attribution')) {
        L.control.attribution({ prefix: false }).addTo(map);
      }
    }
    return trenchLayer;
  }

  function latLngBoundsFromBbox(b) {
    return L.latLngBounds([b[1], b[0]], [b[3], b[2]]);
  }

  function expandBounds(bounds, pad) {
    if (!pad) return bounds;
    const sw = bounds.getSouthWest();
    const ne = bounds.getNorthEast();
    const latPad = (ne.lat - sw.lat) * pad;
    const lngPad = (ne.lng - sw.lng) * pad;
    return L.latLngBounds(
      [sw.lat - latPad, sw.lng - lngPad],
      [ne.lat + latPad, ne.lng + lngPad]
    );
  }

  // 预处理：为要素计算 bbox，汇总 chunk bbox
  function preprocessChunk(url, fc) {
    if (fc.type !== 'FeatureCollection' || !Array.isArray(fc.features)) {
      throw new Error(`Chunk ${url} must be a FeatureCollection with features[]`);
    }
    let chunkBbox = null;
    for (const f of fc.features) {
      if (!f || !f.geometry) continue;
      try {
        f._bbox = turf.bbox(f); // [minX, minY, maxX, maxY]
        if (f._bbox) {
          if (!chunkBbox) chunkBbox = [...f._bbox];
          else {
            chunkBbox[0] = Math.min(chunkBbox[0], f._bbox[0]);
            chunkBbox[1] = Math.min(chunkBbox[1], f._bbox[1]);
            chunkBbox[2] = Math.max(chunkBbox[2], f._bbox[2]);
            chunkBbox[3] = Math.max(chunkBbox[3], f._bbox[3]);
          }
        }
      } catch {
        f._bbox = null; // 坏几何忽略
      }
    }
    return { features: fc.features, bbox: chunkBbox };
  }

  // 视窗内要素筛
  function visibleFeaturesInChunk(map, chunk) {
    const vb = expandBounds(map.getBounds(), PREFETCH_PAD);
    const out = [];
    for (const f of chunk.features) {
      if (!f || !f._bbox) continue;
      const fb = latLngBoundsFromBbox(f._bbox);
      if (vb.intersects(fb)) out.push(f);
    }
    return out;
  }

  // 渲染（首开 bug 修复：不再被 early-return 掐掉）
  function renderVisible() {
    const layer = ensureLayer();
    layer.clearLayers();

    for (const [, st] of chunkState) {
      if (!st.loaded || !Array.isArray(st.features)) continue;
      const vf = visibleFeaturesInChunk(map, st);
      if (vf.length) layer.addData({ type: 'FeatureCollection', features: vf });
    }
    if (!map.hasLayer(layer)) layer.addTo(map);
  }

  function scheduleRender() {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(renderVisible, RENDER_DELAY);
  }

  // 若有 manifest，先用 chunk bbox 粗判交
  function chunkMaybeNeeded(url) {
    if (!manifest) return true;
    const entry = manifest.chunks?.find(c => c.url === url && Array.isArray(c.bbox));
    if (!entry) return true;
    const vb = expandBounds(map.getBounds(), PREFETCH_PAD);
    const cb = latLngBoundsFromBbox(entry.bbox);
    return vb.intersects(cb);
  }

  // 懒加载：仅拉与视窗整体相交的分片
  async function ensureChunksForView() {
    const promises = [];
    for (const url of CHUNK_URLS) {
      const st = chunkState.get(url) || {};
      chunkState.set(url, st);

      if (st.loaded) continue;
      if (!chunkMaybeNeeded(url)) continue;

      st.loaded = 'pending';
      promises.push(
        fetchJson(url).then(fc => {
          const { features, bbox } = preprocessChunk(url, fc);
          st.features = features;
          st.bbox = st.bbox || bbox;
          st.loaded = true;
          console.log('[trench] chunk ready:', url, 'features:', features.length);
        }).catch(e => {
          st.loaded = false;
          console.error('[trench] failed to load chunk:', url, e);
        })
      );
    }
    if (promises.length) await Promise.all(promises);
  }

  // 加载 + 渲染
  async function loadAndRenderForView() {
    await ensureChunksForView();
    renderVisible();
  }

  // ===== 加载遮罩（每次打开都显示） =====
  let trenchLoadingEl = null;
  let trenchLoadingShownAt = 0;

  function ensureTrenchLoadingUI() {
    if (trenchLoadingEl) return trenchLoadingEl;
    const host = map.getContainer();
    const el = document.createElement('div');
    el.className = 'trench-loading hidden';
    el.innerHTML = `
      <div class="trench-loading__backdrop"></div>
      <div class="trench-loading__card">
        <div class="trench-loading__spinner" aria-hidden="true"></div>
        <div class="trench-loading__title">加载中…</div>
        <div class="trench-loading__sub">Playfra <span style="opacity:.7">(via X)</span></div>
      </div>
    `;
    const css = document.createElement('style');
    css.textContent = `
    .trench-loading{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;
      z-index:9999;pointer-events:none;opacity:0;transition:opacity .25s ease}
    .trench-loading.show{opacity:1}
    .trench-loading.hidden{display:none}
    .trench-loading__backdrop{position:absolute;inset:0;background:rgba(0,0,0,.35);backdrop-filter: blur(3px)}
    .trench-loading__card{position:relative;min-width:240px;max-width:min(90vw,380px);padding:16px 18px;border-radius:14px;
      background:rgba(15,18,25,.85);box-shadow:0 8px 26px rgba(0,0,0,.35);color:#e9eef5;text-align:center}
    .trench-loading__title{font:600 16px/1.25 ui-sans-serif,system-ui,Segoe UI,Roboto,Arial;margin-top:10px}
    .trench-loading__sub{font:500 12px/1.2 ui-sans-serif,system-ui,Segoe UI,Roboto,Arial;margin-top:6px;color:#c8d2de}
    .trench-loading__spinner{width:28px;height:28px;border:3px solid rgba(255,255,255,.25);border-top-color:#fff;border-radius:50%;
      margin:0 auto;animation:trenchSpin 1s linear infinite}
    @keyframes trenchSpin{to{transform:rotate(360deg)}}
    .trench-dim .leaflet-pane{filter: blur(1px) saturate(.95); opacity:.75; transition: filter .2s, opacity .2s}
    `;
    const hostStyle = getComputedStyle(host).position;
    if (hostStyle === 'static' || !hostStyle) host.style.position = 'relative';
    host.appendChild(css);
    host.appendChild(el);
    trenchLoadingEl = el;
    return trenchLoadingEl;
  }

  function showTrenchLoading(text = '加载中…', sub = 'Playfra <span style="opacity:.7">(via X)</span>') {
    const host = map.getContainer();
    const el = ensureTrenchLoadingUI();
    el.querySelector('.trench-loading__title').innerHTML = text;
    el.querySelector('.trench-loading__sub').innerHTML = sub;
    trenchLoadingShownAt = performance.now();

    host.classList.add('trench-dim');
    el.classList.remove('hidden');
    requestAnimationFrame(() => el.classList.add('show'));
  }

  function hideTrenchLoading() {
    if (!trenchLoadingEl) return;
    const host = map.getContainer();
    const elapsed = performance.now() - trenchLoadingShownAt;
    const wait = Math.max(0, MIN_SPINNER_MS - elapsed);
    setTimeout(() => {
      trenchLoadingEl.classList.remove('show');
      setTimeout(() => {
        trenchLoadingEl.classList.add('hidden');
        host.classList.remove('trench-dim');
      }, 250);
    }, wait);
  }

  // ===== 入口：显示/隐藏 =====
  async function openTrench() {
    if (trenchVisible) return;
    trenchVisible = true; // ⬅️ 先置 true，避免首帧被 early-return
    try {
      showTrenchLoading('加载中…', 'Playfra <span style="opacity:.7">(via X)</span>');
      // 如容器刚显示，保证尺寸正确
      map.invalidateSize({ animate: false });

      if (!manifest && CHUNK_MANIFEST_URL) {
        try {
          manifest = await fetchJson(CHUNK_MANIFEST_URL);
          if (!manifest?.chunks?.length) manifest = null;
        } catch { manifest = null; }
      }

      await loadAndRenderForView();
    } catch (e) {
      console.error('Failed to init trench:', e);
      showMessage('无法加载图层，请稍后再试。','error');
      // 回滚可见状态
      trenchVisible = false;
      if (trenchLayer && map.hasLayer(trenchLayer)) {
        map.removeLayer(trenchLayer);
        trenchLayer.clearLayers();
      }
      throw e;
    } finally {
      hideTrenchLoading();
    }
    map.on('moveend zoomend resize', onViewportChanged);
  }

  function closeTrench() {
    if (!trenchVisible) return;
    map.off('moveend zoomend resize', onViewportChanged);
    if (trenchLayer && map.hasLayer(trenchLayer)) {
      map.removeLayer(trenchLayer);
      trenchLayer.clearLayers();
    }
    trenchVisible = false;
  }

  async function toggleTrench() {
    if (!trenchVisible) await openTrench();
    else closeTrench();
  }

  function onViewportChanged() {
    // 视窗变化后：按需加载 + 可见渲染（不强制遮罩）
    loadAndRenderForView().catch(e => console.error(e));
  }

  // 绑定按钮（主站）
  const btn = document.getElementById('btn-trench');
  if (btn) {
    btn.addEventListener('click', async () => {
      if (btn.disabled) return;
      btn.disabled = true; btn.setAttribute('aria-busy','true');
      try { await toggleTrench(); } catch {} finally { btn.disabled = false; btn.removeAttribute('aria-busy'); btn.setAttribute('aria-pressed',String(trenchVisible)); }
    });
    btn.setAttribute('aria-pressed','false');
  } else {
    console.warn('[trench] #btn-trench not found; use Trench.open()/close()/toggle().');
  }

  function collectVisibleFeatureCollection(){
    const features = [];
    for (const [, st] of chunkState){
      if (!st.loaded || !Array.isArray(st.features)) continue;
      const vf = visibleFeaturesInChunk(map, st);
      if (vf.length) features.push(...vf);
    }
    return { type:'FeatureCollection', features };
  }

  // === 导出接口 ===
  window.Trench = {
    open: openTrench,     // 强制打开（预览页可调用 / 或 autoShow）
    close: closeTrench,   // 强制关闭
    toggle: toggleTrench, // 切换
    render: renderVisible,
    loadForView: loadAndRenderForView,
    state: chunkState,
    isVisible: () => trenchVisible,
    snapshotVisible: collectVisibleFeatureCollection
  };

  // 预览页自动打开（主站默认不开）
  if (CFG.autoShow) {
    openTrench().catch(() => {/* 已有错误提示 */});
  }
})();

/* ===================== Ruler 运行时状态与工具 ===================== */
const rulerIcon      = document.getElementById('btn-ruler'); // 📏
const rulerPanel     = document.getElementById('ruler-panel');          // 你已有的面板
const closeRulerBtn  = document.getElementById('close-ruler-panel');    // 面板右上角 ✕
const rulerDistEl    = document.getElementById('ruler-distance');       // 距离数值
const rulerAreaEl    = document.getElementById('ruler-area');           // 面积数值

let rulerActive  = false;
let rulerClosed  = false;          // 是否已闭合
let rulerPts     = [];             // Leaflet LatLng[]
let rulerMarkers = [];             // circleMarker[]
let rulerLine    = null;           // Polyline（白色虚线）
let rulerPoly    = null;           // Polygon（半透明白填充）

// —— 工具函数 —— //
function km(n){ return (Math.round(n * 100) / 100).toFixed(2); }     // 保留 2 位
function km2(n){ return (Math.round(n * 100) / 100).toFixed(2); }

function latLngsToLngLatArray(latlngs){
  return latlngs.map(ll => [ll.lng, ll.lat]);
}

function updateRulerStats(){
  // 距离：沿折线的总长度（km）
  let distKm = 0;
  if (rulerPts.length > 1){
    const line = turf.lineString(latLngsToLngLatArray(rulerPts));
    distKm = turf.length(line, {units:'kilometers'});
  }
  rulerDistEl && (rulerDistEl.textContent = km(distKm));

  // 面积：闭合后才计算（km²）
  let areaKm2 = 0;
  if (rulerClosed && rulerPts.length >= 3){
    const poly = turf.polygon([latLngsToLngLatArray([...rulerPts, rulerPts[0]])]);
    areaKm2 = turf.area(poly) / 1_000_000; // m² → km²
  }
  rulerAreaEl && (rulerAreaEl.textContent = km2(areaKm2));
}

function redrawRuler(){
  // 1) 折线点集：未闭合用 rulerPts；闭合后用 [...rulerPts, rulerPts[0]]
  const linePts = (rulerClosed && rulerPts.length >= 2)
    ? [...rulerPts, rulerPts[0]]
    : rulerPts;

  // 虚线：始终用同一条 polyline
  if (!rulerLine){
    rulerLine = L.polyline(linePts, {
      color: '#ffffff',
      weight: 2,
      opacity: 0.95,
      dashArray: '6 6'
    }).addTo(map);
  }else{
    rulerLine.setLatLngs(linePts); // ← 更新为闭合或未闭合的点集
  }

  // 2) 面：只填充，不描边（stroke: false）
  if (rulerClosed && rulerPts.length >= 3){
    const closed = [...rulerPts, rulerPts[0]];
    if (!rulerPoly){
      rulerPoly = L.polygon(closed, {
        fillColor: '#ffffff',
        fillOpacity: 0.08,
        stroke: false                // ← 关键：关闭描边，避免盖住虚线
      }).addTo(map);
    }else{
      rulerPoly.setLatLngs(closed);
    }
  }else if (rulerPoly){
    map.removeLayer(rulerPoly);
    rulerPoly = null;
  }

  updateRulerStats();
}

function clearRuler(){
  rulerClosed = false;
  rulerPts = [];
  rulerMarkers.forEach(m => map.removeLayer(m));
  rulerMarkers = [];
  if (rulerLine){ map.removeLayer(rulerLine); rulerLine = null; }
  if (rulerPoly){ map.removeLayer(rulerPoly); rulerPoly = null; }
  updateRulerStats();
}

function addRulerPoint(latlng){
  if (rulerClosed) return; // 已闭合不再加点

  // 如果点击的是第一个点，并且已有≥3个点，则闭合
  if (rulerPts.length >= 3){
    const first = rulerPts[0];
    const dx = map.latLngToLayerPoint(first).distanceTo(map.latLngToLayerPoint(latlng));
    // 允许一点点“误差”点击：像素半径 10
    if (dx <= 10){
      rulerClosed = true;
      redrawRuler();
      return;
    }
  }

  rulerPts.push(latlng);

  // 小白点
  const mk = L.circleMarker(latlng, {
    radius: 5,
    color: '#ffffff',
    weight: 2,
    fillColor: '#ffffff',
    fillOpacity: 1
  }).addTo(map);

  // 允许拖动
  mk.on('mousedown', function (e) {
    if (!rulerActive) return;
    map.dragging.disable();
  
    const move = (ev) => {
      const newLatLng = ev.latlng;
      mk.setLatLng(newLatLng);
      const idx = rulerMarkers.indexOf(mk);
      if (idx !== -1) rulerPts[idx] = newLatLng;
      redrawRuler();
    };
    const up = () => {
      map.dragging.enable();
      map.off('mousemove', move);
      map.off('mouseup', up);
    };
  
    map.on('mousemove', move);
    map.on('mouseup', up);
  });

  // 点击第一个点也能闭合（用户更直觉）
  mk.on('click', () => {
    if (rulerPts.length >= 3 && mk === rulerMarkers[0] && !rulerClosed){
      rulerClosed = true;
      redrawRuler();
    }
  });

  rulerMarkers.push(mk);
  redrawRuler();
}

/* ===================== 绑定 📏 图标与面板按钮 ===================== */
function enableRuler(){
  if (rulerActive) return;
  rulerActive = true;
  clearRuler();
  rulerPanel && rulerPanel.classList.remove('hidden');

  // 地图左键：加点
  map.on('click', onMapClickAddPoint);
}
function disableRuler(){
  if (!rulerActive) return;
  rulerActive = false;
  map.off('click', onMapClickAddPoint);
  clearRuler();
  rulerPanel && rulerPanel.classList.add('hidden');
}
function onMapClickAddPoint(e){
  addRulerPoint(e.latlng);
}

/* ===================== ✏️ 绘图工具 ===================== */
/* 绑定元素 */
const drawIcon        = document.getElementById('btn-draw'); // ✏️
const drawPanel       = document.getElementById('draw-panel');
const closeDrawBtn    = document.getElementById('close-draw-panel');
const drawUndoBtn     = document.getElementById('draw-undo');
const drawClearBtn    = document.getElementById('draw-clear');
const drawExportBtn   = document.getElementById('draw-export');
const drawShareBtn    = document.getElementById('draw-share');
const drawWeightInput = document.getElementById('draw-weight');
const drawWeightVal   = document.getElementById('draw-weight-val');
const drawColorsWrap  = document.getElementById('draw-colors');

const DRAW_COLORS = ['#ff1a1a','#ff7a7a','#5aa8ff','#79c7ff','#22c55e','#6b7280','#f59e0b','#fde047','#ffffff'];
let drawActive  = false;
let drawMode    = 'pen';       // pen | erase | line | arrow | rect | circle
let drawColor   = DRAW_COLORS[0];
let drawWeight  = 3;

let drawing    = false;
let startLL    = null;
let tempLayer  = null;         // 正在绘制中的图层
let shapes     = [];           // 已完成图层
let freehand   = null;         // pen 模式的折线

// —— note 模式下的左键点击：第一次点击放置文本框；若已在编辑，则单纯退出编辑 —— //
function onMapClickNoteMode(e){
  if (!drawActive || drawMode !== 'note' || (touchLayout.matches && !touchDrawEnabled)) return;

  // 若当前已有一个批注处于编辑状态，则这次点击仅用于“结束编辑”，不新建
  if (noteEditing) {
    exitNoteEdit();
    return;
  }
  // 没在编辑：在点击点放置一个新的文本框并进入编辑
  createNoteAt(e.latlng);
}

function distPointToSeg(px, a, b){
  // px, a, b 均为 layerPoint（像素）
  const vx = b.x - a.x, vy = b.y - a.y;
  const wx = px.x - a.x, wy = px.y - a.y;
  const vv = vx*vx + vy*vy || 1;
  let t = (vx*wx + vy*wy) / vv;
  t = Math.max(0, Math.min(1, t));
  const sx = a.x + t*vx, sy = a.y + t*vy;
  const dx = px.x - sx, dy = px.y - sy;
  return Math.hypot(dx, dy);
}
function hitPolyline(layer, ll, tolPx=8){
  const p = map.latLngToLayerPoint(ll);
  const latlngs = layer.getLatLngs();
  for (let i=0;i<latlngs.length-1;i++){
    const a = map.latLngToLayerPoint(latlngs[i]);
    const b = map.latLngToLayerPoint(latlngs[i+1]);
    if (distPointToSeg(p,a,b) <= tolPx) return true;
  }
  return false;
}
function pointInPolygon(ll, poly){ // 简单射线法
  const pts = poly.getLatLngs()[0] || [];
  const x = ll.lng, y = ll.lat;
  let inside = false;
  for (let i=0,j=pts.length-1;i<pts.length;j=i++){
    const xi=pts[i].lng, yi=pts[i].lat;
    const xj=pts[j].lng, yj=pts[j].lat;
    const intersect = ((yi>y)!==(yj>y)) && (x < (xj-xi)*(y-yi)/(yj-yi)+xi);
    if (intersect) inside = !inside;
  }
  return inside;
}
function hitLayer(layer, ll){
  if (layer instanceof L.Polyline && !(layer instanceof L.Polygon)){
    return hitPolyline(layer, ll, Math.max(8, (layer.options.weight||3)));
  }
  if (layer instanceof L.Polygon){
    return pointInPolygon(ll, layer);
  }
  if (layer instanceof L.Rectangle){
    return layer.getBounds().contains(ll);
  }
  if (layer instanceof L.Circle){
    return map.distance(layer.getLatLng(), ll) <= layer.getRadius();
  }
  return false;
}
function eraseAt(ll){
  // 从后往前删（视觉上“最上层”优先）
  for (let i=shapes.length-1;i>=0;i--){
    const s = shapes[i];
    if (s.parts){ // 箭头组合
      if (hitLayer(s.parts[0], ll) || hitLayer(s.parts[1], ll)){
        s.parts.forEach(p => map.removeLayer(p));
        shapes.splice(i,1);
        return true;
      }
    }else{
      if (hitLayer(s, ll)){
        map.removeLayer(s);
        shapes.splice(i,1);
        return true;
      }
    }
  }
  return false;
}

// —— 右键绘制：事件处理 —— //
function isRightButton(e){
  const btn = e.originalEvent ? e.originalEvent.button : e.button;
  return btn === 2;
}

function onDownRight(e){
  if (!drawActive || !isRightButton(e)) return; // 左键不进入绘制
  drawing = true;
  startLL = e.latlng;
  map.dragging.disable();

  if (drawMode === 'pen'){
    freehand = L.polyline([startLL], {renderer: vecRenderer, color: drawColor, weight: drawWeight, opacity: 1 }).addTo(map);
    tempLayer = freehand;
  } else if (drawMode === 'line' || drawMode === 'arrow'){
    tempLayer = L.polyline([startLL, startLL], { renderer: vecRenderer, color: drawColor, weight: drawWeight, opacity: 1 }).addTo(map);
  } else if (drawMode === 'rect'){
    tempLayer = L.rectangle([startLL, startLL], { renderer: vecRenderer, color: drawColor, weight: drawWeight, fillOpacity: 0.08, fillColor: drawColor }).addTo(map);
  } else if (drawMode === 'circle'){
    tempLayer = L.circle(startLL, { renderer: vecRenderer, radius: 1, color: drawColor, weight: drawWeight, fillOpacity: 0.08, fillColor: drawColor }).addTo(map);
  }
}

function onMoveRight(e){
  if (!drawActive || !drawing || !tempLayer) return;
  const ll = e.latlng;
  if (drawMode === 'pen'){
    const pts = freehand.getLatLngs(); pts.push(ll); freehand.setLatLngs(pts);
  } else if (drawMode === 'line' || drawMode === 'arrow'){
    tempLayer.setLatLngs([startLL, ll]);
  } else if (drawMode === 'rect'){
    tempLayer.setBounds(L.latLngBounds(startLL, ll));
  } else if (drawMode === 'circle'){
    const r = map.distance(startLL, ll); tempLayer.setRadius(r);
  }
}

function onUpRight(e){
  if (!drawActive || !drawing) return;
  drawing = false;
  map.dragging.enable();
  if (!tempLayer) return;

  if (drawMode === 'arrow'){
    finalizeArrow(tempLayer);   // 会自动截断主线并画三角形
  } else {
    shapes.push(tempLayer);
  }
  tempLayer = null;
  startLL = null;
}

// —— 初始化调色板 —— //
if (drawColorsWrap) {
  DRAW_COLORS.forEach((c, i) => {
    const sw = document.createElement('button');
    sw.type = 'button'; sw.title = '颜色 '+c; sw.setAttribute('aria-label','颜色 '+c); sw.setAttribute('aria-pressed',String(i === 0));
    sw.className = 'draw-color' + (i === 0 ? ' selected' : '');
    const chip=document.createElement('span');chip.className='color-chip';chip.style.background=c;sw.appendChild(chip);
    sw.dataset.color = c;
    sw.onclick = () => {
      drawColor = c;
      document.getElementById('draw-color-name').textContent=c.toUpperCase();
      [...drawColorsWrap.children].forEach(el => { el.classList.toggle('selected',el===sw); el.setAttribute('aria-pressed',String(el===sw)); });
      sw.classList.add('selected');
      // 更新进行中的临时图层颜色
      if (tempLayer && tempLayer.setStyle) tempLayer.setStyle({ color: drawColor, fillColor: drawColor });
      if (freehand && freehand.setStyle)  freehand.setStyle({ color: drawColor });
      if (noteEditing?.marker) setNoteColor(noteEditing.marker, drawColor);
    };
    drawColorsWrap.appendChild(sw);
  });
}

// —— 粗细 —— //
if (drawWeightInput && drawWeightVal) {
  drawWeightVal.textContent = String(drawWeightInput.value);
  drawWeightInput.addEventListener('input', () => {
    drawWeight = +drawWeightInput.value || 3;
    drawWeightVal.textContent = String(drawWeight);
    const host=document.getElementById('draw-range-host');
    if(host&&!host.dataset.springReady)host.style.setProperty('--fraction',String((drawWeight-1)/11));
    if (tempLayer && tempLayer.setStyle) tempLayer.setStyle({ weight: drawWeight });
    if (freehand && freehand.setStyle)  freehand.setStyle({ weight: drawWeight });
  });
}

// —— 工具按钮 —— //
document.querySelectorAll('#draw-panel .draw-tool').forEach(btn => {
  btn.addEventListener('click', () => {
    const m = btn.dataset.tool;
    drawMode = m;
    document.getElementById('draw-tool-name').textContent=btn.getAttribute('aria-label')?.split('（')[0]||m;
    exitNoteEdit();
    if(touchLayout.matches && touchDrawEnabled)syncTouchMapGestures();
    // 视觉选中
    document.querySelectorAll('#draw-panel .draw-tool').forEach(b => { b.classList.toggle('selected',b===btn); b.setAttribute('aria-pressed',String(b===btn)); });
    // 切换工具时清除正在绘制的临时层
    discardTemp();
  });
});
// 默认选中画笔
document.querySelectorAll('#draw-panel .draw-tool').forEach(b=>{const on=b.dataset.tool==='pen';b.classList.toggle('selected',on);b.setAttribute('aria-pressed',String(on));});

// —— 导出/分享/撤销/清空 —— //
if (drawUndoBtn)  drawUndoBtn.onclick  = undoLastShape;
if (drawClearBtn) drawClearBtn.onclick = clearAllShapes;
if (drawShareBtn)  drawShareBtn.onclick  = shareGeoJSON;

// ====== 绘图模式十字光标（无闪烁）======
let _drawCursorStyleEl = null;

function installDrawCursor() {
  if (_drawCursorStyleEl) return;
  const id = map.getContainer().id || 'map';
  const esc = (window.CSS && CSS.escape) ? CSS.escape(id) : id.replace(/[^a-zA-Z0-9_-]/g, "\\$&");
  const css = `
    #${esc}, #${esc} * { cursor: crosshair !important; }
  `;
  _drawCursorStyleEl = document.createElement('style');
  _drawCursorStyleEl.setAttribute('data-draw-cursor', '1');
  _drawCursorStyleEl.textContent = css;
  document.head.appendChild(_drawCursorStyleEl);
}

function uninstallDrawCursor() {
  if (_drawCursorStyleEl) {
    _drawCursorStyleEl.remove();
    _drawCursorStyleEl = null;
  }
}

// —— 开启/关闭绘图模式 —— //
function enableDraw(){
  if (drawActive) return;
  drawActive = true;
  if(touchLayout.matches)setTouchDraw(false);
  map.getContainer().style.cursor = 'crosshair';
  installDrawCursor();
  // 右键绘制（线/箭头/矩形/圆/手绘）
  map.on('mousedown', onDownRight);
  map.on('mousemove', onMoveRight);
  map.on('mouseup',   onUpRight);
  // 左键“点擦除”
  map.on('click', onEraseIfNeeded);
  // ★ 左键放置/退出 note
  map.on('click', onMapClickNoteMode);
}

function disableDraw(){
  if (!drawActive) return;
  drawActive = false;
  setTouchDraw(false);
  drawing = false;
  map.dragging.enable();
  uninstallDrawCursor();
  discardTemp();
  map.getContainer().style.cursor = '';
  map.off('mousedown', onDownRight);
  map.off('mousemove', onMoveRight);
  map.off('mouseup',   onUpRight);
  map.off('click', onEraseIfNeeded);
  // ★ 解绑
  map.off('click', onMapClickNoteMode);
}

function onEraseIfNeeded(e){
  if (drawActive && drawMode === 'erase' && (!touchLayout.matches || touchDrawEnabled)){
    eraseAt(e.latlng);
  }
}

// 点击删除（仅在橡皮模式下生效）
function tryEraseShape(){
  if (drawMode !== 'erase') return;

  // 形状可能是“组合”（箭头），也可能是单层
  const idxCombo = shapes.findIndex(s => s && s.parts && s.parts.includes(this));
  if (idxCombo !== -1){
    shapes[idxCombo].parts.forEach(p => map.removeLayer(p));
    shapes.splice(idxCombo, 1);
    return;
  }
  const idx = shapes.indexOf(this);
  if (idx !== -1){
    map.removeLayer(this);
    shapes.splice(idx, 1);
  }
}

/* —— 工具函数 —— */
function discardTemp(){
  if (tempLayer){ map.removeLayer(tempLayer); tempLayer = null; }
  freehand = null;
  startLL = null;
}
function undoLastShape(){
  // 优先取消正在画的
  if (tempLayer){ discardTemp(); return; }
  const last = shapes.pop();
  if (!last) return;

  if (last.type === 'note' && last.marker){
    try { map.removeLayer(last.marker); } catch {}
    return;
  }
  if (last.parts){
    last.parts.forEach(p => map.removeLayer(p));
  } else {
    map.removeLayer(last);
  }
}
function clearAllShapes(){
  discardTemp();
  shapes.forEach(s => {
    if (s && s.type === 'note' && s.marker){
      try { map.removeLayer(s.marker); } catch {}
    } else if (s && s.parts){
      s.parts.forEach(p => map.removeLayer(p));
    } else if (s){
      map.removeLayer(s);
    }
  });
  shapes = [];
}
function exportGeoJSON(){
  const fc = toGeoJSONFeatureCollection();
  const blob = new Blob([JSON.stringify(fc, null, 2)], {type:'application/json'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `drawings-${new Date().toISOString().replace(/[:.]/g,'-')}.geojson`;
  a.click();
  URL.revokeObjectURL(a.href);
}
async function shareGeoJSON(){
  const fc = toGeoJSONFeatureCollection();
  const text = JSON.stringify(fc);
  try{
    await navigator.clipboard.writeText(text);
    showMessage('GeoJSON 已复制到剪贴板','success');
  }catch{
    showMessage('复制失败，可尝试导出文件','error');
  }
}
function toGeoJSONFeatureCollection(){
  const feats = [];

  const pushLayer = (layer, typeOverride) => {
    if (layer instanceof L.Polyline && !(layer instanceof L.Polygon)){
      const coords = layer.getLatLngs().map(ll => [ll.lng, ll.lat]);
      feats.push({
        type:'Feature',
        geometry:{ type:'LineString', coordinates: coords },
        properties:{ color: layer.options.color, weight: layer.options.weight, mode: typeOverride || 'line' }
      });
    } else if (layer instanceof L.Polygon){
      const rings = layer.getLatLngs()[0].map(ll => [ll.lng, ll.lat]);
      rings.push([rings[0][0], rings[0][1]]);
      feats.push({
        type:'Feature',
        geometry:{ type:'Polygon', coordinates: [rings] },
        properties:{ color: layer.options.color, weight: layer.options.weight, mode: typeOverride || 'polygon' }
      });
    } else if (layer instanceof L.Circle){
      feats.push({
        type:'Feature',
        geometry:{ type:'Point', coordinates: [layer.getLatLng().lng, layer.getLatLng().lat] },
        properties:{ color: layer.options.color, weight: layer.options.weight, radius: layer.getRadius(), mode:'circle' }
      });
    } else if (layer instanceof L.Rectangle){
      const b = layer.getBounds();
      const ring = [
        [b.getWest(), b.getSouth()],
        [b.getEast(), b.getSouth()],
        [b.getEast(), b.getNorth()],
        [b.getWest(), b.getNorth()],
        [b.getWest(), b.getSouth()],
      ];
      feats.push({
        type:'Feature',
        geometry:{ type:'Polygon', coordinates:[ring] },
        properties:{ color: layer.options.color, weight: layer.options.weight, mode:'rect' }
      });
    }
  };

  shapes.forEach(s => {
    if (s.parts){ // 箭头组合
      pushLayer(s.parts[0], 'arrow');
      pushLayer(s.parts[1], 'arrowhead');
    } else {
      pushLayer(s);
    }
  });
  return { type:'FeatureCollection', features: feats };
}

// 构造箭头三角形（用像素空间计算，最后反投影回经纬度）
function makeArrowGeometry(aLL, bLL, sizePx=12, deg=28){
  const pA = map.latLngToLayerPoint(aLL);
  const pB = map.latLngToLayerPoint(bLL);
  const v  = pB.subtract(pA);
  const len = Math.max(1, Math.hypot(v.x, v.y));
  const ux = v.x / len, uy = v.y / len; // 单位方向

  const back = sizePx;                         // 箭头从尖端往回的长度
  const half = Math.tan(deg * Math.PI/180) * sizePx; // 半宽

  const tip  = pB;
  const base = L.point(pB.x - ux*back, pB.y - uy*back); // 底边中心（对齐主线）
  const left = L.point(base.x + (-uy)*half, base.y + (ux)*half);
  const right= L.point(base.x - (-uy)*half, base.y - (ux)*half);

  return {
    tipLL:   map.layerPointToLatLng(tip),
    baseLL:  map.layerPointToLatLng(base),     // 用于截断主线
    leftLL:  map.layerPointToLatLng(left),
    rightLL: map.layerPointToLatLng(right)
  };
}

function finalizeArrow(lineLayer){
  const pts = lineLayer.getLatLngs();
  if (pts.length !== 2) { shapes.push(lineLayer); return; }
  const a = pts[0], b = pts[1];

  // 根据当前线宽自适应箭头大小（可按口味微调系数）
  const sizePx    = Math.max(10, drawWeight * 3.2);          // 三角形“长度”
  const headAngle = 28;                                      // 三角张角（度）
  const headStroke= Math.max(1, Math.round(drawWeight * 0.6)); // 三角描边粗细（可选）
  
  const { tipLL, baseLL, leftLL, rightLL } = makeArrowGeometry(a, b, sizePx, headAngle);

  // 1) 截断主线到“基底中心”，保持主线很粗时三角也不会被盖住
  lineLayer.setLatLngs([a, baseLL]);
  lineLayer.setStyle({ weight: drawWeight, color: drawColor });

  // 2) 画头（三角形）—— 填充与描边随线宽变化，并放到顶层
  const head = L.polygon([leftLL, tipLL, rightLL], {
    renderer: vecRenderer,
    color: drawColor,                // 描边颜色
    weight: headStroke,              // 描边粗细随线宽
    fillColor: drawColor, 
    fillOpacity: 1,
    interactive: true
  }).addTo(map).bringToFront();

  // 点击橡皮时可删
  head.on('click', tryEraseShape);

  // 3) 存为组合（主线 + 箭头）
  shapes.push({ type:'arrow', parts:[lineLayer, head] });
}

/* —— 触摸事件转鼠标 —— */
function touchAsMouse(handler){
  return function(e){
    const t = e.originalEvent?.touches?.[0] || e.originalEvent?.changedTouches?.[0];
    if (!t) return;
    const ll = map.mouseEventToLatLng(t);
    handler({ latlng: ll });
  };
}

/* 面板按钮也有按压效果 */
[drawUndoBtn, drawClearBtn, drawExportBtn, drawShareBtn, closeDrawBtn].forEach(makePressable);
document.querySelectorAll('#draw-panel .draw-tool').forEach(makePressable);

(function ensureSelectedToolStyle(){
  const css = `
  #draw-panel .draw-tool.selected {
    outline: 2px solid #000;
    outline-offset: -2px; 
    border-radius: 6px;
  }`;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);
})();

// 导出
async function exportMapAsPNG_LeafletImage({ mode = 'auto' } = {}) {
  try {
    const wantTrench =
      mode === 'force-on' ? true :
      mode === 'force-off' ? false :
      (window.Trench && window.Trench.isVisible()); // auto

    const wasDraw  = !!drawActive;
    const wasRuler = !!rulerActive;
    if (wasDraw)  disableDraw();
    if (wasRuler) disableRuler();

    // 需要 trench 的话，确保已加载并完成一次渲染
    let tempSvgTrench = null;
    if (wantTrench && window.Trench) {
      try { await window.Trench.loadForView(); } catch {}
      await new Promise(r => requestAnimationFrame(() => setTimeout(r, 30)));

      // ★ 关键：把“当前会被渲染出来的 trench 要素”克隆成一个 SVG 图层
      const fc = (typeof window.Trench.snapshotVisible === 'function')
        ? window.Trench.snapshotVisible()
        : null;

      if (fc && fc.features && fc.features.length) {
        tempSvgTrench = L.geoJSON(fc, {
          renderer: L.svg(),
          style: (window.TrenchStyle?.featureStyle) || ((f)=>({color:'#ffff8d',weight:2,opacity:1}))
        }).addTo(map).bringToFront();
      }
    }

    // 再等一帧，保证底图/矢量都稳定
    await new Promise(r => requestAnimationFrame(() => setTimeout(r, 30)));

    window.leafletImage(map, function (err, canvas) {
      // 清理临时 SVG
      if (tempSvgTrench) { try { map.removeLayer(tempSvgTrench); } catch {} }

      if (err) { showMessage('导出失败：' + err); }
      else {
        const a = document.createElement('a');
        a.href = canvas.toDataURL('image/png');
        a.download = `map-${new Date().toISOString().replace(/[:.]/g,'-')}.png`;
        a.click();
      }

      if (wasDraw)  enableDraw();
      if (wasRuler) enableRuler();
    });
  } catch (e) {
    showMessage('导出失败：' + (e?.message || e));
  }
}
if (drawExportBtn) {
  drawExportBtn.onclick = () => exportMapAsPNG_LeafletImage({ mode: 'auto' });
}

/* ===================== 📝 批注工具 ===================== */
let noteEditing = null; // { marker, el } 当前正在编辑的批注

// 如果面板里没放“📝”按钮，这里自动补一个（可选）
(function ensureNoteButton(){
  const bar = document.querySelector('#draw-panel .tools, #draw-panel'); // 你的工具按钮容器选择器按需调整
  if (!bar) return;
  if (!bar.querySelector('.draw-tool[data-tool="note"]')) {
    const btn = document.createElement('button');
    btn.className = 'draw-tool';
    btn.dataset.tool = 'note';
    btn.title = '批注';
    btn.textContent = '📝';
    bar.querySelector('.draw-tool') ? bar.insertBefore(btn, bar.querySelector('.draw-tool')) : bar.appendChild(btn);
    btn.addEventListener('click', () => {
      drawMode = 'note';
      document.querySelectorAll('#draw-panel .draw-tool').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      discardTemp();
      exitNoteEdit(); // 切换时收起正在编辑的批注
    });
  }
})();

// —— 新增：给批注节点设置颜色的工具函数 —— //
function setNoteColor(marker, color){
  const el = marker.getElement()?.querySelector('.note-text');
  if (el) el.style.color = color || '#111';
}

// 修改 createNoteAt：创建时使用当前画笔色
function createNoteAt(latlng, presetText='') {
  const div = document.createElement('div');
  div.className = 'leaflet-note';
  const inner = document.createElement('div');
  inner.className = 'note-text';
  inner.textContent = presetText || '在此输入批注…';
  inner.style.color = drawColor;          // ← 新增：初始颜色 = 当前画笔色
  div.appendChild(inner);

  const icon = L.divIcon({ className: 'note-icon', html: div, iconSize: null, iconAnchor: [16,16] });
  const marker = L.marker(latlng, { icon, draggable: false }).addTo(map);
  const host = marker.getElement();
  if (host) {
    host.style.width = 'auto';
    host.style.height = 'auto';
    host.style.display = 'inline-block';
    // ★ 阻止右键继续冒泡到 map
    host.addEventListener('contextmenu', ev => {
      if (ev.target.closest('.note-text')) {
        ev.stopPropagation();
        // 不要 preventDefault，这样可以保留选择状态
      }
    });
  }

  marker.on('click', () => {
    if (drawMode === 'erase') { removeNote(marker); return; }
    enterNoteEdit(marker);
  });

  shapes.push({ type:'note', marker, getLatLng: () => marker.getLatLng() });
  enterNoteEdit(marker);
  return marker;
}

function enterNoteEdit(marker){
  // 先把其他编辑关掉
  exitNoteEdit();

  const root = marker.getElement();
  if (!root) return;
  const textEl = root.querySelector('.note-text');
  if (!textEl) return;

  textEl.setAttribute('contenteditable', 'true');
  textEl.classList.remove('readonly');
  // 将光标移到末尾
  const range = document.createRange();
  range.selectNodeContents(textEl);
  range.collapse(false);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  textEl.focus();

  // 在编辑时禁止地图拖拽，避免右键/拖动误操作
  map.dragging.disable();

  noteEditing = { marker, el: textEl };

  // Enter 换行，Ctrl/Cmd+Enter 结束编辑
  textEl.addEventListener('keydown', noteKeydown);
}

function noteKeydown(e){
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter'){
    e.preventDefault();
    exitNoteEdit();
  }
}

function exitNoteEdit(){
  if (!noteEditing) return;
  const { el } = noteEditing;
  el.removeAttribute('contenteditable');
  el.classList.add('readonly');
  el.removeEventListener('keydown', noteKeydown);
  noteEditing = null;
  map.dragging.enable();
}

function removeNote(marker){
  // 从 shapes 中移除
  const idx = shapes.findIndex(s => s && s.type === 'note' && s.marker === marker);
  if (idx !== -1) shapes.splice(idx,1);
  try { map.removeLayer(marker); } catch {}
}

const _origOnDownRight = onDownRight;
onDownRight = function(e){
  if (!drawActive || !isRightButton(e)) return;

  if (drawMode === 'note'){
    // note 模式下不再用右键创建；右键只用于在文本框内弹出格式工具条（见 enterNoteEdit 里的 contextmenu）
    return;
  }
  _origOnDownRight(e);
};

const _origOnUpRight = onUpRight;
onUpRight = function(e){
  if (!drawActive) return;
  if (drawMode === 'note'){
    // note 不需要 up 处理
    return;
  }
  _origOnUpRight(e);
};

const _origOnMoveRight = onMoveRight;
onMoveRight = function(e){
  if (!drawActive) return;
  if (drawMode === 'note'){
    // note 不需要 move 处理
    return;
  }
  _origOnMoveRight(e);
};

/* —— 切换工具时，自动收起批注编辑 —— */
const _origDiscardTemp = discardTemp;
discardTemp = function(){
  exitNoteEdit();
  _origDiscardTemp();
};

/* —— 橡皮模式下点击批注删除（已在 marker click 里处理）。
      若你更偏向于“点附近删除”，也可在 eraseAt 里加命中测试： —— */
const _origEraseAt = eraseAt;
eraseAt = function(ll){
  // 命中最近的 note
  for (let i = shapes.length - 1; i >= 0; i--){
    const s = shapes[i];
    if (s && s.type === 'note'){
      const p1 = map.latLngToLayerPoint(s.marker.getLatLng());
      const p2 = map.latLngToLayerPoint(ll);
      if (p1.distanceTo(p2) <= 16){ // 16px 误差圈
        removeNote(s.marker);
        return true;
      }
    }
  }
  return _origEraseAt(ll);
};

/* —— 导出时把批注输出到 GeoJSON —— */
const _origToGeoJSON = toGeoJSONFeatureCollection;
toGeoJSONFeatureCollection = function(){
  const fc = _origToGeoJSON();
  // 附加 notes
  shapes.forEach(s => {
    if (s && s.type === 'note'){
      const el = s.marker.getElement()?.querySelector('.note-text');
      const txt = (el?.textContent || '').trim();
      const { lat, lng } = s.marker.getLatLng();
      fc.features.push({
        type:'Feature',
        geometry:{ type:'Point', coordinates:[lng, lat] },
        properties:{ mode:'note', text: txt, color: (el?.style?.color || null) }
      });
    }
  });
  return fc;
};


/* ===================== 更新列表（静态示例数据） ===================== */
const updates = [
  { date: "2026-12-08", summary: "" },
  { date: "2026-11-23", summary: "乌克兰国防军继续在Komar和大诺沃西尔卡方向上推进。" },
  { date: "2026-11-19", summary: "乌克兰国防军继续在Komar方向上推进。" },
  { date: "2026-08-10", summary: "乌克兰国防军继续在Komar方向上推进。" },
  { date: "2026-07-23", summary: "乌克兰国防军继续在Komar方向上推进。" },
  { date: "2026-07-16", summary: "乌克兰国防军继续在Komar方向上推进。" },
  { date: "2026-07-14", summary: "乌克兰国防军解放了Zaporizke、Maliivka和Piddubne。" },
  { date: "2026-06-22", summary: "乌克兰国防军在Hrushivske方向推进。" },
  { date: "2026-06-14", summary: "乌克兰国防军继续在亚历山德罗夫卡方向推进。" },
  { date: "2026-03-26", summary: "乌克兰国防军解放了Berezove。" },
  { date: "2026-03-17", summary: "乌克兰国防军继续向第聂伯彼得罗夫斯克边境推进。" },
  { date: "2026-03-10", summary: "乌克兰国防军继续向第聂伯彼得罗夫斯克边境推进。乌克兰总参谋部作战部长奥列克桑德·科马连科少将表示：“第聂伯彼得罗夫斯克境内任由3座定居点尚未解放。”" },
  { date: "2026-02-22", summary: "乌克兰国防军继续向第聂伯彼得罗夫斯克边境推进。" },
  { date: "2026-02-21", summary: "乌克兰国防军已向Uspenivka推进。" },
  { date: "2026-02-19", summary: "乌克兰国防军已向Solodke、Rivnopillya和Uspenivka推进。" },
  { date: "2026-02-18", summary: "乌克兰国防军已完成对Dbropillia的清理。" },
  { date: "2026-02-17", summary: "乌克兰国防军继续向第聂伯彼得罗夫斯克边境推进；乌克兰国防军清除了Prydorozhnje、Ternyvate、Kosivtseve的俄军。" },
  { date: "2026-02-15", summary: "乌克兰国防军继续在第聂伯彼得罗夫斯克边境开展清理/进攻行动。" },
  { date: "2026-02-14", summary: `乌克兰国防军正在扎波罗热/第聂伯彼得罗夫斯克交界处开展 <a href="https://csfs64.github.io/KFN/#/article/gray-zone" target="_blank">清理/进攻行动</a>，我们将优先针对该方向的情况进行更新——目前该地区最新前线已澄清。`},
  { date: "2025-12-29", summary: "更新了过去10天所有前线的变化" },
  { date: "2025-12-19", summary: "库皮扬斯克：1. 乌克兰国防军向库皮扬斯克推进；西维尔斯克：1. 俄军在西维尔斯克方向取得了部分成功；波克罗夫斯克：1. 乌克兰国防军已从Pankivka撤退；2. 俄军在波克罗夫斯克取得了部分成功。" },
  { date: "2025-12-16", summary: "库皮扬斯克：1. 乌克兰国防军向库皮扬斯克推进；西维尔斯克：1. 俄军在西维尔斯克方向取得了部分成功；波克罗夫斯克：1. 俄军被从Rivne和米尔诺格勒西南部击退；2. 俄军在米尔诺格勒南部取得了部分成功。" },
  { date: "2025-12-15", summary: "库皮扬斯克：1. 乌克兰国防军向库皮扬斯克推进；2. 澄清了城市内部的前线；西维尔斯克：1. 乌克兰国防军已从Novoselivka和Verkhnokamianske撤退；2. 俄军在西维尔斯克东部及南部取得了部分成功；米尔诺格勒：1. 澄清了米尔诺格勒东部的前线" },
  { date: "2025-12-12", summary: "库普扬斯克：1. 乌克兰国防军解放了Kindrashivka；2. 乌克兰国防军解放了Radkivka；3. 乌克兰国防军解放了Moskovka；4. 乌克兰国防军向库普扬斯克推进" },
  { date: "2025-12-11", summary: "胡里艾伯勒：1. 澄清了Varvarivka方向的前线" },
  { date: "2025-12-10", summary: "前线没有明显变化，澄清了波克罗夫斯克和米尔诺格勒方向的前线" },
  { date: "2025-12-09", summary: "前线没有明显变化" },
  { date: "2025-12-08", summary: "沃夫昌斯克：1. 俄军在城市北部取得了部分成功；西维尔斯克：1. 澄清了城市东部的前线；波克罗夫斯克：1. 乌克兰国防军已从Lysivka和Sukhyi Yar撤退；胡里艾伯勒：1. 俄军在Zatyshshya和Zelenyi Hai方向取得了部分成功" },
  { date: "2025-12-07", summary: "西维尔斯克：1. 澄清了城市东部的前线；2. 澄清了Fedorivka周围的前线；康斯坦丁尼夫卡：1. 澄清了城市东部的前线；米尔诺格勒：1. 俄军在城市南部取得了部分成功；胡里艾伯勒：1. 乌克兰国防军已从Zelenyi Hai和Vysoke撤退" },
  { date: "2025-12-04", summary: "西维尔斯克：1. 澄清了Zvanivka附近的前线；米尔诺格勒：1. 俄军在新经济区取得了部分成功；2. 俄军在Promin方向取得了部分成功；扎波罗热：1. 确认了乌克兰国防军对Krasnohirske和Pryvil的控制" },
  { date: "2025-12-01", summary: "沃夫昌斯克：1. 澄清了城市附近的前线；波克罗夫斯克：1. 俄军继续向城市内部渗透；2. 澄清了Hryshyne方向的前线；胡里艾伯勒：1. 乌克兰国防军从Zatyshshya撤退" },
  { date: "2025-11-30", summary: "波克罗夫斯克：1. 俄军继续尝试向波克罗夫斯克渗透；第聂伯彼得罗夫斯克：1. 乌克兰国防军清除了Ivanivka的俄军" },
  { date: "2025-11-29", summary: "胡里艾伯勒：1. 俄军在Zatyshshya和Zelenyi Hai方向取得了部分成功" },
  { date: "2025-11-27", summary: "西维尔斯克：1. 澄清了西维尔斯克东部的前线；康斯坦丁尼夫卡：1. 澄清了Ivanopillia方向的前线；波克罗夫斯克：1. 乌克兰国防军从Promin撤退；2. 澄清了Rivne方向的前线；3. 乌克兰国防军在城市西部的反击取得了成功；胡里艾伯勒：1. 乌克兰国防军从Uspenivka撤退；2. 乌克兰国防军从Rivnopillia撤退；3. 乌克兰国防军从Yablukove撤退" },
  { date: "2025-11-24", summary: "利曼：1. 俄军在Yampil北部取得了部分成功；西维尔斯克：1. 澄清了Zvanivka方向的前线；康斯坦丁尼夫卡：1. 乌克兰国防军向Oleksandro-Shultyne推进；波克罗夫斯克：1. 澄清了Shakhove方向的前线；2. 澄清了波克罗夫斯克市中心的前线" },
  { date: "2025-11-23", summary: "西维尔斯克：1. 乌克兰国防军清除了西维尔斯克东北部的俄军；2. 俄军在西维尔斯克南部取得了部分成功；3. 澄清了Zvanivka方向的前线；波克罗夫斯克：1. 乌克兰国防军在E-50公路城市段北部的反击取得了成功；2. 乌克兰国防军清除了波克罗夫斯克火车站的俄军；3. 乌克兰国防军清除了Soborny广场附近的俄军；3. 乌克兰国防军清除了波克罗夫斯克师范学校的俄军；4， 乌克兰国防军清除了波克罗夫斯克拉达的俄军" },
  { date: "2025-11-22", summary: "康斯坦丁尼夫卡：1. 俄军被从Oleksandro-Shultyne击退；2. 澄清了康斯坦丁尼夫卡东南方向的前线；波克罗夫斯克：1. 乌克兰国防军清除了米尔诺格勒东部的俄军；2. 俄军继续向Rivne方向渗透；3. 俄军继续向HeyHryshyne方向渗透；新帕夫利夫卡：1. 澄清了新帕夫利夫卡南部的前线" },
  { date: "2025-11-18", summary: "西维尔斯克：1. 澄清了西维尔斯克以东的前线；波克罗夫斯克：1. 乌克兰国防军向罗津斯克东部推进；2. 澄清了新经济区附近的前线；3. 乌克兰国防军已从Myrolyubivka撤退；4. 俄军继续向波克罗夫斯克渗透；扎波罗热：1. 澄清了Vesele东部的前线" },
  { date: "2025-11-17", summary: "库普扬斯克：1. 澄清了库普扬斯克北部的前线；波克罗夫斯克：1. 乌克兰国防军向Shakhove方向推进；2. 澄清了Shakhove以东的前线；3. 澄清了Novotoreske附近的前线；4. 俄军在Volodymyrivka南部取得了部分成功" },
  { date: "2025-11-16", summary: "全新更新功能测试，无前线变化" },
  { date: "2025-11-15", summary: "西维尔斯克：1. 澄清了Dronivka附近的前线；2. 乌克兰国防军向Verkhnokamyanske方向推进；康斯坦丁尼夫卡：1. 乌克兰国防军从Katerynivka撤退；波克罗夫斯克：1. 澄清了Volodymyrivka以东的前线；2. 澄清了Suvorove附近的前线；3. 澄清了米尔诺格勒以东的前线；4. 俄军在Rih取得了部分成功；扎波罗热：1. 乌克兰国防军从Novovasylivske撤退" },
  { date: "2025-11-14", summary: "波克罗夫斯克：1. 乌克兰国防军向Shakhove方向推进；2. 澄清了Volodymyrivka以东的前线；3.澄清了罗津斯克以东的前线；3. 俄军继续向米尔诺格勒渗透；4. 俄军在波克罗夫斯克南部取得了部分成功；5. 乌克兰国防军已从Udachne撤退；第聂伯彼得罗夫斯克：1. 澄清了Orestopil方向的前线；2. 澄清了Oleksiivka方向的前线；3. 澄清了Vyshneve方向的前线；4. 澄清了Yehorivka方向的前线；胡里艾伯勒：1. 俄军在Rivnopillia方向取得了部分成功" },
  { date: "2025-11-12", summary: "第聂伯彼得罗夫斯克：1. 澄清了Dachne附近的前线；2. 澄清了Filiia附近的前线；3. 澄清了Ivanivka附近的前线；4. 澄清了Vorone附近的前线；5. 乌克兰国防军从Kalynivske撤退；扎波罗热：1. 乌克兰国防军从Novohryhorivka撤退；2. 乌克兰国防军从Novovasylivske撤退" },
  { date: "2025-11-11", summary: "波克罗夫斯克：1. 澄清了米尔诺格勒附近的前线；2. 俄军在波克罗夫斯克南部取得了部分成功；3. 乌克兰国防军已从Chunyshyne撤退" },
  { date: "2025-11-07", summary: "康斯坦丁尼夫卡：1. 澄清了Predtechyne附近的前线；波克罗夫斯克：1. 俄军被从Shakhove东部击退；2. 澄清了Volodymyrivka南部的前线；3. 俄军在波克罗夫斯克南部取得了部分成功" },
  { date: "2025-11-02", summary: "波克罗夫斯克：1. 乌克兰国防军向Shakhove方向推进；2. 俄军在Chervonyi Lyman、Blahan和波克罗夫斯克方向取得了部分成功" },
  { date: "2025-10-29", summary: "波克罗夫斯克：1. 乌克兰国防军向Shakhove方向推进；2. 俄军在米尔诺格勒和Hryshyne方向取得了部分成功；3. 俄军继续向米尔诺格勒、Rih、Novopavlivka、波克罗夫斯克和Hryshyne方向渗透" },
  { date: "2025-10-28", summary: "波克罗夫斯克：1. 乌克兰国防军向Shakhove方向推进" },
  { date: "2025-10-27", summary: "库普扬斯克：1. 澄清了Pishchne附近的前线；波克罗夫斯克：1. 澄清了Shakhove东部的交战区；2. 澄清了Maiak附近的前线；3. 乌克兰国防军向Maiak推进" },
  { date: "2025-10-26", summary: "波克罗夫斯克：1. 乌克兰国防军清除了罗津斯克的俄军；2. 俄军向波克罗夫斯克西部和铁路南部渗透；3. 澄清了Kotlyne方向的前线；4. 澄清了Vovomykolaivka附近的前线" },
  { date: "2025-10-25", summary: "波克罗夫斯克：1. 乌克兰国防军向Shakhove和Pankivka方向推进；2. Volodymyrivka的俄军突击小组已被清除；3. 乌克兰国防军解放了Sukhetske和Zatyshok；4. 俄军在Kotlyne方向取得了部分成功" },
  { date: "2025-10-24", summary: "利曼：1. 乌克兰国防军解放了Torske；康斯坦丁尼夫卡：1. 俄军在Predtechyne方向取得了部分成功；2. 乌克兰国防军清除了城市附近的俄军突击小组；波克罗夫斯克：1. 俄军在Blahan方向取得了部分成功；2. 俄军向城市南部渗透；3. 澄清了Udachne西南的交战区；第聂伯彼得罗夫斯克：1. 俄军在Filiya方向取得了部分成功；2. 乌克兰国防军完全解放了Yanvaeske；3. 俄军占领了Poltava" },
  { date: "2025-10-17", summary: "库普扬斯克：1. 俄军在Pishchane方向取得了部分成功；西维尔斯克：1. 俄军在Verkhnokamyanske北部取得了部分成功；2. 澄清了Vyimvka南部的前线；康斯坦丁尼夫卡：1. 澄清了卡索夫亚尔附近的前线；2. 俄军向康斯坦丁尼夫卡东部渗透；3. 澄清了Dyliivka附近的前线；4. 战斗在Kleban-Byk东南进行；第聂伯彼得罗夫斯克：1. 俄军在Verbove南部取得了部分成功；2. 俄军在Poltavka附近取得了部分成功" },
  { date: "2025-10-15", summary: "苏梅：1. 乌克兰国防军向Oleksiivka推进；康斯坦丁尼夫卡：1. 澄清了托列茨克附近的前线；2. 俄军在Kleban-Byk方向取得了部分成功；波克罗夫斯克：1. 乌克兰国防军向Shakhove方向推进" },
  { date: "2025-10-14", summary: "苏梅：1. 乌克兰国防军向Oleksiivka推进；波克罗夫斯克：1. 俄军被从Mayak击退" },
  { date: "2025-10-13", summary: "波克罗夫斯克：1. 俄军被从Poltavka北部击退；2. 澄清了Volodymyrivka南部的情况；3. 澄清了Volodymyrivka内部的情况" },
  { date: "2025-10-12", summary: "康斯坦丁尼夫卡：1. 澄清了Nelipivka方向的前线；波克罗夫斯克：1. 乌克兰国防军解放了Novo Shakhovoe并向Shakhovoe方向推进；2. 澄清了Chervonyi Lyman、Balahan和Dymytrovka(Kotlyne)附近的前线；第聂伯彼得罗夫斯克：1. 俄军被从Yalta击退；2. 俄军在Filiia、Yanvaske、Kalynivske方向取得了部分成功；3. 澄清了Poltavka附近的前线；扎波罗热：1. 乌克兰国防军解放了Mali Shcherbaky、Shcherbaky和Stepove；2. 澄清了Orikhiv和Stepnohirsk方向的前线" },
  { date: "2025-10-09", summary: "利曼：俄军在Yampil方向取得了部分成功；俄军向Serebryanka西部渗透；西维尔斯克：乌克兰国防军在Verkhnokamyanske的反击取得了成功；澄清了Novoselivka附近的前线；俄军在Vyimka方向取得了部分成功；康斯坦丁尼夫卡：澄清了卡索夫亚尔的前线；俄军在Predtechyne方向取得了部分成功；澄清了Kleban-Byk附近的前线；波克罗夫斯克：乌克兰国防军在Novotoreske的反击取得了成功" },
  { date: "2025-10-03", summary: "乌克兰武装部队在Boikivka方向取得了成功；更新了波克罗夫斯克（第聂伯彼得罗夫斯克州）方向的前线" },
  { date: "2025-09-14", summary: "乌克兰武装部队在Kindrativka（苏梅）附近推进；乌克兰武装部队清除了库普扬斯克的俄军；乌克兰武装部队解放了Pankivka（波克罗夫斯克）" },
  { date: "2025-09-07", summary: "澄清了库普扬斯克北部的情况；俄军向Zarichne推进；澄清了Katerynivka附近的情况；澄清了Yablunivka附近的情况；乌克兰武装部队解放了Volodimyrivka并向南部推进；澄清了Novotoreske附近的情况；俄军向利曼（波克罗夫斯克）推进；乌克兰武装部队向Razine方向推进" },
  { date: "2025-09-02", summary: "更新了波克罗夫斯克方向的交战区和解放区域" },
  { date: "2025-09-01", summary: "更新了托列茨克至赫尔松的接触线，剩余部分制作中；俄军在Bila Hora方向取得了部分成功" },
  { date: "2025-08-31", summary: "更新了苏梅至托列茨克方向的前线，剩余部分制作中..." }
];

// 渲染每日更新列表（并附加按压交互）
if (updateList) {
  updates.forEach(item => {
    const div = document.createElement('div');
    div.className = 'update-item';
    div.dataset.date = item.date;
    const dateLabel=document.createElement('span'); dateLabel.className='update-date'; dateLabel.textContent=item.date;
    const summary=document.createElement('span'); summary.className='update-summary'; summary.innerHTML=item.summary;
    div.append(dateLabel,summary);
    div.tabIndex = 0;
    div.setAttribute('role', 'button');
    div.querySelectorAll('a[target="_blank"]').forEach(a => { a.rel = 'noopener noreferrer'; a.addEventListener('click', e => e.stopPropagation()); });
    div.addEventListener('keydown', e => { if (e.target === div && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); div.click(); } });
    // The list uses one moving selection surface, never scale individual rows.
    div.onclick = () => {
      const [yyyy, mm, dd] = item.date.split('-');
      const date = new Date(Date.UTC(Number(yyyy), Number(mm) - 1, Number(dd)));
      updateDate(date);
    };
    updateList.appendChild(div);
  });
  // 与当前日期同步一次“永久高亮”
  syncSelectedToList();
}

/* ===================== 永久选中高亮（列表内） ===================== */
function setSelectedUpdateItem(dateStr, scroll=true){
  const list=document.getElementById('update-list');if(!list)return;
  const old=list.querySelector('.update-item.selected');
  const next=dateStr?[...list.querySelectorAll('.update-item')].find(el=>el.dataset.date===dateStr):null;
  if(old&&old!==next){old.classList.remove('selected');old.setAttribute('aria-current','false');}
  if(next&&old!==next){next.classList.add('selected');next.setAttribute('aria-current','date');}
  let lens=list.querySelector('.update-lens');
  if(!lens){lens=document.createElement('div');lens.className='update-lens';lens.setAttribute('aria-hidden','true');list.prepend(lens);}
  if(!next||!list.getClientRects().length){lens.classList.remove('visible');return;}
  const a=list.getBoundingClientRect(),r=next.getBoundingClientRect();
  const y=r.top-a.top+list.scrollTop;
  lens.style.height=r.height+'px';lens.style.transform='translate3d(0,'+y+'px,0)';
  lens.classList.add('visible');
  if(scroll&&(r.top<a.top||r.bottom>a.bottom))list.scrollTo({top:Math.max(0,y-(list.clientHeight-r.height)/2),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
}
function syncSelectedToList(){
  const dateStr = requestedDateStr || loadedDateStr;
  if (dateStr) setSelectedUpdateItem(dateStr);
}

/* ===================== 按压效果：缩小 + 黑色外框 ===================== */
function makePressable(el){
  if (!el || el.classList.contains('button-pressable')) return;
  el.classList.add('button-pressable');
  // 指针按下/抬起
  el.addEventListener('pointerdown', () => el.classList.add('is-pressed'));
  const clear = () => el.classList.remove('is-pressed');
  el.addEventListener('pointerup', clear);
  el.addEventListener('pointerleave', clear);
  el.addEventListener('pointercancel', clear);
  el.addEventListener('blur', clear);
  // 键盘
  el.addEventListener('keydown', (e) => {
    if (e.code === 'Space' || e.code === 'Enter') el.classList.add('is-pressed');
  });
  el.addEventListener('keyup', (e) => {
    if (e.code === 'Space' || e.code === 'Enter') el.classList.remove('is-pressed');
  });
}

// 把按压效果应用到固定按钮与图标（含新加的 🌐 面板控件）
[
  prevBtn, nextBtn, openCalBtn, todayBtn, closeCalBtn, jumpLatestBtn,
  bellButton, closeUpdatePanel,
  infoIcon, closeInfoBtn,
  globeIcon, closeGeoBtn, geoGoBtn
].forEach(makePressable);

// 左侧所有图标（若需要）
document.querySelectorAll('.icon').forEach(makePressable);

function removeGeoMarker(){
  if (window.geoMarker){
    try { window.geoMarker.remove(); } 
    catch { map.removeLayer(window.geoMarker); }
    window.geoMarker = null;
  }
}

/* ===================== 经纬度搜索逻辑 ===================== */
function parseLatLng(text){
  // 允许：纬度,经度 / 纬度 , 经度（带空格）
  const m = String(text).trim().match(/^\s*([-+]?\d+(?:\.\d+)?)\s*,\s*([-+]?\d+(?:\.\d+)?)\s*$/);
  if (!m) return null;
  const lat = parseFloat(m[1]);
  const lng = parseFloat(m[2]);
  if (isNaN(lat) || isNaN(lng)) return null;
  if (lat < -90 || lat > 90)   return null;
  if (lng < -180 || lng > 180) return null;
  return { lat, lng };
}

function goToLatLng(){
  const v = geoInput?.value || '';
  const ll = parseLatLng(v);
  if (!ll){
    geoInput?.setAttribute('aria-invalid','true');
    const hint=document.querySelector('.geo-hint');if(hint)hint.textContent='请输入有效的纬度和经度。';
    showMessage('坐标格式不正确','error');
    return;
  }

  geoInput?.removeAttribute('aria-invalid');
  const hint=document.querySelector('.geo-hint');if(hint)hint.textContent='输入坐标，前往指定区域';
  if(touchLayout.matches)geoInput?.blur();
  map.setView([ll.lat, ll.lng]);

  if (!window.geoMarker){
    window.geoMarker = L.marker([ll.lat, ll.lng]).addTo(map);
  } else {
    window.geoMarker.setLatLng([ll.lat, ll.lng]);
  }
}

// 点击按钮或按回车触发定位
if (geoGoBtn) geoGoBtn.onclick = goToLatLng;
if (geoInput){
  const resetGeoValidation=()=>{geoInput.removeAttribute('aria-invalid');const hint=document.querySelector('.geo-hint');if(hint)hint.textContent='输入坐标，前往指定区域';};
  geoInput.addEventListener('input',resetGeoValidation);
  geoInput.addEventListener('change',resetGeoValidation);
  geoInput.addEventListener('focus',()=>{if(!geoInput.value.trim())resetGeoValidation();});
  geoInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') goToLatLng();
  });
}

/* ===================== 信息面板（计算与渲染） ===================== */

/** 设置：乌克兰不含克里米亚的总面积（m²）
 *  例：577_000 km² ≈ 577_000 * 1_000_000 m² = 577_000_000_000
 */
const UA_BASE_NO_CRIMEA_M2 = 576_628_000_000;

/* Name → 内部类型键 */
const TYPE_MAP = {
  red: 'occupied_after',
  dpr: 'occupied_before',
  lib: 'liberated',
  contested: 'gray'
};

/* 展示信息（颜色等可调） */
const INFO_META = {
  occupied_after:  { label: '全面入侵后被占', color: '#E60000' },
  occupied_before: { label: '全面入侵前被占', color: '#6f2dbd' },
  liberated:       { label: '已解放',         color: '#12b886' },
  gray:            { label: '交战区',         color: '#9e9e9e' }
};

/* 汇总：按类型求面积（m²） */
function sumAreasByType(geojson){
  const acc = { occupied_after: 0, occupied_before: 0, liberated: 0, gray: 0 };
  if (!geojson || !geojson.features) return acc;

  for (const f of geojson.features){
    const g = f.geometry?.type;
    if (g !== 'Polygon' && g !== 'MultiPolygon') continue;
    const name = f.properties?.Name?.toLowerCase();
    const key  = TYPE_MAP[name];
    if (!key) continue;
    try{ acc[key] += turf.area(f); }catch{ /* ignore */ }
  }
  return acc;
}

/* 找上一天（有更新）的日期字符串 */
function getPrevAvailable(dateStr){
  ensureAvailableDateStrsReady();
  return findAdjacentDate(dateStr, -1);
}

// —— 数字格式化 —— //
const toThsKm2 = v => (v / 1_000_000 / 1000);          // m² → 千平方公里
const fmtThs   = v => `${toThsKm2(v).toFixed(3)} ths. km²`;
const fmtPct   = v => `${(v * 100).toFixed(2)}%`;
const fmtDelta = v => {
  if (!Number.isFinite(v)) return '—';
  const km2 = (v / 1_000_000).toFixed(1);               // km²
  return (v === 0) ? '±0.0 km²' : (v > 0 ? `+${km2} km²` : `${km2} km²`);
};

/* 渲染信息面板 */
function addRow(wrap, labelText, color, curVal, pct, delta){
  const row = document.createElement('div');
  row.className = 'info-row';
  row.style.setProperty('--metric-color',color);

  // dot
  const dot = document.createElement('span');
  dot.className = 'info-dot';
  dot.style.background = color;

  // label
  const lab = document.createElement('div');
  lab.className = 'info-label';
  lab.textContent = labelText;

  // bar
  const barWrap = document.createElement('div');
  barWrap.className = 'info-bar-wrap';
  const bar = document.createElement('div');
  bar.className = 'info-bar';
  bar.style.background = color;
  bar.style.width = `${(Math.min(Math.max(pct, 0), 1) * 100).toFixed(2)}%`;
  barWrap.setAttribute('aria-hidden','true');
  barWrap.appendChild(bar);

  // Row3 左：面积 + Δ
  const left = document.createElement('div');
  left.className = 'info-val-left';
  left.innerHTML = `<span class="val">${fmtThs(curVal)}</span><span class="delta">${fmtDelta(delta)}</span>`;

  // Row3 右：百分比
  const pctEl = document.createElement('div');
  pctEl.className = 'info-pct';
  pctEl.textContent = fmtPct(pct);

  row.appendChild(dot);
  row.appendChild(lab);
  row.appendChild(barWrap);
  row.appendChild(left);
  row.appendChild(pctEl);
  wrap.appendChild(row);
}

// —— 主渲染：把 “总暂时被占” 也用 addRow —— //
let infoRequest = 0;
async function renderInfoPanel(dateStr){
  const requestId = ++infoRequest;
  const panelContent = document.getElementById('info-content');
  if (panelContent) { panelContent.innerHTML='<div class="panel-state"><span class="ui-spinner" aria-hidden="true"></span><span>加载中…</span></div>'; panelContent.setAttribute('aria-busy','true'); }
  const curUrl  = `data/frontline-${dateStr}.json`;
  const prevStr = getPrevAvailable(dateStr);
  const prevUrl = prevStr ? `data/frontline-${prevStr}.json` : null;

  let cur = null, prev = null;
  try{
    const r = await fetch(curUrl); if (!r.ok) throw 0;
    cur = await r.json();
  }catch{ if (requestId === infoRequest && panelContent) {panelContent.textContent='无法读取当日统计';panelContent.removeAttribute('aria-busy');} return; }

  if (prevUrl){
    try{
      const r2 = await fetch(prevUrl); if (!r2.ok) throw 0;
      prev = await r2.json();
    }catch{ prev = null; }
  }else{
    prev = null;
  }
  if (requestId !== infoRequest || dateStr !== loadedDateStr) return;

  panelContent?.removeAttribute('aria-busy');
  const curSum  = sumAreasByType(cur);
  const prevSum = sumAreasByType(prev);

  const A = curSum.occupied_after   || 0;  // after
  const B = curSum.occupied_before  || 0;  // before
  const L = curSum.liberated        || 0;  // liberated

  const A_prev = prevSum.occupied_after  || 0;
  const B_prev = prevSum.occupied_before || 0;
  const L_prev = prevSum.liberated       || 0;

  const BASE = (UA_BASE_NO_CRIMEA_M2 && UA_BASE_NO_CRIMEA_M2 > 0)
    ? UA_BASE_NO_CRIMEA_M2
    : (A + B + L || 1);

  // 百分比口径
  const denomAfter = Math.max(BASE - B, 1);
  const pctAfter   = A / denomAfter;

  const pctBefore  = B / BASE;

  const T          = A + B;
  const pctTotal   = T / BASE;

  const denomLib   = Math.max(T, 1);
  const pctLib     = L / denomLib;

  // 变化量
  const dA = prev ? A - A_prev : NaN;
  const dB = prev ? B - B_prev : NaN;
  const dT = prev ? T - (A_prev + B_prev) : NaN;
  const dL = prev ? L - L_prev : NaN;

  // 渲染
  const wrap = document.getElementById('info-content');
  if (!wrap) return;
  wrap.innerHTML = '';

  const LBL_AFTER  = '全面入侵后被占';
  const LBL_BEFORE = '全面入侵前被占';
  const LBL_LIB    = '已解放';
  const LBL_TOTAL  = '总暂时被占';

  const C_AFTER  = '#E60000';
  const C_BEFORE = '#6f2dbd';
  const C_LIB    = '#12b886';
  const C_TOTAL  = '#ff3232';

  addRow(wrap, LBL_AFTER,  C_AFTER,  A, pctAfter, dA);
  addRow(wrap, LBL_BEFORE, C_BEFORE, B, pctBefore, dB);
  addRow(wrap, LBL_LIB,    C_LIB,    L, pctLib,   dL);
  addRow(wrap, LBL_TOTAL,  C_TOTAL,  T, pctTotal, dT);   // 样式统一
}

/* ===================== 右键 / 长按：在该点放置定位标记并显示坐标 ===================== */

// 复用与 🌐 搜索同一个标记（如果你前面已有 geoMarker，就不会重复声明）
window.geoMarker = window.geoMarker || null;

// 小工具：WGS-84 显示、MGRS 转换（mgrs 库可选）
function fmtWGS84(latlng) {
  return `${latlng.lat.toFixed(5)}, ${latlng.lng.toFixed(5)}`;
}
function toMGRS(latlng) {
  try {
    if (window.mgrs) return window.mgrs.forward([latlng.lng, latlng.lat], 5);
  } catch (_) {}
  return '—';
}

// 生成弹窗 DOM（带复制按钮）
function buildCoordPopup(latlng) {
  const wgs = fmtWGS84(latlng);
  const mgrs = toMGRS(latlng);

  const wrap = document.createElement('div');
  wrap.className = 'coord-card';
  wrap.innerHTML = `
    <div class="coord-title">地图坐标 <span>点击地图关闭</span></div>
    <div class="coord-row">
      <div class="coord-label">WGS-84</div>
      <div class="coord-value">${wgs}</div>
      <button class="coord-copy" data-copy="${wgs}" title="复制" aria-label="复制坐标"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="3"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg></button>
    </div>
    <div class="coord-row">
      <div class="coord-label">MGRS</div>
      <div class="coord-value">${mgrs}</div>
      <button class="coord-copy" data-copy="${mgrs}" title="复制" aria-label="复制坐标"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="3"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg></button>
    </div>
  `;
  wrap.querySelectorAll('.coord-copy').forEach(btn => {
    makePressable(btn);
    btn.addEventListener('click', async () => {
      const txt=btn.getAttribute('data-copy')||'';
      if(!txt||txt==='—'){showMessage('没有可复制的坐标','error');return;}
      try{
        if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(txt);
        else{
          const ta=document.createElement('textarea');ta.value=txt;ta.style.position='fixed';ta.style.opacity='0';document.body.appendChild(ta);ta.select();
          try{if(!document.execCommand('copy'))throw Error('copy failed');}finally{ta.remove();}
        }
        showMessage('坐标已复制','success');btn.dataset.copied='true';
        setTimeout(()=>delete btn.dataset.copied,1000);
      }catch{showMessage('无法复制坐标','error');}
    });
  });
  return wrap;
}

// 在指定点放置/移动标记并弹出坐标卡片
function dropMarkerAt(latlng) {
  if (!window.geoMarker) {
    window.geoMarker = L.marker(latlng).addTo(map);
  } else {
    window.geoMarker.setLatLng(latlng);
  }
  const content = buildCoordPopup(latlng);
  window.geoMarker.bindPopup(content, {
    className: 'coord-popup',
    closeButton: false,
    autoPan: true,
    maxWidth: 280
  }).openPopup();
}

// 右键生成坐标
map.on('contextmenu', (e) => {
  // ★ 在批注上右键：交给批注自己的菜单；不要触发地图坐标弹窗
  if (e.originalEvent?.target?.closest?.('.leaflet-note')) return;

  if (drawActive) { 
    e.originalEvent?.preventDefault?.(); 
    return; 
  }
  e.originalEvent?.preventDefault?.();
  dropMarkerAt(e.latlng);
});

// 屏蔽浏览器默认右键菜单：绘图时也屏蔽
map.getContainer().addEventListener('contextmenu', (ev) => {
  if (drawActive) { ev.preventDefault(); return; }
  // 非绘图状态就按你原来的处理（你原来也是 preventDefault）
  ev.preventDefault();
}, { passive: false });

// —— 移动端：长按 —— //
let __lpTimer = null;
let __lpLatLng = null;

map.on('touchstart', (e) => {
  if (drawActive || rulerActive) return; // 绘图或测量时禁用长按
  const touch = e.originalEvent.touches[0];
  if (!touch) return;
  __lpLatLng = map.mouseEventToLatLng(touch);
  clearTimeout(__lpTimer);
  __lpTimer = setTimeout(() => {
    if (__lpLatLng) dropMarkerAt(__lpLatLng);
    __lpTimer = null;
  }, 600);
});

map.on('touchmove', (e) => {
  const touch = e.originalEvent.touches[0];
  if (!touch) return;
  clearTimeout(__lpTimer); __lpTimer = null; __lpLatLng = null; // 拖动地图不是长按
});

map.on('touchend touchcancel', () => {
  clearTimeout(__lpTimer);
  __lpTimer = null;
  __lpLatLng = null;
});

map.on('click', (e) => {
  hideFormatBar();
  if (rulerActive) return; // ← Ruler 模式下，click 被用来加点，不删 pin
  if (window.geoMarker){
    try{ window.geoMarker.remove(); }catch{ map.removeLayer(window.geoMarker); }
    window.geoMarker = null;
  }
});

// ★ 一次性创建右键编辑条
const _fmtBar = document.createElement('div');
_fmtBar.id = 'note-format-bar';
_fmtBar.innerHTML = `
  <select id="fmt-font" aria-label="字体">
    <option value="">字体</option>
    <!-- 中文无衬线（推荐默认） -->
    <option value='"Noto Sans SC","PingFang SC","Microsoft YaHei","Source Han Sans SC","Hiragino Sans GB",Arial,Helvetica,sans-serif'>
      中文无衬线（推荐）
    </option>
    <!-- 中文衬线 -->
    <option value='"Source Han Serif SC","Songti SC","Noto Serif SC","STSong","SimSun",serif'>
      中文衬线
    </option>
    <!-- 开源中文（文楷类，若系统未装会回退） -->
    <option value='"LXGW WenKai","Noto Sans SC","Microsoft YaHei",sans-serif'>
      霞鹜文楷（可选）
    </option>
    <!-- 常见西文字体栈（有中文时会回退到系统中文） -->
    <option value='Inter,Arial,Helvetica,sans-serif'>Inter</option>
    <option value='Arial,Helvetica,sans-serif'>Arial</option>
    <option value='Segoe UI,Arial,Helvetica,sans-serif'>Segoe UI</option>
    <option value='Helvetica,Arial,sans-serif'>Helvetica</option>
  </select>
  <select id="fmt-size" aria-label="字号">
    <option value="">字号</option>
    <option value="12">12</option>
    <option value="14">14</option>
    <option value="16">16</option>
    <option value="18">18</option>
    <option value="20">20</option>
    <option value="24">24</option>
    <option value="28">28</option>
    <option value="32">32</option>
  </select>
  <span class="divider"></span>
  <button id="fmt-bold" title="粗体" aria-label="粗体"><b>B</b></button>
  <button id="fmt-italic" title="斜体" aria-label="斜体"><i>I</i></button>
  <button id="fmt-underline" title="下划线" aria-label="下划线"><u>U</u></button>
`;
document.body.appendChild(_fmtBar);

let _noteLastRange = null;

// 保存选区（仅限 note-text 内）
function saveNoteSelection() {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const r = sel.getRangeAt(0);
  // 只保存 .note-text 内的选区
  const anc = sel.anchorNode;
  if (anc && (anc.nodeType === 3 ? anc.parentElement : anc).closest('.note-text')) {
    _noteLastRange = r.cloneRange();
  }
}
function restoreNoteSelection() {
  if (!_noteLastRange) return false;
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(_noteLastRange);
  return true;
}

// 在进入编辑时，给 note 文本绑定保存选区
const _origEnterNoteEdit = enterNoteEdit;
enterNoteEdit = function(marker){
  _origEnterNoteEdit(marker);
  const el = marker.getElement()?.querySelector('.note-text');
  if (!el) return;
  // 鼠标/键盘变化时都保存最新选区
  ['keyup','mouseup'].forEach(evt => {
    el.addEventListener(evt, saveNoteSelection);
  });
  // 右键时弹出菜单
  el.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();      // 保留当前选区，但阻止浏览器菜单
    saveNoteSelection();      // 确保已保存
    showFormatBar(ev.clientX, ev.clientY);
  });
};

// 关闭编辑时，顺手隐藏工具条
const _origExitNoteEdit = exitNoteEdit;
exitNoteEdit = function(){
  hideFormatBar();
  _origExitNoteEdit();
};

// 展示/隐藏工具条
function showFormatBar(x, y){
  const bar = document.getElementById('note-format-bar');
  if (!bar) return;
  bar.style.display = 'flex';
  // 简单避让视口边缘
  const {width:w,height:h} = bar.getBoundingClientRect();
  const vw = window.innerWidth, vh = window.innerHeight;
  const left = Math.max(8,Math.min(x, vw - w - 8));
  const top  = Math.max(8,Math.min(y, vh - h - 8));
  bar.style.left = `${left}px`;
  bar.style.top  = `${top}px`;
}
function hideFormatBar(){
  const bar = document.getElementById('note-format-bar');
  if (bar) bar.style.display = 'none';
}

// 点击外部收起
document.addEventListener('mousedown', (e) => {
  const bar = document.getElementById('note-format-bar');
  if (!bar || bar.style.display === 'none') return;
  if (e.target.closest('#note-format-bar') || e.target.closest('.note-text')) return;
  hideFormatBar();
});

// 工具条指令
function wrapWithSpanStyle(styleObj){
  // 用 insertHTML 包一层 <span style="...">选中文本</span>
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const txt = sel.toString();
  if (!txt) return;
  const styleStr = Object.entries(styleObj).map(([k,v]) => `${k}:${v}`).join(';');
  const html = `<span style="${styleStr}">${txt.replace(/</g,'&lt;').replace(/>/g,'&gt;')}</span>`;
  document.execCommand('insertHTML', false, html);
}

function applyBold(){ document.execCommand('bold'); }
function applyItalic(){ document.execCommand('italic'); }
function applyUnderline(){ document.execCommand('underline'); }

// 绑定格式按钮
(function bindFormatBar(){
  const bar = document.getElementById('note-format-bar');
  if (!bar) return;

  const fontSel = bar.querySelector('#fmt-font');
  const sizeSel = bar.querySelector('#fmt-size');
  const bBtn = bar.querySelector('#fmt-bold');
  const iBtn = bar.querySelector('#fmt-italic');
  const uBtn = bar.querySelector('#fmt-underline');

  // 按钮：阻止鼠标按下夺走焦点，点击时恢复选区后执行命令
  [bBtn, iBtn, uBtn].forEach(btn => {
    btn?.addEventListener('mousedown', e => e.preventDefault());
    btn?.addEventListener('click', () => {
      restoreNoteSelection();
      (btn===bBtn ? applyBold : btn===iBtn ? applyItalic : applyUnderline)();
    });
  });

  // ⚠️ 不要对 select 做 mousedown.preventDefault()，否则不会展开
  fontSel?.addEventListener('change', () => {
    restoreNoteSelection();
    const val = fontSel.value.trim();
    if (val) wrapWithSpanStyle({ 'font-family': val });
  });

  sizeSel?.addEventListener('change', () => {
    restoreNoteSelection();
    const val = sizeSel.value.trim();
    if (val) wrapWithSpanStyle({ 'font-size': `${val}px` });
  });

  // 加一条兜底：编辑批注时，任何选区变化都缓存
  document.addEventListener('selectionchange', () => {
    if (noteEditing) saveNoteSelection();
  });
})();

// Initialize after all declarations and handlers.
loadAvailableDates().catch(err => { console.error(err); showMessage('地图初始化失败','error'); });

// Shared disclosure, focus restoration, and tooltip behavior; map tools retain their existing handlers.
(() => {
  const pairs=[['btn-geo','geo-panel'],['btn-updates','update-panel'],['btn-info','info-panel'],['btn-basemap','basemap-panel'],['btn-ruler','ruler-panel'],['btn-draw','draw-panel'],['open-calendar','calendar-popup']];
  for(const [buttonId,panelId] of pairs){
    const trigger=document.getElementById(buttonId),panel=document.getElementById(panelId);
    if(!trigger||!panel)continue;
    panel.setAttribute('role','region');
    const heading=panel.querySelector('.calendar-header strong,.update-header strong,.update-header>span,.panel-title');
    if(heading){heading.id=panelId+'-title';panel.setAttribute('aria-labelledby',heading.id);}
    const close=panel.querySelector('.close-btn');
    close?.addEventListener('click',()=>trigger.focus({preventScroll:true}));
  }
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||e.defaultPrevented||noteEditing)return;
    const open=pairs.find(([,id])=>!document.getElementById(id)?.classList.contains('hidden'));
    if(open||panelMotion.pending()){e.preventDefault();panelMotion.dismiss(true);}
  });
  document.querySelectorAll('button,.bm-item').forEach(makePressable);
  const tip=document.getElementById('ui-tooltip');
  let timer,owner=null;
  function hide(){clearTimeout(timer);tip.hidden=true;owner=null;}
  function show(el){
    hide(); if(!el||el.disabled||!el.dataset.tooltip)return;
    owner=el;timer=setTimeout(()=>{
      if(owner!==el)return;
      tip.textContent=el.dataset.tooltip;tip.hidden=false;
      const b=el.getBoundingClientRect(),t=tip.getBoundingClientRect();
      const sidebar=el.closest('#sidebar'),side=!!sidebar;
      const x=side?b.right+10:b.left+(b.width-t.width)/2;
      const y=side?b.top+(b.height-t.height)/2:el.closest('.control-panel')?b.top-t.height-8:b.bottom+8;
      tip.style.left=Math.max(8,Math.min(x,innerWidth-t.width-8))+'px';
      tip.style.top=Math.max(8,Math.min(y,innerHeight-t.height-8))+'px';
    },350);
  }
  document.querySelectorAll('button[title],.bm-item[title]').forEach(el=>{
    el.dataset.tooltip=el.title;el.removeAttribute('title');
    if(!el.getAttribute('aria-label'))el.setAttribute('aria-label',el.dataset.tooltip);
    el.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse')show(el)});
    el.addEventListener('pointerleave',hide);
    el.addEventListener('focus',()=>show(el));el.addEventListener('blur',hide);el.addEventListener('click',hide);
  });
  window.addEventListener('resize',hide,{passive:true});
})();

// Native keyboard radio behavior and persistent visual highlight nodes for upstream GlassLens.
(() => {
  for(const group of document.querySelectorAll('[data-liquid-segment]')){
    const items=[...group.querySelectorAll('button')];
    const sync=()=>{
      for(const item of items){
        const on=item.classList.contains('selected');item.setAttribute('role','radio');item.setAttribute('aria-checked',String(on));item.removeAttribute('aria-pressed');item.tabIndex=on?0:-1;
        let lens=item.querySelector('[data-glass-highlight]');
        if(on&&!lens){lens=document.createElement('span');lens.dataset.glassHighlight='';lens.setAttribute('aria-hidden','true');item.prepend(lens);}
        if(!on&&lens)lens.remove();
      }
    };
    sync();group.addEventListener('click',sync);
    group.addEventListener('keydown',e=>{
      const d={ArrowLeft:-1,ArrowUp:-1,ArrowRight:1,ArrowDown:1}[e.key];
      if(d===undefined&&e.key!=='Home'&&e.key!=='End')return;
      const i=items.indexOf(document.activeElement);if(i<0)return;e.preventDefault();
      const next=items[e.key==='Home'?0:e.key==='End'?items.length-1:(i+d+items.length)%items.length];next.click();next.focus();
    });
  }
  const list=document.getElementById('update-list');
  if(list)new ResizeObserver(()=>{if(!updatePanel.classList.contains('hidden'))setSelectedUpdateItem(requestedDateStr||loadedDateStr,false);}).observe(list);
})();

// Keep decorative WebGL overdraw out of the scrollable content box. The outer
// glass host is clipped; only the real content can scroll on short viewports.
(() => {
  for(const id of ["calendar-popup","geo-panel","ruler-panel","draw-panel","basemap-panel"]){
    const panel=document.getElementById(id);if(!panel)continue;
    const header=panel.firstElementChild;if(!header)continue;
    const body=document.createElement('div');body.className='panel-scroll';
    while(header.nextSibling)body.appendChild(header.nextSibling);
    panel.appendChild(body);
  }
  for(const id of ['calendar-popup','update-panel','info-panel','geo-panel','ruler-panel','draw-panel','basemap-panel']){
    const panel=document.getElementById(id);if(!panel)continue;
    const live=document.createElement('div');live.className='popup-live-content';live.dataset.glassList='';
    while(panel.firstChild)live.appendChild(panel.firstChild);panel.appendChild(live);
  }
  const dock=document.getElementById('sidebar');
  if(dock){const body=document.createElement('div');body.className='dock-scroll';while(dock.firstChild)body.appendChild(dock.firstChild);dock.appendChild(body);}
})();

// Mobile controls: a deliberate pan/draw switch, so a swipe never accidentally creates a shape.
const touchLayout=mobileUI;
const drawActions=document.querySelector('#draw-panel .draw-actions');
const drawToolbar=document.querySelector('#draw-panel .draw-toolbar');
const drawModeSwitch=document.querySelector('#draw-panel .mobile-draw-switch');
function syncDrawLayout(){
  if(!drawActions||!drawToolbar||!drawModeSwitch)return;
  if(touchLayout.matches){
    if(drawModeSwitch.nextElementSibling!==drawActions)drawModeSwitch.after(drawActions);
  }else if(drawToolbar.nextElementSibling!==drawActions)drawToolbar.after(drawActions);
  const compact=touchLayout.matches&&touchDrawEnabled;
  drawPanel.classList.toggle('touch-draw-compact',compact);
  drawToolbar.inert=compact;
  drawToolbar.setAttribute('aria-hidden',String(compact));
  // Let the native grow surface remeasure its new intrinsic height.
  drawPanel.dispatchEvent(new Event('glass-measure'));
}
const mapHost=map.getContainer();
const touchPanBtn=document.getElementById('touch-pan'),touchDrawBtn=document.getElementById('touch-draw');
let touchDrawEnabled=false,touchPointer=null,gestureState=null;
const strokeMode=()=>['pen','line','arrow','rect','circle'].includes(drawMode);
function restoreTouchMapGestures(){
  if(!gestureState)return;
  if(gestureState.drag)map.dragging.enable();else map.dragging.disable();
  if(gestureState.zoom)map.touchZoom.enable();else map.touchZoom.disable();
  gestureState=null;mapHost.classList.remove('touch-ink');
}
function syncTouchMapGestures(){
  if(drawActive&&touchDrawEnabled&&strokeMode()){
    if(!gestureState)gestureState={drag:map.dragging.enabled(),zoom:map.touchZoom.enabled()};
    map.dragging.disable();map.touchZoom.disable();mapHost.classList.add('touch-ink');
  }else restoreTouchMapGestures();
}
function cancelTouchStroke(){
  if(touchPointer===null)return;
  const id=touchPointer;touchPointer=null;drawing=false;discardTemp();
  try{if(mapHost.hasPointerCapture(id))mapHost.releasePointerCapture(id)}catch{}
}
function setTouchDraw(on){
  if(!on)cancelTouchStroke();
  touchDrawEnabled=!!on&&drawActive&&touchLayout.matches;
  touchPanBtn?.setAttribute('aria-pressed',String(!touchDrawEnabled));
  touchDrawBtn?.setAttribute('aria-pressed',String(touchDrawEnabled));
  syncDrawLayout();
  const hint=document.getElementById('touch-mode-hint');
  if(hint)hint.textContent=touchDrawEnabled?'单指在地图上绘制；移动地图时切回移动模式。':'拖动或双指缩放地图，切换后开始绘图。';
  syncTouchMapGestures();
}
touchPanBtn?.addEventListener('click',()=>setTouchDraw(false));
touchDrawBtn?.addEventListener('click',()=>setTouchDraw(true));
touchLayout.addEventListener('change',()=>{if(!touchLayout.matches)setTouchDraw(false);else syncDrawLayout();});
syncDrawLayout();
function pointerLL(e){return map.mouseEventToLatLng(e);}
function inkStart(id,point){
  if(touchPointer!==null)return false;
  touchPointer=id;onDownRight({latlng:pointerLL(point),originalEvent:{button:2}});return true;
}
function inkMove(point){onMoveRight({latlng:pointerLL(point)});}
function inkEnd(point){
  inkMove(point);touchPointer=null;onUpRight({latlng:pointerLL(point)});syncTouchMapGestures();
}
function inkTarget(e){return drawActive&&touchDrawEnabled&&strokeMode()&&!e.target.closest?.('.leaflet-control,.leaflet-popup,.leaflet-note');}
// Touch Events are handled directly because Leaflet/browser pointer-to-touch synthesis can
// cancel a captured PointerEvent when the map's gesture recognizer sees the same touch.
mapHost.addEventListener('touchstart',e=>{
  if(!inkTarget(e))return;
  e.preventDefault();e.stopImmediatePropagation();
  if(e.touches.length!==1){cancelTouchStroke();return;}
  const t=e.changedTouches[0];if(t)inkStart(t.identifier,t);
},{capture:true,passive:false});
mapHost.addEventListener('touchmove',e=>{
  if(touchPointer===null||!touchDrawEnabled)return;
  e.preventDefault();e.stopImmediatePropagation();
  if(e.touches.length!==1){cancelTouchStroke();return;}
  const t=Array.from(e.changedTouches).find(t=>t.identifier===touchPointer);if(t)inkMove(t);
},{capture:true,passive:false});
mapHost.addEventListener('touchend',e=>{
  if(touchPointer===null)return;
  const t=Array.from(e.changedTouches).find(t=>t.identifier===touchPointer);if(!t)return;
  e.preventDefault();e.stopImmediatePropagation();inkEnd(t);
},{capture:true,passive:false});
mapHost.addEventListener('touchcancel',()=>{cancelTouchStroke();syncTouchMapGestures();},{capture:true,passive:false});
// Stylus pointer events are distinct from touchscreen touch events.
mapHost.addEventListener('pointerdown',e=>{
  if(e.pointerType!=='pen'||!inkTarget(e)||!e.isPrimary||touchPointer!==null)return;
  e.preventDefault();e.stopImmediatePropagation();
  if(inkStart(e.pointerId,e)){try{mapHost.setPointerCapture(e.pointerId)}catch{}}
},true);
mapHost.addEventListener('pointermove',e=>{
  if(e.pointerType!=='pen'||e.pointerId!==touchPointer)return;
  e.preventDefault();e.stopImmediatePropagation();inkMove(e);
},true);
mapHost.addEventListener('pointerup',e=>{
  if(e.pointerType!=='pen'||e.pointerId!==touchPointer)return;
  e.preventDefault();e.stopImmediatePropagation();inkEnd(e);
  try{if(mapHost.hasPointerCapture(e.pointerId))mapHost.releasePointerCapture(e.pointerId)}catch{}
},true);
for(const event of ['pointercancel','lostpointercapture'])mapHost.addEventListener(event,e=>{
  if(e.pointerType==='pen'&&e.pointerId===touchPointer){cancelTouchStroke();syncTouchMapGestures();}
},true);
window.addEventListener('blur',()=>{cancelTouchStroke();syncTouchMapGestures();});
const vv=window.visualViewport;
let viewportFrame=0,keyboardMotion=null,lastKeyboard=0;
const keyboardChrome=[document.getElementById('sidebar'),document.querySelector('.control-panel'),document.querySelector('.logo-bar')].filter(Boolean);
const keyboardReduced=matchMedia('(prefers-reduced-motion: reduce)');
function updateMobileViewport(){
  if(viewportFrame)return;
  viewportFrame=requestAnimationFrame(()=>{
    viewportFrame=0;
    const h=vv?vv.height:window.innerHeight;
    const keyboard=Math.max(0,window.innerHeight-h-(vv?.offsetTop||0));
    const wasOpen=document.body.classList.contains('keyboard-open');
    const nextOpen=touchLayout.matches&&keyboard>100&&(document.activeElement===geoInput||wasOpen)&&geoPanel.dataset.motion==='open';
    const changed=wasOpen!==nextOpen;
    const moving=changed||(nextOpen&&Math.abs(keyboard-lastKeyboard)>2);
    const animate=moving&&geoPanel.dataset.motion==='open'&&!keyboardReduced.matches&&typeof geoPanel.animate==='function';
    const from=animate?geoPanel.getBoundingClientRect():null;
    if(moving&&keyboardMotion){keyboardMotion.cancel();keyboardMotion=null;}
    document.documentElement.style.setProperty('--ui-vh',h+'px');
    document.documentElement.style.setProperty('--ui-keyboard',keyboard+'px');
    document.body.classList.toggle('keyboard-open',nextOpen);
    lastKeyboard=keyboard;
    if(changed)for(const el of keyboardChrome)el.inert=nextOpen;
    if(from){
      const to=geoPanel.getBoundingClientRect();
      if(Math.abs(from.x-to.x)+Math.abs(from.y-to.y)+Math.abs(from.width-to.width)>1){
        // Animate actual position and width, not a scaled screenshot of the input.
        // Retarget from the current visible rectangle when the keyboard reports intermediate sizes.
        const key=r=>({left:r.left+'px',top:r.top+'px',width:r.width+'px',bottom:'auto',transform:'none'});
        const motion=geoPanel.animate([key(from),key(to)],{duration:changed?240:160,easing:'cubic-bezier(.22,.75,.22,1)',fill:'both'});
        keyboardMotion=motion;geoPanel.dataset.keyboardMotion='moving';
        motion.finished.then(()=>{if(keyboardMotion===motion){keyboardMotion=null;motion.cancel();delete geoPanel.dataset.keyboardMotion;geoPanel.dispatchEvent(new Event('glass-measure'));}},()=>{});
      }else delete geoPanel.dataset.keyboardMotion;
    }else if(moving)delete geoPanel.dataset.keyboardMotion;
  });
}
vv?.addEventListener('resize',updateMobileViewport,{passive:true});
vv?.addEventListener('scroll',updateMobileViewport,{passive:true});
window.addEventListener('resize',updateMobileViewport,{passive:true});
geoInput?.addEventListener('focus',updateMobileViewport);
geoInput?.addEventListener('blur',updateMobileViewport);
window.addEventListener('kalyna-panel-phase',e=>{if(e.detail.id==='geo-panel'&&e.detail.phase!=='open'){if(keyboardMotion){keyboardMotion.cancel();keyboardMotion=null;delete geoPanel.dataset.keyboardMotion;}updateMobileViewport();}});
updateMobileViewport();

// All seven panels share a serial, last-intent-wins motion controller.
// The map stays interactive; only the transitioning surface is inert.
const panelMotion=(()=>{
  const specs=[
    ['btn-geo','geo-panel',()=>{},()=>removeGeoMarker()],
    ['btn-updates','update-panel',()=>syncSelectedToList(),()=>{}],
    ['btn-info','info-panel',()=>{if(loadedDateStr)renderInfoPanel(loadedDateStr)},()=>{}],
    ['btn-basemap','basemap-panel',()=>{},()=>{}],
    ['btn-ruler','ruler-panel',()=>enableRuler(),()=>disableRuler()],
    ['btn-draw','draw-panel',()=>enableDraw(),()=>disableDraw()],
    ['open-calendar','calendar-popup',()=>openCalendarView(),()=>{}]
  ].map(([buttonId,panelId,onOpen,onClose])=>({button:document.getElementById(buttonId),panel:document.getElementById(panelId),onOpen,onClose})).filter(s=>s.button&&s.panel);
  let current=null,wanted=null,running=false;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const setState=(s,phase)=>{
    s.panel.dataset.motion=phase;
    s.panel.inert=phase!=='open';
    s.button.setAttribute('aria-expanded',String(phase==='opening'||phase==='open'));
    window.dispatchEvent(new CustomEvent('kalyna-panel-phase',{detail:{id:s.panel.id,phase}}));
  };
  for(const s of specs){
    s.panel.classList.add('hidden');setState(s,'closed');
    s.button.setAttribute('aria-controls',s.panel.id);
    s.button.onclick=()=>request(wanted===s?null:s);
    const close=s.panel.querySelector('.close-btn');
    if(close)close.onclick=()=>{if(current===s||wanted===s)request(null);};
  }
  function request(next){
    wanted=next;
    if(!running)void drain();
  }
  function dismiss(focus){
    const prior=current||wanted;
    if(focus)prior?.button.focus({preventScroll:true});
    request(null);
  }
  async function bubble(s,opening,switching=false){
    const p=s.panel;
    if(reduced.matches)return;
    // An early click can land before the deferred glass bundle has initialized.
    if(opening&&typeof window.kalynaPopupMotion!=='function')await new Promise(resolve=>{
      const ready=()=>{clearTimeout(timer);window.removeEventListener('kalyna-popup-ready',ready);resolve()};
      const timer=setTimeout(ready,1200);window.addEventListener('kalyna-popup-ready',ready,{once:true});
    });
    // The upstream renderer signals its own spring's end. No scaling of the real panel.
    if(typeof window.kalynaPopupMotion==='function'&&await window.kalynaPopupMotion(s.button,p,opening,switching))return;
    if(typeof window.kalynaPopupMotion!=='function')p.dataset.popupFailure='glass bundle not ready';
    if(typeof p.animate!=='function')return;
    p.dataset.popupMode='fallback';
    const animation=p.animate(opening?[{opacity:0},{opacity:1}]:[{opacity:1},{opacity:0}],{duration:switching?(opening?100:75):(opening?140:120),easing:'ease-out',fill:'both'});
    try{await animation.finished}catch{}finally{animation.cancel()}
  }
  async function drain(){
    running=true;
    let switching=false;
    try{
      while(current!==wanted){
        if(current){
          const old=current;
          setState(old,'closing');
          // Disable map editing before the exit animation, keep panel metrics until it is hidden.
          if(old.panel===rulerPanel)map.off('click',onMapClickAddPoint);
          if(old.panel===drawPanel)disableDraw();
          switching=!!wanted;
          await bubble(old,false,switching);
          old.onClose();
          old.panel.classList.add('hidden');setState(old,'closed');
          window.kalynaPopupRelease?.();
          current=null;
          continue;
        }
        if(!wanted)break;
        const next=wanted;current=next;
        next.panel.classList.remove('hidden');setState(next,'opening');
        next.onOpen();
        await bubble(next,true,switching);
        switching=false;
        setState(next,'open');
        next.panel.dispatchEvent(new Event('glass-measure'));
        if(next.panel===updatePanel)syncSelectedToList();
        if(next.panel===geoPanel&&wanted===next&&!touchLayout.matches&&document.activeElement===next.button)geoInput?.focus({preventScroll:true});
      }
    }catch(error){
      console.error('Panel motion:',error);
      if(current){current.onClose();current.panel.classList.add('hidden');setState(current,'closed');}
      window.kalynaPopupRelease?.();current=wanted=null;
    }finally{
      running=false;
      if(current!==wanted)void drain();
    }
  }
  return {dismiss,pending:()=>running||!!wanted};
})();

// Leaflet emits click only for a genuine map tap/click, not a map drag or pinch.
// Drawing and measuring own their map gestures; close these with their own control/Escape.
map.on('click',e=>{
  if(!panelMotion.pending()||rulerActive||noteEditing||(drawActive&&(!touchLayout.matches||touchDrawEnabled)))return;
  const target=e.originalEvent?.target;
  if(target?.closest?.('.leaflet-control,.leaflet-popup,.leaflet-marker-icon,.leaflet-note,#note-format-bar'))return;
  panelMotion.dismiss(false);
});
document.addEventListener('click',e=>{
  if(!panelMotion.pending()||!(e.target instanceof Element))return;
  if(e.target.closest('#map,#sidebar,.control-panel,.top-panel,[data-motion],#map-toast,#ui-tooltip,#note-format-bar,button,a,input,select,textarea'))return;
  if(e.target===document.body||e.target===document.documentElement)panelMotion.dismiss(false);
});
