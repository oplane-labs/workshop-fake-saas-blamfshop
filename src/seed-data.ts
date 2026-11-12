import type { Order, Product, Tenant } from './types.ts'

export const tenants: Tenant[] = [
  { id: 'gloomhaven-antiques', name: 'Gloomhaven Antiques', tagline: 'Pre-owned. Pre-possessed.' },
  { id: 'creaking-floorboards', name: 'Creaking Floorboards & Co', tagline: 'Furniture that remembers.' },
  { id: 'ektoplasm-flatpack', name: 'Ektoplasm Flatpack', tagline: 'Some assembly required. Some exorcism required.' },
]

export const products: Product[] = [
  {
    tenantId: 'gloomhaven-antiques',
    id: 'p-armchair',
    name: 'PLACEHOLDER Wingback Armchair',
    description: 'Velvet, mahogany, faint smell of pipe tobacco.',
    curse: 'Whoever sits in it hears their own name whispered at 3am.',
    hauntLevel: 3,
    priceCents: 49900,
    stock: 2,
  },
  {
    tenantId: 'gloomhaven-antiques',
    id: 'p-mirror',
    name: 'PLACEHOLDER Gilded Mirror',
    description: 'Ornate frame, slightly delayed reflection.',
    curse: 'Your reflection blinks a half second late.',
    hauntLevel: 4,
    priceCents: 129900,
    stock: 1,
  },
  {
    tenantId: 'creaking-floorboards',
    id: 'p-rocking-chair',
    name: 'PLACEHOLDER Rocking Chair',
    description: 'Solid oak, rocks on its own.',
    curse: 'Rocks faster when you are sad.',
    hauntLevel: 2,
    priceCents: 18900,
    stock: 5,
  },
  {
    tenantId: 'ektoplasm-flatpack',
    id: 'p-bookshelf',
    name: 'PLACEHOLDER Flatpack Bookshelf',
    description: 'Comes with 13 screws. Needs 12.',
    curse: 'The extra screw is always back in the box.',
    hauntLevel: 1,
    priceCents: 7900,
    stock: 40,
  },
]

export const orders: Order[] = [
  {
    tenantId: 'gloomhaven-antiques',
    id: 'o-1001',
    createdAt: '2026-10-31T23:59:00Z',
    buyer: { name: 'Mortimer Ashgrove', email: 'mortimer.ashgrove@example.com', address: '13 Hollow Lane, Salem, MA 01970' },
    items: [{ productId: 'p-armchair', quantity: 1 }],
    totalCents: 49900,
  },
  {
    tenantId: 'creaking-floorboards',
    id: 'o-2001',
    createdAt: '2026-11-02T10:15:00Z',
    buyer: { name: 'Ingrid Vale', email: 'ingrid.vale@example.com', address: 'Kyrkogatan 7, 111 29 Stockholm' },
    items: [{ productId: 'p-rocking-chair', quantity: 2 }],
    totalCents: 37800,
  },
  {
    tenantId: 'ektoplasm-flatpack',
    id: 'o-3001',
    createdAt: '2026-11-05T18:40:00Z',
    buyer: { name: 'Baxter Quill', email: 'b.quill@example.com', address: '4 Raven Court, Whitby YO21 3PU' },
    items: [{ productId: 'p-bookshelf', quantity: 3 }],
    totalCents: 23700,
  },
]
