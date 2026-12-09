import { getContext } from 'hono/context-storage'
import type { Child } from 'hono/jsx'
import { cartTotal, discountCents, itemCount, readCart, SHIPPING_CENTS, type CartLine } from './cart.ts'
import { CHAT } from './chat.ts'
import { UPLOAD_ACCEPT, UPLOAD_HINT } from './images.ts'
import { PLANS } from './plans.ts'
import { SCOPES, type Account, type ApiKey, type Billing, type Discount, type Order, type Product, type Tenant } from './types.ts'

const css = `
@font-face { font-family: 'IBM Plex Sans'; font-weight: 400; font-display: swap; src: url(/fonts/ibm-plex-sans-latin-400-normal.woff2) format('woff2'); }
@font-face { font-family: 'IBM Plex Sans'; font-weight: 500; font-display: swap; src: url(/fonts/ibm-plex-sans-latin-500-normal.woff2) format('woff2'); }
@font-face { font-family: 'IBM Plex Sans'; font-weight: 600; font-display: swap; src: url(/fonts/ibm-plex-sans-latin-600-normal.woff2) format('woff2'); }
@font-face { font-family: 'IBM Plex Sans'; font-weight: 700; font-display: swap; src: url(/fonts/ibm-plex-sans-latin-700-normal.woff2) format('woff2'); }
@font-face { font-family: 'IBM Plex Mono'; font-weight: 400; font-display: swap; src: url(/fonts/ibm-plex-mono-latin-400-normal.woff2) format('woff2'); }
:root { --ink: #16161a; --muted: #5d5d66; --line: #e6e2da; --soft: #f6f3ee; --accent: #e0352b; --accent-ink: #fff; --sun: #ffd84d; }
* { box-sizing: border-box; }
body { margin: 0; font-family: 'IBM Plex Sans', system-ui, sans-serif; color: var(--ink); background: #fff; line-height: 1.5; }
a { color: inherit; }
code, .mono { font-family: 'IBM Plex Mono', ui-monospace, monospace; }
.wrap { max-width: 1180px; margin: 0 auto; padding: 0 24px; }
header.top { border-bottom: 1px solid var(--line); position: sticky; top: 0; background: #fffffff2; backdrop-filter: blur(6px); z-index: 1; }
.banner { background: #000; color: #fff; text-align: center; font-size: 14px; padding: 8px 24px; }
.banner p { margin: 0; }
.banner a { color: #fff; font-weight: 600; }
header.top .wrap { display: flex; align-items: center; gap: 28px; height: 64px; }
.logo { font-weight: 700; font-size: 22px; letter-spacing: -.02em; text-decoration: none; }
.logo span { background: var(--accent); color: var(--accent-ink); padding: 0 6px; border-radius: 4px; margin-right: 2px; }
nav a { text-decoration: none; color: var(--muted); font-weight: 500; }
nav a:hover { color: var(--ink); }
nav .right { margin-left: auto; }
.btn { display: inline-flex; align-items: center; justify-content: center; font: inherit; font-weight: 600; line-height: 1.2; background: var(--accent); color: var(--accent-ink); padding: 12px 22px; border-radius: 999px; text-decoration: none; border: 1.5px solid var(--accent); cursor: pointer; }
.btn.ghost { background: transparent; color: var(--ink); border: 1.5px solid var(--ink); }
.btn.small { padding: 6px 14px; font-size: 14px; }
.hero { background: var(--soft); padding: 72px 0; }
.hero .wrap { display: grid; grid-template-columns: 1.1fr 1fr; gap: 40px; align-items: center; }
.hero h1 { font-size: 56px; line-height: 1.05; letter-spacing: -.03em; margin: 0 0 16px; }
.hero p { font-size: 19px; color: var(--muted); max-width: 520px; }
.hero .ctas { display: flex; gap: 12px; margin-top: 28px; }
.hero .collage { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
.hero .collage img { width: 100%; height: auto; aspect-ratio: 1; object-fit: contain; border-radius: 14px; background: #fff; }
section { padding: 64px 0; }
h2 { font-size: 34px; letter-spacing: -.02em; margin: 0 0 8px; }
.lead { color: var(--muted); font-size: 18px; margin: 0 0 32px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 20px; }
.card { border-radius: 14px; overflow: hidden; background: #fff; border: 1px solid var(--line); display: flex; flex-direction: column; }
.card img { width: 100%; aspect-ratio: 1; object-fit: contain; background: #fff; }
.card .body { padding: 14px 16px 18px; border-top: 1px solid var(--line); flex: 1; display: flex; flex-direction: column; gap: 4px; }
.card .name { font-weight: 700; letter-spacing: .02em; }
.card .kind { color: var(--muted); font-size: 14px; }
.card .desc { font-size: 14px; flex: 1; }
.card .price { font-size: 22px; font-weight: 700; }
.card .price small { font-size: 13px; color: var(--muted); font-weight: 400; margin-left: 6px; }
.card .shop { font-size: 12px; text-transform: uppercase; letter-spacing: .08em; color: var(--accent); font-weight: 600; }
.shops { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; }
.shopcard { border-radius: 14px; background: var(--soft); padding: 24px; text-decoration: none; display: flex; gap: 16px; align-items: center; }
.shopcard img { width: 96px; height: 96px; border-radius: 10px; background: #fff; object-fit: contain; }
.shopcard h3 { margin: 0; }
.shopcard p { margin: 4px 0 0; color: var(--muted); }
.sell { background: var(--ink); color: #fff; }
.sell .lead { color: #b9b9c2; }
.services { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; }
.service { border: 1px solid #33333b; border-radius: 14px; padding: 24px; }
.service h3 { margin: 0 0 6px; }
.service p { margin: 0; color: #c9c9d1; font-size: 15px; }
.service .stat { display: block; margin-top: 14px; color: var(--sun); font-weight: 600; font-size: 14px; }
.stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 20px; margin: 48px 0; text-align: center; }
.stats b { display: block; font-size: 36px; letter-spacing: -.02em; }
.stats span { color: #b9b9c2; }
.plans { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; }
.plan { background: #fff; color: var(--ink); border-radius: 14px; padding: 28px; display: flex; flex-direction: column; gap: 8px; }
.plan.featured { outline: 3px solid var(--sun); }
.plan .amount { font-size: 40px; font-weight: 700; letter-spacing: -.02em; }
.plan ul { padding-left: 18px; color: var(--muted); flex: 1; }
footer { border-top: 1px solid var(--line); padding: 32px 0; color: var(--muted); font-size: 14px; }
table { width: 100%; border-collapse: collapse; margin: 0 0 32px; font-size: 14px; }
th { text-align: left; color: var(--muted); font-weight: 500; }
td, th { border-bottom: 1px solid var(--line); padding: 10px 8px; vertical-align: top; }
.secret { display: block; padding: 16px; background: var(--soft); border-radius: 10px; word-break: break-all; font-size: 15px; }
.pill { background: var(--soft); border-radius: 999px; padding: 2px 10px; font-size: 13px; margin-right: 4px; }
form.inline { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
.actions { display: flex; gap: 8px; align-items: center; }
.actions form { display: flex; margin: 0; }
input[type=text], input[type=password] { font: inherit; padding: 8px 12px; border: 1px solid var(--line); border-radius: 8px; }
.tabs { display: flex; gap: 24px; border-bottom: 1px solid var(--line); margin: 0 0 28px; }
.tabs a { text-decoration: none; color: var(--muted); padding: 8px 0; font-weight: 500; }
.tabs a.active { color: var(--ink); border-bottom: 2px solid var(--accent); }
.kind { color: var(--muted); font-size: 13px; }
form.stack { display: flex; flex-direction: column; gap: 14px; max-width: 760px; }
form.stack label { display: flex; flex-direction: column; gap: 4px; font-weight: 500; font-size: 14px; }
.plan-pick { border: 1px solid var(--line); border-radius: 10px; display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; padding: 12px; }
.plan-pick label { flex-direction: row !important; align-items: flex-start; gap: 8px !important; border: 1px solid var(--line); border-radius: 8px; padding: 12px; font-weight: 400 !important; }
.plan-pick label:has(input:checked) { border-color: var(--accent); background: #fff6f5; }
input[type=email] { font: inherit; padding: 8px 12px; border: 1px solid var(--line); border-radius: 8px; }
.picker { border: 1px solid var(--line); border-radius: 10px; display: flex; flex-wrap: wrap; gap: 8px; padding: 12px; }
.picker label { position: relative; cursor: pointer; }
.picker input { position: absolute; opacity: 0; }
.picker img { border-radius: 8px; border: 2px solid transparent; display: block; }
.picker input:checked + img { border-color: var(--accent); }
.picker input:focus-visible + img { outline: 2px solid var(--ink); }
.chat-toggle { position: fixed; bottom: 20px; right: 20px; z-index: 50; background: var(--accent); color: var(--accent-ink); border: 0; border-radius: 999px; padding: 12px 20px; font: inherit; font-weight: 600; cursor: pointer; box-shadow: 0 4px 16px rgba(0,0,0,.2); }
.chat-panel { position: fixed; bottom: 76px; right: 20px; z-index: 50; width: 380px; max-width: calc(100vw - 40px); height: 460px; max-height: calc(100vh - 110px); background: #fff; border: 1px solid var(--line); border-radius: 14px; box-shadow: 0 8px 32px rgba(0,0,0,.18); display: flex; flex-direction: column; overflow: hidden; }
.chat-panel[hidden] { display: none; }
.chat-panel header { background: var(--ink); color: #fff; padding: 10px 12px 10px 16px; font-weight: 600; display: flex; align-items: center; justify-content: space-between; }
.chat-new { background: transparent; color: #fff; border: 1px solid #ffffff66; border-radius: 999px; padding: 4px 12px; font: inherit; font-size: 13px; cursor: pointer; }
.chat-new:hover { border-color: #fff; }
.chat-log { flex: 1; overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 8px; }
.chat-msg { padding: 8px 12px; border-radius: 12px; max-width: 85%; white-space: pre-wrap; font-size: 14px; }
.chat-msg.user { align-self: flex-end; background: var(--accent); color: var(--accent-ink); }
.chat-msg.assistant { align-self: flex-start; background: var(--soft); white-space: normal; }
.chat-msg p, .chat-msg ul, .chat-msg ol { margin: 0 0 6px; }
.chat-msg > :last-child { margin-bottom: 0; }
.chat-msg ul, .chat-msg ol { padding-left: 18px; }
.chat-msg code { background: #0000000d; padding: 0 4px; border-radius: 4px; font-size: 13px; }
.chat-msg table { display: block; overflow-x: auto; margin: 4px 0 6px; font-size: 12px; }
.chat-msg td, .chat-msg th { padding: 4px 6px; white-space: nowrap; }
.chat-form { display: flex; gap: 8px; padding: 12px; border-top: 1px solid var(--line); }
.chat-form input { flex: 1; font: inherit; padding: 8px 12px; border: 1px solid var(--line); border-radius: 8px; }
.count { display: inline-block; min-width: 20px; padding: 0 6px; border-radius: 999px; background: var(--accent); color: var(--accent-ink); font-size: 12px; font-weight: 700; line-height: 20px; text-align: center; }
.count[hidden] { display: none; }
.add-form { position: relative; }
.tip { position: absolute; bottom: calc(100% + 8px); left: 0; background: var(--ink); color: #fff; font-size: 13px; padding: 6px 10px; border-radius: 8px; white-space: nowrap; pointer-events: none; animation: tip 2s ease forwards; }
@keyframes tip { 0% { opacity: 0; transform: translateY(4px); } 10%, 75% { opacity: 1; transform: none; } 100% { opacity: 0; } }
@media (max-width: 860px) { .hero .wrap, .shops, .services, .plans, .stats { grid-template-columns: 1fr; } .hero h1 { font-size: 40px; } }
`

