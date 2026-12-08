import { writeFile } from 'node:fs/promises'
import { parseEnv } from 'node:util'
import { CreateTableCommand, DeleteTableCommand, ResourceNotFoundException, waitUntilTableExists } from '@aws-sdk/client-dynamodb'
import { BatchWriteCommand, ScanCommand, type BatchWriteCommandInput, type BatchWriteCommandOutput } from '@aws-sdk/lib-dynamodb'
import { BucketAlreadyOwnedByYou, CreateBucketCommand, DeleteObjectsCommand, paginateListObjectsV2, type BucketLocationConstraint } from '@aws-sdk/client-s3'
import { GetCallerIdentityCommand, STSClient } from '@aws-sdk/client-sts'
import { config, isLocal } from '../src/config.ts'
import { hashPassword } from '../src/auth.ts'
import { accounts, discounts, orders, products, seedPasswords, tenants } from '../src/seed-data.ts'
import { accountItem, ddb, discountItem, HASH_INDEX, orderItem, productItem, s3, tenantItem, UPLOADS_PREFIX } from '../src/store.ts'

const TableName = config.tableName

async function deployedBucket() {
  if (process.env.BUCKET_NAME) return process.env.BUCKET_NAME
  const { Account } = await new STSClient({ region: config.region }).send(new GetCallerIdentityCommand({}))
  return `blamfshop-images-${Account}-${config.region}`
}

export async function workshopPasswords() {
  const file = Bun.file('.env.workshop')
  const saved = await file.exists() ? parseEnv(await file.text()).SEED_PASSWORDS : undefined
  const passwords = seedPasswords(false, process.env.SEED_PASSWORDS ?? saved, true)
  const raw = JSON.stringify(passwords)
  if (raw !== saved) await writeFile('.env.workshop', `SEED_PASSWORDS='${raw}'\n`, { mode: 0o600 })
  return passwords
}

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

export async function recreateLocalBucket() {
  if (!isLocal) throw new Error('refusing to recreate a non-local bucket')
  const Bucket = config.bucketName
  await s3.send(new CreateBucketCommand({ Bucket, CreateBucketConfiguration: { LocationConstraint: config.region as BucketLocationConstraint } })).catch((err) => {
    if (!(err instanceof BucketAlreadyOwnedByYou)) throw err
  })
  await wipeUploads(Bucket)
}

async function wipeUploads(Bucket: string) {
  let deleted = 0
  for await (const page of paginateListObjectsV2({ client: s3 }, { Bucket, Prefix: UPLOADS_PREFIX })) {
    const Objects = (page.Contents ?? []).map(({ Key }) => ({ Key }))
    if (Objects.length) await s3.send(new DeleteObjectsCommand({ Bucket, Delete: { Objects } }))
    deleted += Objects.length
  }
  return deleted
}

export async function loadSeedData(passwords = seedPasswords(isLocal, process.env.SEED_PASSWORDS)) {
  const withHashes = await Promise.all(accounts.map(async (a) => ({ ...a, passwordHash: await hashPassword(passwords[a.username]) })))
  const items = [...withHashes.map(accountItem), ...tenants.map(tenantItem), ...products.map(productItem), ...orders.map(orderItem), ...discounts.map(discountItem)]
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
  if (!isLocal) {
    const confirm = process.argv[process.argv.indexOf('--confirm') + 1]
    if (!process.argv.includes('--confirm') || confirm !== TableName) {
      console.error(`Refusing to wipe ${TableName}. Re-run with --confirm ${TableName}`)
      process.exit(1)
    }
  }
  const passwords = isLocal ? seedPasswords(true, process.env.SEED_PASSWORDS) : await workshopPasswords()
  if (isLocal) {
    await recreateLocalTable()
    await recreateLocalBucket()
  } else {
    const Bucket = await deployedBucket()
    console.log(`deleted ${await wipeTable()} items from ${TableName}`)
    console.log(`deleted ${await wipeUploads(Bucket)} uploads from ${Bucket}`)
  }
  console.log(`reset ${TableName}: loaded ${await loadSeedData(passwords)} seed items`)
}
