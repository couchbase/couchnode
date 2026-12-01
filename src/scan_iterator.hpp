#pragma once
#include "addondata.hpp"
#include "napi.h"
#include <core/range_scan_options.hxx>
#include <core/range_scan_orchestrator_options.hxx>
#include <core/scan_result.hxx>
#include <core/tracing/wrapper_sdk_tracer.hxx>
#include <cstddef>
#include <memory>
#include <optional>
#include <string>
#include <utility>
#include <variant>

namespace couchnode
{

using RangeScanType =
    std::variant<std::monostate, couchbase::core::range_scan,
                 couchbase::core::prefix_scan, couchbase::core::sampling_scan>;

// Sets the RFC 73 attributes on the range_scan span and returns the tracker
// that ends it. The tracker ends the span once the SDK has finished the scan
// and no range_scan_partition span is open, which can be after the last item,
// and hands it to spanCallback. It may run on an IO thread.
std::shared_ptr<couchbase::core::range_scan_span_tracker>
createRangeScanSpanTracker(
    Napi::Env env,
    std::shared_ptr<couchbase::core::tracing::wrapper_sdk_span> span,
    const RangeScanType &scanType, bool idsOnly, std::size_t numPartitions,
    const std::pair<std::optional<std::string>, std::optional<std::string>>
        &clusterLabels,
    Napi::Function spanCallback);

struct ScanPayload {
    couchbase::core::scan_result result;
    // Null when the scan is not traced.
    std::shared_ptr<couchbase::core::range_scan_span_tracker> spanTracker;
};

class ScanIterator : public Napi::ObjectWrap<ScanIterator>
{
public:
    static Napi::FunctionReference &constructor(Napi::Env env)
    {
        return AddonData::fromEnv(env)->_scanIteratorCtor;
    }

    static void Init(Napi::Env env, Napi::Object exports);

    ScanIterator(const Napi::CallbackInfo &info);
    ~ScanIterator();

    Napi::Value jsNext(const Napi::CallbackInfo &info);
    Napi::Value jsCancel(const Napi::CallbackInfo &info);
    Napi::Value jsCancelled(const Napi::CallbackInfo &info);
    Napi::Value jsEndSpan(const Napi::CallbackInfo &info);

private:
    std::shared_ptr<couchbase::core::scan_result> result_;
    std::shared_ptr<couchbase::core::range_scan_span_tracker> spanTracker_;
};

} // namespace couchnode
