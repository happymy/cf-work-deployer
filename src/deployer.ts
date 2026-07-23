import { CFAccount } from './api'
import { Logger } from './logger'
import { validateConfig } from './parser'
import { DeployRequest, Binding, SecretTextBinding, DeployType } from './types'

export function detectServiceWorker(entryContent: string): boolean {
  const clean = entryContent.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
  return clean.includes('addEventListener(')
}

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
  } catch (e: unknown) {
    logger.error(`Token invalid: ${e instanceof Error ? e.message : String(e)}`)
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

  const mainFile = req.entryPoint || req.config?.main
  if (mainFile?.match(/\.tsx?$/)) {
    logger.error(`Entry file "${mainFile}" is TypeScript. Cloudflare Workers cannot compile TS. Please provide a pre-compiled JS entry.`)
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
  const bindings: Binding[] = await Promise.all((config.bindings || []).map(async (b) => {
    const nb = { ...b }
    if (nb.type === 'kv_namespace' && !nb.namespace_id) {
      const bindingName = nb.name as string
      const namespaceName = `${config.name}-${bindingName.toLowerCase()}`
      logger.info(`Creating KV namespace: ${namespaceName}...`)
      let id = await account.findKVNamespace(namespaceName)
      if (!id) id = await account.createKVNamespace(namespaceName)
      nb.namespace_id = id
      logger.success(`KV namespace ready: ${bindingName}`)
    }
    if (nb.type === 'd1' && !nb.id) {
      const dbName = nb.database_name as string
      logger.info(`Creating D1 database: ${dbName}...`)
      let dbId = await account.findD1Database(dbName)
      if (!dbId) dbId = await account.createD1Database(dbName)
      nb.id = dbId
      logger.success(`D1 database ready: ${dbName}`)
    }
    if (nb.type === 'r2_bucket' && !nb.namespace_id) {
      const bucketName = nb.bucket_name as string
      logger.info(`Looking up R2 bucket: ${bucketName}...`)
      let id = await account.findR2Bucket(bucketName)
      if (!id) {
        id = await account.createR2Bucket(bucketName)
        logger.success(`R2 bucket created: ${bucketName}`)
      } else {
        logger.success(`R2 bucket found: ${bucketName}`)
      }
      nb.namespace_id = id
    }
    if (nb.type === 'queue' && !nb.namespace_id) {
      const queueName = nb.queue_name as string
      logger.info(`Looking up Queue: ${queueName}...`)
      let id = await account.findQueue(queueName)
      if (!id) {
        id = await account.createQueue(queueName)
        logger.success(`Queue created: ${queueName}`)
      } else {
        logger.success(`Queue found: ${queueName}`)
      }
      nb.namespace_id = id
    }
    return nb
  }))

  if (req.secrets) {
    for (const [key, val] of Object.entries(req.secrets)) {
      bindings.push({ type: 'secret_text', name: key, text: val } satisfies SecretTextBinding)
    }
  }

  const envSuffix = req.env && req.env !== 'production' ? `-${req.env}` : ''
  const workerName = `${req.projectName}${envSuffix}`

  const mainFile = req.entryPoint || req.config?.main || 'index.js'
  const entryContent = req.files[mainFile] || ''
  const isServiceWorker = detectServiceWorker(entryContent)

  try {
    await account.deployWorker(workerName, config, req.files, bindings, logger, isServiceWorker)
    logger.complete({
      name: workerName,
      env: req.env || 'production',
    })
  } catch (e: unknown) {
    logger.error(`Deploy failed: ${e instanceof Error ? e.message : String(e)}`)
  }
}

async function deployPages(account: CFAccount, req: DeployRequest, logger: Logger): Promise<void> {
  const projectName = req.projectName

  if (req.secrets && Object.keys(req.secrets).length > 0) {
    logger.info('Secrets are not supported for Pages deployments (skipped)')
  }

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
  } catch (e: unknown) {
    logger.error(`Pages deploy failed: ${e instanceof Error ? e.message : String(e)}`)
  }
}
