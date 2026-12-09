// Fail closed: only an explicit APP_ENV=local enables DynamoDB Local, the S3 emulator, a dev session secret and non-Secure cookies.
export const isLocal = process.env.APP_ENV === 'local'

export const config = {
  tableName: process.env.TABLE_NAME ?? (isLocal ? 'mock-saas' : required('TABLE_NAME')),
  dynamoEndpoint: isLocal ? (process.env.DYNAMODB_ENDPOINT ?? 'http://127.0.0.1:8000') : undefined,
  s3Endpoint: isLocal ? (process.env.S3_ENDPOINT ?? 'http://127.0.0.1:9000') : undefined,
  region: process.env.AWS_REGION ?? 'eu-north-1',
  chatModelId: process.env.CHAT_MODEL_ID ?? 'eu.anthropic.claude-haiku-4-5-20251001-v1:0',
  chatBedrockEnabled: process.env.CHAT_BEDROCK_ENABLED === 'true',
  // Lazy so reset can resolve the deployed bucket itself and needs no session secret.
  get bucketName() {
    return process.env.BUCKET_NAME ?? (isLocal ? 'mock-saas' : required('BUCKET_NAME'))
  },
  get sessionSecret() {
    return process.env.SESSION_SECRET ?? (isLocal ? 'local-dev-session-secret-not-for-prod' : required('SESSION_SECRET'))
  },
}

function required(name: string): never {
  throw new Error(`${name} is not set`)
}
