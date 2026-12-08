---
title: Logging
---

# Quick Start

The SDK has two kinds of logs:

- **Core logs** come from the SDK's native core, which handles connections, bootstrap, retries and timeouts. These are the logs Couchbase Support needs to diagnose a problem. Turn them on with the `CBPPLOGLEVEL` environment variable.
- **JavaScript logs** carry the threshold, orphan and metrics reports, and every `couchbase2://` log. Turn them on with the `CNLOGLEVEL` environment variable or the `logger` connect option.

To collect both at INFO level and above on the console:

```console
CBPPLOGLEVEL=info CNLOGLEVEL=info node your-app.js
```

> NOTE: The core logs do not go through the `logger` connect option yet. A future version of the SDK will route them there.

# Core Logging

The native core reads these environment variables once, when the SDK's native addon loads, so set them before starting the process.

| Variable | Meaning |
| --- | --- |
| `CBPPLOGLEVEL` | `trace`, `debug`, `info`, `warn`, `error` (or `err`), `critical`, or `off`, in any case. Unset, or any other value, logs nothing. |
| `CBPPLOGFILE` | Writes the core logs to this file instead of the console. |
| `CBPPENABLECONSOLE` | With `CBPPLOGFILE`, also writes the core logs to the console. |

# Logging-Not-Configured Warning

When the first cluster is created and SDK logging is not configured, the SDK emits a `CouchbaseWarning` with the code `CBJS_LOGGING_NOT_CONFIGURED`, once per process. Node prints it on standard error:

```console
(node:12345) [CBJS_LOGGING_NOT_CONFIGURED] CouchbaseWarning: Couchbase SDK logging is not configured, which limits what Couchbase Support can diagnose. ...
```

Over `couchbase://` and `couchbases://`, logging counts as configured when `CBPPLOGLEVEL` is set to a valid level, because the core logs carry most of what Support needs to diagnose an issue. A `logger` or `CNLOGLEVEL` alone does not prevent the warning; when one is set, the warning says that it does not receive the core logs. Over `couchbase2://`, which has no native core, a `logger` connect option or a valid `CNLOGLEVEL` prevents it.

An application that runs without SDK logs on purpose can silence the warning in any of these ways:

- Set `CBPPLOGLEVEL=off`.
- Run node with `--disable-warning=CBJS_LOGGING_NOT_CONFIGURED`.
- Set `NODE_NO_WARNINGS=1`, which silences every process warning.

# JavaScript Logging

## Environment Variable Configuration

The SDK checks the `CNLOGLEVEL` environment variable when creating a cluster. If it is set to a valid log level and no logger is explicitly provided, the SDK creates a console logger at that level.

### Valid Values

The following values are accepted (case-insensitive):

- `trace` - Most verbose, logs everything
- `debug` - Detailed debugging information
- `info` - General informational messages
- `warn` - Warning messages and above
- `error` - Error messages only (least verbose)

Invalid values are ignored, and the SDK defaults to no JavaScript logging.

# Log Levels

The SDK uses five standard log levels in ascending order of severity:

| Level | Value | Description              | When to Use                         |
| ----- | ----- | ------------------------ | ----------------------------------- |
| TRACE | 0     | Finest-grained debugging | Tracing code execution paths        |
| DEBUG | 1     | Detailed debugging info  | Debugging application issues        |
| INFO  | 2     | Informational messages   | Tracking application progress       |
| WARN  | 3     | Warning messages         | Potentially harmful situations      |
| ERROR | 4     | Error messages           | Errors allowing continued execution |

# Programmatic Console Logger

You can create a console logger programmatically using the `createConsoleLogger()` function.

## Basic Usage

### TypeScript:

```TypeScript
import { connect, createConsoleLogger, LogLevel } from 'couchbase'

const cluster = await connect('couchbase://localhost', {
  username: 'Administrator',
  password: 'password',
  logger: createConsoleLogger(LogLevel.INFO)
})
```

### JavaScript:

```JavaScript
const couchbase = require('couchbase')

const cluster = await couchbase.connect('couchbase://localhost', {
  username: 'Administrator',
  password: 'password',
  logger: couchbase.createConsoleLogger(couchbase.LogLevel.INFO)
})
```

