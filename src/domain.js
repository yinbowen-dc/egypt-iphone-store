const HTML_ESCAPE_MAP = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export const SUPPORTED_LANGS = ['ar', 'zh', 'en'];
export const VALID_STATUSES = ['available', 'reserved', 'sold'];
export const VALID_SORTS = ['featured', 'price-asc', 'price-desc', 'battery-desc'];

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch]);
}

export function normalizeLang(lang) {
  if (typeof lang !== 'string') return 'ar';
  const base = lang.trim().toLowerCase().split('-')[0];
  return SUPPORTED_LANGS.includes(base) ? base : 'ar';
}

export function getLocalizedField(field, lang) {
  const safeLang = normalizeLang(lang);
  if (field && typeof field === 'object') {
    return field[safeLang] ?? field.en ?? field.ar ?? '';
  }
  return String(field ?? '');
}

function validateLocalizedMap(obj, fieldName, errors) {
  if (!obj || typeof obj !== 'object') {
    errors.push(`${fieldName} must be an object with ar/zh/en strings`);
    return;
  }
  for (const lang of SUPPORTED_LANGS) {
    if (typeof obj[lang] !== 'string' || obj[lang].trim().length === 0) {
      errors.push(`${fieldName}.${lang} must be a non-empty string`);
    }
  }
}

export function validateStoreConfig(config) {
  const errors = [];
  if (!config || typeof config !== 'object') {
    return { valid: false, errors: ['store config must be an object'] };
  }
  if (typeof config.storeName !== 'string' || !config.storeName.trim()) {
    errors.push('storeName must be a non-empty string');
  }
  if (typeof config.whatsappNumber !== 'string' || !/^\d{10,15}$/.test(config.whatsappNumber.replace(/\D/g, ''))) {
    errors.push('whatsappNumber must contain 10 to 15 digits');
  }
  if (typeof config.instapayIpa !== 'string' || !config.instapayIpa.includes('@')) {
    errors.push('instapayIpa must be a valid IPA handle containing @');
  }
  if (typeof config.vodafoneCashNumber !== 'string' || !validateEgyptPhone(config.vodafoneCashNumber).valid) {
    errors.push('vodafoneCashNumber must be a valid Egyptian mobile number');
  }
  if (typeof config.depositEgp !== 'number' || !Number.isFinite(config.depositEgp) || config.depositEgp <= 0) {
    errors.push('depositEgp must be a positive number');
  }
  if (typeof config.warrantyDays !== 'number' || !Number.isInteger(config.warrantyDays) || config.warrantyDays <= 0) {
    errors.push('warrantyDays must be a positive integer');
  }
  if (typeof config.isPlaceholder !== 'boolean') {
    errors.push('isPlaceholder must be a boolean');
  }
  validateLocalizedMap(config.pickupAddress, 'pickupAddress', errors);
  validateLocalizedMap(config.workingHours, 'workingHours', errors);
  return { valid: errors.length === 0, errors };
}

