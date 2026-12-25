/**
 * Small GDB/MI 2 reader and tokenised command client.
 * Covers the result records used by the GD32 debug panel; it is not a general
 * replacement for GDB's own test-suite parser.
 */

function decodeMiString(input, start) {
  let value = ''
  let index = start + 1
  while (index < input.length) {
    const char = input[index++]
    if (char === '"') return { value, next: index }
    if (char !== '\\') { value += char; continue }
    if (index >= input.length) break
    const escaped = input[index++]
    switch (escaped) {
      case 'n': value += '\n'; break
      case 'r': value += '\r'; break
      case 't': value += '\t'; break
      case 'b': value += '\b'; break
      case 'f': value += '\f'; break
      case 'v': value += '\v'; break
      case 'a': value += '\x07'; break
      case 'e': case 'E': value += '\x1b'; break
      case '\\': value += '\\'; break
      case '"': value += '"'; break
      case "'": value += "'"; break
      case 'x': {
        const match = /^[0-9a-fA-F]{1,2}/.exec(input.slice(index))
        if (match) {
          value += String.fromCharCode(parseInt(match[0], 16))
          index += match[0].length
        } else value += 'x'
        break
      }
      default: {
        if (/[0-7]/.test(escaped)) {
          let digits = escaped
          while (digits.length < 3 && /[0-7]/.test(input[index] || '')) digits += input[index++]
          value += String.fromCharCode(parseInt(digits, 8))
        } else value += escaped
      }
    }
  }
  return { value, next: index }
}

function skipSpaces(input, index) {
  while (index < input.length && /\s/.test(input[index])) index++
  return index
}

function parseBare(input, start) {
  let index = start
  while (index < input.length && !/[\s,}\]]/.test(input[index])) index++
  return { value: input.slice(start, index), next: index }
}

function parseValue(input, start) {
  const index = skipSpaces(input, start)
  const char = input[index]
  if (char === '"') return decodeMiString(input, index)
  if (char === '{') return parseTuple(input, index)
  if (char === '[') return parseList(input, index)
  return parseBare(input, index)
}

function parseTuple(input, start) {
  const value = {}
  let index = start + 1
  while (index < input.length) {
    index = skipSpaces(input, index)
    if (input[index] === '}') return { value, next: index + 1 }
    const keyStart = index
    while (index < input.length && /[A-Za-z0-9_-]/.test(input[index])) index++
    const key = input.slice(keyStart, index)
    index = skipSpaces(input, index)
    if (input[index] !== '=' || key === '') return { value, next: index }
    const parsed = parseValue(input, index + 1)
    value[key] = parsed.value
    index = skipSpaces(input, parsed.next)
    if (input[index] === ',') index++
  }
  return { value, next: index }
}

function parseList(input, start) {
  const value = []
  let index = start + 1
  while (index < input.length) {
    index = skipSpaces(input, index)
    if (input[index] === ']') return { value, next: index + 1 }
    // GDB/MI lists can carry named elements such as
    // stack=[frame={level="0",...},frame={level="1",...}].
    const saved = index
    while (index < input.length && /[A-Za-z0-9_-]/.test(input[index])) index++
    const key = input.slice(saved, index)
    index = skipSpaces(input, index)
    if (key !== '' && input[index] === '=') {
      const named = parseValue(input, index + 1)
      value.push({ [key]: named.value })
      index = skipSpaces(input, named.next)
    } else {
      const parsed = parseValue(input, saved)
      value.push(parsed.value)
      index = skipSpaces(input, parsed.next)
    }
    if (input[index] === ',') index++
  }
  return { value, next: index }
}

function parseAssignments(input, start) {
  const value = {}
  let index = start
  while (index < input.length) {
    index = skipSpaces(input, index)
    if (index >= input.length) break
    if (input[index] === ',') { index++; continue }
    const keyStart = index
    while (index < input.length && /[A-Za-z0-9_-]/.test(input[index])) index++
    const key = input.slice(keyStart, index)
    index = skipSpaces(input, index)
    if (key === '' || input[index] !== '=') break
    const parsed = parseValue(input, index + 1)
    value[key] = parsed.value
    index = parsed.next
  }
  return value
}