const eur = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })
const money = (cents: number) => eur.format(cents / 100)

// Static assets are cached for a day; a per-boot version makes browsers fetch the script again after a deploy.
const assetVersion = Date.now().toString(36)

const ChatWidget = () => (
  <>
    <button id="chat-toggle" class="chat-toggle" aria-label="Open support chat">Chat with Blömp</button>
    <aside id="chat-panel" class="chat-panel" hidden>
      <header>Blömp · support <button id="chat-new" class="chat-new" type="button">New chat</button></header>
      <div id="chat-log" class="chat-log">
        <div class="chat-msg assistant">Hi, I’m Blömp. Ask me about our furniture or your shop.</div>
      </div>
      <form id="chat-form" class="chat-form">
        <input id="chat-input" type="text" maxlength={CHAT.maxMessageChars} placeholder="Type a message…" autocomplete="off" />
        <button class="btn small" type="submit">Send</button>
      </form>
    </aside>
    <script src={`/js/chat.js?v=${assetVersion}`} />
    <script src={`/js/cart.js?v=${assetVersion}`} />
  </>
)

const CartLink = () => {
  const count = itemCount(readCart(getContext()))
  return (
    <a class="right" href="/cart">
      Cart <span id="cart-count" class="count" hidden={!count}>{count}</span>
    </a>
  )
}

