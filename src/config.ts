// Fail closed: only an explicit APP_ENV=local enables the IdP bypass and DynamoDB Local.
export const isLocal = process.env.APP_ENV === 'local'

export const config = {
  tableName: process.env.TABLE_NAME ?? (isLocal ? 'mock-saas' : required('TABLE_NAME')),
  dynamoEndpoint: isLocal ? (process.env.DYNAMODB_ENDPOINT ?? 'http://127.0.0.1:8000') : undefined,
  region: process.env.AWS_REGION ?? 'eu-north-1',
}

function required(name: string): never {
  throw new Error(`${name} is not set`)
}
