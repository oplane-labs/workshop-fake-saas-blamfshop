import { createHash, randomInt } from 'node:crypto'
import type { Discount, Order, Product, Tenant } from './types.ts'

// UUIDv5 so seeded products keep the same IDs across resets; runtime-created products use random UUIDs.
const NAMESPACE = Buffer.from('6f1c2b9e4d7a4c3e9b8f0a1d2e3c4b5a', 'hex')

export function seedProductId(tenantId: string, key: string) {
  const b = createHash('sha1').update(NAMESPACE).update(`${tenantId}/${key}`).digest().subarray(0, 16)
  b[6] = (b[6] & 0x0f) | 0x50
  b[8] = (b[8] & 0x3f) | 0x80
  const h = b.toString('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

export const tenants: Tenant[] = [
  { id: 'slumpa', name: 'Slümpa Seating', tagline: 'Seats that gave up, so you don’t have to.', owner: 'slumpa' },
  { id: 'wonkhem', name: 'Wonkhem Interiors', tagline: 'Nothing is level. Not even the prices.', owner: 'wonkhem' },
  { id: 'fotterhus', name: 'Fötterhus', tagline: 'Home goods that walk the extra mile.', owner: 'fotterhus' },
]

type SeedAccount = { username: string } & ({ role: 'merchant'; tenantId: string } | { role: 'backoffice' })

export const accounts: SeedAccount[] = [
  ...tenants.map((t) => ({ username: t.id, role: 'merchant' as const, tenantId: t.id })),
  { username: 'backoffice', role: 'backoffice' },
]

const LOCAL_PASSWORD = 'abc123'
const MIN_PASSWORD = 8
const MAX_PASSWORD = 128

export function seedPasswords(local: boolean, raw: string | undefined, generateMissing = false): Record<string, string> {
  if (local) return Object.fromEntries(accounts.map((a) => [a.username, LOCAL_PASSWORD]))
  const usernames = accounts.map((a) => a.username).join(', ')
  if (!raw && !generateMissing) throw new Error(`SEED_PASSWORDS is not set; provide a JSON object with a password for each of: ${usernames}`)
  let parsed: unknown
  try {
    parsed = JSON.parse(raw || '{}')
  } catch {
    throw new Error('SEED_PASSWORDS is not valid JSON')
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('SEED_PASSWORDS must be a JSON object keyed by username')
  const given = parsed as Record<string, unknown>
  if (generateMissing) {
    const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
    for (const { username } of accounts) {
      if (given[username] === undefined || given[username] === '') {
        given[username] = Array.from({ length: 16 }, () => alphabet[randomInt(alphabet.length)]).join('')
      }
    }
  }
  const bad = accounts.filter(({ username }) => {
    const password = given[username]
    return typeof password !== 'string' || password.length < MIN_PASSWORD || password.length > MAX_PASSWORD
  })
  if (bad.length) throw new Error(`SEED_PASSWORDS needs a ${MIN_PASSWORD} to ${MAX_PASSWORD} character string for: ${bad.map((a) => a.username).join(', ')}`)
  return Object.fromEntries(accounts.map(({ username }) => [username, given[username] as string]))
}

type Row = [key: string, name: string, kind: string, description: string, price: number, stock: number]

const catalog = (tenantId: string, prefix: string, rows: Row[]): Product[] =>
  rows.map(([key, name, kind, description, price, stock], i) => ({
    tenantId,
    id: seedProductId(tenantId, key),
    name,
    kind,
    description,
    image: `/products/${prefix}${String(i + 1).padStart(2, '0')}.webp`,
    priceCents: price * 100,
    stock,
  }))

export const products: Product[] = [
  ...catalog('slumpa', 'a', [
    ['klompa', 'KLÖMPA', '3-seat sofa', 'Pre-slumped for your convenience. Sits like it had a long week.', 899, 4],
    ['tjarvik', 'TJÄRVIK', 'Wingback armchair', 'Leans in when you gossip.', 449, 7],
    ['soffelbork', 'SOFFELBÖRK', '3-seat sofa', 'Back cushions arranged by a toddler with a vision. Do not attempt to fix.', 1199, 2],
    ['lutska', 'LÜTSKA', 'Lounge chair', 'Built at a 12° tilt so you don’t have to lean.', 329, 11],
    ['zebbla', 'ZEBBLÅ', 'Loveseat', 'Striped. Swollen. Somehow comfortable.', 699, 3],
    ['blamfstol', 'BLÄMFSTOL', 'Armchair', 'Two pebbles in a trench coat. Holds one adult or three anxious cats.', 549, 6],
    ['tornhog', 'TÖRNHÖG', 'High-back chair', 'Lumbar support all the way to the ceiling, just in case.', 389, 5],
    ['puffbjorn', 'PUFFBJÖRN', 'Armchair', 'Engulfs you. Returns you eventually.', 799, 8],
    ['snorkelbank', 'SNÖRKELBANK', 'Chaise longue', 'Has a neck. Nobody knows why.', 1049, 1],
  ]),
  ...catalog('wonkhem', 'b', [
    ['skvalp', 'SKVÄLP', 'Bookcase', 'Books slide to one end. Gravity is a design feature.', 279, 9],
    ['knabord', 'KNÄBORD', 'Desk', 'Three sensible legs and one with a backstory.', 349, 6],
    ['fluffknopp', 'FLUFFKNOPP', 'Stool', 'Sheep-adjacent. Wanders when unobserved.', 119, 14],
    ['lutning', 'LUTNING', 'Shelving unit', 'Every shelf is slightly downhill. Ideal for things that roll.', 199, 10],
    ['springkruka', 'SPRINGKRUKA', 'Plant pot', 'Walks to the window by itself. Water it before it leaves you.', 49, 30],
    ['vaghylla', 'VÅGHYLLA', 'Wall shelf', 'Ships with a ceramic cat that judges your book choices.', 89, 18],
    ['slevbage', 'SLEVBÅGE', 'Utensil holder', 'Five utensils in a rainbow of mild concern.', 39, 25],
    ['gloggmugg', 'GLÖGGMUGG', 'Mug', 'Handle on the side you least expect.', 14, 120],
    ['flingskav', 'FLINGSKÄV', 'Storage jar', 'Pours itself at 07:15 every morning.', 29, 40],
  ]),
  ...catalog('fotterhus', 'c', [
    ['munsked', 'MUNSKED', 'Utensil crock', 'Smiles while holding your spatulas. Does not blink.', 45, 22],
    ['hackbjorn', 'HACKBJÖRN', 'Cutting board', 'Stands up when you’re done. Refuses to lie down for onions.', 59, 15],
    ['krakkruka', 'KRÄKKRUKA', 'Plant pot', 'Does squats while you’re at work.', 39, 28],
    ['grytfrans', 'GRYTFRANS', 'Casserole pot', 'Maintains eye contact while simmering.', 89, 12],
    ['ogonbank', 'ÖGONBÄNK', 'TV bench', 'Comes with a screensaver. The screensaver watches back.', 499, 4],
    ['huvudskap', 'HUVUDSKÅP', 'Sideboard', 'The bun is a real plant. The face is decorative. Probably.', 649, 3],
    ['benbord', 'BENBORD', 'Dining set', 'Table for one, chairs for two, legs for nineteen.', 899, 2],
    ['snirkel', 'SNIRKEL', 'Shelf', 'The only item in the shop without a face. It’s self-conscious about it.', 159, 9],
    ['skrikram', 'SKRIKRAM', 'Frame set', 'Five frames. One of them knows something.', 69, 20],
    ['fotkorg', 'FOTKORG', 'Basket', 'Laundry basket doing a handstand. Nobody asked.', 49, 17],
    ['lekgap', 'LEKGAP', 'Toy chest', 'Eats toys. Returns most of them.', 179, 6],
    ['nashus', 'NÄSHUS', 'Dollhouse shelf', 'The nose is load-bearing.', 229, 5],
    ['gunghast', 'GUNGHÄST', 'Rocking horse', 'Makes a face when you rock it too hard. Fair.', 259, 4],
    ['bjornpase', 'BJÖRNPÅSE', 'Storage bag', 'Two teddies, one bag, eight legs. Do the maths later.', 35, 33],
    ['burkfolk', 'BURKFOLK', 'Canister set', 'Three canisters, three moods. Keep the sugar in the happy one.', 55, 19],
    ['tallriktunga', 'TALLRIKTUNGA', 'Dish rack', 'Plates stick their tongues out to dry faster.', 65, 11],
    ['tefran', 'TEFRÅN', 'Serving tray', 'The teapot has strong opinions about milk.', 79, 8],
    ['huvudkruka', 'HUVUDKRUKA', 'Plant pot', 'Grows hair. Basil, specifically.', 42, 26],
    ['krokfolk', 'KROKFOLK', 'Hook rail', 'Three tote bags with feelings. Hang responsibly.', 59, 13],
    ['skrikkorg', 'SKRIKKORG', 'Laundry hamper', 'Reacts honestly to your gym clothes.', 69, 10],
    ['tapuff', 'TÅPUFF', 'Pouf', 'A footrest with its own feet. Recursive comfort.', 129, 7],
    ['tapall', 'TÅPALL', 'Stool', 'Four toes per leg. Counts them at night.', 79, 12],
  ]),
]

export const featuredProductIds = (
  [
    ['slumpa', 'klompa'], ['wonkhem', 'springkruka'], ['fotterhus', 'ogonbank'], ['slumpa', 'blamfstol'],
    ['wonkhem', 'skvalp'], ['fotterhus', 'gunghast'], ['slumpa', 'puffbjorn'], ['wonkhem', 'knabord'],
    ['fotterhus', 'burkfolk'], ['slumpa', 'zebbla'], ['wonkhem', 'flingskav'], ['fotterhus', 'tapall'],
  ] as const
).map(([tenantId, key]) => seedProductId(tenantId, key))

export const seedImagesFor = (tenantId: string) => products.filter((p) => p.tenantId === tenantId).map((p) => p.image)

const price = (tenantId: string, key: string) => products.find((p) => p.id === seedProductId(tenantId, key))!.priceCents

type OrderRow = [id: string, createdAt: string, name: string, email: string, address: string, items: [string, number][]]

const ordersFor = (tenantId: string, rows: OrderRow[]): Order[] =>
  rows.map(([id, createdAt, name, email, address, items]) => ({
    tenantId,
    id,
    createdAt,
    buyer: { name, email, address },
    items: items.map(([key, quantity]) => ({ productId: seedProductId(tenantId, key), quantity })),
    totalCents: items.reduce((sum, [key, q]) => sum + price(tenantId, key) * q, 0),
  }))

export const orders: Order[] = [
  ...ordersFor('slumpa', [
    ['SL-1001', '2026-10-03T09:12:00Z', 'Mortimer Ashgrove', 'mortimer.ashgrove@example.com', '13 Hollow Lane, Salem, MA 01970, US', [['klompa', 1]]],
    ['SL-1002', '2026-10-19T14:40:00Z', 'Priya Nandakumar', 'priya.n@example.org', 'Herengracht 221, 1016 BS Amsterdam, NL', [['blamfstol', 2], ['lutska', 1]]],
    ['SL-1003', '2026-11-08T20:05:00Z', 'Tobias Krell', 't.krell@example.net', 'Schönhauser Allee 44, 10435 Berlin, DE', [['snorkelbank', 1]]],
  ]),
  ...ordersFor('wonkhem', [
    ['WH-2001', '2026-10-11T08:30:00Z', 'Ingrid Vale', 'ingrid.vale@example.com', 'Kyrkogatan 7, 111 29 Stockholm, SE', [['skvalp', 1], ['vaghylla', 2]]],
    ['WH-2002', '2026-10-27T17:55:00Z', 'Dev Okafor', 'dev.okafor@example.org', '88 Brick Lane, London E1 6RL, UK', [['gloggmugg', 6]]],
    ['WH-2003', '2026-11-10T11:20:00Z', 'Mei Tanaka', 'mei.tanaka@example.jp', '2-14-1 Shibuya, Tokyo 150-0002, JP', [['knabord', 1], ['fluffknopp', 1]]],
  ]),
  ...ordersFor('fotterhus', [
    ['FH-3001', '2026-10-06T19:45:00Z', 'Baxter Quill', 'b.quill@example.com', '4 Raven Court, Whitby YO21 3PU, UK', [['ogonbank', 1]]],
    ['FH-3002', '2026-10-22T07:10:00Z', 'Lucía Ferrer', 'lucia.ferrer@example.es', 'Carrer de Verdi 31, 08012 Barcelona, ES', [['burkfolk', 1], ['huvudkruka', 2]]],
    ['FH-3003', '2026-11-01T22:30:00Z', 'Oskar Lindqvist', 'oskar.l@example.se', 'Storgatan 12, 903 26 Umeå, SE', [['benbord', 1], ['tapall', 2]]],
    ['FH-3004', '2026-11-11T13:15:00Z', 'Amara Osei', 'amara.osei@example.com', '17 Ridge Rd, Accra GA-123-4567, GH', [['skrikkorg', 1]]],
  ]),
]

// Marketing runs the always-on welcome discount; support issues big goodwill codes for replacements now and then.
export const discounts: Discount[] = [
  { code: 'BLF-WELCOME10', percent: 10, label: 'New-customer welcome campaign', used: 0, createdAt: '2026-09-14T09:00:00Z', createdBy: 'backoffice' },
  { code: 'BLF-LAUNCH20', percent: 20, label: 'Autumn launch campaign', used: 0, createdAt: '2026-10-01T09:00:00Z', createdBy: 'backoffice' },
  { code: 'BLF-SUPPORT50', percent: 50, label: 'Support goodwill: replacement for damaged order FH-3002', maxUses: 1, used: 0, createdAt: '2026-11-20T14:12:00Z', createdBy: 'backoffice' },
]
