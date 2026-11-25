import { inspect } from 'util'

import type { Collection } from './collection'
import { InvalidArgumentError } from './errors'
import { MutationState } from './mutationstate'
import {
  QueryMetrics,
  QueryProfileMode,
  QueryScanConsistency,
  QueryStatus,
  QueryWarning,
} from './querytypes'
import { RequestSpan } from './tracing'

/**
 * A collection that generated statements may use, named by bucket, scope and
 * collection. All three names are required.
 *
 * @category Conversational Query
 */
export class ConversationalKeyspace {
  /**
   * The name of the bucket.
   */
  bucket: string

  /**
   * The name of the scope.
   */
  scope: string

  /**
   * The name of the collection.
   */
  collection: string

  /**
   * @param bucketName The name of the bucket.
   * @param scopeName The name of the scope.
   * @param collectionName The name of the collection.
   */
  constructor(bucketName: string, scopeName: string, collectionName: string) {
    this.bucket = bucketName
    this.scope = scopeName
    this.collection = collectionName
  }

  /**
   * Creates a keyspace naming an existing collection. Nothing is sent to the
   * server.
   *
   * @param collection The collection.
   */
  static fromCollection(collection: Collection): ConversationalKeyspace {
    return new ConversationalKeyspace(
      collection.scope.bucket.name,
      collection.scope.name,
      collection.name
    )
  }
}

/**
 * The kind of statement Conversational Query generates.
 *
 * @category Conversational Query
 */
export enum ConversationalOutput {
  /**
   * A SQL++ statement. The server's default.
   */
  Sqlpp = 'SQL',

  /**
   * A SQL++ statement that uses Full Text Search.
   */
  FtsSqlpp = 'FTSSQL',

  /**
   * A JavaScript user-defined function. Creating the function needs a
   * separate ordinary query.
   */
  JsUdf = 'JSUDF',
}

/**
 * @internal
 */
export type ModelCredentialParts =
  | { kind: 'capella'; email: string; password: string; organizationId: string }
  | { kind: 'credentialStore'; credentialName: string }
  | { kind: 'apiKey'; key: string }

// Kept off the instance, so that nothing which walks the object (inspect,
// JSON.stringify, a logger) can reach the secret.
const CREDENTIAL_PARTS = new WeakMap<
  ConversationalModelCredential,
  ModelCredentialParts
>()

/**
 * @internal
 */
function requireString(name: string, value: unknown): string {
  if (typeof value !== 'string') {
    throw new InvalidArgumentError(new Error(`${name} must be a string.`))
  }
  return value
}

/**
 * Authenticates the Query service's calls to the model provider. It is
 * separate from the Couchbase credentials the cluster connects with.
 *
 * A credential never shows its secret in its string, inspected or JSON
 * forms.
 *
 * @category Conversational Query
 */
export class ConversationalModelCredential {
  /**
   * @internal
   */
  private constructor(parts: ModelCredentialParts) {
    CREDENTIAL_PARTS.set(this, parts)
    Object.freeze(this)
  }

  /**
   * Model requests go through Capella, authenticated as a Capella user of the
   * given organization.
   *
   * @param email The Capella user's email address.
   * @param password The Capella user's password.
   * @param organizationId The Capella organization id.
   */
  static capella(
    email: string,
    password: string,
    organizationId: string
  ): ConversationalModelCredential {
    return new ConversationalModelCredential({
      kind: 'capella',
      email: requireString('email', email),
      password: requireString('password', password),
      organizationId: requireString('organizationId', organizationId),
    })
  }

  /**
   * Model requests go directly to the provider, using a credential stored in
   * the Query service's credential store.
   *
   * @param credentialName The name of the stored credential.
   */
  static credentialStore(
    credentialName: string
  ): ConversationalModelCredential {
    return new ConversationalModelCredential({
      kind: 'credentialStore',
      credentialName: requireString('credentialName', credentialName),
    })
  }

  /**
   * Model requests go directly to the provider, using the given API key.
   *
   * @param key The provider API key.
   */
  static apiKey(key: string): ConversationalModelCredential {
    return new ConversationalModelCredential({
      kind: 'apiKey',
      key: requireString('key', key),
    })
  }

