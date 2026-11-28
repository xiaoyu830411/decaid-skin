import type { WorkflowPatch } from '../decaid/client'
import type { Logger } from '../logging/logger'

export type SyncState = 'syncing' | 'ready' | 'error'

interface SyncRequest {
  patch: WorkflowPatch
  drinkId: string
  profileId: string
  generation: number
}

interface WorkflowSyncControllerOptions {
  putWorkflow: (patch: WorkflowPatch) => Promise<void>
  onState: (state: SyncState) => void
  logger: Logger
  debounceMs?: number
}

export class WorkflowSyncController {
  private readonly putWorkflow: WorkflowSyncControllerOptions['putWorkflow']
  private readonly onState: WorkflowSyncControllerOptions['onState']
  private readonly logger: Logger
  private readonly debounceMs: number
  private timer: ReturnType<typeof setTimeout> | null = null
  private generation = 0
  private inFlight = false
  private pending: SyncRequest | null = null
  private disposed = false

  constructor(options: WorkflowSyncControllerOptions) {
    this.putWorkflow = options.putWorkflow
    this.onState = options.onState
    this.logger = options.logger
    this.debounceMs = options.debounceMs ?? 350
  }

  schedule(request: Omit<SyncRequest, 'generation'>): void {
    if (this.disposed) return
    this.generation += 1
    const generation = this.generation
    this.pending = null
    if (this.timer !== null) clearTimeout(this.timer)
    this.onState('syncing')
    this.timer = setTimeout(() => {
      this.timer = null
      this.enqueue({ ...request, generation })
    }, this.debounceMs)
  }

  cancel(): void {
    if (this.disposed) return
    this.generation += 1
    this.pending = null
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
  }

  fail(): void {
    if (this.disposed) return
    this.cancel()
    this.onState('error')
  }

  dispose(): void {
    if (this.disposed) return
    this.cancel()
    this.disposed = true
  }

  private enqueue(request: SyncRequest): void {
    if (this.disposed || request.generation !== this.generation) return
    if (this.inFlight) {
      this.pending = request
      return
    }
    void this.send(request)
  }

  private async send(request: SyncRequest): Promise<void> {
    this.inFlight = true
    let failed = false
    try {
      await this.putWorkflow(request.patch)
    } catch (error) {
      failed = true
      this.logger.error('sync drink workflow failed', {
        drinkId: request.drinkId,
        profileId: request.profileId,
        error: String(error),
      })
    } finally {
      this.inFlight = false
    }
    if (this.disposed) return

    const next = this.pending
    this.pending = null
    if (next) {
      void this.send(next)
      return
    }
    if (request.generation === this.generation) {
      this.onState(failed ? 'error' : 'ready')
    }
  }
}
