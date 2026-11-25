import { Collection as CollectionPb } from "../../proto/shared.collection_pb";
import {
  MutationState as MutationStatePb,
  ScanConsistency as ScanConsistencyPb,
} from "../../proto/shared.basic_pb";
import {
  AskOptions as AskOptionsPb,
  AttachChatOptions as AttachChatOptionsPb,
  BeginChatOptions as BeginChatOptionsPb,
  ConversationalQueryOptions as ConversationalQueryOptionsPb,
  ConversationalQueryOutput as ConversationalQueryOutputPb,
  ModelCredential as ModelCredentialPb,
  ModelOptions as ModelOptionsPb,
  PauseOptions as PauseOptionsPb,
} from "../../proto/sdk.cluster.conversational_query_pb";

import {
  ConversationalAskOptions,
  ConversationalAttachChatOptions,
  ConversationalBeginChatOptions,
  ConversationalKeyspace,
  ConversationalModelCredential,
  ConversationalModelOptions,
  ConversationalOutput,
  ConversationalPauseOptions,
  ConversationalQueryOptions,
  QueryProfileMode,
  QueryScanConsistency,
  RequestSpan,
} from "couchbase";

import { SdkUtils } from "../utils";
import { ISpanOwner } from "../observability/observabilityTypes";

// Getters on unset optional fields return the default ("" or 0), not
// undefined, so check has*() first.
interface SpanOptionsPb {
  hasParentSpanId(): boolean;
  getParentSpanId(): string | undefined;
}

interface LifecycleOptionsPb extends SpanOptionsPb {
  hasTimeoutMillis(): boolean;
  getTimeoutMillis(): number | undefined;
}

type LifecycleOptions = { timeout?: number; parentSpan?: RequestSpan };

export class SdkConversationalQueryOptions {
  static toKeyspaces(collections: CollectionPb[]): ConversationalKeyspace[] {
    return collections.map(
      (c) =>
        new ConversationalKeyspace(
          c.getBucketName(),
          c.getScopeName(),
          c.getCollectionName(),
        ),
    );
  }

  static toQueryOptions(
    pb: ConversationalQueryOptionsPb | undefined,
    spanOwner?: ISpanOwner,
  ): ConversationalQueryOptions {
    if (!pb) {
      return {};
    }
    const options: ConversationalQueryOptions =
      SdkConversationalQueryOptions.toRequestOptions(pb, spanOwner);
    options.model = SdkConversationalQueryOptions.toModel(pb.getModel());
    options.credential = SdkConversationalQueryOptions.toCredential(
      pb.getCredential(),
    );
    if (pb.hasUseKnowledge()) {
      options.useKnowledge = pb.getUseKnowledge();
    }
    return options;
  }

  static toAskOptions(
    pb: AskOptionsPb | undefined,
    spanOwner?: ISpanOwner,
  ): ConversationalAskOptions {
    return pb
      ? SdkConversationalQueryOptions.toRequestOptions(pb, spanOwner)
      : {};
  }

  static toBeginChatOptions(
    pb: BeginChatOptionsPb | undefined,
    spanOwner?: ISpanOwner,
  ): ConversationalBeginChatOptions {
    if (!pb) {
      return {};
    }
    const options: ConversationalBeginChatOptions = {
      model: SdkConversationalQueryOptions.toModel(pb.getModel()),
      credential: SdkConversationalQueryOptions.toCredential(
        pb.getCredential(),
      ),
      parentSpan: SdkConversationalQueryOptions.parentSpan(pb, spanOwner),
    };
    if (pb.hasInactivityTimeoutMillis()) {
      options.inactivityTimeout = pb.getInactivityTimeoutMillis();
    }
    if (pb.hasUseKnowledge()) {
      options.useKnowledge = pb.getUseKnowledge();
    }
    if (pb.hasTimeoutMillis()) {
      options.timeout = pb.getTimeoutMillis();
    }
    return options;
  }

  static toAttachChatOptions(
    pb: AttachChatOptionsPb | undefined,
  ): ConversationalAttachChatOptions {
    if (!pb) {
      return {};
    }
    return {
      model: SdkConversationalQueryOptions.toModel(pb.getModel()),
      credential: SdkConversationalQueryOptions.toCredential(
        pb.getCredential(),
      ),
    };
  }

  static toPauseOptions(
    pb: PauseOptionsPb | undefined,
    spanOwner?: ISpanOwner,
  ): ConversationalPauseOptions {
    const options: ConversationalPauseOptions =
      SdkConversationalQueryOptions.toLifecycleOptions(pb, spanOwner);
    if (pb && pb.hasSummarize()) {
      options.summarize = pb.getSummarize();
    }
    return options;
  }

  static toLifecycleOptions(
    pb: LifecycleOptionsPb | undefined,
    spanOwner?: ISpanOwner,
  ): LifecycleOptions {
    const options: LifecycleOptions = {};
    if (pb) {
      if (pb.hasTimeoutMillis()) {
        options.timeout = pb.getTimeoutMillis();
      }
      options.parentSpan = SdkConversationalQueryOptions.parentSpan(
        pb,
        spanOwner,
      );
    }
    return options;
  }

