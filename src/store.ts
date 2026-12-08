import { ConditionalCheckFailedException, DynamoDBClient, TransactionCanceledException } from '@aws-sdk/client-dynamodb'
import { DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb'
import { GetObjectCommand, NoSuchKey, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { config, isLocal } from './config.ts'
import type { Account, ApiKey, Billing, Discount, Order, Product, Tenant } from './types.ts'

// Single table. Accounts live under PK=ACCOUNT, tenants under PK=TENANT; everything tenant-owned under PK=T#<tenantId>,
// so every read of tenant data is a key lookup scoped by the tenant that the caller resolved.
export const HASH_INDEX = 'byHash'

const localCredentials = isLocal && { credentials: { accessKeyId: 'local', secretAccessKey: 'local' } }
const ddb = DynamoDBDocumentClient.from(
  new DynamoDBClient({ region: config.region, endpoint: config.dynamoEndpoint, ...localCredentials }),
  { marshallOptions: { removeUndefinedValues: true } },
)
const TableName = config.tableName

const s3 = new S3Client({ region: config.region, endpoint: config.s3Endpoint, forcePathStyle: isLocal, ...localCredentials })
export const UPLOADS_PREFIX = 'images/'
const imageKey = (tenantId: string, id: string) => `${UPLOADS_PREFIX}${tenantId}/${id}.webp`

const tenantPk = (tenantId: string) => `T#${tenantId}`
const strip = <T>(item: Record<string, unknown> | undefined) => {
  if (!item) return undefined
  const { PK, SK, ...rest } = item
  return rest as T
}

async function query<T>(pk: string, skPrefix?: string) {
  const res = await ddb.send(
    new QueryCommand({
      TableName,
      KeyConditionExpression: skPrefix ? 'PK = :pk AND begins_with(SK, :sk)' : 'PK = :pk',
      ExpressionAttributeValues: { ':pk': pk, ...(skPrefix && { ':sk': skPrefix }) },
    }),
  )
  return (res.Items ?? []).map((i) => strip<T>(i)!)
}

async function conditionalPut(Item: Record<string, unknown>, ConditionExpression: string) {
  try {
    await ddb.send(new PutCommand({ TableName, Item, ConditionExpression }))
    return true
  } catch (err) {
    if (err instanceof ConditionalCheckFailedException) return false
    throw err
  }
}

const get = async <T>(PK: string, SK: string) =>
  strip<T>((await ddb.send(new GetCommand({ TableName, Key: { PK, SK }, ConsistentRead: true }))).Item)

async function updateExisting<T>(PK: string, SK: string, set: string, values: Record<string, unknown>, extraCondition = '') {
  try {
    const res = await ddb.send(
      new UpdateCommand({
        TableName,
        Key: { PK, SK },
        UpdateExpression: `SET ${set}`,
        ConditionExpression: `attribute_exists(PK)${extraCondition}`,
        ExpressionAttributeValues: values,
        ReturnValues: 'ALL_NEW',
      }),
    )
    return strip<T>(res.Attributes)
  } catch (err) {
    if (err instanceof ConditionalCheckFailedException) return undefined
    throw err
  }
}

export const accountItem = (a: Account) => ({ PK: 'ACCOUNT', SK: a.username, ...a })
export const tenantItem = (t: Tenant) => ({ PK: 'TENANT', SK: t.id, ...t })
export const productItem = (p: Product) => ({ PK: tenantPk(p.tenantId), SK: `PRODUCT#${p.id}`, ...p })
export const orderItem = (o: Order) => ({ PK: tenantPk(o.tenantId), SK: `ORDER#${o.id}`, ...o })
export const discountItem = (d: Discount) => ({ PK: 'DISCOUNT', SK: d.code, ...d })
const keyItem = (k: ApiKey) => ({ PK: tenantPk(k.tenantId), SK: `KEY#${k.id}`, ...k })

export const store = {
  reserveChat: async (cookieId: string, minute: number) => {
    const increment = (SK: string, limit: number) => ({
      Update: {
        TableName,
        Key: { PK: 'CHAT', SK },
        UpdateExpression: 'SET #count = if_not_exists(#count, :zero) + :one, expiresAt = :expiresAt',
        ConditionExpression: 'attribute_not_exists(#count) OR #count < :limit',
        ExpressionAttributeNames: { '#count': 'count' },
        ExpressionAttributeValues: { ':zero': 0, ':one': 1, ':limit': limit, ':expiresAt': (minute + 2) * 60 },
      },
    })
    try {
      await ddb.send(new TransactWriteCommand({ TransactItems: [increment(`MINUTE#${minute}`, 350), increment(`COOKIE#${minute}#${cookieId}`, 5)] }))
      return true
    } catch (err) {
      if (err instanceof TransactionCanceledException && err.CancellationReasons?.some((reason) => reason.Code === 'ConditionalCheckFailed')) return false
      throw err
    }
  },
  getAccount: (username: string) => get<Account>('ACCOUNT', username),
  // One transaction, so a taken shop ID or username never leaves a half-created shop behind.
  createShop: async (tenant: Tenant, account: Account, billing: Billing) => {
    const put = (Item: Record<string, unknown>) => ({ Put: { TableName, Item, ConditionExpression: 'attribute_not_exists(PK)' } })
    try {
      await ddb.send(new TransactWriteCommand({ TransactItems: [put(tenantItem(tenant)), put(accountItem(account)), put({ PK: tenantPk(tenant.id), SK: 'BILLING', ...billing })] }))
      return true
    } catch (err) {
      if (err instanceof TransactionCanceledException) return false
      throw err
    }
  },
  getBilling: (tenantId: string) => get<Billing>(tenantPk(tenantId), 'BILLING'),
  listTenants: () => query<Tenant>('TENANT'),
  getTenant: (tenantId: string) => get<Tenant>('TENANT', tenantId),
  listProducts: (tenantId: string) => query<Product>(tenantPk(tenantId), 'PRODUCT#'),
  getProduct: (tenantId: string, id: string) => get<Product>(tenantPk(tenantId), `PRODUCT#${id}`),
  updateProduct: (tenantId: string, id: string, changes: { stock?: number; priceCents?: number }) => {
    const assignments: string[] = []
    const values: Record<string, unknown> = {}
    if (changes.stock !== undefined) {
      assignments.push('stock = :s')
      values[':s'] = changes.stock
    }
    if (changes.priceCents !== undefined) {
      assignments.push('priceCents = :p')
      values[':p'] = changes.priceCents
    }
    return updateExisting<Product>(tenantPk(tenantId), `PRODUCT#${id}`, assignments.join(', '), values)
  },
  createProduct: (p: Product) => conditionalPut(productItem(p), 'attribute_not_exists(PK)'),
  replaceProduct: (p: Product) => conditionalPut(productItem(p), 'attribute_exists(PK)'),
  deleteProduct: async (tenantId: string, id: string) => {
    await ddb.send(new DeleteCommand({ TableName, Key: { PK: tenantPk(tenantId), SK: `PRODUCT#${id}` } }))
  },
  putImage: async (tenantId: string, id: string, bytes: Uint8Array) => {
    await s3.send(
      new PutObjectCommand({
        Bucket: config.bucketName,
        Key: imageKey(tenantId, id),
        Body: bytes,
        ContentType: 'image/webp',
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    )
    await ddb.send(new PutCommand({ TableName, Item: { PK: tenantPk(tenantId), SK: `IMAGE#${id}`, id, createdAt: new Date().toISOString() } }))
  },
  getImageBytes: async (tenantId: string, id: string) => {
    try {
      return await (await s3.send(new GetObjectCommand({ Bucket: config.bucketName, Key: imageKey(tenantId, id) }))).Body!.transformToByteArray()
    } catch (err) {
      if (err instanceof NoSuchKey) return undefined
      throw err
    }
  },
  listImageIds: async (tenantId: string) =>
    (await query<{ id: string; createdAt: string }>(tenantPk(tenantId), 'IMAGE#')).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((i) => i.id),
  // One transaction, so no merchant gets an order unless every item across all merchants is in stock.
  // The code redeems in the same transaction, so a single-use code cannot be spent twice by racing checkouts.
  placeOrder: async (orders: Order[], discount?: Discount) => {
    const decrements = orders.flatMap((o) =>
      o.items.map((i) => ({
        Update: {
          TableName,
          Key: { PK: tenantPk(o.tenantId), SK: `PRODUCT#${i.productId}` },
          UpdateExpression: 'SET stock = stock - :q',
          ConditionExpression: 'attribute_exists(PK) AND stock >= :q',
          ExpressionAttributeValues: { ':q': i.quantity },
        },
      })),
    )
    const puts = orders.map((o) => ({ Put: { TableName, Item: orderItem(o), ConditionExpression: 'attribute_not_exists(PK)' } }))
    const redemption = discount && [{
      Update: {
        TableName,
        Key: { PK: 'DISCOUNT', SK: discount.code },
        UpdateExpression: 'ADD used :one',
        ConditionExpression: 'attribute_not_exists(maxUses) OR used < maxUses',
        ExpressionAttributeValues: { ':one': 1 },
      },
    }]
    try {
      await ddb.send(new TransactWriteCommand({ TransactItems: [...decrements, ...puts, ...(redemption ?? [])] }))
      return true
    } catch (err) {
      if (err instanceof TransactionCanceledException) return false
      throw err
    }
  },
  listOrders: (tenantId: string) => query<Order>(tenantPk(tenantId), 'ORDER#'),
  getOrder: (tenantId: string, id: string) => get<Order>(tenantPk(tenantId), `ORDER#${id}`),

  putApiKey: async (key: ApiKey) => {
    await ddb.send(new PutCommand({ TableName, Item: keyItem(key) }))
  },
  getDiscount: (code: string) => get<Discount>('DISCOUNT', code),
  putDiscount: async (discount: Discount) => {
    await ddb.send(new PutCommand({ TableName, Item: discountItem(discount) }))
  },
  listDiscounts: () => query<Discount>('DISCOUNT'),
  listApiKeys: (tenantId: string) => query<ApiKey>(tenantPk(tenantId), 'KEY#'),
  revokeApiKey: async (tenantId: string, id: string) => {
    await updateExisting(tenantPk(tenantId), `KEY#${id}`, 'revokedAt = :now', { ':now': new Date().toISOString() }, ' AND attribute_not_exists(revokedAt)')
  },
  // The index is eventually consistent and only projects keys; re-read the item so a revocation applies immediately.
  findApiKeyByHash: async (hash: string) => {
    const res = await ddb.send(
      new QueryCommand({ TableName, IndexName: HASH_INDEX, KeyConditionExpression: '#h = :h', ExpressionAttributeNames: { '#h': 'hash' }, ExpressionAttributeValues: { ':h': hash } }),
    )
    const hit = res.Items?.[0]
    return hit && get<ApiKey>(hit.PK, hit.SK)
  },
  touchApiKey: async (tenantId: string, id: string) => {
    await updateExisting(tenantPk(tenantId), `KEY#${id}`, 'lastUsedAt = :now', { ':now': new Date().toISOString() })
  },
}

export { ddb, s3 }
