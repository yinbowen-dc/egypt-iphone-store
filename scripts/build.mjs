import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateInventory, validateStoreConfig } from '../src/domain.js';

const PRODUCTION_FILES = [
  'robots.txt',
  'assets/favicon.svg',
  'assets/og-card.png',
  'config/store.json',
  'data/inventory.json',
  'src/app.js',
  'src/domain.js',
  'src/i18n.js',
  'src/styles.css',
];

function mapAvailability(status) {
  if (status === 'available') return 'https://schema.org/InStock';
  if (status === 'reserved') return 'https://schema.org/LimitedAvailability';
  return 'https://schema.org/OutOfStock';
}

export function buildProductJsonLd({ inventory, storeConfig }) {
  const baseUrl = (storeConfig.siteUrl || 'https://yinbowen-dc.github.io/egypt-iphone-store/').replace(/\/?$/, '/');
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: `${storeConfig.storeName} Certified Used iPhone Inventory`,
    itemListElement: inventory.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      item: {
        '@type': 'Product',
        sku: item.sku,
        name: item.title.en,
        brand: {
          '@type': 'Brand',
          name: 'Apple',
        },
        itemCondition: 'https://schema.org/UsedCondition',
        description: `${item.title.en} (${item.grade.en}, Battery ${item.battery}%, ${item.batteryCycles} cycles, 3uTools ${item.inspection.score3uTools}/100, ${item.ntra ? 'NTRA Registered' : 'NTRA Pending'}). ${item.cosmeticNotes.en}`,
        image: item.images.length > 0 ? item.images : [`${baseUrl}assets/og-card.png`],
        offers: {
          '@type': 'Offer',
          priceCurrency: 'EGP',
          price: item.priceEgp,
          availability: mapAvailability(item.status),
          url: `${baseUrl}?sku=${encodeURIComponent(item.sku)}`,
        },
      },
    })),
  };
}

export async function buildSite({ rootDir = process.cwd(), outDir = 'dist' } = {}) {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedOut = path.resolve(resolvedRoot, outDir);

  const inventoryRaw = await fs.readFile(path.join(resolvedRoot, 'data/inventory.json'), 'utf8');
  const storeConfigRaw = await fs.readFile(path.join(resolvedRoot, 'config/store.json'), 'utf8');
  const inventory = JSON.parse(inventoryRaw);
  const storeConfig = JSON.parse(storeConfigRaw);

  const invValidation = validateInventory(inventory);
  if (!invValidation.valid) {
    throw new Error(`Invalid data/inventory.json:\n- ${invValidation.errors.join('\n- ')}`);
  }

  const cfgValidation = validateStoreConfig(storeConfig);
  if (!cfgValidation.valid) {
    throw new Error(`Invalid config/store.json:\n- ${cfgValidation.errors.join('\n- ')}`);
  }

  await fs.rm(resolvedOut, { recursive: true, force: true });
  await fs.mkdir(resolvedOut, { recursive: true });

  for (const relPath of PRODUCTION_FILES) {
    const srcPath = path.join(resolvedRoot, relPath);
    const destPath = path.join(resolvedOut, relPath);
    await fs.mkdir(path.dirname(destPath), { recursive: true });
    await fs.copyFile(srcPath, destPath);
  }

  const indexHtml = await fs.readFile(path.join(resolvedRoot, 'index.html'), 'utf8');
  const jsonLd = buildProductJsonLd({ inventory, storeConfig });
  const serialized = JSON.stringify(jsonLd, null, 2).replace(/</g, '\\u003c');
  const scriptTag = `  <script type="application/ld+json">\n${serialized}\n  </script>\n</head>`;

  if (!indexHtml.includes('</head>')) {
    throw new Error('index.html is missing </head> tag');
  }
  const builtHtml = indexHtml.replace('</head>', scriptTag);
  await fs.writeFile(path.join(resolvedOut, 'index.html'), builtHtml, 'utf8');

  return {
    outDir: resolvedOut,
    files: ['index.html', ...PRODUCTION_FILES],
    productCount: inventory.length,
    isPlaceholder: storeConfig.isPlaceholder,
  };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const result = await buildSite();
  console.log(`Built ${result.files.length} production files into ${result.outDir} (${result.productCount} Product JSON-LD entries).`);
  if (result.isPlaceholder) {
    console.warn('WARNING: config/store.json has isPlaceholder=true. Replace placeholder WhatsApp and payment credentials before production launch.');
  }
}
