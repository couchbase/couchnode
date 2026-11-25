import { Cas } from './utilities'

/**
 * Specific error context types.
 *
 * @category Error Handling
 */
export type ErrorContextTypes =
  | KeyValueErrorContext
  | ViewErrorContext
  | QueryErrorContext
  | SearchErrorContext
  | AnalyticsErrorContext
  | HttpErrorContext
  | GenericErrorContext
  | ConversationalChatErrorContext

/**
 * Generic base class for all known error context types.
 *
 * @category Error Handling
 */
export class ErrorContext {
  /**
   * The host and port that the request was last sent to.
   */
  last_dispatched_to: string

  /**
   * The host and port that the request was last sent from.
   */
  last_dispatched_from: string

  /**
   * The number of times the operation has been retried.
   */
  retry_attempts: number

  /**
   * A list of the reasons for retrying the operation.
   */
  retry_reasons: string[]

  constructor(data: ErrorContextTypes) {
    this.last_dispatched_to = data.last_dispatched_to || ''
    this.last_dispatched_from = data.last_dispatched_from || ''
    this.retry_attempts = data.retry_attempts || 0
    this.retry_reasons = data.retry_reasons || []
  }
}

/**
 * The error context information for a key-value operation.
 *
 * @category Error Handling
 */
export class KeyValueErrorContext extends ErrorContext {
  /**
   * The memcached status code returned by the server.
   */
  status_code: number

  /**
   * The opaque identifier for the request.
   */
  opaque: number

  /**
   * The cas returned by the server.
   */
  cas: Cas

  /**
   * The key that was being operated on.
   */
  key: string

  /**
   * The name of the bucket that was being operated on.
   */
  bucket: string

  /**
   * The name of the collection that was being operated on.
   */
  collection: string

  /**
   * The name of the scope that was being operated on.
   */
  scope: string

  /**
   * The context returned by the server helping describing the error.
   */
  context: string

  /**
   * The reference id returned by the server for correlation in server logs.
   */
  ref: string

  /**
   * @internal
   */
  constructor(data: KeyValueErrorContext) {
    super(data)

    this.status_code = data.status_code
    this.opaque = data.opaque
    this.cas = data.cas
    this.key = data.key
    this.bucket = data.bucket
    this.collection = data.collection
    this.scope = data.scope
    this.context = data.context
    this.ref = data.ref
  }
}

/**
 * The error context information for a views operation.
 *
 * @category Error Handling
 */
export class ViewErrorContext extends ErrorContext {
  /**
   * The name of the design document that was being operated on.
   */
  design_document: string

  /**
   * The name of the view that was being operated on.
   */
  view: string

  /**
   * A list of the parameters in use for the operation.
   */
  parameters: any

  /**
   * The http response status code which was received.
   */
  http_response_code: number

  /**
   * The http response body which was received.
   */
  http_response_body: string

  /**
   * @internal
   */
  constructor(data: ViewErrorContext) {
    super(data)

    this.design_document = data.design_document
    this.view = data.view
    this.parameters = data.parameters
    this.http_response_code = data.http_response_code
    this.http_response_body = data.http_response_body
  }
}

/**
 * The error context information for a query operation.
 *
 * @category Error Handling
 */
export class QueryErrorContext extends ErrorContext {
  /**
   * The statement that was being executed when the error occured.
   */
  statement: string

  /**
   * The client context id which was sent to the service for correlation
   * between requests and responses.
   */
  client_context_id: string

  /**
   * A list of the parameters in use for the operation.
   */
  parameters: any

  /**
   * The http response status code which was received.
   */
  http_response_code: number

  /**
   * The http response body which was received.
   */
  http_response_body: string

  /**
   * @internal
   */
  constructor(data: QueryErrorContext) {
    super(data)

    this.statement = data.statement
    this.client_context_id = data.client_context_id
    this.parameters = data.parameters
    this.http_response_code = data.http_response_code
    this.http_response_body = data.http_response_body
  }
}

/**
 * The error context information for a search query operation.
 *
 * @category Error Handling
 */
export class SearchErrorContext extends ErrorContext {
  /**
   * The name of the index which was being operated on.
   */
  index_name: string

  /**
   * The full query that was being executed.
   */
  query: any

  /**
   * A list of the parameters in use for the operation.
   */
  parameters: any

  /**
   * The http response status code which was received.
   */
  http_response_code: number

  /**
   * The http response body which was received.
   */
  http_response_body: string

