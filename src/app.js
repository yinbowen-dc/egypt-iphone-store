import { COPY } from './i18n.js';
import {
  escapeHtml,
  normalizeLang,
  getLocalizedField,
  getAvailableSeries,
  filterAndSortInventory,
} from './domain.js';

const LANG_STORAGE_KEY = 'cairo_apple_hub_lang';

let inventory = [];
let storeConfig = null;
let curLang = 'ar';
let curModel = 'ALL';
let curPayMode = 'deposit';
let activeItem = null;
let lastFocusedEl = null;

function phoneSvg(hex) {
  const safeHex = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#cbd5e1';
  return `<svg viewBox="0 0 120 150" height="132" aria-hidden="true">
    <rect x="26" y="10" width="68" height="130" rx="14" fill="${safeHex}" stroke="#334155" stroke-width="2.5"/>
    <rect x="33" y="18" width="24" height="24" rx="6" fill="rgba(0,0,0,0.22)"/>
    <circle cx="40" cy="25" r="4" fill="#0f172a"/><circle cx="50" cy="25" r="4" fill="#0f172a"/><circle cx="45" cy="35" r="4" fill="#0f172a"/>
    <circle cx="60" cy="78" r="6" fill="rgba(255,255,255,0.25)"/>
  </svg>`;
}

function resolveInitialLang() {
  const params = new URLSearchParams(window.location.search);
  const queryLang = params.get('lang');
  if (queryLang) return normalizeLang(queryLang);
  try {
    const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (saved) return normalizeLang(saved);
  } catch {}
  return 'ar';
}

function updateModalCopy() {
  const c = COPY[curLang];
  const deposit = storeConfig?.depositEgp ?? 500;
  document.getElementById('mTitle').textContent = c.modalTitle;
  document.getElementById('closeOrderBtn').setAttribute('aria-label', c.closeLabel);
  document.getElementById('lName').textContent = c.labelName;
  document.getElementById('oName').placeholder = c.placeholderName;
  document.getElementById('lPhone').textContent = c.labelPhone;
  document.getElementById('oPhone').placeholder = c.placeholderPhone;
  document.getElementById('lCity').textContent = c.labelDelivery;
  document.getElementById('optDelCairo').textContent = c.deliveryCairo;
  document.getElementById('optDelBosta').textContent = c.deliveryBosta;
  document.getElementById('lPay').textContent = c.labelPay;
  document.getElementById('payDepositText').textContent = c.payDeposit(deposit);
  document.getElementById('payValuText').textContent = c.payValu;
  document.getElementById('mSubmitBtn').textContent = c.submitBtn;
  if (activeItem) renderOrderDeviceBox(activeItem);
}

function setLang(lang, { persist = true, syncUrl = false } = {}) {
  curLang = normalizeLang(lang);
  document.documentElement.lang = curLang === 'zh' ? 'zh-CN' : curLang;
  document.documentElement.dir = curLang === 'ar' ? 'rtl' : 'ltr';
  document.title = COPY[curLang].pageTitle;

  if (persist) {
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, curLang);
    } catch {}
  }
  if (syncUrl) {
    const url = new URL(window.location.href);
    url.searchParams.set('lang', curLang);
    window.history.replaceState({}, '', url);
  }

  ['Ar', 'Zh', 'En'].forEach((k) => {
    const btn = document.getElementById('l' + k);
    const active = k.toLowerCase() === curLang;
    if (btn) {
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  });

  const c = COPY[curLang];
  document.getElementById('tTopBar').textContent = c.topBar;
  document.getElementById('tHeroTitle').textContent = c.heroTitle;
  document.getElementById('tHeroSub').textContent = c.heroSub;
  document.getElementById('tHeroPills').innerHTML = c.pills
    .map((p) => `<span class="hero-pill">${escapeHtml(p)}</span>`)
    .join('');
  document.getElementById('optBattAll').textContent = c.battAll;
  document.getElementById('optBatt90').textContent = c.batt90;
  document.getElementById('optBatt85').textContent = c.batt85;
  document.getElementById('tQcTitle').textContent = c.qcTitle;
  document.getElementById('qcGrid').innerHTML = c.qcs
    .map(([h, d]) => `<div class="qc-item"><strong>${escapeHtml(h)}</strong>${escapeHtml(d)}</div>`)
    .join('');

  updateModalCopy();
  renderFilters();
  renderCatalog();
}

