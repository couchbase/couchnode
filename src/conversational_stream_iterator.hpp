#pragma once
#include "addondata.hpp"
#include "napi.h"
#include <core/conversational_query/stream.hxx>
#include <core/tracing/wrapper_sdk_tracer.hxx>

namespace couchnode
{

// Only built from a stream whose context has no error; a failed request
// yields an empty stream that must not be used.
struct ConversationalStreamPayload {
    couchbase::core::conversational_query::stream stream;
    std::shared_ptr<couchbase::core::tracing::wrapper_sdk_span> wrapperSpan;
};

struct ConversationalStreamState {
    std::shared_ptr<couchbase::core::conversational_query::stream> stream;
};

class ConversationalStreamIterator
    : public Napi::ObjectWrap<ConversationalStreamIterator>
{
public:
    static Napi::FunctionReference &constructor(Napi::Env env)
    {
        return AddonData::fromEnv(env)->_conversationalStreamIteratorCtor;
    }

    static void Init(Napi::Env env, Napi::Object exports);

    ConversationalStreamIterator(const Napi::CallbackInfo &info);
    ~ConversationalStreamIterator();

    Napi::Value jsNext(const Napi::CallbackInfo &info);
    Napi::Value jsCancel(const Napi::CallbackInfo &info);

private:
    std::shared_ptr<ConversationalStreamState> state_;
    std::shared_ptr<couchbase::core::tracing::wrapper_sdk_span> wrapperSpan_;
};

} // namespace couchnode
