import { CreateTableCommand, DeleteTableCommand, ResourceNotFoundException, waitUntilTableExists } from '@aws-sdk/client-dynamodb'
import { BatchWriteCommand } from '@aws-sdk/lib-dynamodb'
import { config, isLocal } from '../src/config.ts'
import { hashPassword } from '../src/auth.ts'
import { accounts, orders, products, tenants } from '../src/seed-data.ts'
import { accountItem, ddb, HASH_INDEX, orderItem, productItem, tenantItem } from '../src/store.ts'

const TableName = config.tableName

// Locally we own the table lifecycle; in AWS the CDK stack owns it and we only load data.
export async function recreateLocalTable() {
  if (!isLocal) throw new Error('refusing to recreate a non-local table')
  await ddb.send(new DeleteTableCommand({ TableName })).catch((err) => {
    if (!(err instanceof ResourceNotFoundException)) throw err
  })
  await ddb.send(
    new CreateTableCommand({
      TableName,
      BillingMode: 'PAY_PER_REQUEST',
      AttributeDefinitions: [
        { AttributeName: 'PK', AttributeType: 'S' },
        { AttributeName: 'SK', AttributeType: 'S' },
        { AttributeName: 'hash', AttributeType: 'S' },
      ],
      KeySchema: [
        { AttributeName: 'PK', KeyType: 'HASH' },
        { AttributeName: 'SK', KeyType: 'RANGE' },
      ],
      GlobalSecondaryIndexes: [{ IndexName: HASH_INDEX, KeySchema: [{ AttributeName: 'hash', KeyType: 'HASH' }], Projection: { ProjectionType: 'KEYS_ONLY' } }],
    }),
  )
  await waitUntilTableExists({ client: ddb, maxWaitTime: 30 }, { TableName })
}

export async function loadSeedData() {
  const withHashes = await Promise.all(accounts.map(async ({ password, ...a }) => ({ ...a, passwordHash: await hashPassword(password) })))
  const items = [...withHashes.map(accountItem), ...tenants.map(tenantItem), ...products.map(productItem), ...orders.map(orderItem)]
  for (let i = 0; i < items.length; i += 25) {
    const batch = items.slice(i, i + 25).map((Item) => ({ PutRequest: { Item } }))
    await ddb.send(new BatchWriteCommand({ RequestItems: { [TableName]: batch } }))
  }
  return items.length
}

if (import.meta.main) {
  if (isLocal) await recreateLocalTable()
  console.log(`seeded ${await loadSeedData()} items into ${TableName}`)
}
