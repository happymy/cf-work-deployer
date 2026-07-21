import { DeployConfig, Binding } from './types'

export function validateConfig(config: any): DeployConfig {
  if (!config.name || typeof config.name !== 'string' || !config.name.trim()) {
    throw new Error('Missing required field: name')
  }

  const bindings: Binding[] = []
  if (config.vars && typeof config.vars === 'object') {
    for (const [key, val] of Object.entries(config.vars)) {
      bindings.push({ type: 'plain_text', name: key, text: String(val) })
    }
  }
  if (Array.isArray(config.kv_namespaces)) {
    for (const kv of config.kv_namespaces) {
      const b: Binding = { type: 'kv_namespace', name: kv.binding }
      if (kv.id) b.namespace_id = kv.id
      bindings.push(b)
    }
  }
  if (Array.isArray(config.r2_buckets)) {
    for (const r2 of config.r2_buckets) {
      bindings.push({ type: 'r2_bucket', name: r2.binding, bucket_name: r2.bucket_name })
    }
  }
  if (Array.isArray(config.d1_databases)) {
    for (const d1 of config.d1_databases) {
      const b: Binding = { type: 'd1', name: d1.binding, database_name: d1.database_name }
      if (d1.database_id) b.id = d1.database_id
      bindings.push(b)
    }
  }
  if (Array.isArray(config.queues)) {
    for (const q of config.queues) {
      bindings.push({ type: 'queue', name: q.binding, queue_name: q.queue_name })
    }
  }
  if (Array.isArray(config.durable_objects?.bindings)) {
    for (const doBinding of config.durable_objects.bindings) {
      const b: Binding = { type: 'durable_object_namespace', name: doBinding.name || doBinding.binding, class_name: doBinding.class_name }
      if (doBinding.script_name) b.script_name = doBinding.script_name
      bindings.push(b)
    }
  }
  if (Array.isArray(config.services)) {
    for (const svc of config.services) {
      const b: Binding = { type: 'service', name: svc.binding, service: svc.service, environment: svc.environment || 'production' }
      if (svc.entrypoint) b.entrypoint = svc.entrypoint
      bindings.push(b)
    }
  }
  if (config.vpc_service) {
    bindings.push({ type: 'vpc_service', name: config.vpc_service.binding, service_id: config.vpc_service.service_id })
  }
  if (Array.isArray(config.vpc_services)) {
    for (const vpc of config.vpc_services) {
      bindings.push({ type: 'vpc_service', name: vpc.binding, service_id: vpc.service_id })
    }
  }
  if (config.ai) {
    bindings.push({ type: 'ai', name: config.ai.binding || 'AI' })
  }
  if (Array.isArray(config.analytics_engine_datasets)) {
    for (const ae of config.analytics_engine_datasets) {
      bindings.push({ type: 'analytics_engine', name: ae.binding, dataset: ae.dataset })
    }
  }
  if (config.browser_rendering) {
    bindings.push({ type: 'browser_rendering', name: config.browser_rendering.binding || 'BROWSER' })
  }
  if (config.browser) {
    bindings.push({ type: 'browser_rendering', name: config.browser.binding || 'BROWSER' })
  }
  if (Array.isArray(config.workflows)) {
    for (const wf of config.workflows) {
      bindings.push({ type: 'workflows', name: wf.binding, workflow_name: wf.name })
    }
  }
  if (Array.isArray(config.hyperdrive)) {
    for (const hd of config.hyperdrive) {
      bindings.push({ type: 'hyperdrive', name: hd.binding, id: hd.id })
    }
  }
  if (Array.isArray(config.vectorize)) {
    for (const vz of config.vectorize) {
      bindings.push({ type: 'vectorize', name: vz.binding, index_name: vz.index_name })
    }
  }
  if (Array.isArray(config.mtls_certificates)) {
    for (const mtls of config.mtls_certificates) {
      bindings.push({ type: 'mtls_certificate', name: mtls.binding, certificate_id: mtls.certificate_id })
    }
  }
  if (config.assets) {
    bindings.push({ type: 'assets', name: config.assets.binding || 'ASSETS' })
  }
  if (config.version_metadata) {
    bindings.push({ type: 'version_metadata', name: config.version_metadata.binding || 'CF_VERSION_METADATA' })
  }

  return {
    name: config.name,
    main: config.main,
    compatibilityDate: config.compatibility_date,
    compatibilityFlags: config.compatibility_flags,
    bindings,
    triggers: config.triggers,
    placement: config.placement,
    tags: config.tags,
    logpush: config.logpush,
    tailConsumers: config.tail_consumers,
    migrations: Array.isArray(config.migrations) ? config.migrations : undefined,
  }
}