  /**
   * @internal
   */
  static _parts(
    credential: ConversationalModelCredential
  ): ModelCredentialParts {
    const parts = CREDENTIAL_PARTS.get(credential)
    if (!parts) {
      throw new InvalidArgumentError(
        new Error(
          'credential must be created with ConversationalModelCredential.capella, ' +
            'ConversationalModelCredential.credentialStore or ConversationalModelCredential.apiKey.'
        )
      )
    }
    return parts
  }

  /**
   * The credential's kind, without any of its values.
   */
  toString(): string {
    const parts = CREDENTIAL_PARTS.get(this)
    return `ConversationalModelCredential(${parts ? parts.kind : 'unknown'})`
  }

  /**
   * @internal
   */
  toJSON(): Record<string, string> {
    const parts = CREDENTIAL_PARTS.get(this)
    return { kind: parts ? parts.kind : 'unknown' }
  }

  /**
   * @internal
   */
  [inspect.custom](): string {
    return this.toString()
  }
}

/**
 * The model Query uses to generate statements.
 *
 * `provider`, `name` and `endpoint` are sent as given. `endpoint`,
 * `outputTokenLimit`, `moderation` and `raw` are only supported when the
 * credential is not a Capella credential.
 *
 * @category Conversational Query
 */
export interface ConversationalModelOptions {
  /**
   * The model provider, for example `openai`.
   */
  provider?: string

  /**
   * The model name.
   */
  name?: string

  /**
   * A provider-specific URL for model requests. It can be used without a
   * credential.
   */
  endpoint?: string

  /**
   * The maximum number of tokens the model may generate.
   */
  outputTokenLimit?: number

  /**
   * Whether Query asks the provider to moderate the prompt first.
   */
  moderation?: boolean

  /**
   * Additional model configuration, sent as is. A typed option above takes
   * precedence over an entry for the same setting. `cred_id` and `api_key`
   * are rejected: use a {@link ConversationalModelCredential} instead.
   */
  raw?: { [key: string]: any }
}

/**
 * The Query controls shared by {@link ConversationalQueryOptions} and
 * {@link ConversationalAskOptions}. Each has the same meaning as for an
 * ordinary query.
 *
 * @category Conversational Query
 */
export interface ConversationalQueryRequestOptions {
  /**
   * Specifies the consistency requirements when executing the query.
   */
  scanConsistency?: QueryScanConsistency

  /**
   * Specifies a MutationState which the query should be consistent with.
   */
  consistentWith?: MutationState

  /**
   * Specifies the maximum time, in milliseconds, the query engine waits for
   * the indexer to catch up.
   */
  scanWait?: number

  /**
   * Specifies whether the query engine may read from replicas.
   */
  useReplica?: boolean

  /**
   * The returned client context id for this query.
   */
  clientContextId?: string

  /**
   * Specifies whether metrics are returned. Needed to read
   * {@link ConversationalMetaData.generatedStatementExecuted}.
   */
  metrics?: boolean

  /**
   * Specifies the profiling mode to use.
   */
  profile?: QueryProfileMode

  /**
   * Query request parameters to send as is.
   */
  raw?: { [key: string]: any }

  /**
   * The timeout for this operation, in milliseconds.
   */
  timeout?: number

  /**
   * Specifies the parent span for this specific operation.
   */
  parentSpan?: RequestSpan

  /**
   * Aborts the operation. The SDK stops waiting for it, but the server may
   * already have acted on it.
   */
  signal?: AbortSignal
}

/**
 * @category Conversational Query
 */
export interface ConversationalQueryOptions
  extends ConversationalQueryRequestOptions {
  /**
   * The model to use.
   */
  model?: ConversationalModelOptions

  /**
   * The model credential to use.
   */
  credential?: ConversationalModelCredential

  /**
   * A hint to the model.
   */
  hint?: string

  /**
   * Whether Query executes the generated statement. The server defaults to
   * true, but true does not guarantee execution: enable `metrics` and read
   * {@link ConversationalMetaData.generatedStatementExecuted}.
   */
  execute?: boolean

  /**
   * The kind of statement to generate.
   */
  output?: ConversationalOutput

  /**
   * Whether Query uses its Knowledge entries. The server defaults to false.
   *
   * Knowledge entries are managed with ordinary Query statements. Their
   * content may be sent to the model provider, so do not store secrets in
   * them.
   */
  useKnowledge?: boolean
}

