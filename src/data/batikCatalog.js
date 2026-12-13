export const BATIK_MOTIFS = [
  {
    id: 'parang',
    name: 'Parang Rusak Barong',
    origin: 'Yogyakarta',
    fabric: 'Primisima Cotton (Batik Tulis)',
    textureUrl: '/textures/batik/parang.jpg',
    priceIDR: 685000,
    palette: {
      bg: '#f2eee9',
      primary: '#3f120e',
      secondary: '#6b281c',
      accent: '#d8b467',
    },
    roughness: 0.78,
    metalness: 0.04,
    description:
      'Classic royal diagonal wave pattern symbolizing resilience, inner strength, and continuous determination.',
  },
  {
    id: 'kawung',
    name: 'Kawung Keraton',
    origin: 'Yogyakarta',
    fabric: 'Fine Combed Cotton',
    textureUrl: '/textures/batik/kawung.jpg',
    priceIDR: 740000,
    palette: {
      bg: '#f0e8da',
      primary: '#b4482c',
      secondary: '#1e1916',
      accent: '#e8d7be',
    },
    roughness: 0.76,
    metalness: 0.04,
    description:
      'Four-lobed geometric symmetry inspired by the aren palm fruit, hand-dyed in classic terracotta and ivory.',
  },
  {
    id: 'megamendung',
    name: 'Mega Mendung',
    origin: 'Cirebon',
    fabric: 'Fine Combed Cotton',
    textureUrl: '/textures/batik/megamendung.jpg',
    priceIDR: 640000,
    palette: {
      bg: '#0c2334',
      primary: '#1b8a78',
      secondary: '#144c6b',
      accent: '#a9ebe6',
    },
    roughness: 0.68,
    metalness: 0.06,
    description:
      'Iconic layered cloud motif blending Javanese and coastal maritime heritage, evoking calm and patience.',
  },
  {
    id: 'sekarjagad',
    name: 'Sekar Jagad',
    origin: 'Solo & Yogyakarta',
    fabric: 'Semi-Silk Viscose',
    textureUrl: '/textures/batik/sekarjagad.jpg',
    priceIDR: 820000,
    palette: {
      bg: '#344161',
      primary: '#d4a656',
      secondary: '#694e2c',
      accent: '#f0dfad',
    },
    roughness: 0.54,
    metalness: 0.08,
    description:
      'Flower of the World: an intricate patchwork of golden-ochre and indigo motif islands.',
  },
  {
    id: 'truntum',
    name: 'Truntum Sogan',
    origin: 'Surakarta',
    fabric: 'Primisima Cotton (Batik Sogan)',
    textureUrl: '/textures/batik/truntum.jpg',
    priceIDR: 890000,
    palette: {
      bg: '#231b17',
      primary: '#b46238',
      secondary: '#76482b',
      accent: '#ebd7be',
    },
    roughness: 0.74,
    metalness: 0.05,
    description:
      'Fine repeating star-blossom Sogan geometry symbolizing unconditional devotion and quiet harmony.',
  },
  {
    id: 'pekalongan',
    name: 'Lasem Pesisir',
    origin: 'Pekalongan & Lasem',
    fabric: 'Sutera ATBM Silk Blend',
    textureUrl: '/textures/batik/pekalongan.jpg',
    priceIDR: 960000,
    palette: {
      bg: '#36211e',
      primary: '#c94c42',
      secondary: '#4c598c',
      accent: '#edd2bd',
    },
    roughness: 0.48,
    metalness: 0.1,
    description:
      'Vibrant North Coast batik blending botanical crimson florals and indigo accents over delicate tanahan dots.',
  },
];

export const GARMENT_CUTS = [
  {
    id: 'kemeja',
    name: 'Kemeja Batik (Slim/Regular)',
    shortName: 'Kemeja',
    priceMultiplier: 1.0,
    fitNote: 'Tailored Javanese collar, buttoned placket, crisp cuff silhouette.',
  },
  {
    id: 'tunik',
    name: 'Batik Tunik / Blouse',
    shortName: 'Tunik',
    priceMultiplier: 1.08,
    fitNote: 'Graceful flared A-line drape with 3/4 sleeves and mandarin neckline.',
  },
  {
    id: 'kain',
    name: 'Kain / Skirt Wrap',
    shortName: 'Kain Wrap',
    priceMultiplier: 0.85,
    fitNote: 'Traditional pleated wrap skirt / sarong worn from waist to ankle.',
  },
  {
    id: 'set',
    name: 'Full Set (Top + Kain Wrap)',
    shortName: 'Full Set',
    priceMultiplier: 1.65,
    fitNote: 'Coordinated Batik top paired with a matching pleated Kain wrap.',
  },
];

export const SIZES = {
  S: { label: 'S', chestScale: 0.92, waistScale: 0.9, ease: 0.98, chestCm: 96 },
  M: { label: 'M', chestScale: 1.0, waistScale: 1.0, ease: 1.02, chestCm: 104 },
  L: { label: 'L', chestScale: 1.09, waistScale: 1.1, ease: 1.06, chestCm: 112 },
  XL: { label: 'XL', chestScale: 1.18, waistScale: 1.2, ease: 1.11, chestCm: 120 },
};

export function formatIDR(amount) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
}
