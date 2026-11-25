#include "conversational_stream_iterator.hpp"
#include "connection.hpp"
#include "jstocbpp.hpp"
#include <couchbase/error_codes.hxx>

namespace couchnode
{

void ConversationalStreamIterator::Init(Napi::Env env, Napi::Object exports)
{
    Napi::Function func = DefineClass(
        env, "ConversationalStreamIterator",
        {
            InstanceMethod<&ConversationalStreamIterator::jsNext>("next"),
            InstanceMethod<&ConversationalStreamIterator::jsCancel>("cancel"),
        });

    constructor(env) = Napi::Persistent(func);
    exports.Set("ConversationalStreamIterator", func);
}

ConversationalStreamIterator::ConversationalStreamIterator(
    const Napi::CallbackInfo &info)
    : Napi::ObjectWrap<ConversationalStreamIterator>(info)
    , state_(std::make_shared<ConversationalStreamState>())
{
    if (info.Length() > 0 && info[0].IsExternal()) {
        auto &payload =
            *info[0].As<Napi::External<ConversationalStreamPayload>>().Data();
        this->state_->stream =
            std::make_shared<couchbase::core::conversational_query::stream>(
                std::move(payload.stream));
        this->wrapperSpan_ = std::move(payload.wrapperSpan);
    }
}

ConversationalStreamIterator::~ConversationalStreamIterator()
{
}

namespace
{
struct ConversationalPull {
    std::optional<std::string> row;
    std::error_code ec;
    std::optional<couchbase::core::error_context::conversational_query> ctx;
    std::optional<couchbase::core::operations::query_response::query_meta_data>
        meta;
    std::optional<couchbase::core::conversational_query::response_fields>
        fields;
};
} // namespace

Napi::Value ConversationalStreamIterator::jsNext(const Napi::CallbackInfo &info)
{
    auto env = info.Env();
    auto callbackJsFn = info[0].As<Napi::Function>();
    auto cookie = CallCookie(env, callbackJsFn, "cbConversationalStreamNext");

    auto handler = [state = this->state_, wrapperSpan = this->wrapperSpan_](
                       Napi::Env env, Napi::Function callback,
                       ConversationalPull pull) mutable {
        // Release the finished stream now; GC may run after the connection
        // has closed.
        if (!pull.row.has_value()) {
            state->stream.reset();
        }

        Napi::Value jsErr, jsRes;
        try {
            if (pull.ec) {
                auto ctx = pull.ctx.value_or(
                    couchbase::core::error_context::conversational_query{});
                ctx.base.ec = pull.ec;
                jsErr = cbpp_to_js(env, ctx, wrapperSpan);
                jsRes = env.Null();
            } else {
                jsErr = env.Null();
                auto resObj = Napi::Object::New(env);
                if (pull.row.has_value()) {
                    resObj.Set("row", cbpp_to_js(env, pull.row.value()));
                } else {
                    if (pull.meta.has_value()) {
                        resObj.Set(
                            "meta",
                            cbpp_to_js<couchbase::core::operations::
                                           query_response::query_meta_data>(
                                env, pull.meta.value()));
                    }
                    if (pull.fields.has_value()) {
                        resObj.Set(
                            "fields",
                            cbpp_to_js<couchbase::core::conversational_query::
                                           response_fields>(
                                env, pull.fields.value()));
                    }
                    resObj.Set("cpp_core_span",
                               cbpp_wrapper_span_to_js(env, wrapperSpan));
                }
                jsRes = resObj;
            }
        } catch (const Napi::Error &e) {
            jsErr = e.Value();
            jsRes = env.Null();
        }
        callback.Call({jsErr, jsRes});
    };

    auto stream = this->state_->stream;
    if (!stream) {
        cookie.invoke([handler = std::move(handler)](
                          Napi::Env env, Napi::Function callback) mutable {
            ConversationalPull pull{};
            pull.ec = couchbase::errc::common::request_canceled;
            handler(env, callback, std::move(pull));
        });
        return env.Null();
    }

    stream->next_row([cookie = std::move(cookie), handler = std::move(handler),
                      stream](std::optional<std::string> row,
                              std::error_code ec) mutable {
        ConversationalPull pull{};
        pull.row = std::move(row);
        pull.ec = ec;
        if (!pull.row.has_value()) {
            if (ec) {
                pull.ctx = stream->context();
            } else {
                pull.meta = stream->meta_data();
                pull.fields = stream->fields();
            }
        }
        cookie.invoke([handler = std::move(handler), pull = std::move(pull)](
                          Napi::Env env, Napi::Function callback) mutable {
            handler(env, callback, std::move(pull));
        });
    });

    return env.Null();
}

Napi::Value
ConversationalStreamIterator::jsCancel(const Napi::CallbackInfo &info)
{
    if (auto stream = std::move(this->state_->stream)) {
        stream->cancel();
    }
    return info.Env().Undefined();
}

} // namespace couchnode
