import { Duration } from "google-protobuf/google/protobuf/duration_pb";

import { ContentAs as ContentAsPb } from "../../proto/shared.content_pb";
import { QueryWarning as QueryWarningPb } from "../../proto/sdk.query_pb";
import {
  ConversationalQueryMetaData as ConversationalQueryMetaDataPb,
  ConversationalQueryResult as ConversationalQueryResultPb,
  Result as ConversationalResultPb,
  TokenUsage as TokenUsagePb,
} from "../../proto/sdk.cluster.conversational_query_pb";

import {
  ConversationalMetaData,
  ConversationalQueryChat,
  ConversationalResult,
  ConversationalTokenUsage,
} from "couchbase";

import { SdkQueryCommandResult } from "./queryResult";
import { SdkUtils } from "../utils";

export class SdkConversationalQueryResult {
  static toHandleResult(chat: ConversationalQueryChat): ConversationalResultPb {
    const result = new ConversationalResultPb();
    result.setHandleJson(chat.handle().toJson());
    return result;
  }

  static toMetaDataResult(
    meta: ConversationalMetaData,
  ): ConversationalResultPb {
    const result = new ConversationalResultPb();
    result.setMetaData(SdkConversationalQueryResult.toMetaData(meta));
    return result;
  }

  static toQueryResult(
    result: ConversationalResult,
    contentAs: ContentAsPb | undefined,
  ): ConversationalResultPb {
    const queryResultPb = new ConversationalQueryResultPb();
    if (result.generatedStatement !== undefined) {
      queryResultPb.setGeneratedStatement(result.generatedStatement);
    }
    queryResultPb.setContentList(
      result.rows.map((row) => SdkUtils.getContentTypes(contentAs, row)),
    );
    queryResultPb.setMetaData(
      SdkConversationalQueryResult.toMetaData(result.meta),
    );
    const resultPb = new ConversationalResultPb();
    resultPb.setQueryResult(queryResultPb);
    return resultPb;
  }

  private static toMetaData(
    meta: ConversationalMetaData,
  ): ConversationalQueryMetaDataPb {
    const pb = new ConversationalQueryMetaDataPb();
    pb.setRequestId(meta.requestId);
    pb.setClientContextId(meta.clientContextId);
    pb.setStatus(SdkQueryCommandResult.toQueryStatus(meta.status));
    pb.setWarningsList(
      meta.warnings.map((w) => {
        const warning = new QueryWarningPb();
        warning.setCode(w.code);
        warning.setMessage(w.message);
        return warning;
      }),
    );
    pb.setMetrics(SdkQueryCommandResult.toQueryMetrics(meta.metrics));
    if (meta.profile !== undefined) {
      pb.setProfile(Buffer.from(JSON.stringify(meta.profile)));
    }
    pb.setRequestTokens(
      SdkConversationalQueryResult.toTokenUsage(meta.requestTokens),
    );
    pb.setChatTokens(
      SdkConversationalQueryResult.toTokenUsage(meta.chatTokens),
    );
    if (meta.naturalLanguageProcessingTime !== undefined) {
      pb.setNaturalLanguageProcessingTime(
        SdkConversationalQueryResult.durationFromMillis(
          meta.naturalLanguageProcessingTime,
        ),
      );
    }
    if (meta.generatedStatementExecuted !== undefined) {
      pb.setGeneratedStatementExecuted(meta.generatedStatementExecuted);
    }
    return pb;
  }

  private static toTokenUsage(
    usage: ConversationalTokenUsage | undefined,
  ): TokenUsagePb | undefined {
    if (!usage) {
      return undefined;
    }
    const pb = new TokenUsagePb();
    if (usage.promptTokens !== undefined) {
      pb.setPromptTokens(usage.promptTokens);
    }
    if (usage.completionTokens !== undefined) {
      pb.setCompletionTokens(usage.completionTokens);
    }
    if (usage.totalTokens !== undefined) {
      pb.setTotalTokens(usage.totalTokens);
    }
    return pb;
  }

  private static durationFromMillis(millis: number): Duration {
    const nanos = Math.round(millis * 1e6);
    const duration = new Duration();
    duration.setSeconds(Math.floor(nanos / 1e9));
    duration.setNanos(nanos % 1e9);
    return duration;
  }
}