const Layout = ({ title, children }: { title: string; children: Child }) => (
  <html lang="en">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{title} · Blämfshöp</title>
      {/* Constant CSS, no user input: JSX would escape the quotes in font-family. */}
      <style dangerouslySetInnerHTML={{ __html: css }} />
    </head>
    <body>
      <header class="top">
        <div class="banner">
          <p>Thanks for joining us at Black Hat 2026! Visit <a href="https://www.oplane.com">oplane.com</a> to see how we can help you build software at scale, securely.</p>
          <p>Want to do the workshop? Reach out to someone at Oplane for a username and password, then go to <a href="https://workshop.labs.oplane.com/">workshop.labs.oplane.com</a>.</p>
        </div>
        <div class="wrap">
          <a class="logo" href="/"><span>B</span>lämfshöp</a>
          <nav style="display:flex;gap:24px;flex:1">
            <a href="/#shops">Shops</a>
            <a href="/#sell">Sell on Blämfshöp</a>
            <CartLink />
            <a href="/login">Merchant login</a>
          </nav>
        </div>
      </header>
      {children}
      <footer>
        <div class="wrap">
          © 2026 Blämfshöp AB · Every item ships with a personality. Personalities are non-refundable. ·{' '}
          <span class="mono">api.blamfshop/v1</span>
        </div>
      </footer>
      <ChatWidget />
    </body>
  </html>
)

const ProductKey = ({ p }: { p: Product }) => (
  <>
    <input type="hidden" name="tenantId" value={p.tenantId} />
    <input type="hidden" name="productId" value={p.id} />
  </>
)

