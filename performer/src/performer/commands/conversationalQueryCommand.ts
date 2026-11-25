import { Timestamp } from "google-protobuf/google/protobuf/timestamp_pb";

import {
  ClusterLevelCommand as ClusterLevelCommandPb,
  Result as SdkCommandResultPb,
} from "../../proto/sdk.workload_pb";
import { Result as ResultPb } from "../../proto/run.top_level_pb";
import {
  ChatCommand as ChatCommandPb,
  Command as CommandPb,
  Result as ConversationalResultPb,
} from "../../proto/sdk.cluster.conversational_query_pb";

import { Cluster, ConversationalQueryChatHandle } from "couchbase";

import { ISdkCommand } from "./command";
import { Connection } from "../registry";
import { SdkCommandResult } from "../results/result";
import { SdkConversationalQueryResult } from "../results/conversationalQueryResult";
import { SdkConversationalQueryOptions } from "../options/conversationalQueryOptions";
import { StreamConfig } from "../results/stream";
import { NotImplementedError } from "../error";
import { ISpanOwner } from "../observability/observabilityTypes";

type Operation = () => Promise<ConversationalResultPb>;

/**
 * cluster.conversationalQuery() (SDK-RFC 86): one-shot queries and chats.
 *
 * `begin_chat` and `attach_chat` store the Chat on the connection under the
 * driver's `chat_ref`, and chat commands look it up there.
 */
export class SdkConversationalQueryCommand implements ISdkCommand {
  private readonly _initiated: Timestamp;
  private readonly _returnResult: boolean;
  private readonly _operation: Operation;

  private constructor(
    initiated: Timestamp,
    returnResult: boolean,
    operation: Operation,
  ) {
    this._initiated = initiated;
    this._returnResult = returnResult;
    this._operation = operation;
  }

  async executeCommand(): Promise<ResultPb> {
    const result = await this._operation();
    const sdkCommandResult = new SdkCommandResultPb();
    if (this._returnResult) {
      sdkCommandResult.setConversationalQueryResult(result);
    } else {
      sdkCommandResult.setSuccess(true);
    }
    return SdkCommandResult.getTopLevelResult(
      this._initiated,
      sdkCommandResult,
    );
  }

  hasStreamConfig(): boolean {
    return false;
  }

  getStreamConfig(): StreamConfig | undefined {
    return undefined;
  }

  static buildCommand(
    cmd: ClusterLevelCommandPb,
    connection: Connection,
    initiated: Timestamp,
    returnResult: boolean,
    spanOwner?: ISpanOwner,
  ): SdkConversationalQueryCommand {
    const command = cmd.getConversationalQuery() as CommandPb;
    return new SdkConversationalQueryCommand(
      initiated,
      returnResult,
      SdkConversationalQueryCommand.toOperation(command, connection, spanOwner),
    );
  }

  private static toOperation(
    command: CommandPb,
    connection: Connection,
    spanOwner?: ISpanOwner,
  ): Operation {
    const cluster: Cluster = connection.cluster;
    switch (command.getCommandCase()) {
      case CommandPb.CommandCase.QUERY: {
        const query = command.getQuery()!;
        const options = SdkConversationalQueryOptions.toQueryOptions(
          query.getOptions(),
          spanOwner,
        );
        const keyspaces = SdkConversationalQueryOptions.toKeyspaces(
          query.getKeyspacesList(),
        );
        const contentAs = query.getContentAs();
        return async () => {
          // conversationalQuery() throws for couchbase2, so call it inside
          // the operation to report that as the command's result.
          const result = await cluster
            .conversationalQuery()
            .query(query.getPrompt(), keyspaces, options);
          return SdkConversationalQueryResult.toQueryResult(result, contentAs);
        };
      }
      case CommandPb.CommandCase.BEGIN_CHAT: {
        const begin = command.getBeginChat()!;
        const options = SdkConversationalQueryOptions.toBeginChatOptions(
          begin.getOptions(),
          spanOwner,
        );
        const keyspaces = SdkConversationalQueryOptions.toKeyspaces(
          begin.getKeyspacesList(),
        );
        return async () => {
          const chat = await cluster
            .conversationalQuery()
            .beginChat(keyspaces, options);
          connection.chats.set(begin.getChatRef(), chat);
          return SdkConversationalQueryResult.toHandleResult(chat);
        };
      }
      case CommandPb.CommandCase.ATTACH_CHAT: {
        const attach = command.getAttachChat()!;
        const options = SdkConversationalQueryOptions.toAttachChatOptions(
          attach.getOptions(),
        );
        return async () => {
          const handle = ConversationalQueryChatHandle.fromJson(
            attach.getHandleJson(),
          );
          const chat = cluster
            .conversationalQuery()
            .attachChat(handle, options);
          connection.chats.set(attach.getChatRef(), chat);
          return SdkConversationalQueryResult.toHandleResult(chat);
        };
      }
      case CommandPb.CommandCase.CHAT:
        return SdkConversationalQueryCommand.toChatOperation(
          command.getChat()!,
          connection,
          spanOwner,
        );
      default:
        throw new NotImplementedError(
          "Unimplemented conversational query command.",
        );
    }
  }

  private static toChatOperation(
    command: ChatCommandPb,
    connection: Connection,
    spanOwner?: ISpanOwner,
  ): Operation {
    const chatRef = command.getChatRef();
    const chat = connection.chats.get(chatRef);
    if (!chat) {
      // The driver only references chats it began or attached.
      throw new Error(`No chat with ref ${chatRef}.`);
    }

    switch (command.getCommandCase()) {
      case ChatCommandPb.CommandCase.ASK: {
        const ask = command.getAsk()!;
        const options = SdkConversationalQueryOptions.toAskOptions(
          ask.getOptions(),
          spanOwner,
        );
        const contentAs = ask.getContentAs();
        return async () =>
          SdkConversationalQueryResult.toQueryResult(
            await chat.ask(ask.getPrompt(), options),
            contentAs,
          );
      }
      case ChatCommandPb.CommandCase.PAUSE: {
        const options = SdkConversationalQueryOptions.toPauseOptions(
          command.getPause()!.getOptions(),
          spanOwner,
        );
        return async () =>
          SdkConversationalQueryResult.toMetaDataResult(
            await chat.pause(options),
          );
      }
      case ChatCommandPb.CommandCase.RESUME: {
        const options = SdkConversationalQueryOptions.toLifecycleOptions(
          command.getResume()!.getOptions(),
          spanOwner,
        );
        return async () =>
          SdkConversationalQueryResult.toMetaDataResult(
            await chat.resume(options),
          );
      }
      case ChatCommandPb.CommandCase.END: {
        const options = SdkConversationalQueryOptions.toLifecycleOptions(
          command.getEnd()!.getOptions(),
          spanOwner,
        );
        return async () =>
          SdkConversationalQueryResult.toMetaDataResult(
            await chat.end(options),
          );
      }
      case ChatCommandPb.CommandCase.HANDLE:
        return async () => SdkConversationalQueryResult.toHandleResult(chat);
      default:
        throw new NotImplementedError("Unimplemented chat command.");
    }
  }
}
