/* eslint jsdoc/require-jsdoc: off */
import binding, {
  CppConversationalQueryAskRequest,
  CppConversationalQueryBeginChatRequest,
  CppConversationalQueryChatHandle,
  CppConversationalQueryEndRequest,
  CppConversationalQueryKeyspace,
  CppConversationalQueryLifecycleControls,
  CppConversationalQueryModelInputs,
  CppConversationalQueryOneShotRequest,
  CppConversationalQueryOutput,
  CppConversationalQueryPauseRequest,
  CppConversationalQueryQueryControls,
  CppConversationalQueryResumeRequest,
  CppJsonString,
} from './binding'
import {
  mutationStateToCpp,
  queryProfileToCpp,
  queryScanConsistencyToCpp,
} from './bindingutilities'
import {
  ConversationalKeyspace,
  ConversationalOutput,
  ConversationalQueryRequestOptions,
  ConversationalModelCredential,
  ModelCredentialParts,
  ConversationalModelOptions,
} from './conversationalquerytypes'
import { InvalidArgumentError } from './errors'

/**
 * @internal
 */
export interface ModelInputs {
  model?: ConversationalModelOptions
  credential?: ModelCredentialParts
}

function invalid(message: string): InvalidArgumentError {
  return new InvalidArgumentError(new Error(message))
}

/**
 * @internal
 */
export function captureModelInputs(
  model: ConversationalModelOptions | undefined,
  credential: ConversationalModelCredential | undefined
): ModelInputs {
  if (model !== undefined && (typeof model !== 'object' || model === null)) {
    throw invalid('model must be an object.')
  }
  if (
    credential !== undefined &&
    !(credential instanceof ConversationalModelCredential)
  ) {
    throw invalid(
      'credential must be created with ConversationalModelCredential.capella, ' +
        'ConversationalModelCredential.credentialStore or ConversationalModelCredential.apiKey.'
    )
  }

  const parts = credential
    ? ConversationalModelCredential._parts(credential)
    : undefined

  let captured: ConversationalModelOptions | undefined
  if (model) {
    let raw: { [key: string]: any } | undefined
    if (model.raw !== undefined) {
      if (
        typeof model.raw !== 'object' ||
        model.raw === null ||
        Array.isArray(model.raw)
      ) {
        throw invalid('model.raw must be an object.')
      }
      for (const key of ['cred_id', 'api_key']) {
        if (Object.prototype.hasOwnProperty.call(model.raw, key)) {
          throw invalid(
            `model.raw must not contain ${key}: use a ConversationalModelCredential instead.`
          )
        }
      }
      try {
        raw = structuredClone(model.raw)
      } catch (_e) {
        throw invalid('model.raw must contain only JSON values.')
      }
    }

    captured = {
      provider: model.provider,
      name: model.name,
      endpoint: model.endpoint,
      outputTokenLimit: model.outputTokenLimit,
      moderation: model.moderation,
      raw: raw,
    }
  }

  if (parts && parts.kind === 'capella' && captured) {
    const unsupported: string[] = []
    if (captured.endpoint !== undefined) {
      unsupported.push('endpoint')
    }
    if (captured.outputTokenLimit !== undefined) {
      unsupported.push('outputTokenLimit')
    }
    if (captured.moderation !== undefined) {
      unsupported.push('moderation')
    }
    if (captured.raw !== undefined && Object.keys(captured.raw).length > 0) {
      unsupported.push('raw')
    }
    if (unsupported.length > 0) {
      throw invalid(
        `A Capella credential does not support the model options: ${unsupported.join(', ')}.`
      )
    }
  }

  return { model: captured, credential: parts ? { ...parts } : undefined }
}

/**
 * @internal
 */
function jsonValues(values: { [key: string]: any } | undefined): {
  [key: string]: CppJsonString
} {
  if (!values) {
    return {}
  }
  return Object.fromEntries(
    Object.entries(values)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, JSON.stringify(v)])
  )
}

/**
 * @internal
 */
export function modelInputsToCpp(
  inputs: ModelInputs
): CppConversationalQueryModelInputs {
  const cpp: CppConversationalQueryModelInputs = {}
  const model = inputs.model
  if (model) {
    cpp.model = {
      provider: model.provider,
      name: model.name,
      endpoint: model.endpoint,
      output_token_limit: model.outputTokenLimit,
      moderation: model.moderation,
      raw: jsonValues(model.raw),
    }
  }

  const credential = inputs.credential
  if (credential && credential.kind === 'capella') {
    cpp.credential_name = 'capella'
    cpp.credential_value = {
      email: credential.email,
      password: credential.password,
      organization_id: credential.organizationId,
    }
  } else if (credential && credential.kind === 'credentialStore') {
    cpp.credential_name = 'credential_store'
    cpp.credential_value = { name: credential.credentialName }
  } else if (credential && credential.kind === 'apiKey') {
    cpp.credential_name = 'api_key'
    cpp.credential_value = { key: credential.key }
  }
  return cpp
}

const KEYSPACE_PARTS = ['bucket', 'scope', 'collection'] as const

/**
 * Names containing a backtick or empty names are rejected.
 *
 * @internal
 */
export function keyspacesToCpp(
  keyspaces: ConversationalKeyspace[]
): CppConversationalQueryKeyspace[] {
  if (!Array.isArray(keyspaces) || keyspaces.length === 0) {
    throw invalid('keyspaces must be a non-empty array.')
  }
  return keyspaces.map((keyspace, i) => {
    if (typeof keyspace !== 'object' || keyspace === null) {
      throw invalid(
        `keyspaces[${i}] must be an object with bucket, scope and collection.`
      )
    }
    const [bucket, scope, collection] = KEYSPACE_PARTS.map((part) => {
      const name = keyspace[part]
      if (typeof name !== 'string' || name.length === 0) {
        throw invalid(`keyspaces[${i}].${part} must be a non-empty string.`)
      }
      if (name.includes('`')) {
        throw invalid(`keyspaces[${i}].${part} must not contain a backtick.`)
      }
      return name
    })
    return { bucket, scope, collection }
  })
}