const ProductCard = ({ p, shop }: { p: Product; shop?: string }) => (
  <div class="card">
    <img src={p.image} alt={`${p.name} ${p.kind}`} loading="lazy" width={400} height={400} />
    <div class="body">
      {shop && <span class="shop">{shop}</span>}
      <span class="name">{p.name}</span>
      <span class="kind">{p.kind}</span>
      <span class="desc">{p.description}</span>
      <span class="price">
        {money(p.priceCents)}
        <small>{p.stock > 0 ? `${p.stock} in stock` : 'sold out'}</small>
      </span>
      <form class="add-form" method="post" action="/cart/add">
        <ProductKey p={p} />
        <button class="btn small" disabled={p.stock <= 0}>Add to cart</button>
      </form>
    </div>
  </div>
)

const services = [
  ['Storefront & marketing', 'Your shop, your brand, our traffic. Campaigns tuned for products with unusual posture.', '3.2× avg. catalog reach'],
  ['Email', 'Abandoned-cart nudges, restock alerts and newsletters that customers somehow open.', '41% median open rate'],
  ['Telemetry', 'Live dashboards for views, carts and conversion. Know which sofa people stare at the longest.', '< 2 s event latency'],
  ['Customer accounts', 'Sign-in, profiles, wishlists and GDPR exports handled. You never touch a password.', 'SSO, MFA, passkeys'],
  ['Payments', 'Cards, wallets and invoices in 30 currencies, with payouts every Tuesday.', '1.4% + €0.25 per order'],
  ['Logistics', 'Pick, pack and ship from our warehouses, including items that refuse to fit in boxes.', '2-day delivery in the EU'],
]


type Shop = { tenant: Tenant; products: Product[] }

export const HomePage = ({ shops, featured }: { shops: Shop[]; featured: { p: Product; shop: string }[] }) => (
  <Layout title="Furniture that’s a little off">
    <div class="hero">
      <div class="wrap">
        <div>
          <h1>Furniture that’s a little off.</h1>
          <p>Blämfshöp is the marketplace for independent makers of sofas that slump, shelves that lean and pots that walk away. Buy something odd, or open a shop and sell to a few million people who like odd.</p>
          <div class="ctas">
            <a class="btn" href="#featured">Shop the catalog</a>
            <a class="btn ghost" href="/signup">Open your shop</a>
          </div>
        </div>
        <div class="collage">
          {featured.slice(0, 6).map(({ p }) => (
            <img src={p.image} alt={p.name} width={400} height={400} />
          ))}
        </div>
      </div>
    </div>

    <section id="featured">
      <div class="wrap">
        <h2>This week’s favourites</h2>
        <p class="lead">Hand-picked from our merchants. Each one comes fully assembled and mildly self-aware.</p>
        <div class="grid">
          {featured.map(({ p, shop }) => (
            <ProductCard p={p} shop={shop} />
          ))}
        </div>
      </div>
    </section>

    <section id="shops" style="padding-top:0">
      <div class="wrap">
        <h2>Shops on Blämfshöp</h2>
        <p class="lead">Independent merchants, one checkout.</p>
        <div class="shops">
          {shops.map(({ tenant, products }) => (
            <a class="shopcard" href={`/shops/${tenant.id}`}>
              <img src={products[0]?.image} alt="" width={96} height={96} />
              <div>
                <h3>{tenant.name}</h3>
                <p>{tenant.tagline}</p>
                <p>{products.length} products →</p>
              </div>
            </a>
          ))}
        </div>
      </div>
    </section>

    <section id="sell" class="sell">
      <div class="wrap">
        <h2>Run your whole shop on Blämfshöp</h2>
        <p class="lead">Everything a furniture brand needs, from the first listing to the 10,000th delivery. Plug in your own tools through the integration API.</p>
        <div class="services">
          {services.map(([title, text, stat]) => (
            <div class="service">
              <h3>{title}</h3>
              <p>{text}</p>
              <span class="stat">{stat}</span>
            </div>
          ))}
        </div>
        <div class="stats">
          <div><b>12,400</b><span>merchants</span></div>
          <div><b>4.1M</b><span>wobbly items shipped</span></div>
          <div><b>38</b><span>countries</span></div>
          <div><b>99.95%</b><span>uptime</span></div>
        </div>
        <div class="plans">
          {PLANS.map((plan, i) => (
            <div class={i === 1 ? 'plan featured' : 'plan'}>
              <strong>{plan.name}</strong>
              <span class="amount">{plan.price}<small style="font-size:15px;font-weight:400"> /month</small></span>
              <span>{plan.blurb}</span>
              <ul>{plan.features.map((f) => <li>{f}</li>)}</ul>
              <a class={i === 1 ? 'btn' : 'btn ghost'} href={`/signup?plan=${plan.id}`}>Open your shop</a>
            </div>
          ))}
        </div>
      </div>
    </section>
  </Layout>
)

export const ShopPage = ({ tenant, products }: Shop) => (
  <Layout title={tenant.name}>
    <div class="hero" style="padding:48px 0">
      <div class="wrap" style="display:block">
        <h1>{tenant.name}</h1>
        <p>{tenant.tagline}</p>
      </div>
    </div>
    <section>
      <div class="wrap">
        <div class="grid">
          {products.map((p) => (
            <ProductCard p={p} />
          ))}
        </div>
      </div>
    </section>
  </Layout>
)