## Logging Prefix

Add a prefix to all log messages for easier identification:

```TypeScript
import { connect, createConsoleLogger, LogLevel } from 'couchbase'

const logger = createConsoleLogger(LogLevel.DEBUG, '[Couchbase]')

const cluster = await connect('couchbase://localhost', {
  username: 'Administrator',
  password: 'password',
  logger: logger
})

logger.info('Connection established!')
```

Output:

```console
[Couchbase] Connection established!
```

# Log Redaction

Set `logRedaction` to wrap sensitive values in the SDK's log output in redaction tags, so that a log redaction tool can strip or hash them afterwards. The SDK does not remove anything itself.

```TypeScript
const cluster = await connect('couchbase://localhost', {
  username: 'Administrator',
  password: 'password',
  logger: createConsoleLogger(LogLevel.INFO),
  logRedaction: true,
})
```

The `log_redaction=true` connection string option does the same; `logRedaction` overrides it when both are given. Three tags are used:

| Tag | Category | Examples |
|---|---|---|
| `<ud>` | user data | document keys and values, usernames, query statements |
| `<md>` | metadata | bucket, scope, collection and index names |
| `<sd>` | system data | hostnames, IP addresses, ports |

A serialized report, such as the threshold logging and metrics reports, is tagged as a whole at the strictest category it may contain.

Redaction applies to the whole process. Once any cluster enables it, it stays enabled for the life of the process, so `logRedaction: false` on a later connection does not turn it off.

# Custom Logger Integration

The SDK uses a simple logging interface that makes it easy to integrate with popular logging libraries.

## Logger Interface

```TypeScript
interface Logger {
  trace?(message: string, ...args: any[]): void
  debug?(message: string, ...args: any[]): void
  info?(message: string, ...args: any[]): void
  warn?(message: string, ...args: any[]): void
  error?(message: string, ...args: any[]): void
}
```

All methods are optional. The SDK safely handles loggers that only implement a subset of methods.

## Simple Custom Logger

### TypeScript:
```TypeScript
class CustomLogger implements Logger {
  trace(msg: string, ...args: any[]): void {
    console.log('[TRACE]', msg, ...args)
  }

  debug(msg: string, ...args: any[]): void {
    console.log('[DEBUG]', msg, ...args)
  }

  info(msg: string, ...args: any[]): void {
    console.log('[INFO]', msg, ...args)
  }

  warn(msg: string, ...args: any[]): void {
    console.warn('[WARN]', msg, ...args)
  }

  error(msg: string, ...args: any[]): void {
    console.error('[ERROR]', msg, ...args)
  }
}

customLogger = new CustomLogger()

const cluster = await connect('couchbase://localhost', {
  username: 'Administrator',
  password: 'password',
  logger: customLogger
})
```
### JavaScript:
```JavaScript
const customLogger = {
    trace: (msg, ...args) => console.log('[TRACE]', msg, ...args),
    debug: (msg, ...args) => console.log('[DEBUG]', msg, ...args),
    info: (msg, ...args) => console.log('[INFO]', msg, ...args),
    warn: (msg, ...args) => console.warn('[WARN]', msg, ...args),
    error: (msg, ...args) => console.error('[ERROR]', msg, ...args)
}

const cluster = await connect('couchbase://localhost', {
  username: 'Administrator',
  password: 'password',
  logger: customLogger
})
```

## Integration with Pino