function renderFilters() {
  const c = COPY[curLang];
  const models = getAvailableSeries(inventory);
  const container = document.getElementById('modelFilters');
  container.textContent = '';
  for (const model of models) {
    const btn = document.createElement('button');
    btn.type = 'button';
    const isActive = curModel === model;
    btn.className = `f-pill${isActive ? ' active' : ''}`;
    btn.setAttribute('aria-pressed', String(isActive));
    btn.textContent = model === 'ALL' ? c.all : model;
    btn.addEventListener('click', () => {
      curModel = model;
      renderFilters();
      renderCatalog();
    });
    container.appendChild(btn);
  }
}

function renderCatalog() {
  const c = COPY[curLang];
  const minBattery = Number(document.getElementById('batteryFilter')?.value || 0);
  const list = filterAndSortInventory(inventory, { series: curModel, minBattery });
  const grid = document.getElementById('catalogGrid');

  grid.innerHTML = list
    .map((it) => {
      const title = getLocalizedField(it.title, curLang);
      const grade = getLocalizedField(it.grade, curLang);
      const ntraLabel = it.ntra ? c.ntraPaid : c.ntraPending;
      const ntraClass = it.ntra ? 'spec-ok' : 'spec-warn';
      const partsLabel = it.original ? c.partsOriginal : c.partsServiced;
      const partsClass = it.original ? 'spec-ok' : 'spec-warn';
      const lockLabel = it.factoryUnlocked ? c.lockUnlocked : c.lockLocked;
      return `
        <article class="card">
          <div class="phone-visual">
            <span class="sku-tag">${escapeHtml(it.sku)}</span>
            <span class="grade-tag">${escapeHtml(grade)}</span>
            ${phoneSvg(it.colorHex)}
          </div>
          <h3 class="card-title">${escapeHtml(title)}</h3>
          <div class="specs-grid">
            <div class="spec-item"><span>${escapeHtml(c.batt)}</span><strong class="spec-ok">${escapeHtml(it.battery)}%</strong></div>
            <div class="spec-item"><span>${escapeHtml(c.ntra)}</span><strong class="${ntraClass}">${escapeHtml(ntraLabel)}</strong></div>
            <div class="spec-item"><span>${escapeHtml(c.parts)}</span><strong class="${partsClass}">${escapeHtml(partsLabel)}</strong></div>
            <div class="spec-item"><span>${escapeHtml(c.lock)}</span><strong>${escapeHtml(lockLabel)}</strong></div>
          </div>
          <div class="price-box">
            <span class="price-egp">${escapeHtml(it.priceEgp.toLocaleString('en-US'))} ${escapeHtml(c.egp)}</span>
            <span class="installment">${escapeHtml(c.valu(it.valuMonthly))}</span>
          </div>
          <div class="card-actions">
            <button class="btn-wa" type="button" data-action="reserve" data-sku="${escapeHtml(it.sku)}">${escapeHtml(c.btnWa)}</button>
            <button class="btn-buy" type="button" data-action="reserve" data-sku="${escapeHtml(it.sku)}">${escapeHtml(c.btnBuy)}</button>
          </div>
        </article>
      `;
    })
    .join('');
}

function renderOrderDeviceBox(item) {
  const c = COPY[curLang];
  const title = getLocalizedField(item.title, curLang);
  const box = document.getElementById('mDeviceBox');
  box.textContent = '';
  const strongTitle = document.createElement('strong');
  strongTitle.textContent = title;
  const code = document.createElement('code');
  code.textContent = item.sku;
  const priceStrong = document.createElement('strong');
  priceStrong.textContent = `${item.priceEgp.toLocaleString('en-US')} ${c.egp}`;
  box.append(
    strongTitle,
    document.createElement('br'),
    document.createTextNode('SKU: '),
    code,
    document.createTextNode(` · ${c.batt} ${item.battery}% · `),
    priceStrong,
    document.createTextNode(` · ${item.ntra ? c.ntraPaid : c.ntraPending}`)
  );
}