const Console = ({ title, account, children }: { title: string; account: Account; children: Child }) => (
  <Layout title={title}>
    <section>
      <div class="wrap">
        <form class="inline" method="post" action="/logout" style="justify-content:flex-end;margin-bottom:24px">
          <span class="lead" style="margin:0">
            Signed in as <code>{account.username}</code> ({account.role})
          </span>
          <button class="btn ghost small">Log out</button>
        </form>
        {children}
      </div>
    </section>
  </Layout>
)

const CardFields = ({ values }: { values: { cardName?: string; expiry?: string } }) => (
  <>
    <label>Name on card <input type="text" name="cardName" value={values.cardName} required maxlength={80} autocomplete="cc-name" /></label>
    <label>Card number <input type="text" name="cardNumber" required inputmode="numeric" autocomplete="cc-number" placeholder="1234 5678 9012 3456" maxlength={23} /></label>
    <div style="display:flex;gap:16px">
      <label>Expiry <input type="text" name="expiry" value={values.expiry} required inputmode="numeric" autocomplete="cc-exp" placeholder="MM/YY" maxlength={7} /></label>
      <label>Security code <input type="text" name="cvc" required inputmode="numeric" autocomplete="cc-csc" placeholder="CVC" maxlength={4} /></label>
    </div>
  </>
)

export type CheckoutValues = { name?: string; email?: string; address?: string; cardName?: string; expiry?: string }

const SumRow = ({ label, cents, strong = false }: { label: string; cents: number; strong?: boolean }) => (
  <tr>
    <td colspan={5}>{strong ? <strong>{label}</strong> : label}</td>
    <td>{strong ? <strong>{money(cents)}</strong> : money(cents)}</td>
  </tr>
)

const CartTable = ({ lines, editable = false, shipping = false, discount }: { lines: CartLine[]; editable?: boolean; shipping?: boolean; discount?: Discount }) => (
  <table>
    <tr><th></th><th>Item</th><th>Shop</th><th>Price</th><th>Quantity</th><th>Subtotal</th></tr>
    {lines.map(({ product: p, shop, quantity }) => (
      <tr>
        <td><img src={p.image} alt="" width={56} height={56} style="border-radius:8px;border:1px solid var(--line)" /></td>
        <td><strong>{p.name}</strong><br /><span class="kind">{p.kind}</span></td>
        <td>{shop}</td>
        <td>{money(p.priceCents)}</td>
        <td>
          {editable ? (
            <div class="actions">
              <form method="post" action="/cart/update">
                <ProductKey p={p} />
                <input type="text" inputmode="numeric" name="quantity" value={String(quantity)} aria-label="Quantity" style="width:56px" />
                <button class="btn ghost small">Update</button>
              </form>
              <form method="post" action="/cart/update">
                <ProductKey p={p} />
                <input type="hidden" name="quantity" value="0" />
                <button class="btn ghost small">Remove</button>
              </form>
            </div>
          ) : (
            quantity
          )}
          {quantity > p.stock && <span class="kind">{p.stock > 0 ? ` Only ${p.stock} in stock` : ' Sold out'}</span>}
        </td>
        <td>{money(p.priceCents * quantity)}</td>
      </tr>
    ))}
    {shipping || discount ? (
      <>
        <SumRow label="Subtotal" cents={cartTotal(lines)} />
        {discount && <SumRow label={`Discount (${discount.code} · ${discount.percent}%)`} cents={-discountCents(lines, discount)} />}
        {shipping && <SumRow label="Shipping (flat rate)" cents={SHIPPING_CENTS} />}
        <SumRow label="Total" cents={cartTotal(lines) - discountCents(lines, discount) + (shipping ? SHIPPING_CENTS : 0)} strong />
      </>
    ) : (
      <SumRow label="Subtotal" cents={cartTotal(lines)} strong />
    )}
  </table>
)

export const CartPage = ({ lines, discount }: { lines: CartLine[]; discount?: Discount }) => (
  <Layout title="Cart">
    <section>
      <div class="wrap" style="max-width:960px">
        <h2>Your cart</h2>
        {lines.length ? (
          <>
            <CartTable lines={lines} editable discount={discount} />
            <div class="actions" style="margin:0 0 8px">
              <form class="inline" method="post" action="/cart/code" style="margin:0">
                <input type="text" name="code" placeholder="Discount code, e.g. BLF-WELCOME10" maxlength={24} />
                <button class="btn ghost small">Apply code</button>
              </form>
              {discount && (
                <form method="post" action="/cart/code" style="margin:0">
                  <input type="hidden" name="code" value="" />
                  <button class="btn ghost small">Remove {discount.code}</button>
                </form>
              )}
            </div>
            <p class="kind" style="margin:0 0 24px">New here? Code <code>BLF-WELCOME10</code> takes 10% off.</p>
            <div class="actions">
              <a class="btn" href="/checkout">Go to checkout</a>
              <span class="kind">Flat {money(SHIPPING_CENTS)} shipping is added at checkout.</span>
            </div>
          </>
        ) : (
          <p class="lead">Your cart is empty. <a href="/#featured">Browse the catalog</a>.</p>
        )}
      </div>
    </section>
  </Layout>
)

