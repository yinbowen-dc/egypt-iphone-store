import { COPY } from './i18n.js';
import {
  escapeHtml,
  normalizeLang,
  getLocalizedField,
  getAvailableSeries,
  filterAndSortInventory,
  validateEgyptPhone,
  generateReservationRef,
  buildWhatsappInquiryMessage,
  buildWhatsappInquiryUrl,
  buildReservationWhatsappUrl,
} from './domain.js';

const LANG_STORAGE_KEY = 'cairo_apple_hub_lang';

let inventory = [];
let storeConfig = null;
let curLang = 'ar';
let curModel = 'ALL';
let curSearch = '';
let curSort = 'featured';
let curPayMode = 'deposit';
let activeOrderItem = null;
let activeDetailItem = null;
let lastOrderTrigger = null;
let lastDetailTrigger = null;

function phoneSvg(hex, height = 132) {
  const safeHex = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#cbd5e1';
  return `<svg viewBox="0 0 120 150" height="${height}" aria-hidden="true">
    <rect x="26" y="10" width="68" height="130" rx="14" fill="${safeHex}" stroke="#334155" stroke-width="2.5"/>
    <rect x="33" y="18" width="24" height="24" rx="6" fill="rgba(0,0,0,0.22)"/>
    <circle cx="40" cy="25" r="4" fill="#0f172a"/><circle cx="50" cy="25" r="4" fill="#0f172a"/><circle cx="45" cy="35" r="4" fill="#0f172a"/>
    <circle cx="60" cy="78" r="6" fill="rgba(255,255,255,0.25)"/>
  </svg>`;
}

function getStatusMeta(status, copy) {
  if (status === 'reserved') return { label: copy.statusReserved, cls: 'status-reserved' };
  if (status === 'sold') return { label: copy.statusSold, cls: 'status-sold' };
  return { label: copy.statusAvailable, cls: 'status-available' };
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

async function copyText(text, buttonEl, doneLabel, originalLabel) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    if (buttonEl) {
      buttonEl.textContent = doneLabel;
      setTimeout(() => {
        buttonEl.textContent = originalLabel;
      }, 1500);
    }
  } catch {}
}

function updateModalCopy() {
  const c = COPY[curLang];
  const deposit = storeConfig?.depositEgp ?? 500;
  document.getElementById('mTitle').textContent = c.modalTitle;
  document.getElementById('closeOrderBtn').setAttribute('aria-label', c.closeLabel);
  document.getElementById('closeDetailBtn').setAttribute('aria-label', c.closeLabel);
  document.getElementById('dTitle').textContent = c.detailTitle;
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

  if (activeOrderItem) renderOrderDeviceBox(activeOrderItem);
  if (activeDetailItem) renderDetailContent(activeDetailItem);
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

  document.getElementById('searchInput').placeholder = c.searchPlaceholder;
  document.getElementById('optBattAll').textContent = c.battAll;
  document.getElementById('optBatt90').textContent = c.batt90;
  document.getElementById('optBatt85').textContent = c.batt85;
  document.getElementById('optSortFeatured').textContent = c.sortFeatured;
  document.getElementById('optSortPriceAsc').textContent = c.sortPriceAsc;
  document.getElementById('optSortPriceDesc').textContent = c.sortPriceDesc;
  document.getElementById('optSortBatteryDesc').textContent = c.sortBatteryDesc;

  document.getElementById('tQcTitle').textContent = c.qcTitle;
  document.getElementById('qcGrid').innerHTML = c.qcs
    .map(([h, d]) => `<div class="qc-item"><strong>${escapeHtml(h)}</strong>${escapeHtml(d)}</div>`)
    .join('');

  document.getElementById('fWarrantyTitle').textContent = c.footerWarrantyTitle;
  document.getElementById('fWarrantyBody').textContent = c.footerWarrantyBody;
  document.getElementById('fPickupTitle').textContent = c.footerPickupTitle;
  document.getElementById('fPickupAddress').textContent = getLocalizedField(storeConfig?.pickupAddress, curLang);
  document.getElementById('fWorkingHours').textContent = getLocalizedField(storeConfig?.workingHours, curLang);
  document.getElementById('fPaymentTitle').textContent = c.footerPaymentTitle;
  document.getElementById('fPaymentBody').textContent = c.footerPaymentBody;

  updateModalCopy();
  renderFilters();
  renderCatalog();
}

