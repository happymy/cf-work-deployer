import { LogEntry } from './types'

export class Logger {
  private encoder = new TextEncoder()
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null

  setWriter(writer: WritableStreamDefaultWriter<Uint8Array>) {
    this.writer = writer
  }

  private send(entry: LogEntry) {
    if (this.writer) {
      this.writer.write(this.encoder.encode(JSON.stringify(entry) + '\n')).catch(() => {})
    }
  }

  info(message: string) { this.send({ type: 'info', message }) }
  success(message: string) { this.send({ type: 'success', message }) }
  error(message: string) { this.send({ type: 'error', message }) }
  complete(payload: Record<string, unknown>) { this.send({ type: 'complete', payload }) }
}