export const CheckoutPage = ({ lines, values = {}, errors, discount }: { lines: CartLine[]; values?: CheckoutValues; errors?: string[]; discount?: Discount }) => (
  <Layout title="Checkout">
    <section>
      <div class="wrap" style="max-width:960px">
        <h2>Checkout</h2>
        {errors && <ul style="color:var(--accent);font-weight:600">{errors.map((e) => <li>{e}</li>)}</ul>}
        <CartTable lines={lines} shipping discount={discount} />
        <p><a href="/cart">← Edit cart</a></p>
        <form class="stack" method="post" action="/checkout" autocomplete="on">
          <h3>Shipping</h3>
          <label>Full name <input type="text" name="name" value={values.name} required maxlength={80} autocomplete="name" /></label>
          <label>Email <input type="email" name="email" value={values.email} required maxlength={120} autocomplete="email" /></label>
          <label>Address <input type="text" name="address" value={values.address} required maxlength={200} autocomplete="street-address" /></label>
          <h3>Payment</h3>
          <p class="kind" style="margin:0">Payments are processed by Blämfshöp Pay. Blämfshöp Logistics ships the whole order.</p>
          <CardFields values={values} />
          <div><button class="btn">Place order · {money(cartTotal(lines) - discountCents(lines, discount) + SHIPPING_CENTS)}</button></div>
        </form>
      </div>
    </section>
  </Layout>
)

export const OrderPlacedPage = ({ id, email, lines, discount }: { id: string; email: string; lines: CartLine[]; discount?: Discount }) => (
  <Layout title="Order placed">
    <section>
      <div class="wrap" style="max-width:960px">
        <h2>Thank you for your order</h2>
        <p class="lead">
          Your order has been placed with order number <code>{id}</code>. You will receive a separate confirmation email at {email}.
        </p>
        <CartTable lines={lines} shipping discount={discount} />
        <p><a class="btn ghost" href="/">Keep shopping</a></p>
      </div>
    </section>
  </Layout>
)

export type SignupValues = { plan: string; shopName?: string; shopId?: string; tagline?: string; email?: string; cardName?: string; expiry?: string }

export const SignupPage = ({ values, errors }: { values: SignupValues; errors?: string[] }) => (
  <Layout title="Open your shop">
    <section>
      <div class="wrap" style="max-width:760px">
        <h2>Open your shop</h2>
        <p class="lead">Set up takes two minutes. Try any plan free for 14 days, cancel any time.</p>
        {errors && <ul style="color:var(--accent);font-weight:600">{errors.map((e) => <li>{e}</li>)}</ul>}
        <form class="stack" method="post" action="/signup" autocomplete="on">
          <fieldset class="plan-pick">
            <legend>Plan</legend>
            {PLANS.map((p) => (
              <label>
                <input type="radio" name="plan" value={p.id} checked={values.plan === p.id} required />
                <span><strong>{p.name}</strong> {p.price}/month<br /><span class="kind">{p.blurb}</span></span>
              </label>
            ))}
          </fieldset>

          <h3>Your shop</h3>
          <label>Shop name <input type="text" name="shopName" value={values.shopName} required minlength={2} maxlength={40} placeholder="e.g. Grömbla Goods" /></label>
          <label>
            Shop ID <input type="text" name="shopId" value={values.shopId} required pattern="[a-z0-9-]{3,30}" maxlength={30} placeholder="e.g. grombla" autocomplete="username" />
            <span class="kind">Used for your login and your shop address: blamfshop/shops/&lt;shop-id&gt;. Lowercase letters, digits and dashes.</span>
          </label>
          <label>Tagline <input type="text" name="tagline" value={values.tagline} maxlength={80} placeholder="Optional" /></label>

          <h3>Your account</h3>
          <label>Email <input type="email" name="email" value={values.email} required maxlength={120} autocomplete="email" /></label>
          <label>Password <input type="password" name="password" required minlength={8} maxlength={128} autocomplete="new-password" /><span class="kind">At least 8 characters.</span></label>

          <h3>Payment</h3>
          <p class="kind" style="margin:0">You won’t be charged until your trial ends. Payments are processed by Blämfshöp Pay; we only keep the last four digits.</p>
          <CardFields values={values} />
          <div style="display:flex;gap:12px;align-items:center">
            <button class="btn">Start free trial</button>
            <span class="kind">Already selling? <a href="/login">Log in</a></span>
          </div>
        </form>
      </div>
    </section>
  </Layout>
)

export const LoginPage = ({ error, username }: { error?: string; username?: string }) => (
  <Layout title="Merchant login">
    <section>
      <div class="wrap" style="max-width:420px">
        <h2>Merchant login</h2>
        <p class="lead">Manage your shop, orders and integrations.</p>
        {error && <p style="color:var(--accent);font-weight:600">{error}</p>}
        <form method="post" action="/login" style="display:flex;flex-direction:column;gap:12px">
          <input type="text" name="username" placeholder="Shop ID" value={username} required autocomplete="username" />
          <input type="password" name="password" placeholder="Password" required autocomplete="current-password" />
          <button class="btn">Log in</button>
        </form>
        <p class="kind">New to Blämfshöp? <a href="/signup">Open your shop</a></p>
      </div>
    </section>
  </Layout>
)