[Pino](https://github.com/pinojs/pino) is a fast, low-overhead logging library (`npm install pino`). Its API naturally matches the Couchbase Logger interface.

### Basic Integration

```TypeScript
import pino from 'pino'
import { connect } from 'couchbase'

const logger = pino({ level: 'info' })

const cluster = await connect('couchbase://localhost', {
  username: 'Administrator',
  password: 'password',
  logger: logger
})
```

### With Custom Configuration

```TypeScript
import pino from 'pino'
import { connect } from 'couchbase'

const logger = pino({
  level: 'debug',
  formatters: {
    level: (label) => {
      return { level: label }
    }
  },
  transport: {
    target: 'pino-pretty', // need the pino-pretty package
    options: {
      colorize: true,
      translateTime: 'SYS:standard'
    }
  }
})

const cluster = await connect('couchbase://localhost', {
  username: 'Administrator',
  password: 'password',
  logger: logger
})
```

### Child Logger with Context

```TypeScript
import pino from 'pino'
import { connect } from 'couchbase'

const baseLogger = pino({ level: 'info' })
const couchbaseLogger = baseLogger.child({ component: 'couchbase' })

const cluster = await connect('couchbase://localhost', {
  username: 'Administrator',
  password: 'password',
  logger: couchbaseLogger
})
```

## Integration with Winston

[Winston](https://github.com/winstonjs/winston) is a versatile logging library with support for multiple transports (`npm install winston`). Its API also matches the Couchbase Logger interface.

### Basic Integration

```TypeScript
import winston from 'winston'
import { connect } from 'couchbase'

const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json()
  ),
  transports: [
    new winston.transports.Console()
  ]
})

const cluster = await connect('couchbase://localhost', {
  username: 'Administrator',
  password: 'password',
  logger: logger
})
```

### With Multiple Transports

```TypeScript
import winston from 'winston'
import { connect } from 'couchbase'

const logger = winston.createLogger({
  level: 'debug',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  transports: [
    // Write all logs to console
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.simple()
      )
    }),
    // Write all logs to a file
    new winston.transports.File({
      filename: 'couchbase.log',
      level: 'info'
    }),
    // Write error logs to a separate file
    new winston.transports.File({
      filename: 'couchbase-error.log',
      level: 'error'
    })
  ]
})

const cluster = await connect('couchbase://localhost', {
  username: 'Administrator',
  password: 'password',
  logger: logger
})
```

## Integration with Debug Package

The [debug](https://www.npmjs.com/package/debug) package uses a different API pattern, but you can create a simple adapter.

### Basic Integration

```TypeScript
import createDebug from 'debug'
import { connect, Logger } from 'couchbase'

const debugLogger = createDebug('couchbase')

// Create an adapter that implements the Logger interface
class CustomLogger implements Logger {
  trace(msg: string, ...args: any[]): void {
    debugLogger('[TRACE]', msg, ...args)
  }

  debug(msg: string, ...args: any[]): void {
    debugLogger('[DEBUG]', msg, ...args)
  }

  info(msg: string, ...args: any[]): void {
    debugLogger('[INFO]', msg, ...args)
  }

  warn(msg: string, ...args: any[]): void {
    debugLogger('[WARN]', msg, ...args)
  }

  error(msg: string, ...args: any[]): void {
    debugLogger('[ERROR]', msg, ...args)
  }
}

const logger = new CustomLogger()

const cluster = await connect('couchbase://localhost', {
  username: 'Administrator',
  password: 'password',
  logger: logger
})
```

To enable debug output, set the `DEBUG` environment variable:

```console
DEBUG=couchbase node your-app.js
```

### With Separate Debug Instances per Level

```TypeScript
import createDebug from 'debug'
import { connect, Logger } from 'couchbase'

// Create separate debug instances for each log level
const debugTrace = createDebug('couchbase:trace')
const debugDebug = createDebug('couchbase:debug')
const debugInfo = createDebug('couchbase:info')
const debugWarn = createDebug('couchbase:warn')
const debugError = createDebug('couchbase:error')

class CustomLogger implements Logger {
  trace(msg: string, ...args: any[]): void {
    debugTrace(msg, ...args)
  }

  debug(msg: string, ...args: any[]): void {
    debugDebug(msg, ...args)
  }

  info(msg: string, ...args: any[]): void {
    debugInfo(msg, ...args)
  }

  warn(msg: string, ...args: any[]): void {
    debugWarn(msg, ...args)
  }

  error(msg: string, ...args: any[]): void {
    debugError(msg, ...args)
  }
}

const logger = new CustomLogger()

const cluster = await connect('couchbase://localhost', {
  username: 'Administrator',
  password: 'password',
  logger: logger
})
```

Enable specific log levels with wildcards:

```console
# Only errors and warnings
DEBUG=couchbase:error,couchbase:warn node your-app.js

# All levels
DEBUG=couchbase:* node your-app.js

# Everything except trace
DEBUG=couchbase:*,-couchbase:trace node your-app.js
```