  /** The fields ConversationalQueryOptions and ConversationalAskOptions share. */
  private static toRequestOptions(
    pb: ConversationalQueryOptionsPb | AskOptionsPb,
    spanOwner?: ISpanOwner,
  ): ConversationalAskOptions {
    const options: ConversationalAskOptions = {};
    if (pb.hasHint()) {
      options.hint = pb.getHint();
    }
    if (pb.hasExecute()) {
      options.execute = pb.getExecute();
    }
    if (pb.hasOutput()) {
      options.output = SdkConversationalQueryOptions.toOutput(pb.getOutput());
    }
    if (pb.hasScanConsistency()) {
      options.scanConsistency =
        pb.getScanConsistency() === ScanConsistencyPb.REQUEST_PLUS
          ? QueryScanConsistency.RequestPlus
          : QueryScanConsistency.NotBounded;
    }
    if (pb.hasConsistentWith()) {
      options.consistentWith = SdkUtils.convertConsistentWith(
        pb.getConsistentWith() as MutationStatePb,
      );
    }
    if (pb.hasScanWaitMillis()) {
      options.scanWait = pb.getScanWaitMillis();
    }
    if (pb.hasUseReplica()) {
      options.useReplica = pb.getUseReplica();
    }
    if (pb.hasClientContextId()) {
      options.clientContextId = pb.getClientContextId();
    }
    if (pb.hasMetrics()) {
      options.metrics = pb.getMetrics();
    }
    if (pb.hasProfile()) {
      options.profile = SdkConversationalQueryOptions.toProfile(
        pb.getProfile(),
      );
    }
    if (pb.hasTimeoutMillis()) {
      options.timeout = pb.getTimeoutMillis();
    }
    const raw = SdkConversationalQueryOptions.fromRawMap(
      pb.getRawParametersMap(),
    );
    if (raw) {
      options.raw = raw;
    }
    options.parentSpan = SdkConversationalQueryOptions.parentSpan(
      pb,
      spanOwner,
    );
    return options;
  }

  private static parentSpan(
    pb: SpanOptionsPb,
    spanOwner?: ISpanOwner,
  ): RequestSpan | undefined {
    if (spanOwner && pb.hasParentSpanId()) {
      return spanOwner.getSpan(pb.getParentSpanId() as string);
    }
    return undefined;
  }

  /** Each value in a FIT raw map is JSON. */
  private static fromRawMap(map: {
    forEach(fn: (value: string, key: string) => void): void;
    getLength(): number;
  }): { [key: string]: any } | undefined {
    if (map.getLength() === 0) {
      return undefined;
    }
    const raw: { [key: string]: any } = {};
    map.forEach((value, key) => {
      raw[key] = JSON.parse(value);
    });
    return raw;
  }

  private static toModel(
    pb: ModelOptionsPb | undefined,
  ): ConversationalModelOptions | undefined {
    if (!pb) {
      return undefined;
    }
    const model: ConversationalModelOptions = {};
    if (pb.hasProvider()) {
      model.provider = pb.getProvider();
    }
    if (pb.hasName()) {
      model.name = pb.getName();
    }
    if (pb.hasEndpoint()) {
      model.endpoint = pb.getEndpoint();
    }
    if (pb.hasOutputTokenLimit()) {
      model.outputTokenLimit = pb.getOutputTokenLimit();
    }
    if (pb.hasModeration()) {
      model.moderation = pb.getModeration();
    }
    const raw = SdkConversationalQueryOptions.fromRawMap(pb.getRawMap());
    if (raw) {
      model.raw = raw;
    }
    return model;
  }

  private static toCredential(
    pb: ModelCredentialPb | undefined,
  ): ConversationalModelCredential | undefined {
    if (!pb) {
      return undefined;
    }
    switch (pb.getCredentialCase()) {
      case ModelCredentialPb.CredentialCase.CAPELLA: {
        const capella = pb.getCapella()!;
        return ConversationalModelCredential.capella(
          capella.getEmail(),
          capella.getPassword(),
          capella.getOrganizationId(),
        );
      }
      case ModelCredentialPb.CredentialCase.CREDENTIAL_STORE:
        return ConversationalModelCredential.credentialStore(
          pb.getCredentialStore(),
        );
      case ModelCredentialPb.CredentialCase.API_KEY:
        return ConversationalModelCredential.apiKey(pb.getApiKey());
      default:
        return undefined;
    }
  }

  private static toOutput(
    pb: ConversationalQueryOutputPb | undefined,
  ): ConversationalOutput {
    switch (pb) {
      case ConversationalQueryOutputPb.FTS_SQLPP:
        return ConversationalOutput.FtsSqlpp;
      case ConversationalQueryOutputPb.JS_UDF:
        return ConversationalOutput.JsUdf;
      default:
        return ConversationalOutput.Sqlpp;
    }
  }

  private static toProfile(profile: string | undefined): QueryProfileMode {
    switch (profile) {
      case "phases":
        return QueryProfileMode.Phases;
      case "timings":
        return QueryProfileMode.Timings;
      default:
        return QueryProfileMode.Off;
    }
  }
}