function checkPrompt(prompt: string): void {
  if (typeof prompt !== 'string') {
    throw invalid('prompt must be a string.')
  }
}

function checkOptionalBoolean(name: string, value: unknown): void {
  if (value !== undefined && typeof value !== 'boolean') {
    throw invalid(`${name} must be a boolean.`)
  }
}

function outputToCpp(
  output: ConversationalOutput | undefined
): CppConversationalQueryOutput | undefined {
  if (output === undefined) {
    return undefined
  }
  if (output === ConversationalOutput.Sqlpp) {
    return binding.conversational_query_output.sqlpp
  } else if (output === ConversationalOutput.FtsSqlpp) {
    return binding.conversational_query_output.fts_sqlpp
  } else if (output === ConversationalOutput.JsUdf) {
    return binding.conversational_query_output.js_udf
  }
  throw invalid('output must be a ConversationalOutput.')
}

interface GenerationOptions {
  hint?: string
  execute?: boolean
  output?: ConversationalOutput
}

function generationFields(options: GenerationOptions): {
  hint?: string
  execute?: boolean
  output_kind?: CppConversationalQueryOutput
} {
  if (options.hint !== undefined && typeof options.hint !== 'string') {
    throw invalid('hint must be a string.')
  }
  checkOptionalBoolean('execute', options.execute)
  return {
    hint: options.hint,
    execute: options.execute,
    output_kind: outputToCpp(options.output),
  }
}

/**
 * @internal
 */
export function queryControlsToCpp(
  options: ConversationalQueryRequestOptions,
  timeout: number
): CppConversationalQueryQueryControls {
  return {
    scan_consistency: queryScanConsistencyToCpp(options.scanConsistency),
    mutation_state: mutationStateToCpp(options.consistentWith).tokens,
    scan_wait: options.scanWait,
    use_replica: options.useReplica,
    client_context_id: options.clientContextId,
    metrics: options.metrics || false,
    profile:
      options.profile !== undefined
        ? queryProfileToCpp(options.profile)
        : undefined,
    timeout: timeout,
    raw: jsonValues(options.raw),
  }
}

/**
 * @internal
 */
export function lifecycleControlsToCpp(
  timeout: number
): CppConversationalQueryLifecycleControls {
  return { timeout: timeout }
}

/**
 * @internal
 */
export function chatHandleToCpp(
  chatId: string,
  owner: string | null
): CppConversationalQueryChatHandle {
  return { chat_id: chatId, owner: owner ?? undefined }
}

/**
 * @internal
 */
export function buildQueryRequest(
  prompt: string,
  keyspaces: ConversationalKeyspace[],
  options: GenerationOptions & { useKnowledge?: boolean },
  inputs: ModelInputs,
  controls: CppConversationalQueryQueryControls
): CppConversationalQueryOneShotRequest {
  checkPrompt(prompt)
  checkOptionalBoolean('useKnowledge', options.useKnowledge)
  return {
    prompt: prompt,
    keyspaces: keyspacesToCpp(keyspaces),
    model: modelInputsToCpp(inputs),
    ...generationFields(options),
    use_knowledge: options.useKnowledge,
    controls: controls,
  }
}

/**
 * @internal
 */
export function buildBeginRequest(
  keyspaces: ConversationalKeyspace[],
  options: { useKnowledge?: boolean; inactivityTimeout?: number },
  timeout: number
): CppConversationalQueryBeginChatRequest {
  checkOptionalBoolean('useKnowledge', options.useKnowledge)
  const ms = options.inactivityTimeout
  if (
    ms !== undefined &&
    (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0)
  ) {
    throw invalid('inactivityTimeout must be a non-negative number.')
  }
  return {
    keyspaces: keyspacesToCpp(keyspaces),
    // The core sends it in whole seconds, rounded up.
    inactivity_timeout: ms,
    use_knowledge: options.useKnowledge,
    controls: lifecycleControlsToCpp(timeout),
  }
}

/**
 * @internal
 */
export function buildAskRequest(
  handle: CppConversationalQueryChatHandle,
  prompt: string,
  options: GenerationOptions,
  inputs: ModelInputs,
  controls: CppConversationalQueryQueryControls
): CppConversationalQueryAskRequest {
  checkPrompt(prompt)
  return {
    handle: handle,
    model: modelInputsToCpp(inputs),
    prompt: prompt,
    ...generationFields(options),
    controls: controls,
  }
}

/**
 * @internal
 */
export function buildPauseRequest(
  handle: CppConversationalQueryChatHandle,
  options: { summarize?: boolean },
  inputs: ModelInputs,
  timeout: number
): CppConversationalQueryPauseRequest {
  checkOptionalBoolean('summarize', options.summarize)
  return {
    handle: handle,
    model: modelInputsToCpp(inputs),
    summarize: options.summarize,
    controls: lifecycleControlsToCpp(timeout),
  }
}

/**
 * @internal
 */
export function buildResumeRequest(
  handle: CppConversationalQueryChatHandle,
  timeout: number
): CppConversationalQueryResumeRequest {
  return { handle: handle, controls: lifecycleControlsToCpp(timeout) }
}

/**
 * @internal
 */
export function buildEndRequest(
  handle: CppConversationalQueryChatHandle,
  timeout: number
): CppConversationalQueryEndRequest {
  return { handle: handle, controls: lifecycleControlsToCpp(timeout) }
}
