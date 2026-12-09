/**
 * Application-level simulation controller coordinating the authoritative
 * SimulationEngine, fixed-timestep real-time execution loop, renderer sync,
 * and throttled React UI updates (ARCHITECTURE.md §7.2, §7.3, §10.4, §11).
 */

import type {
  EntitySelection,
  SimulationSeed,
  SimulationSnapshot,
  SimulationSpeed,
  StatisticsSnapshot,
} from '../shared/types.ts';
import {
  createSimulationEngine,
  DEFAULT_SIMULATION_SEED,
  type SimulationEngine,
} from '../simulation/core/index.ts';

/** Minimal renderer contract required by the controller (implemented by SimulationRenderer). */
export interface SimulationRendererAdapter {
  sync(snapshot: SimulationSnapshot): void;
  setSelectedEntity(selection: EntitySelection | null): void;
  render(): void;
  reset(snapshot: SimulationSnapshot): void;
  dispose(): void;
}

/** Immutable UI view-model emitted by SimulationController to React. */
export interface SimulationControllerUiState {
  readonly snapshot: SimulationSnapshot;
  readonly history: readonly StatisticsSnapshot[];
  readonly latestStatistics: StatisticsSnapshot | null;
  readonly isRunning: boolean;
  readonly speed: SimulationSpeed;
  readonly selectedEntity: EntitySelection | null;
}

export interface SimulationControllerOptions {
  readonly engine?: SimulationEngine;
  readonly initialSeed?: SimulationSeed;
  readonly initialRunning?: boolean;
  readonly initialSpeed?: SimulationSpeed;
  readonly maxFrameDeltaSeconds?: number;
  readonly maxStepBudgetMs?: number;
  readonly uiRefreshIntervalMs?: number;
  readonly now?: () => number;
  readonly requestFrame?: (cb: (timestampMs: number) => void) => number;
  readonly cancelFrame?: (handle: number) => void;
  readonly generateRandomSeed?: () => SimulationSeed;
}

const DEFAULT_MAX_FRAME_DELTA_SECONDS = 0.1;
const DEFAULT_MAX_STEP_BUDGET_MS = 20;
const DEFAULT_UI_REFRESH_INTERVAL_MS = 125;

