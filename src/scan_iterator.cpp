#include "scan_iterator.hpp"
#include "connection.hpp"
#include "jstocbpp.hpp"
#include <core/platform/base64.h>
#include <core/tracing/attribute_helpers.hxx>
#include <core/tracing/constants.hxx>
#include <couchbase/error_codes.hxx>

namespace couchnode
{

std::shared_ptr<couchbase::core::range_scan_span_tracker>
createRangeScanSpanTracker(
    Napi::Env env,
    std::shared_ptr<couchbase::core::tracing::wrapper_sdk_span> span,
    const RangeScanType &scanType, bool idsOnly, std::size_t numPartitions,
    const std::pair<std::optional<std::string>, std::optional<std::string>>
        &clusterLabels,
    Napi::Function spanCallback)
{
    // Set as the C++ SDK's collection::scan() sets them. The core passes none
    // of them to its children.
    namespace attrs = couchbase::core::tracing::attributes::range_scan;
    couchbase::core::tracing::add_bool_tag(span, attrs::without_content,
                                           idsOnly);
    if (const auto range = couchbase::core::resolve_range(scanType);
        range.has_value()) {
        span->add_tag(attrs::scan_type, "range");
        span->add_tag(attrs::from_term,
                      couchbase::core::base64::encode(range->first.term));
        span->add_tag(attrs::to_term,
                      couchbase::core::base64::encode(range->second.term));
    } else if (const auto *sampling =
                   std::get_if<couchbase::core::sampling_scan>(&scanType);
               sampling != nullptr) {
        span->add_tag(attrs::scan_type, "sampling");
        span->add_tag(attrs::limit,
                      static_cast<std::uint64_t>(sampling->limit));
        if (sampling->seed.has_value()) {
            span->add_tag(attrs::seed, sampling->seed.value());
        }
    }
    span->add_tag(attrs::num_partitions,
                  static_cast<std::uint64_t>(numPartitions));
    if (clusterLabels.first.has_value()) {
        span->add_tag("cluster_name", clusterLabels.first.value());
    }
    if (clusterLabels.second.has_value()) {
        span->add_tag("cluster_uuid", clusterLabels.second.value());
    }

    return std::make_shared<couchbase::core::range_scan_span_tracker>(
        [span = std::move(span),
         cookie = CallCookie(env, spanCallback, "cbRangeScanSpan")](
            std::error_code /* ec */) mutable {
            span->end();
            cookie.invoke([span](Napi::Env env, Napi::Function callback) {
                // Unlike cbpp_wrapper_span_to_js, keeps the attributes of a
                // span without children.
                auto spanObj = Napi::Object::New(env);
                auto jsAttributesObj = Napi::Object::New(env);
                for (const auto &[key, value] : span->uint_tags()) {
                    jsAttributesObj.Set(key, cbpp_to_js(env, value));
                }
                for (const auto &[key, value] : span->string_tags()) {
                    jsAttributesObj.Set(key, cbpp_to_js(env, value));
                }
                for (const auto &[key, value] : span->bool_tags()) {
                    jsAttributesObj.Set(key, cbpp_to_js(env, value));
                }
                spanObj.Set("attributes", jsAttributesObj);
                spanObj.Set("children",
                            cbpp_to_js<std::vector<std::shared_ptr<
                                couchbase::core::tracing::wrapper_sdk_span>>>(
                                env, span->children()));
                callback.Call({env.Null(), spanObj});
            });
        });
}

void ScanIterator::Init(Napi::Env env, Napi::Object exports)
{
    Napi::Function func = DefineClass(
        env, "ScanIterator",
        {
            InstanceMethod<&ScanIterator::jsNext>("next"),
            InstanceMethod<&ScanIterator::jsCancel>("cancel"),
            InstanceAccessor<&ScanIterator::jsCancelled>("cancelled"),
            InstanceMethod<&ScanIterator::jsEndSpan>("endSpan"),
        });

    constructor(env) = Napi::Persistent(func);
    exports.Set("ScanIterator", func);
}

ScanIterator::ScanIterator(const Napi::CallbackInfo &info)
    : Napi::ObjectWrap<ScanIterator>(info)
{
    if (info.Length() > 0) {
        auto payload = info[0].As<const Napi::External<ScanPayload>>().Data();
        this->result_ = std::make_shared<couchbase::core::scan_result>(
            std::move(payload->result));
        this->spanTracker_ = std::move(payload->spanTracker);
    }
}

ScanIterator::~ScanIterator()
{
    // An iterator collected before the SDK ended its span was abandoned. The
    // tracker ignores this when the span has already been ended.
    if (this->spanTracker_) {
        this->spanTracker_->finish(couchbase::errc::common::request_canceled);
    }
}

Napi::Value ScanIterator::jsNext(const Napi::CallbackInfo &info)
{
    auto env = info.Env();
    auto callbackJsFn = info[0].As<Napi::Function>();
    auto cookie = CallCookie(env, callbackJsFn, "cbRangeScanNext");

    auto handler = [](Napi::Env env, Napi::Function callback,
                      couchbase::core::range_scan_item resp,
                      std::error_code ec) mutable {
        Napi::Value jsErr, jsRes;
        if (ec && ec == couchbase::errc::key_value::range_scan_completed) {
            jsErr = env.Null();
            jsRes = env.Undefined();
        } else {
            try {
                jsErr = cbpp_to_js(env, ec);
                jsRes = cbpp_to_js(env, resp);
            } catch (const Napi::Error &e) {
                jsErr = e.Value();
                jsRes = env.Null();
            }
        }
        callback.Call({jsErr, jsRes});
    };

    this->result_->next(
        [cookie = std::move(cookie), handler = std::move(handler)](
            couchbase::core::range_scan_item resp, std::error_code ec) mutable {
            cookie.invoke([handler = std::move(handler), resp = std::move(resp),
                           ec = std::move(ec)](
                              Napi::Env env, Napi::Function callback) mutable {
                handler(env, callback, std::move(resp), std::move(ec));
            });
        });

    return env.Null();
}

Napi::Value ScanIterator::jsCancel(const Napi::CallbackInfo &info)
{
    auto env = info.Env();
    this->result_->cancel();
    return Napi::Boolean::New(env, this->result_->is_cancelled());
}

// Called once the SDK is done with the scan. The span ends later, once the
// last range_scan_partition span has closed.
Napi::Value ScanIterator::jsEndSpan(const Napi::CallbackInfo &info)
{
    if (this->spanTracker_) {
        this->spanTracker_->finish({});
    }
    return info.Env().Null();
}

Napi::Value ScanIterator::jsCancelled(const Napi::CallbackInfo &info)
{
    auto env = info.Env();
    return Napi::Boolean::New(env, this->result_->is_cancelled());
}

} // namespace couchnode
