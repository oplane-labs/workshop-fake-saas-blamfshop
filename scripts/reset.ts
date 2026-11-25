import { CreateTableCommand, DeleteTableCommand, ResourceNotFoundException, waitUntilTableExists } from '@aws-sdk/client-dynamodb'
import { BatchWriteCommand, ScanCommand, type BatchWriteCommandInput, type BatchWriteCommandOutput } from '@aws-sdk/lib-dynamodb'
import { config, isLocal } from '../src/config.ts'
import { hashPassword } from '../src/auth.ts'
import { accounts, orders, products, seedPasswords, tenants } from '../src/seed-data.ts'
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

export async function loadSeedData(passwords = seedPasswords(isLocal, process.env.SEED_PASSWORDS)) {
  const withHashes = await Promise.all(accounts.map(async (a) => ({ ...a, passwordHash: await hashPassword(passwords[a.username]) })))
  const items = [...withHashes.map(accountItem), ...tenants.map(tenantItem), ...products.map(productItem), ...orders.map(orderItem)]
  await batchWrite(items.map((Item) => ({ PutRequest: { Item } })))
  return items.length
}

type WriteRequests = NonNullable<BatchWriteCommandInput['RequestItems']>[string]

async function batchWrite(requests: WriteRequests) {
  for (let i = 0; i < requests.length; i += 25) {
    let pending: WriteRequests | undefined = requests.slice(i, i + 25)
    while (pending?.length) {
      const res: BatchWriteCommandOutput = await ddb.send(new BatchWriteCommand({ RequestItems: { [TableName]: pending } }))
      pending = res.UnprocessedItems?.[TableName]
    }
  }
}

// The deployed table belongs to the CDK stack, so we empty it instead of recreating it.
async function wipeTable() {
  let deleted = 0
  let ExclusiveStartKey: Record<string, unknown> | undefined
  do {
    const page = await ddb.send(new ScanCommand({ TableName, ProjectionExpression: 'PK, SK', ExclusiveStartKey }))
    await batchWrite((page.Items ?? []).map((Key) => ({ DeleteRequest: { Key } })))
    deleted += page.Items?.length ?? 0
    ExclusiveStartKey = page.LastEvaluatedKey
  } while (ExclusiveStartKey)
  return deleted
}

if (import.meta.main) {
  const passwords = seedPasswords(isLocal, process.env.SEED_PASSWORDS)
  if (isLocal) {
    await recreateLocalTable()
  } else {
    const confirm = process.argv[process.argv.indexOf('--confirm') + 1]
    if (!process.argv.includes('--confirm') || confirm !== TableName) {
      console.error(`Refusing to wipe ${TableName}. Re-run with --confirm ${TableName}`)
      process.exit(1)
    }
    console.log(`deleted ${await wipeTable()} items from ${TableName}`)
  }
  console.log(`reset ${TableName}: loaded ${await loadSeedData(passwords)} seed items`)
}
