import { CFAccount } from './api'
import { Logger } from './logger'
import { validateConfig } from './parser'
import { DeployRequest, Binding, DeployType } from './types'

export function detectType(config: any, files: Record<string, string>): DeployType {
  if (config.main) return 'worker'
  const hasHtml = Object.keys(files).some(f => f.endsWith('.html'))
  if (hasHtml) return 'pages'
  return 'worker'
}

export async function handleDeploy(req: DeployRequest, logger: Logger): Promise<void> {
  logger.info('Verifying API Token...')
  const account = new CFAccount(req.apiToken)
  let tokenInfo: any
  try {
    tokenInfo = await account.verifyToken()
  } catch (e: any) {
    logger.error(`Token invalid: ${e.message}`)
    return
  }
  logger.success(`Token valid, status: ${tokenInfo.status}`)

  const deployType: DeployType = req.type || detectType(req.config, req.files)
  logger.info(`Deploy type: ${deployType}`)

  if (!req.files || Object.keys(req.files).length === 0) {
    logger.error('No files to deploy')
    return
  }
  logger.info(`Loaded ${Object.keys(req.files).length} file(s)`)

  if (req.entryPoint?.match(/\.tsx?$/)) {
    logger.error(`Entry file "${req.entryPoint}" is TypeScript. Cloudflare Workers cannot compile TS. Please provide a pre-compiled JS entry.`)
    return
  }

  if (deployType === 'worker') {
    await deployWorker(account, req, logger)
  } else {
    await deployPages(account, req, logger)
  }
}

async function deployWorker(account: CFAccount, req: DeployRequest, logger: Logger): Promise<void> {
  const config = validateConfig(req.config)
  const bindings: Binding[] = [...(config.bindings || [])]

  for (const b of bindings) {
    if (b.type === 'kv_namespace' && !b.namespace_id) {
      const bindingName = b.name as string
      const namespaceName = `${config.name}-${bindingName.toLowerCase()}`
      logger.info(`Creating KV namespace: ${namespaceName}...`)
      let id = await account.findKVNamespace(namespaceName)
      if (!id) id = await account.createKVNamespace(namespaceName)
      b.namespace_id = id
      logger.success(`KV namespace ready: ${bindingName}`)
    }
    if (b.type === 'd1' && !b.id) {
      const dbName = b.database_name as string
      logger.info(`Creating D1 database: ${dbName}...`)
      let dbId = await account.findD1Database(dbName)
      if (!dbId) dbId = await account.createD1Database(dbName)
      b.id = dbId
      logger.success(`D1 database ready: ${dbName}`)
    }
    if (b.type === 'r2_bucket' && !b.namespace_id) {
      const bucketName = b.bucket_name as string
      logger.info(`Looking up R2 bucket: ${bucketName}...`)
      let id = await account.findR2Bucket(bucketName)
      if (!id) {
        id = await account.createR2Bucket(bucketName)
        logger.success(`R2 bucket created: ${bucketName}`)
      } else {
        logger.success(`R2 bucket found: ${bucketName}`)
      }
      b.namespace_id = id
    }
    if (b.type === 'queue' && !b.namespace_id) {
      const queueName = b.queue_name as string
      logger.info(`Looking up Queue: ${queueName}...`)
      let id = await account.findQueue(queueName)
      if (!id) {
        id = await account.createQueue(queueName)
        logger.success(`Queue created: ${queueName}`)
      } else {
        logger.success(`Queue found: ${queueName}`)
      }
      b.namespace_id = id
    }
  }

  if (req.secrets) {
    for (const [key, val] of Object.entries(req.secrets)) {
      bindings.push({ type: 'secret_text', name: key, text: val } as any)
    }
  }

  const envSuffix = req.env && req.env !== 'production' ? `-${req.env}` : ''
  const workerName = `${req.projectName}${envSuffix}`

  try {
    const url = await account.deployWorker(workerName, config, req.files, bindings, logger)
    logger.complete({
      url: `https://${url}`,
      env: req.env || 'production',
      name: workerName,
    })
  } catch (e: any) {
    logger.error(`Deploy failed: ${e.message}`)
  }
}

async function deployPages(account: CFAccount, req: DeployRequest, logger: Logger): Promise<void> {
  const projectName = req.projectName

  try {
    const exists = await account.findPagesProject(projectName)
    if (!exists) {
      logger.info(`Creating Pages project: ${projectName}...`)
      await account.createPagesProject(projectName)
      logger.success('Pages project created')
    } else {
      logger.info('Pages project found, deploying new version...')
    }

    const url = await account.createPagesDeployment(projectName, req.files, logger)
    logger.complete({
      url,
      env: 'production',
      name: projectName,
    })
  } catch (e: any) {
    logger.error(`Pages deploy failed: ${e.message}`)
  }
}