  /**
   * @internal
   */
  constructor(data: SearchErrorContext) {
    super(data)

    this.index_name = data.index_name
    this.query = data.query
    this.parameters = data.parameters
    this.http_response_code = data.http_response_code
    this.http_response_body = data.http_response_body
  }
}

/**
 * The error context information for an analytics query operation.
 *
 * @category Error Handling
 */
export class AnalyticsErrorContext extends ErrorContext {
  /**
   * The statement that was being executed when the error occured.
   */
  statement: string

  /**
   * The client context id which was sent to the service for correlation
   * between requests and responses.
   */
  client_context_id: string

  /**
   * A list of the parameters in use for the operation.
   */
  parameters: any

  /**
   * The http response status code which was received.
   */
  http_response_code: number

  /**
   * The http response body which was received.
   */
  http_response_body: string

  /**
   * @internal
   */
  constructor(data: QueryErrorContext) {
    super(data)

    this.statement = data.statement
    this.client_context_id = data.client_context_id
    this.parameters = data.parameters
    this.http_response_code = data.http_response_code
    this.http_response_body = data.http_response_body
  }
}

/**
 * The error context information for a http operation.
 *
 * @category Error Handling
 */
export class HttpErrorContext extends ErrorContext {
  /**
   * The HTTP method of the request that was performed.
   */
  method: string

  /**
   * The request path for the request that was being performed.
   */
  request_path: string

  /**
   * The http response status code which was received.
   */
  response_code: number

  /**
   * The http response body which was received.
   */
  response_body: string

  /**
   * @internal
   */
  constructor(data: HttpErrorContext) {
    super(data)

    this.method = data.method
    this.request_path = data.request_path
    this.response_code = data.response_code
    this.response_body = data.response_body
  }
}

/**
 * The error context information for an operation sent to a Couchbase cloud
 * native gateway (a `couchbase2://` connection), which answers every service
 * with a gRPC status.
 *
 * @category Error Handling
 */
export class GenericErrorContext extends ErrorContext {
  /**
   * The gateway's description of the failure.
   */
  message: string

  /**
   * The numeric gRPC status code the operation ended with.
   */
  status_code: number

  /**
   * The failed precondition, such as `LOCKED`, when the gateway named one.
   */
  precondition_violation?: string

  /**
   * The name of the resource the failure concerns, when the gateway named
   * one.
   */
  resource_name?: string

  /**
   * The type of the resource the failure concerns, such as `document` or
   * `bucket`, when the gateway named one.
   */
  resource_type?: string

  /**
   * The reason the gateway gave for the failure, such as `CAS_MISMATCH`,
   * when it named one.
   */
  reason?: string

  /**
   * Debugging information the gateway attached to the failure.
   */
  debug_info?: { detail: string; stack_entries: string[] }

  /**
   * The gateway's identifier for the request, for correlation with its logs.
   */
  request_info?: { request_id: string; serving_data: string }

  /**
   * The failure that caused the last retry, when the operation was retried.
   */
  last_error?: string

  /**
   * @internal
   */
  constructor(data: GenericErrorContext) {
    super(data)

    this.message = data.message
    this.status_code = data.status_code
    this.precondition_violation = data.precondition_violation
    this.resource_name = data.resource_name
    this.resource_type = data.resource_type
    this.reason = data.reason
    this.debug_info = data.debug_info
    this.request_info = data.request_info
    this.last_error = data.last_error
  }
}

/**
 * The error context information for a Conversational Query operation.
 *
 * @category Error Handling
 */
export class ConversationalChatErrorContext extends QueryErrorContext {
  /**
   * The chat id, if there is one.
   */
  chat_id?: string

  /**
   * The node UUID of the chat's retained owner, when one is retained.
   */
  owner?: string

  /**
   * The operation: `query`, `begin_chat`, `ask`, `pause`, `resume` or `end`.
   */
  operation: string

  /**
   * The code of the first error returned by the server.
   */
  first_error_code?: number

  /**
   * The message of the first error returned by the server.
   */
  first_error_message?: string

  /**
   * The code of the first error's reason.
   */
  first_error_reason_code?: number

  /**
   * The message of the first error's reason.
   */
  first_error_reason_message?: string

  /**
   * @internal
   */
  constructor(data: ConversationalChatErrorContext) {
    super(data)

    this.chat_id = data.chat_id
    this.owner = data.owner
    this.operation = data.operation
    this.first_error_code = data.first_error_code
    this.first_error_message = data.first_error_message
    this.first_error_reason_code = data.first_error_reason_code
    this.first_error_reason_message = data.first_error_reason_message
  }
}