function openReserve(sku, triggerEl = null) {
  activeItem = inventory.find((x) => x.sku === sku);
  if (!activeItem) return;
  lastFocusedEl = triggerEl || document.activeElement;
  renderOrderDeviceBox(activeItem);
  const preview = document.getElementById('waPreview');
  preview.classList.remove('visible');
  preview.style.display = 'none';
  const errEl = document.getElementById('formError');
  errEl.textContent = '';
  errEl.classList.remove('visible');

  const mask = document.getElementById('orderMask');
  mask.classList.add('open');
  mask.setAttribute('aria-hidden', 'false');
  document.getElementById('oName').focus();
}

function closeModal() {
  const mask = document.getElementById('orderMask');
  if (!mask.classList.contains('open')) return;
  mask.classList.remove('open');
  mask.setAttribute('aria-hidden', 'true');
  if (lastFocusedEl && typeof lastFocusedEl.focus === 'function') {
    lastFocusedEl.focus();
  }
  lastFocusedEl = null;
}

function pickPayMode(mode) {
  curPayMode = mode;
  const isDeposit = mode === 'deposit';
  const pcDeposit = document.getElementById('pcDeposit');
  const pcValu = document.getElementById('pcValu');
  pcDeposit.classList.toggle('active', isDeposit);
  pcDeposit.setAttribute('aria-checked', String(isDeposit));
  pcValu.classList.toggle('active', !isDeposit);
  pcValu.setAttribute('aria-checked', String(!isDeposit));
}

function submitReserve(e) {
  e.preventDefault();
  if (!activeItem) return;
  const c = COPY[curLang];
  const name = document.getElementById('oName').value.trim();
  const phone = document.getElementById('oPhone').value.trim();
  const box = document.getElementById('waPreview');
  box.textContent = '';
  box.style.display = 'block';
  box.classList.add('visible');

  const heading = document.createElement('strong');
  heading.textContent = c.reserveSuccessTitle;
  const customerLine = document.createElement('div');
  customerLine.textContent = `${c.reserveCustomerLabel}: ${name} (${phone})`;
  const itemLine = document.createElement('div');
  itemLine.textContent = `${c.reserveDeviceLabel}: ${activeItem.sku} · ${activeItem.battery}% · ${activeItem.priceEgp.toLocaleString('en-US')} ${c.egp}`;
  box.append(heading, customerLine, itemLine);
}

async function init() {
  const [invRes, cfgRes] = await Promise.all([
    fetch('./data/inventory.json'),
    fetch('./config/store.json'),
  ]);
  inventory = await invRes.json();
  storeConfig = await cfgRes.json();

  document.getElementById('lAr').addEventListener('click', () => setLang('ar', { persist: true, syncUrl: true }));
  document.getElementById('lZh').addEventListener('click', () => setLang('zh', { persist: true, syncUrl: true }));
  document.getElementById('lEn').addEventListener('click', () => setLang('en', { persist: true, syncUrl: true }));
  document.getElementById('batteryFilter').addEventListener('change', renderCatalog);
  document.getElementById('orderMask').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeModal();
  });
  document.getElementById('closeOrderBtn').addEventListener('click', closeModal);
  document.getElementById('pcDeposit').addEventListener('click', () => pickPayMode('deposit'));
  document.getElementById('pcValu').addEventListener('click', () => pickPayMode('valu'));
  document.getElementById('reserveForm').addEventListener('submit', submitReserve);
  document.getElementById('catalogGrid').addEventListener('click', (e) => {
    const trigger = e.target.closest('[data-action="reserve"]');
    if (trigger) openReserve(trigger.dataset.sku, trigger);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
  });

  if (storeConfig?.storeName) {
    document.getElementById('brandName').textContent = storeConfig.storeName;
  }

  setLang(resolveInitialLang(), { persist: true, syncUrl: false });
}

init();