function defaultNow(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function defaultGenerateRandomSeed(previousSeed: SimulationSeed): number {
  let candidate = Math.floor(Math.random() * 999_999_999) + 1;
  if (candidate === previousSeed) {
    candidate = (candidate % 999_999_999) + 1;
  }
  return candidate;
}

export class SimulationController {
  readonly engine: SimulationEngine;

  private renderer: SimulationRendererAdapter | null = null;
  private isRunning: boolean;
  private speed: SimulationSpeed;
  private selectedEntity: EntitySelection | null = null;
  private accumulatorSeconds = 0;
  private rafHandle: number | null = null;
  private lastFrameTimestampMs: number | null = null;
  private lastUiNotifyMs = Number.NEGATIVE_INFINITY;
  private lastKnownHistoryLength = 0;
  private disposed = false;
  private uiState: SimulationControllerUiState;

  private readonly maxFrameDeltaSeconds: number;
  private readonly maxStepBudgetMs: number;
  private readonly uiRefreshIntervalMs: number;
  private readonly now: () => number;
  private readonly requestFrame: (cb: (timestampMs: number) => void) => number;
  private readonly cancelFrame: (handle: number) => void;
  private readonly generateRandomSeed: (previousSeed: SimulationSeed) => SimulationSeed;
  private readonly listeners = new Set<() => void>();

  constructor(options: SimulationControllerOptions = {}) {
    this.engine =
      options.engine ??
      createSimulationEngine(undefined, {
        seed: options.initialSeed ?? DEFAULT_SIMULATION_SEED,
      });

    this.isRunning = options.initialRunning ?? true;
    this.speed = options.initialSpeed ?? 1;
    this.maxFrameDeltaSeconds =
      options.maxFrameDeltaSeconds ?? DEFAULT_MAX_FRAME_DELTA_SECONDS;
    this.maxStepBudgetMs = options.maxStepBudgetMs ?? DEFAULT_MAX_STEP_BUDGET_MS;
    this.uiRefreshIntervalMs =
      options.uiRefreshIntervalMs ?? DEFAULT_UI_REFRESH_INTERVAL_MS;
    this.now = options.now ?? defaultNow;
    this.requestFrame =
      options.requestFrame ??
      ((cb) => {
        if (typeof requestAnimationFrame === 'function') {
          return requestAnimationFrame(cb);
        }
        return Number(setTimeout(() => cb(this.now()), 16));
      });
    this.cancelFrame =
      options.cancelFrame ??
      ((handle) => {
        if (typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(handle);
        } else {
          clearTimeout(handle);
        }
      });
    this.generateRandomSeed = options.generateRandomSeed ?? defaultGenerateRandomSeed;

    this.lastKnownHistoryLength = this.engine.getStatisticsHistory().length;
    this.uiState = this.buildUiState();
  }

  private buildUiState(): SimulationControllerUiState {
    const snapshot = this.engine.getSnapshot();
    const history = this.engine.getStatisticsHistory();
    const latestStatistics = this.engine.getLatestStatistics();
    return Object.freeze({
      snapshot,
      history,
      latestStatistics,
      isRunning: this.isRunning,
      speed: this.speed,
      selectedEntity: this.selectedEntity,
    });
  }

  private emitUiUpdate(timestampMs?: number): void {
    this.lastKnownHistoryLength = this.engine.getStatisticsHistory().length;
    this.uiState = this.buildUiState();
    if (timestampMs !== undefined) {
      this.lastUiNotifyMs = timestampMs;
    }
    for (const listener of this.listeners) {
      listener();
    }
  }

  getUiState(): SimulationControllerUiState {
    return this.uiState;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  isLoopActive(): boolean {
    return this.rafHandle !== null;
  }

  attachRenderer(renderer: SimulationRendererAdapter | null): void {
    if (this.disposed) {
      return;
    }
    this.renderer = renderer;
    if (renderer !== null) {
      renderer.sync(this.engine.getSnapshot());
      renderer.setSelectedEntity(this.selectedEntity);
      renderer.render();
    }
  }

  startLoop(): void {
    if (this.disposed || this.rafHandle !== null) {
      return;
    }
    this.lastFrameTimestampMs = null;
    const onFrame = (timestampMs: number) => {
      if (this.disposed) {
        this.rafHandle = null;
        return;
      }
      this.rafHandle = null;
      this.tickFrame(timestampMs);
      if (!this.disposed) {
        this.rafHandle = this.requestFrame(onFrame);
      }
    };
    this.rafHandle = this.requestFrame(onFrame);
  }

  stopLoop(): void {
    if (this.rafHandle !== null) {
      this.cancelFrame(this.rafHandle);
      this.rafHandle = null;
    }
    this.lastFrameTimestampMs = null;
  }

  /**
   * Advances one animation frame: accumulates real time * speed, runs exact
   * fixed-timestep engine steps within the per-frame CPU budget, synchronizes
   * and renders the 3D scene, and throttles React UI notifications.
   */
  tickFrame(timestampMs: number): number {
    if (this.disposed) {
      return 0;
    }

    let dtSeconds = 0;
    if (this.lastFrameTimestampMs !== null) {
      const rawDeltaSeconds = (timestampMs - this.lastFrameTimestampMs) / 1000;
      if (Number.isFinite(rawDeltaSeconds) && rawDeltaSeconds > 0) {
        dtSeconds = Math.min(rawDeltaSeconds, this.maxFrameDeltaSeconds);
      }
    }
    this.lastFrameTimestampMs = timestampMs;

    let stepsExecuted = 0;
    if (this.isRunning && dtSeconds > 0) {
      const fixedTimestep = this.engine.getConfig().time.fixedTimestep;
      const maxBacklog = this.maxFrameDeltaSeconds * this.speed;
      this.accumulatorSeconds = Math.min(
        this.accumulatorSeconds + dtSeconds * this.speed,
        maxBacklog,
      );

      const budgetStartMs = this.now();
      while (this.accumulatorSeconds + 1e-12 >= fixedTimestep) {
        this.engine.step();
        this.accumulatorSeconds = Math.max(0, this.accumulatorSeconds - fixedTimestep);
        stepsExecuted += 1;
        if (this.now() - budgetStartMs >= this.maxStepBudgetMs) {
          break;
        }
      }
    }

    const snapshot = this.engine.getSnapshot();
    if (this.renderer !== null) {
      this.renderer.sync(snapshot);
      this.renderer.render();
    }

    const historyLength = this.engine.getStatisticsHistory().length;
    const historyChanged = historyLength !== this.lastKnownHistoryLength;
    const uiIntervalElapsed =
      timestampMs - this.lastUiNotifyMs >= this.uiRefreshIntervalMs;

    if (historyChanged || (stepsExecuted > 0 && uiIntervalElapsed)) {
      this.emitUiUpdate(timestampMs);
    }

    return stepsExecuted;
  }

  play(): void {
    if (this.disposed || this.isRunning) {
      return;
    }
    this.isRunning = true;
    this.lastFrameTimestampMs = null;
    this.emitUiUpdate(this.now());
  }

  pause(): void {
    if (this.disposed || !this.isRunning) {
      return;
    }
    this.isRunning = false;
    this.accumulatorSeconds = 0;
    this.emitUiUpdate(this.now());
  }

  togglePlay(): void {
    if (this.isRunning) {
      this.pause();
    } else {
      this.play();
    }
  }

  setSpeed(speed: SimulationSpeed): void {
    if (this.disposed) {
      return;
    }
    const supported = this.engine.getConfig().time.supportedSpeeds;
    if (!supported.includes(speed)) {
      return;
    }
    if (this.speed === speed) {
      return;
    }
    this.speed = speed;
    this.emitUiUpdate(this.now());
  }

  selectEntity(selection: EntitySelection | null): void {
    if (this.disposed) {
      return;
    }
    this.selectedEntity = selection;
    this.renderer?.setSelectedEntity(selection);
    this.emitUiUpdate(this.now());
  }

  restartWithSeed(seed: SimulationSeed): void {
    if (this.disposed) {
      return;
    }
    this.accumulatorSeconds = 0;
    this.lastFrameTimestampMs = null;
    this.selectedEntity = null;
    this.engine.reset({ seed });
    const snapshot = this.engine.getSnapshot();
    if (this.renderer !== null) {
      this.renderer.setSelectedEntity(null);
      this.renderer.reset(snapshot);
      this.renderer.render();
    }
    this.emitUiUpdate(this.now());
  }

  restartSameSeed(): void {
    this.restartWithSeed(this.engine.getSnapshot().seed);
  }

  restartNewSeed(): void {
    const nextSeed = this.generateRandomSeed(this.engine.getSnapshot().seed);
    this.restartWithSeed(nextSeed);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.stopLoop();
    this.renderer = null;
    this.listeners.clear();
  }
}