/**
 * @category Conversational Query
 */
export interface ConversationalBeginChatOptions {
  /**
   * The model the returned `ConversationalQueryChat` uses. Not sent by BEGIN.
   */
  model?: ConversationalModelOptions

  /**
   * The model credential the returned `ConversationalQueryChat` uses. Not
   * sent by BEGIN.
   */
  credential?: ConversationalModelCredential

  /**
   * How long, in milliseconds, the chat may be idle before Query ends it.
   * Sent in whole seconds, rounded up.
   *
   * Query's default and minimum are currently one hour. The SDK does not
   * check the minimum: Query rejects a smaller value, which raises an
   * {@link InvalidArgumentError}.
   */
  inactivityTimeout?: number

  /**
   * Whether the chat uses Query's Knowledge entries. The server defaults to
   * false.
   *
   * Knowledge entries are managed with ordinary Query statements. Their
   * content may be sent to the model provider, so do not store secrets in
   * them.
   */
  useKnowledge?: boolean

  /**
   * The timeout for this operation, in milliseconds.
   */
  timeout?: number

  /**
   * Specifies the parent span for this specific operation.
   */
  parentSpan?: RequestSpan
}

/**
 * @category Conversational Query
 */
export interface ConversationalAttachChatOptions {
  /**
   * The model the returned `ConversationalQueryChat` uses.
   */
  model?: ConversationalModelOptions

  /**
   * The model credential the returned `ConversationalQueryChat` uses.
   */
  credential?: ConversationalModelCredential
}

/**
 * @category Conversational Query
 */
export interface ConversationalAskOptions
  extends ConversationalQueryRequestOptions {
  /**
   * A hint to the model.
   */
  hint?: string

  /**
   * Whether Query executes the generated statement. See
   * {@link ConversationalQueryOptions.execute}.
   */
  execute?: boolean

  /**
   * The kind of statement to generate.
   */
  output?: ConversationalOutput
}

/**
 * @category Conversational Query
 */
export interface ConversationalPauseOptions {
  /**
   * Whether Query may summarize the chat, using the model, before saving
   * it. When false, the chat's model and credential are not sent.
   */
  summarize?: boolean

  /**
   * The timeout for this operation, in milliseconds.
   */
  timeout?: number

  /**
   * Specifies the parent span for this specific operation.
   */
  parentSpan?: RequestSpan
}

/**
 * @category Conversational Query
 */
export interface ConversationalResumeOptions {
  /**
   * The timeout for this operation, in milliseconds.
   */
  timeout?: number

  /**
   * Specifies the parent span for this specific operation.
   */
  parentSpan?: RequestSpan
}

/**
 * @category Conversational Query
 */
export interface ConversationalEndOptions {
  /**
   * The timeout for this operation, in milliseconds.
   */
  timeout?: number

  /**
   * Specifies the parent span for this specific operation.
   */
  parentSpan?: RequestSpan
}

/**
 * Model token usage. Each counter is present only when Query reports it.
 *
 * @category Conversational Query
 */
export class ConversationalTokenUsage {
  /**
   * Tokens in the prompt.
   */
  promptTokens?: number

  /**
   * Tokens the model generated.
   */
  completionTokens?: number

  /**
   * All tokens.
   */
  totalTokens?: number

  /**
   * @internal
   */
  constructor(data: ConversationalTokenUsage) {
    this.promptTokens = data.promptTokens
    this.completionTokens = data.completionTokens
    this.totalTokens = data.totalTokens
  }
}

/**
 * The meta-data returned by a Conversational Query operation.
 *
 * @category Conversational Query
 */
export class ConversationalMetaData {
  /**
   * The request id.
   */
  requestId: string

  /**
   * The client context id.
   */
  clientContextId: string

  /**
   * The status of the request.
   */
  status: QueryStatus