function resetAllFilters() {
  curModel = 'ALL';
  curSearch = '';
  curSort = 'featured';
  document.getElementById('searchInput').value = '';
  document.getElementById('batteryFilter').value = '0';
  document.getElementById('sortFilter').value = 'featured';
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
  const list = filterAndSortInventory(inventory, {
    series: curModel,
    minBattery,
    search: curSearch,
    sortBy: curSort,
  });
  const grid = document.getElementById('catalogGrid');

  if (list.length === 0) {
    grid.innerHTML = `
      <div class="empty-state" data-testid="empty-state">
        <h3>${escapeHtml(c.emptyTitle)}</h3>
        <p>${escapeHtml(c.emptySub)}</p>
        <button type="button" class="btn-buy" data-testid="reset-filters" data-action="reset-filters">${escapeHtml(c.resetFilters)}</button>
      </div>
    `;
    return;
  }

  grid.innerHTML = list
    .map((it) => {
      const title = getLocalizedField(it.title, curLang);
      const grade = getLocalizedField(it.grade, curLang);
      const statusMeta = getStatusMeta(it.status, c);
      const ntraLabel = it.ntra ? c.ntraPaid : c.ntraPending;
      const ntraClass = it.ntra ? 'spec-ok' : 'spec-warn';
      const partsLabel = it.original ? c.partsOriginal : c.partsServiced;
      const partsClass = it.original ? 'spec-ok' : 'spec-warn';
      const lockLabel = it.factoryUnlocked ? c.lockUnlocked : c.lockLocked;
      const waHref = buildWhatsappInquiryUrl({ storeConfig, item: it, lang: curLang, copy: c });
      const reserveDisabled = it.status !== 'available' ? 'disabled' : '';

      return `
        <article class="card" data-sku="${escapeHtml(it.sku)}">
          <div class="phone-visual">
            <span class="sku-tag">${escapeHtml(it.sku)}</span>
            <span class="grade-tag">${escapeHtml(grade)}</span>
            <span class="status-tag ${statusMeta.cls}">${escapeHtml(statusMeta.label)}</span>
            ${phoneSvg(it.colorHex)}
          </div>
          <div class="card-title-row">
            <h3 class="card-title">${escapeHtml(title)}</h3>
            <button type="button" class="btn-link" data-action="details" data-sku="${escapeHtml(it.sku)}">${escapeHtml(c.btnDetails)}</button>
          </div>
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
            <a class="btn-wa" href="${escapeHtml(waHref)}" target="_blank" rel="noopener noreferrer">${escapeHtml(c.btnWa)}</a>
            <button class="btn-buy" type="button" data-action="reserve" data-sku="${escapeHtml(it.sku)}" ${reserveDisabled}>${escapeHtml(c.btnBuy)}</button>
          </div>
          <div class="card-copy-row">
            <button type="button" class="btn-link" data-action="copy-wa" data-sku="${escapeHtml(it.sku)}">${escapeHtml(c.btnCopyMsg)}</button>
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
  activeOrderItem = inventory.find((x) => x.sku === sku);
  if (!activeOrderItem || activeOrderItem.status !== 'available') return;
  lastOrderTrigger = triggerEl || document.activeElement;
  renderOrderDeviceBox(activeOrderItem);
  const preview = document.getElementById('waPreview');
  preview.textContent = '';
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

function closeOrderModal() {
  const mask = document.getElementById('orderMask');
  if (!mask.classList.contains('open')) return;
  mask.classList.remove('open');
  mask.setAttribute('aria-hidden', 'true');
  if (lastOrderTrigger && typeof lastOrderTrigger.focus === 'function') {
    lastOrderTrigger.focus();
  }
  lastOrderTrigger = null;
}

function renderDetailContent(item) {
  const c = COPY[curLang];
  const title = getLocalizedField(item.title, curLang);
  const grade = getLocalizedField(item.grade, curLang);
  const cosmetic = getLocalizedField(item.cosmeticNotes, curLang);
  const statusMeta = getStatusMeta(item.status, c);
  const waHref = buildWhatsappInquiryUrl({ storeConfig, item, lang: curLang, copy: c });
  const container = document.getElementById('detailContent');
  const ins = item.inspection;

  const galleryHtml =
    item.images.length > 0
      ? item.images.map((src) => `<img src="${escapeHtml(src)}" alt="${escapeHtml(title)}" loading="lazy" />`).join('')
      : `${phoneSvg(item.colorHex, 152)}<p class="detail-gallery-note">${escapeHtml(c.detailGalleryNote)}</p>`;

  const boolBadge = (val) =>
    `<strong class="${val ? 'spec-ok' : 'spec-warn'}">${escapeHtml(val ? c.passLabel : c.failLabel)}</strong>`;

  container.innerHTML = `
    <div class="device-summary">
      <strong>${escapeHtml(title)}</strong><br/>
      SKU: <code>${escapeHtml(item.sku)}</code> · <span class="status-tag ${statusMeta.cls}" style="position:static;">${escapeHtml(statusMeta.label)}</span> · ${escapeHtml(grade)}
    </div>
    <div class="detail-gallery">${galleryHtml}</div>
    <div class="detail-grid">
      <div class="spec-item"><span>${escapeHtml(c.detailScoreLabel)}</span><strong class="spec-ok">${escapeHtml(ins.score3uTools)}/100</strong></div>
      <div class="spec-item"><span>${escapeHtml(c.detailCheckedAtLabel)}</span><strong>${escapeHtml(ins.checkedAt)}</strong></div>
      <div class="spec-item"><span>${escapeHtml(c.batt)}</span><strong class="spec-ok">${escapeHtml(item.battery)}%</strong></div>
      <div class="spec-item"><span>${escapeHtml(c.cycles)}</span><strong>${escapeHtml(item.batteryCycles)}</strong></div>
      <div class="spec-item"><span>${escapeHtml(c.storage)}</span><strong>${escapeHtml(item.storageGb)}GB</strong></div>
      <div class="spec-item"><span>${escapeHtml(c.imei)}</span><strong>****${escapeHtml(item.imeiLast4)}</strong></div>
      <div class="spec-item"><span>${escapeHtml(c.ntra)}</span><strong class="${item.ntra ? 'spec-ok' : 'spec-warn'}">${escapeHtml(item.ntra ? c.ntraPaid : c.ntraPending)}</strong></div>
      <div class="spec-item"><span>${escapeHtml(c.parts)}</span><strong class="${item.original ? 'spec-ok' : 'spec-warn'}">${escapeHtml(item.original ? c.partsOriginal : c.partsServiced)}</strong></div>
      <div class="spec-item"><span>${escapeHtml(c.detailFaceId)}</span>${boolBadge(ins.faceId)}</div>
      <div class="spec-item"><span>${escapeHtml(c.detailTrueTone)}</span>${boolBadge(ins.trueTone)}</div>
      <div class="spec-item"><span>${escapeHtml(c.detailScreen)}</span>${boolBadge(ins.screenOriginal)}</div>
      <div class="spec-item"><span>${escapeHtml(c.detailBattery)}</span>${boolBadge(ins.batteryOriginal)}</div>
      <div class="spec-item"><span>${escapeHtml(c.detailCamera)}</span>${boolBadge(ins.cameraOriginal)}</div>
      <div class="spec-item"><span>${escapeHtml(c.lock)}</span><strong>${escapeHtml(item.factoryUnlocked ? c.lockUnlocked : c.lockLocked)}</strong></div>
    </div>
    <div class="detail-note">
      <strong>${escapeHtml(c.detailCosmeticTitle)}:</strong> ${escapeHtml(cosmetic)}
    </div>
    <div class="detail-actions">
      <a class="btn-wa" href="${escapeHtml(waHref)}" target="_blank" rel="noopener noreferrer">${escapeHtml(c.btnWa)}</a>
      <button type="button" class="btn-buy" data-action="detail-reserve" data-sku="${escapeHtml(item.sku)}" ${item.status !== 'available' ? 'disabled' : ''}>${escapeHtml(c.btnBuy)}</button>
      <button type="button" class="btn-secondary" data-action="copy-wa" data-sku="${escapeHtml(item.sku)}">${escapeHtml(c.btnCopyMsg)}</button>
      <button type="button" class="btn-secondary" data-action="copy-link" data-sku="${escapeHtml(item.sku)}">${escapeHtml(c.copyLinkBtn)}</button>
    </div>
  `;
}

function openDetail(sku, triggerEl = null, { syncUrl = true } = {}) {
  const item = inventory.find((x) => x.sku === sku);
  if (!item) return;
  activeDetailItem = item;
  lastDetailTrigger = triggerEl || document.activeElement;
  renderDetailContent(item);

  if (syncUrl) {
    const url = new URL(window.location.href);
    url.searchParams.set('sku', item.sku);
    window.history.replaceState({}, '', url);
  }

  const mask = document.getElementById('detailMask');
  mask.classList.add('open');
  mask.setAttribute('aria-hidden', 'false');
  document.getElementById('closeDetailBtn').focus();
}

function closeDetailModal({ syncUrl = true } = {}) {
  const mask = document.getElementById('detailMask');
  if (!mask.classList.contains('open')) return;
  mask.classList.remove('open');
  mask.setAttribute('aria-hidden', 'true');
  activeDetailItem = null;
  if (syncUrl) {
    const url = new URL(window.location.href);
    url.searchParams.delete('sku');
    window.history.replaceState({}, '', url);
  }
  if (lastDetailTrigger && typeof lastDetailTrigger.focus === 'function') {
    lastDetailTrigger.focus();
  }
  lastDetailTrigger = null;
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

function showFormError(message) {
  const errEl = document.getElementById('formError');
  errEl.textContent = message;
  errEl.classList.add('visible');
}

function clearFormError() {
  const errEl = document.getElementById('formError');
  errEl.textContent = '';
  errEl.classList.remove('visible');
}

function submitReserve(e) {
  e.preventDefault();
  if (!activeOrderItem) return;
  const c = COPY[curLang];
  const name = document.getElementById('oName').value.trim();
  const phoneRaw = document.getElementById('oPhone').value.trim();
  const delivery = document.getElementById('oDelivery').value;
  const preview = document.getElementById('waPreview');

  preview.textContent = '';
  preview.classList.remove('visible');
  preview.style.display = 'none';

  if (!name) {
    showFormError(c.errNameRequired);
    document.getElementById('oName').focus();
    return;
  }

  const phoneCheck = validateEgyptPhone(phoneRaw);
  if (!phoneCheck.valid) {
    showFormError(phoneCheck.reason === 'empty' ? c.errPhoneEmpty : c.errPhoneFormat);
    document.getElementById('oPhone').focus();
    return;
  }

  clearFormError();

  const refId = generateReservationRef({
    sku: activeOrderItem.sku,
    phoneLocal: phoneCheck.normalizedLocal,
    payMode: curPayMode,
    delivery,
  });

  const waConfirmUrl = buildReservationWhatsappUrl({
    storeConfig,
    item: activeOrderItem,
    lang: curLang,
    copy: c,
    reservation: {
      refId,
      name,
      phoneLocal: phoneCheck.normalizedLocal,
      delivery,
      payMode: curPayMode,
    },
  });

  const heading = document.createElement('strong');
  heading.textContent = c.reserveSuccessTitle;

  const list = document.createElement('div');
  list.className = 'wa-preview-list';

  const deliveryLabel = delivery === 'bosta' ? c.deliveryBosta : c.deliveryCairo;
  const paymentLabel = curPayMode === 'valu' ? c.payValuShort : c.payDepositShort;
  const rows = [
    `${c.reserveRefLabel}: ${refId}`,
    `${c.reserveCustomerLabel}: ${name} (${phoneCheck.normalizedLocal})`,
    `${c.reserveDeviceLabel}: ${getLocalizedField(activeOrderItem.title, curLang)} (${activeOrderItem.sku})`,
    `${c.reserveDeliveryLabel}: ${deliveryLabel}`,
    `${c.reservePayLabel}: ${paymentLabel}`,
  ];
  for (const rowText of rows) {
    const row = document.createElement('div');
    row.textContent = rowText;
    list.appendChild(row);
  }

  const payBox = document.createElement('div');
  payBox.className = 'pay-instructions';
  const payTitle = document.createElement('strong');
  if (curPayMode === 'deposit') {
    payTitle.textContent = c.payInstrDepositTitle;
    const depositLine = document.createElement('div');
    depositLine.textContent = `${c.depositAmountLabel}: ${storeConfig.depositEgp} ${c.egp}`;
    const ipaLine = document.createElement('div');
    ipaLine.textContent = `${c.instapayLabel}: ${storeConfig.instapayIpa}`;
    const vodaLine = document.createElement('div');
    vodaLine.textContent = `${c.vodaLabel}: ${storeConfig.vodafoneCashNumber}`;
    payBox.append(payTitle, depositLine, ipaLine, vodaLine);
  } else {
    payTitle.textContent = c.payInstrValuTitle;
    const body = document.createElement('div');
    body.textContent = c.payInstrValuBody;
    payBox.append(payTitle, body);
  }

  if (storeConfig.isPlaceholder) {
    const note = document.createElement('div');
    note.className = 'placeholder-note';
    note.textContent = c.placeholderNotice;
    payBox.appendChild(note);
  }

  const cta = document.createElement('a');
  cta.className = 'btn-wa';
  cta.style.width = '100%';
  cta.href = waConfirmUrl;
  cta.target = '_blank';
  cta.rel = 'noopener noreferrer';
  cta.textContent = c.waConfirmCta;

  preview.append(heading, list, payBox, cta);
  preview.style.display = 'block';
  preview.classList.add('visible');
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
  document.getElementById('sortFilter').addEventListener('change', (e) => {
    curSort = e.target.value;
    renderCatalog();
  });
  document.getElementById('searchInput').addEventListener('input', (e) => {
    curSearch = e.target.value;
    renderCatalog();
  });

  document.getElementById('orderMask').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeOrderModal();
  });
  document.getElementById('closeOrderBtn').addEventListener('click', closeOrderModal);

  document.getElementById('detailMask').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeDetailModal();
  });
  document.getElementById('closeDetailBtn').addEventListener('click', () => closeDetailModal());

  document.getElementById('pcDeposit').addEventListener('click', () => pickPayMode('deposit'));
  document.getElementById('pcValu').addEventListener('click', () => pickPayMode('valu'));
  document.getElementById('reserveForm').addEventListener('submit', submitReserve);

  document.getElementById('catalogGrid').addEventListener('click', (e) => {
    const resetBtn = e.target.closest('[data-action="reset-filters"]');
    if (resetBtn) {
      resetAllFilters();
      return;
    }
    const reserveBtn = e.target.closest('[data-action="reserve"]');
    if (reserveBtn) {
      openReserve(reserveBtn.dataset.sku, reserveBtn);
      return;
    }
    const detailBtn = e.target.closest('[data-action="details"]');
    if (detailBtn) {
      openDetail(detailBtn.dataset.sku, detailBtn);
      return;
    }
    const copyWaBtn = e.target.closest('[data-action="copy-wa"]');
    if (copyWaBtn) {
      const item = inventory.find((x) => x.sku === copyWaBtn.dataset.sku);
      if (item) {
        const c = COPY[curLang];
        const msg = buildWhatsappInquiryMessage({ item, lang: curLang, copy: c });
        copyText(msg, copyWaBtn, c.btnCopied, c.btnCopyMsg);
      }
    }
  });

  document.getElementById('detailContent').addEventListener('click', (e) => {
    const reserveBtn = e.target.closest('[data-action="detail-reserve"]');
    if (reserveBtn) {
      const sku = reserveBtn.dataset.sku;
      closeDetailModal({ syncUrl: true });
      openReserve(sku);
      return;
    }
    const copyWaBtn = e.target.closest('[data-action="copy-wa"]');
    if (copyWaBtn) {
      const item = inventory.find((x) => x.sku === copyWaBtn.dataset.sku);
      if (item) {
        const c = COPY[curLang];
        const msg = buildWhatsappInquiryMessage({ item, lang: curLang, copy: c });
        copyText(msg, copyWaBtn, c.btnCopied, c.btnCopyMsg);
      }
      return;
    }
    const copyLinkBtn = e.target.closest('[data-action="copy-link"]');
    if (copyLinkBtn) {
      const c = COPY[curLang];
      const shareUrl = new URL(window.location.href);
      shareUrl.searchParams.set('sku', copyLinkBtn.dataset.sku);
      shareUrl.searchParams.set('lang', curLang);
      copyText(shareUrl.toString(), copyLinkBtn, c.linkCopied, c.copyLinkBtn);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (document.getElementById('orderMask').classList.contains('open')) {
        closeOrderModal();
      } else if (document.getElementById('detailMask').classList.contains('open')) {
        closeDetailModal();
      }
    }
  });

  if (storeConfig?.storeName) {
    document.getElementById('brandName').textContent = storeConfig.storeName;
  }

  setLang(resolveInitialLang(), { persist: true, syncUrl: false });

  const initialSku = new URLSearchParams(window.location.search).get('sku');
  if (initialSku) {
    openDetail(initialSku, null, { syncUrl: false });
  }
}

init();