/** Parse one complete GDB/MI output line. Malformed or plain prompt lines yield null/prompt. */
function parseMiLine(rawLine) {
  let line = String(rawLine || '').replace(/\r$/, '')
  if (line.startsWith('(gdb)')) {
    line = line.slice(5).trimStart()
    if (!line) return { type: 'prompt' }
  }
  if (!line) return null
  let token = null
  const tokenMatch = /^\d+/.exec(line)
  if (tokenMatch) {
    token = Number(tokenMatch[0])
    line = line.slice(tokenMatch[0].length)
  }
  const sigil = line[0]
  const body = line.slice(1)
  if (sigil === '^' || sigil === '*' || sigil === '+' || sigil === '=') {
    const comma = body.indexOf(',')
    const recordClass = comma === -1 ? body : body.slice(0, comma)
    const results = comma === -1 ? {} : parseAssignments(body, comma + 1)
    return {
      type: sigil === '^' ? 'result' : sigil === '*' ? 'exec' : sigil === '+' ? 'status' : 'notify',
      token, class: recordClass, results, raw: rawLine,
    }
  }
  if (sigil === '~' || sigil === '@' || sigil === '&') {
    const parsed = parseValue(body, 0)
    return {
      type: sigil === '~' ? 'console' : sigil === '@' ? 'target' : 'log',
      token, text: typeof parsed.value === 'string' ? parsed.value : body, raw: rawLine,
    }
  }
  return { type: 'raw', token, text: line, raw: rawLine }
}

/** Tokenised MI connection used by DebugManager. */
class GdbMiClient {
  constructor(child, handlers = {}) {
    this.child = child
    this.handlers = handlers
    this.nextToken = 1
    this.pending = new Map()
    this.buffer = ''
    this.closed = false
    this.exitInfo = null
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', chunk => this.feed(chunk))
    child.stderr.on('data', chunk => this.handlers.onStderr?.(chunk))
    child.once('error', error => this.handleExit(null, null, error))
    child.once('close', (code, signal) => this.handleExit(code, signal, null))
  }

  feed(chunk) {
    this.buffer += chunk
    let newline
    while ((newline = this.buffer.indexOf('\n')) !== -1) {
      const line = this.buffer.slice(0, newline)
      this.buffer = this.buffer.slice(newline + 1)
      this.handleLine(line)
    }
  }

  handleLine(line) {
    const record = parseMiLine(line)
    if (!record) return
    if (record.type === 'result' && record.token !== null) {
      const pending = this.pending.get(record.token)
      if (pending) {
        clearTimeout(pending.timer)
        this.pending.delete(record.token)
        if (record.class === 'error') {
          const error = new Error(record.results.msg || `GDB rejected: ${pending.command}`)
          error.gdbCommand = pending.command
          error.gdbResults = record.results
          pending.reject(error)
        } else pending.resolve(record)
        return
      }
    }
    try { this.handlers.onRecord?.(record) } catch (error) { this.handlers.onHandlerError?.(error) }
  }

  send(command, { timeoutMs = 20000 } = {}) {
    if (this.closed) return Promise.reject(new Error('GDB is no longer running.'))
    const token = this.nextToken++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(token)
        reject(new Error(`Timed out waiting for GDB command: ${command}`))
      }, timeoutMs)
      this.pending.set(token, { resolve, reject, timer, command })
      try {
        this.child.stdin.write(`${token}${command}\n`)
      } catch (error) {
        clearTimeout(timer)
        this.pending.delete(token)
        reject(error)
      }
    })
  }

  handleExit(code, signal, error) {
    if (this.closed) return
    this.closed = true
    this.exitInfo = { code, signal, error }
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer)
      pending.reject(error || new Error(`GDB exited${code === null ? '' : ` with code ${code}`}.`))
    }
    this.pending.clear()
    try { this.handlers.onExit?.(this.exitInfo) } catch (handlerError) { this.handlers.onHandlerError?.(handlerError) }
  }
}

module.exports = { parseMiLine, GdbMiClient };
