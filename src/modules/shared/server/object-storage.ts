import { S3Client } from '@aws-sdk/client-s3'

const storageConfig = () => {
  const provider = String(process.env.OBJECT_STORAGE_PROVIDER || 'b2').toLowerCase()
  if (provider === 'b2' || provider === 'backblaze' || provider === 'backblaze-b2') return { endpoint: process.env.B2_ENDPOINT, region: process.env.B2_REGION || 'us-east-005', accessKeyId: process.env.B2_KEY_ID, secretAccessKey: process.env.B2_APPLICATION_KEY, bucket: process.env.B2_BUCKET || 'Terainterface' }
  return { endpoint: process.env.GARAGE_ENDPOINT, region: process.env.GARAGE_REGION || 'garage', accessKeyId: process.env.GARAGE_ACCESS_KEY_ID, secretAccessKey: process.env.GARAGE_SECRET_ACCESS_KEY, bucket: process.env.GARAGE_BUCKET || 'terainterface' }
}

export const s3 = () => {
  const config = storageConfig()
  return config.endpoint && config.accessKeyId && config.secretAccessKey
    ? new S3Client({ endpoint: config.endpoint, region: config.region, forcePathStyle: true, credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey } })
    : null
}
export const bucket = () => storageConfig().bucket