export function validateInventoryItem(item, index = 0) {
  const errors = [];
  const prefix = `item[${index}]`;
  if (!item || typeof item !== 'object') {
    return { valid: false, errors: [`${prefix} must be an object`] };
  }
  if (typeof item.sku !== 'string' || !/^[A-Z0-9-]+$/.test(item.sku)) {
    errors.push(`${prefix}.sku must be uppercase alphanumeric with hyphens`);
  }
  if (typeof item.series !== 'string' || !item.series.trim()) {
    errors.push(`${prefix}.series must be a non-empty string`);
  }
  validateLocalizedMap(item.title, `${prefix}.title`, errors);
  validateLocalizedMap(item.grade, `${prefix}.grade`, errors);
  validateLocalizedMap(item.cosmeticNotes, `${prefix}.cosmeticNotes`, errors);

  if (typeof item.colorHex !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(item.colorHex)) {
    errors.push(`${prefix}.colorHex must be a 6-digit hex color`);
  }
  if (typeof item.storageGb !== 'number' || !Number.isInteger(item.storageGb) || item.storageGb < 32) {
    errors.push(`${prefix}.storageGb must be an integer >= 32`);
  }
  if (typeof item.battery !== 'number' || item.battery < 50 || item.battery > 100) {
    errors.push(`${prefix}.battery must be between 50 and 100`);
  }
  if (typeof item.batteryCycles !== 'number' || !Number.isInteger(item.batteryCycles) || item.batteryCycles < 0) {
    errors.push(`${prefix}.batteryCycles must be a non-negative integer`);
  }
  if (typeof item.imeiLast4 !== 'string' || !/^\d{4}$/.test(item.imeiLast4)) {
    errors.push(`${prefix}.imeiLast4 must be 4 digits`);
  }
  if (typeof item.ntra !== 'boolean') {
    errors.push(`${prefix}.ntra must be a boolean`);
  }
  if (typeof item.original !== 'boolean') {
    errors.push(`${prefix}.original must be a boolean`);
  }
  if (typeof item.factoryUnlocked !== 'boolean') {
    errors.push(`${prefix}.factoryUnlocked must be a boolean`);
  }
  if (!VALID_STATUSES.includes(item.status)) {
    errors.push(`${prefix}.status must be one of ${VALID_STATUSES.join(', ')}`);
  }
  if (typeof item.priceEgp !== 'number' || !Number.isFinite(item.priceEgp) || item.priceEgp <= 0) {
    errors.push(`${prefix}.priceEgp must be a positive number`);
  }
  if (typeof item.valuMonthly !== 'number' || !Number.isFinite(item.valuMonthly) || item.valuMonthly <= 0) {
    errors.push(`${prefix}.valuMonthly must be a positive number`);
  }
  if (!item.inspection || typeof item.inspection !== 'object') {
    errors.push(`${prefix}.inspection must be an object`);
  } else {
    const ins = item.inspection;
    if (typeof ins.score3uTools !== 'number' || ins.score3uTools < 0 || ins.score3uTools > 100) {
      errors.push(`${prefix}.inspection.score3uTools must be between 0 and 100`);
    }
    for (const flag of ['faceId', 'trueTone', 'screenOriginal', 'batteryOriginal', 'cameraOriginal']) {
      if (typeof ins[flag] !== 'boolean') {
        errors.push(`${prefix}.inspection.${flag} must be a boolean`);
      }
    }
    if (typeof ins.checkedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(ins.checkedAt)) {
      errors.push(`${prefix}.inspection.checkedAt must be YYYY-MM-DD`);
    }
  }
  if (!Array.isArray(item.images) || !item.images.every((src) => typeof src === 'string' && src.trim().length > 0)) {
    errors.push(`${prefix}.images must be an array of non-empty strings`);
  }
  return { valid: errors.length === 0, errors };
}

export function validateInventory(items) {
  const errors = [];
  if (!Array.isArray(items) || items.length === 0) {
    return { valid: false, errors: ['inventory must be a non-empty array'] };
  }
  const seenSkus = new Set();
  items.forEach((item, index) => {
    const res = validateInventoryItem(item, index);
    errors.push(...res.errors);
    if (item && typeof item.sku === 'string') {
      if (seenSkus.has(item.sku)) {
        errors.push(`duplicate SKU: ${item.sku}`);
      }
      seenSkus.add(item.sku);
    }
  });
  return { valid: errors.length === 0, errors };
}

export function getAvailableSeries(items) {
  const seen = new Set();
  const series = ['ALL'];
  for (const item of items) {
    if (item?.series && !seen.has(item.series)) {
      seen.add(item.series);
      series.push(item.series);
    }
  }
  return series;
}

