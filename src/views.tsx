import type { Child } from 'hono/jsx'
import { SCOPES, type ApiKey, type Order, type Product, type Tenant } from './types.ts'

const css = `
body { font-family: Georgia, serif; background: #14110f; color: #e8dcc8; max-width: 960px; margin: 0 auto; padding: 2rem; }
a { color: #c9a227; }
h1 { font-variant: small-caps; letter-spacing: .05em; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 1rem; }
.card { border: 1px solid #4a3f35; padding: 1rem; background: #1d1915; }
.curse { font-style: italic; color: #b88; }
table { width: 100%; border-collapse: collapse; margin-bottom: 2rem; }
td, th { border-bottom: 1px solid #4a3f35; padding: .4rem; text-align: left; vertical-align: top; }
code, .secret { font-family: ui-monospace, monospace; background: #000; padding: .2rem .4rem; }
.secret { display: block; padding: 1rem; word-break: break-all; }
button { background: #4a3f35; color: #e8dcc8; border: 0; padding: .4rem .8rem; cursor: pointer; }
`

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`
const ghosts = (n: number) => '👻'.repeat(n)

const Layout = ({ title, children }: { title: string; children: Child }) => (
  <html lang="en">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{title} · Haunted Furniture Exchange</title>
      <style>{css}</style>
    </head>
    <body>
      <nav>
        <a href="/">Marketplace</a> · <a href="/admin">Admin</a>
      </nav>
      {children}
    </body>
  </html>
)

export const HomePage = ({ shops }: { shops: { tenant: Tenant; products: Product[] }[] }) => (
  <Layout title="Marketplace">
    <h1>Haunted Furniture Exchange</h1>
    <p>Every item sold as-is. No refunds. No exorcisms.</p>
    {shops.map(({ tenant, products }) => (
      <section>
        <h2>{tenant.name}</h2>
        <p>
          <em>{tenant.tagline}</em>
        </p>
        <div class="grid">
          {products.map((p) => (
            <div class="card">
              <h3>{p.name}</h3>
              <p>{p.description}</p>
              <p class="curse">{p.curse}</p>
              <p>
                {ghosts(p.hauntLevel)} · {money(p.priceCents)} · {p.stock} in stock
              </p>
            </div>
          ))}
        </div>
      </section>
    ))}
  </Layout>
)

export const AdminHomePage = ({ user, tenants }: { user: string; tenants: Tenant[] }) => (
  <Layout title="Admin">
    <h1>Admin</h1>
    <p>Signed in as {user}</p>
    <ul>
      {tenants.map((t) => (
        <li>
          <a href={`/admin/tenants/${t.id}`}>{t.name}</a>
        </li>
      ))}
    </ul>
  </Layout>
)

type TenantPageProps = { tenant: Tenant; products: Product[]; orders: Order[]; keys: ApiKey[] }

export const AdminTenantPage = ({ tenant, products, orders, keys }: TenantPageProps) => (
  <Layout title={tenant.name}>
    <h1>{tenant.name}</h1>

    <h2>Integration API keys</h2>
    <table>
      <tr><th>Label</th><th>Prefix</th><th>Scopes</th><th>Created</th><th>Last used</th><th></th></tr>
      {keys.map((k) => (
        <tr>
          <td>{k.label}</td>
          <td><code>{k.prefix}…</code></td>
          <td>{k.scopes.join(', ')}</td>
          <td>{k.createdAt} by {k.createdBy}</td>
          <td>{k.lastUsedAt ?? 'never'}</td>
          <td>
            {k.revokedAt ? (
              `revoked ${k.revokedAt}`
            ) : (
              <form method="post" action={`/admin/tenants/${tenant.id}/keys/${k.id}/revoke`}>
                <button>Revoke</button>
              </form>
            )}
          </td>
        </tr>
      ))}
    </table>
    <form method="post" action={`/admin/tenants/${tenant.id}/keys`}>
      <input name="label" placeholder="Integration name" required maxlength={64} />{' '}
      {SCOPES.map((s) => (
        <label>
          <input type="checkbox" name="scopes" value={s} /> {s}{' '}
        </label>
      ))}
      <button>Issue key</button>
    </form>

    <h2>Products</h2>
    <table>
      <tr><th>ID</th><th>Name</th><th>Haunt</th><th>Price</th><th>Stock</th></tr>
      {products.map((p) => (
        <tr><td>{p.id}</td><td>{p.name}</td><td>{ghosts(p.hauntLevel)}</td><td>{money(p.priceCents)}</td><td>{p.stock}</td></tr>
      ))}
    </table>

    <h2>Orders</h2>
    <table>
      <tr><th>ID</th><th>Date</th><th>Buyer</th><th>Total</th></tr>
      {orders.map((o) => (
        <tr><td>{o.id}</td><td>{o.createdAt}</td><td>{o.buyer.name}<br />{o.buyer.email}<br />{o.buyer.address}</td><td>{money(o.totalCents)}</td></tr>
      ))}
    </table>
  </Layout>
)

export const KeyIssuedPage = ({ tenant, apiKey, secret }: { tenant: Tenant; apiKey: ApiKey; secret: string }) => (
  <Layout title="Key issued">
    <h1>Key issued for {tenant.name}</h1>
    <p>Copy it now. It is stored hashed and will not be shown again.</p>
    <code class="secret">{secret}</code>
    <p>Label: {apiKey.label} · Scopes: {apiKey.scopes.join(', ')}</p>
    <p><a href={`/admin/tenants/${tenant.id}`}>Back</a></p>
  </Layout>
)
