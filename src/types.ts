export interface SecretTextBinding {
  type: 'secret_text'
  name: string
  text: string
}

export type BindingType =
  | 'plain_text' | 'secret_text'
  | 'kv_namespace' | 'r2_bucket' | 'd1' | 'queue'
  | 'ai' | 'service' | 'durable_object_namespace'
  | 'analytics_engine' | 'browser_rendering' | 'browser'
  | 'workflows' | 'hyperdrive' | 'vectorize'
  | 'mtls_certificate' | 'version_metadata' | 'assets'
  | 'vpc_service'

export interface Binding {
  type: BindingType
  name: string
  [key: string]: unknown
}

export interface Migration {
  tag: string
  new_sqlite_classes?: string[]
  new_classes?: string[]
  new_vectors?: string[]
  deleted_classes?: string[]
  renamed_classes?: { from: string; to: string }[]
}

export interface DeployConfig {
  name: string
  main?: string
  compatibilityDate?: string
  compatibilityFlags?: string[]
  bindings: Binding[]
  triggers?: { crons: string[] }
  placement?: { mode: string }
  tags?: string[]
  logpush?: boolean
  tailConsumers?: { service: string; environment?: string }[]
  migrations?: Migration[]
}

export interface LogEntry {
  type: 'info' | 'success' | 'error' | 'complete'
  message?: string
  payload?: Record<string, unknown>
}

export type DeployType = 'worker' | 'pages'

export interface DeployRequest {
  apiToken: string
  type?: DeployType
  projectName: string
  config: DeployConfig
  files: Record<string, string>
  entryPoint?: string
  secrets?: Record<string, string>
  env?: string
}

export interface TokenVerifyResponse {
  valid: boolean
  claimedPermissions: string[]
  accountId?: string
  accountName?: string
}