  /**
   * Any warnings Query returned.
   */
  warnings: QueryWarning[]

  /**
   * Query metrics, when requested.
   */
  metrics?: QueryMetrics

  /**
   * Profiling details, when requested.
   */
  profile?: any

  /**
   * Token usage for this request.
   */
  requestTokens?: ConversationalTokenUsage

  /**
   * Cumulative token usage for the chat.
   */
  chatTokens?: ConversationalTokenUsage

  /**
   * Time Query spent on natural-language processing, in milliseconds.
   */
  naturalLanguageProcessingTime?: number

  /**
   * Whether Query executed the generated statement. Reported only when
   * metrics are enabled.
   */
  generatedStatementExecuted?: boolean

  /**
   * @internal
   */
  constructor(data: ConversationalMetaData) {
    this.requestId = data.requestId
    this.clientContextId = data.clientContextId
    this.status = data.status
    this.warnings = data.warnings
    this.metrics = data.metrics
    this.profile = data.profile
    this.requestTokens = data.requestTokens
    this.chatTokens = data.chatTokens
    this.naturalLanguageProcessingTime = data.naturalLanguageProcessingTime
    this.generatedStatementExecuted = data.generatedStatementExecuted
  }
}

/**
 * The result of a one-shot query or a chat ask.
 *
 * @category Conversational Query
 */
export class ConversationalResult<TRow = any> {
  /**
   * The rows returned by the generated statement, if Query executed it.
   */
  rows: TRow[]

  /**
   * The meta-data returned by Query.
   */
  meta: ConversationalMetaData

  /**
   * The statement Query generated, when it returned one.
   */
  generatedStatement?: string

  /**
   * @internal
   */
  constructor(data: ConversationalResult<TRow>) {
    this.rows = data.rows
    this.meta = data.meta
    this.generatedStatement = data.generatedStatement
  }
}

/**
 * A serializable snapshot of what is needed to continue a chat and route its
 * requests. It holds no model or credential configuration.
 *
 * Use it only with the cluster on which the chat began. The SDK does not
 * check this.
 *
 * @category Conversational Query
 */
export class ConversationalQueryChatHandle {
  /**
   * @internal
   */
  readonly chatId: string

  /**
   * @internal
   *
   * The node UUID of the Query node that owns the chat, or null when no owner
   * is known.
   */
  readonly owner: string | null

  /**
   * @internal
   */
  constructor(chatId: string, owner: string | null) {
    this.chatId = chatId
    this.owner = owner
    Object.freeze(this)
  }

  /**
   * Serializes the handle, for {@link ConversationalQueryChatHandle.fromJson}.
   */
  toJson(): string {
    return JSON.stringify({ chatId: this.chatId, owner: this.owner })
  }

  /**
   * Parses a handle serialized by {@link ConversationalQueryChatHandle.toJson},
   * or by another Couchbase SDK. Unrecognized fields are ignored.
   *
   * @param json The serialized handle.
   * @throws {@link InvalidArgumentError} When the handle is malformed, a field
   * is missing, or a field has the wrong type.
   */
  static fromJson(json: string): ConversationalQueryChatHandle {
    if (typeof json !== 'string') {
      throw new InvalidArgumentError(
        new Error('A chat handle must be a JSON string.')
      )
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(json)
    } catch (_e) {
      throw new InvalidArgumentError(
        new Error('A chat handle must be valid JSON.')
      )
    }

    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      throw new InvalidArgumentError(
        new Error('A chat handle must be a JSON object.')
      )
    }

    const obj = parsed as Record<string, unknown>
    if (typeof obj.chatId !== 'string') {
      throw new InvalidArgumentError(
        new Error('A chat handle must have a string chatId.')
      )
    }
    if (
      !Object.prototype.hasOwnProperty.call(obj, 'owner') ||
      (obj.owner !== null && typeof obj.owner !== 'string')
    ) {
      throw new InvalidArgumentError(
        new Error('A chat handle must have an owner that is a string or null.')
      )
    }

    return new ConversationalQueryChatHandle(
      obj.chatId,
      obj.owner as string | null
    )
  }
}