export const BackofficePage = ({ account, tenants }: { account: Account; tenants: Tenant[] }) => (
  <Console title="Backoffice" account={account}>
    <h2>Backoffice</h2>
    <p class="lead">All merchants on Blämfshöp.</p>
    <table>
      <tr><th>Merchant</th><th>Tenant ID</th></tr>
      {tenants.map((t) => (
        <tr><td><a href={`/backoffice/tenants/${t.id}`}>{t.name}</a></td><td><code>{t.id}</code></td></tr>
      ))}
    </table>
  </Console>
)

type TenantCtx = { account: Account; tenant: Tenant; base: string }

const TenantHeader = ({ account, tenant, base, tab }: TenantCtx & { tab: 'overview' | 'products' | 'codes' }) => (
  <>
    {account.role === 'backoffice' && <p><a href="/backoffice">← All merchants</a></p>}
    <h2>{tenant.name}</h2>
    <p class="lead">Tenant <code>{tenant.id}</code></p>
    <nav class="tabs">
      <a href={base} class={tab === 'overview' ? 'active' : ''}>Keys & orders</a>
      <a href={`${base}/products`} class={tab === 'products' ? 'active' : ''}>Products</a>
      <a href={`${base}/codes`} class={tab === 'codes' ? 'active' : ''}>Codes</a>
    </nav>
  </>
)

type TenantPageProps = TenantCtx & { orders: Order[]; keys: ApiKey[]; productNames: Record<string, string>; billing?: Billing; storefronts?: Tenant[] }

export const TenantPage = ({ account, tenant, base, orders, keys, productNames, billing, storefronts }: TenantPageProps) => (
  <Console title={tenant.name} account={account}>
    <TenantHeader account={account} tenant={tenant} base={base} tab="overview" />
    {billing && (
      <p>
        <span class="pill">{PLANS.find((p) => p.id === billing.plan)?.name} plan</span>
        <span class="pill">{billing.cardBrand} •••• {billing.cardLast4}</span>
        <span class="pill">{billing.email}</span>
      </p>
    )}
    {storefronts && (
      <p style="margin-bottom:28px">
        <span class="kind">Storefronts:</span>{' '}
        {storefronts.map((t) => (
          <span class="pill"><a href={`/merchant/storefront/${t.id}`}>{t.name}{t.id === tenant.id ? ' · this shop' : ''}</a></span>
        ))}
      </p>
    )}

    <h3>Integration API keys</h3>
    <table>
      <tr><th>Label</th><th>Prefix</th><th>Scopes</th><th>Created</th><th>Last used</th><th></th></tr>
      {keys.map((k) => (
        <tr>
          <td>{k.label}</td>
          <td><code>{k.prefix}…</code></td>
          <td>{k.scopes.map((s) => <span class="pill">{s}</span>)}</td>
          <td>{k.createdAt}<br />by {k.createdBy}</td>
          <td>{k.lastUsedAt ?? 'never'}</td>
          <td>
            {k.revokedAt ? (
              `revoked ${k.revokedAt}`
            ) : (
              <form method="post" action={`${base}/keys/${k.id}/revoke`}>
                <button class="btn ghost small">Revoke</button>
              </form>
            )}
          </td>
        </tr>
      ))}
    </table>
    <form class="inline" method="post" action={`${base}/keys`}>
      <input type="text" name="label" placeholder="Integration name" required maxlength={64} />
      {SCOPES.map((s) => (
        <label><input type="checkbox" name="scopes" value={s} /> <code>{s}</code></label>
      ))}
      <button class="btn small">Issue key</button>
    </form>

    <h3 style="margin-top:48px">Orders</h3>
    <table>
      <tr><th>Order</th><th>Date</th><th>Buyer</th><th>Items</th><th>Total</th></tr>
      {orders.map((o) => (
        <tr>
          <td><code>{o.id}</code></td>
          <td>{o.createdAt}</td>
          <td>{o.buyer.name}<br />{o.buyer.email}<br />{o.buyer.address}</td>
          <td>{o.items.map((i) => `${i.quantity}× ${productNames[i.productId] ?? '(deleted product)'}`).join(', ')}</td>
          <td>{money(o.totalCents)}</td>
        </tr>
      ))}
    </table>

  </Console>
)