export function filterAndSortInventory(items, filters = {}) {
  const {
    series = 'ALL',
    minBattery = 0,
    search = '',
    sortBy = 'featured',
    status = 'ALL',
  } = filters;

  const query = String(search ?? '').trim().toLowerCase();
  const minBattNum = Number(minBattery) || 0;

  const filtered = items.filter((item) => {
    if (series !== 'ALL' && item.series !== series) return false;
    if (status !== 'ALL' && item.status !== status) return false;
    if (item.battery < minBattNum) return false;
    if (query) {
      const haystack = [
        item.sku,
        item.series,
        `${item.storageGb}gb`,
        item.imeiLast4,
        item.title?.ar,
        item.title?.zh,
        item.title?.en,
        item.grade?.ar,
        item.grade?.zh,
        item.grade?.en,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });

  if (sortBy === 'price-asc') {
    return [...filtered].sort((a, b) => a.priceEgp - b.priceEgp);
  }
  if (sortBy === 'price-desc') {
    return [...filtered].sort((a, b) => b.priceEgp - a.priceEgp);
  }
  if (sortBy === 'battery-desc') {
    return [...filtered].sort((a, b) => b.battery - a.battery || a.batteryCycles - b.batteryCycles);
  }
  return filtered;
}

export function validateEgyptPhone(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) {
    return { valid: false, reason: 'empty' };
  }
  if (/[^0-9+\-\s()]/.test(trimmed)) {
    return { valid: false, reason: 'format' };
  }
  let digits = trimmed.replace(/\D/g, '');
  if (digits.startsWith('0020')) {
    digits = digits.slice(4);
  } else if (digits.startsWith('20') && digits.length === 12) {
    digits = digits.slice(2);
  }
  if (digits.length === 10 && /^1[0125]\d{8}$/.test(digits)) {
    digits = `0${digits}`;
  }
  if (!/^01[0125]\d{8}$/.test(digits)) {
    return { valid: false, reason: 'format' };
  }
  return {
    valid: true,
    normalizedLocal: digits,
    normalizedIntl: `20${digits.slice(1)}`,
  };
}

export function generateReservationRef({ sku, phoneLocal, payMode, delivery }) {
  const seed = `${String(sku || '').toUpperCase()}|${String(phoneLocal || '')}|${String(payMode || '')}|${String(delivery || '')}`;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  const code = (hash % 1679616).toString(36).toUpperCase().padStart(4, '0');
  const skuPrefix = String(sku || 'UNIT')
    .replace(/[^A-Z0-9]/gi, '')
    .toUpperCase()
    .slice(0, 6);
  return `CAH-${skuPrefix}-${code}`;
}

export function sanitizeWhatsappDigits(number) {
  return String(number ?? '').replace(/\D/g, '');
}

export function buildWhatsappInquiryMessage({ item, lang, copy }) {
  const safeLang = normalizeLang(lang);
  const title = getLocalizedField(item.title, safeLang);
  const ntraText = item.ntra ? copy.ntraPaid : copy.ntraPending;
  const priceText = `${item.priceEgp.toLocaleString('en-US')} ${copy.egp}`;
  return copy.waInquiryTemplate({
    title,
    sku: item.sku,
    battery: item.battery,
    cycles: item.batteryCycles,
    ntraText,
    priceText,
  });
}

export function buildWhatsappInquiryUrl({ storeConfig, item, lang, copy }) {
  const digits = sanitizeWhatsappDigits(storeConfig.whatsappNumber);
  const text = buildWhatsappInquiryMessage({ item, lang, copy });
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function buildReservationWhatsappMessage({ item, lang, copy, reservation }) {
  const safeLang = normalizeLang(lang);
  const title = getLocalizedField(item.title, safeLang);
  const deliveryLabel = reservation.delivery === 'bosta' ? copy.deliveryBosta : copy.deliveryCairo;
  const paymentLabel = reservation.payMode === 'valu' ? copy.payValuShort : copy.payDepositShort;
  const priceText = `${item.priceEgp.toLocaleString('en-US')} ${copy.egp}`;
  return copy.waReserveTemplate({
    refId: reservation.refId,
    title,
    sku: item.sku,
    name: reservation.name,
    phone: reservation.phoneLocal,
    deliveryLabel,
    paymentLabel,
    priceText,
  });
}

export function buildReservationWhatsappUrl({ storeConfig, item, lang, copy, reservation }) {
  const digits = sanitizeWhatsappDigits(storeConfig.whatsappNumber);
  const text = buildReservationWhatsappMessage({ item, lang, copy, reservation });
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
