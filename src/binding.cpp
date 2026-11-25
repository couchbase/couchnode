#include "addondata.hpp"
#include "cas.hpp"
#include "connection.hpp"
#include "constants.hpp"
#include "conversational_stream_iterator.hpp"
#include "mutationtoken.hpp"
#include "query_stream_iterator.hpp"
#include "scan_iterator.hpp"
#include "transaction.hpp"
#include "transactions.hpp"
#include <algorithm>
#include <cctype>
#include <core/logger/configuration.hxx>
#include <core/logger/logger.hxx>
#include <core/meta/version.hxx>
#include <napi.h>

namespace couchnode
{

Napi::Value enable_protocol_logger(const Napi::CallbackInfo &info)
{
    try {
        auto filename = info[0].ToString().Utf8Value();
        couchbase::core::logger::configuration configuration{};
        configuration.filename = filename;
        couchbase::core::logger::create_protocol_logger(configuration);
    } catch (...) {
        return Napi::Error::New(info.Env(), "Unexpected C++ error").Value();
    }
    return info.Env().Null();
}

Napi::Value shutdown_logger(const Napi::CallbackInfo &info)
{
    try {
        couchbase::core::logger::shutdown();
    } catch (...) {
        return Napi::Error::New(info.Env(), "Unexpected C++ error").Value();
    }
    return info.Env().Null();
}

Napi::Value is_log_redaction_enabled(const Napi::CallbackInfo &info)
{
    return Napi::Boolean::New(
        info.Env(), couchbase::core::logger::is_log_redaction_enabled());
}

Napi::Object Init(Napi::Env env, Napi::Object exports)
{
    auto cbppLogLevel = couchbase::core::logger::level::off;
    // "unset" also covers an unrecognized value, which leaves the core silent.
    const char *coreLoggerState = "unset";
    {
        const char *logLevelCstr = getenv("CBPPLOGLEVEL");
        if (logLevelCstr) {
            std::string logLevelStr = logLevelCstr;
            const auto first = logLevelStr.find_first_not_of(" \t\r\n");
            const auto last = logLevelStr.find_last_not_of(" \t\r\n");
            logLevelStr = first == std::string::npos
                              ? std::string{}
                              : logLevelStr.substr(first, last - first + 1);
            std::transform(logLevelStr.begin(), logLevelStr.end(),
                           logLevelStr.begin(),
                           [](unsigned char c) { return std::tolower(c); });
            coreLoggerState = "enabled";
            if (logLevelStr == "off") {
                coreLoggerState = "disabled";
            } else if (logLevelStr == "trace") {
                cbppLogLevel = couchbase::core::logger::level::trace;
            } else if (logLevelStr == "debug") {
                cbppLogLevel = couchbase::core::logger::level::debug;
            } else if (logLevelStr == "info") {
                cbppLogLevel = couchbase::core::logger::level::info;
            } else if (logLevelStr == "warn") {
                cbppLogLevel = couchbase::core::logger::level::warn;
            } else if (logLevelStr == "err" || logLevelStr == "error") {
                cbppLogLevel = couchbase::core::logger::level::err;
            } else if (logLevelStr == "critical") {
                cbppLogLevel = couchbase::core::logger::level::critical;
            } else {
                coreLoggerState = "unset";
            }
        }
    }

    if (cbppLogLevel != couchbase::core::logger::level::off) {
        const char *logFileCstr = getenv("CBPPLOGFILE");
        if (logFileCstr) {
            std::string logFileStr = logFileCstr;
            couchbase::core::logger::configuration configuration{};
            configuration.filename = logFileStr;
            configuration.log_level = cbppLogLevel;
            const char *enableConsoleLoggingCstr = getenv("CBPPENABLECONSOLE");
            configuration.console = enableConsoleLoggingCstr != nullptr;
            couchbase::core::logger::create_file_logger(configuration);

        } else {
            couchbase::core::logger::create_console_logger();
            couchbase::core::logger::set_log_levels(cbppLogLevel);
        }
    }

    AddonData::Init(env, exports);
    Constants::Init(env, exports);
    Cas::Init(env, exports);
    MutationToken::Init(env, exports);
    Connection::Init(env, exports);
    Transactions::Init(env, exports);
    Transaction::Init(env, exports);
    ScanIterator::Init(env, exports);
    QueryStreamIterator::Init(env, exports);
    ConversationalStreamIterator::Init(env, exports);

    exports.Set(Napi::String::New(env, "cbppVersion"),
                Napi::String::New(env, "1.0.0-beta"));
    exports.Set(
        Napi::String::New(env, "cbppMetadata"),
        Napi::String::New(env, couchbase::core::meta::sdk_build_info_json()));
    exports.Set(Napi::String::New(env, "coreLoggerState"),
                Napi::String::New(env, coreLoggerState));
    exports.Set(Napi::String::New(env, "enableProtocolLogger"),
                Napi::Function::New<enable_protocol_logger>(env));
    exports.Set(Napi::String::New(env, "shutdownLogger"),
                Napi::Function::New<shutdown_logger>(env));
    exports.Set(Napi::String::New(env, "isLogRedactionEnabled"),
                Napi::Function::New<is_log_redaction_enabled>(env));
    return exports;
}

} // namespace couchnode

Napi::Object Init(Napi::Env env, Napi::Object exports)
{
    return couchnode::Init(env, exports);
}
NODE_API_MODULE(couchbase_impl, Init)