export const ProductsPage = ({ account, tenant, base, products }: TenantCtx & { products: Product[] }) => (
  <Console title={`Products · ${tenant.name}`} account={account}>
    <TenantHeader account={account} tenant={tenant} base={base} tab="products" />
    <p><a class="btn small" href={`${base}/products/new`}>New product</a></p>
    <table>
      <tr><th></th><th>Name</th><th>Kind</th><th>Price</th><th>Stock</th><th>ID</th><th></th></tr>
      {products.map((p) => (
        <tr>
          <td><img src={p.image} alt="" width={56} height={56} style="border-radius:8px;border:1px solid var(--line)" /></td>
          <td><strong>{p.name}</strong><br /><span class="kind">{p.description}</span></td>
          <td>{p.kind}</td>
          <td>{money(p.priceCents)}</td>
          <td>{p.stock}</td>
          <td><code>{p.id}</code></td>
          <td>
            <div class="actions">
              <a class="btn ghost small" href={`${base}/products/${p.id}/edit`}>Edit</a>
              <form method="post" action={`${base}/products/${p.id}/delete`} onsubmit="return confirm('Delete this product?')">
                <button class="btn ghost small">Delete</button>
              </form>
            </div>
          </td>
        </tr>
      ))}
    </table>
  </Console>
)

type ProductFormProps = TenantCtx & {
  images: string[]
  productId?: string
  values?: Omit<Product, 'tenantId' | 'id'>
  errors?: string[]
}

export const ProductFormPage = ({ account, tenant, base, images, productId, values, errors }: ProductFormProps) => (
  <Console title={productId ? 'Edit product' : 'New product'} account={account}>
    <TenantHeader account={account} tenant={tenant} base={base} tab="products" />
    <h3>{productId ? <>Edit <code>{productId}</code></> : 'New product'}</h3>
    {errors && <ul style="color:var(--accent);font-weight:600">{errors.map((e) => <li>{e}</li>)}</ul>}
    <form class="stack" method="post" enctype="multipart/form-data" action={productId ? `${base}/products/${productId}` : `${base}/products`}>
      <label>Name <input type="text" name="name" value={values?.name} required maxlength={60} placeholder="e.g. GRÖMBLA" /></label>
      <label>Kind <input type="text" name="kind" value={values?.kind} required maxlength={40} placeholder="e.g. Armchair" /></label>
      <label>Description <input type="text" name="description" value={values?.description} maxlength={200} /></label>
      <div style="display:flex;gap:16px">
        <label>Price (EUR) <input type="text" inputmode="decimal" name="price" value={values && String(values.priceCents / 100)} required /></label>
        <label>Stock <input type="text" inputmode="numeric" name="stock" value={values && String(values.stock)} required /></label>
      </div>
      <label>
        Upload a new image
        <input type="file" name="upload" accept={UPLOAD_ACCEPT} />
        <span class="kind">{UPLOAD_HINT} An upload replaces the selection below and joins your library.</span>
      </label>
      <fieldset class="picker">
        <legend>Or pick from your library</legend>
        {images.map((src) => (
          <label>
            <input type="radio" name="image" value={src} checked={values?.image === src} />
            <img src={src} alt="" width={88} height={88} loading="lazy" />
          </label>
        ))}
      </fieldset>
      <div style="display:flex;gap:12px">
        <button class="btn">{productId ? 'Save changes' : 'Create product'}</button>
        <a class="btn ghost" href={`${base}/products`}>Cancel</a>
      </div>
    </form>
  </Console>
)

type KeyIssuedProps = TenantCtx & { apiKey: ApiKey; secret: string }

export const CodesPage = ({ account, tenant, base, discounts }: TenantCtx & { discounts: Discount[] }) => (
  <Console title={`Codes · ${tenant.name}`} account={account}>
    <TenantHeader account={account} tenant={tenant} base={base} tab="codes" />
    <table>
      <tr><th>Code</th><th>Label</th><th>Discount</th><th>Used</th><th>Created</th></tr>
      {discounts.map((d) => (
        <tr>
          <td><code>{d.code}</code></td>
          <td>{d.label}</td>
          <td>{d.percent}%</td>
          <td>{d.maxUses ? `${d.used} / ${d.maxUses}` : `${d.used} · unlimited`}</td>
          <td>{d.createdAt}<br />by {d.createdBy}</td>
        </tr>
      ))}
    </table>
    <form class="inline" method="post" action={`${base}/codes`}>
      <input type="text" name="code" placeholder="e.g. BLF-SPRING25" required maxlength={24} />
      <input type="text" name="label" placeholder="Campaign name" required maxlength={80} />
      <input type="text" inputmode="numeric" name="percent" placeholder="Percent (1-100)" required style="width:150px" />
      <input type="text" inputmode="numeric" name="maxUses" placeholder="Max uses (blank = unlimited)" style="width:200px" />
      <button class="btn small">Issue code</button>
    </form>
  </Console>
)

export const KeyIssuedPage = ({ account, tenant, base, apiKey, secret }: KeyIssuedProps) => (
  <Console title="Key issued" account={account}>
    <h2>Key issued for {tenant.name}</h2>
    <p class="lead">Copy it now. Blämfshöp stores only a hash and cannot show it again.</p>
    <code class="secret">{secret}</code>
    <p>{apiKey.label} · {apiKey.scopes.map((s) => <span class="pill">{s}</span>)}</p>
    <p><a href={base}>← Back to {tenant.name}</a></p>
  </Console>
)
