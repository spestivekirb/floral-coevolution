import { useEffect, useState } from 'react';
import { DEFAULT_SIMULATION_CONFIG } from '../../shared/config.ts';
import type {
  DayPhase,
  ReadonlySimulationClock,
  SimulationSeed,
  SimulationSpeed,
} from '../../shared/types.ts';

export interface SimulationControlsProps {
  readonly isRunning: boolean;
  readonly speed: SimulationSpeed;
  readonly supportedSpeeds?: readonly SimulationSpeed[];
  readonly seed: SimulationSeed;
  readonly clock: ReadonlySimulationClock;
  readonly dayDuration?: number;
  readonly flowerPopulation: number;
  readonly beePopulation: number;
  readonly onTogglePlay: () => void;
  readonly onSpeedChange: (speed: SimulationSpeed) => void;
  readonly onRestartSameSeed: (seed: SimulationSeed) => void;
  readonly onRestartNewSeed: () => void;
}

const PHASE_LABELS: Record<DayPhase, string> = {
  dawn: 'Dawn',
  daylight: 'Daylight',
  sunset: 'Sunset',
  night: 'Night',
};

function formatSeconds(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function SimulationControls({
  isRunning,
  speed,
  supportedSpeeds = DEFAULT_SIMULATION_CONFIG.time.supportedSpeeds,
  seed,
  clock,
  flowerPopulation,
  beePopulation,
  onTogglePlay,
  onSpeedChange,
  onRestartSameSeed,
  onRestartNewSeed,
}: SimulationControlsProps) {
  const [seedInput, setSeedInput] = useState<string>(String(seed));

  useEffect(() => {
    setSeedInput(String(seed));
  }, [seed]);

  const handleRestartWithInputSeed = () => {
    const trimmed = seedInput.trim();
    if (trimmed.length === 0) {
      onRestartSameSeed(seed);
      return;
    }
    if (/^-?\d+$/.test(trimmed)) {
      const asNumber = Number(trimmed);
      if (Number.isSafeInteger(asNumber)) {
        onRestartSameSeed(asNumber);
        return;
      }
    }
    onRestartSameSeed(trimmed);
  };

  return (
    <header className="fc-controls" aria-label="Simulation controls">
      <div className="fc-controls-group fc-controls-playback">
        <button
          type="button"
          className={`fc-btn fc-btn-primary ${isRunning ? 'fc-btn-active' : ''}`}
          onClick={onTogglePlay}
          aria-pressed={isRunning}
        >
          {isRunning ? 'Pause' : 'Play'}
        </button>

        <div className="fc-speed-group" role="group" aria-label="Simulation speed">
          {supportedSpeeds.map((multiplier) => (
            <button
              key={multiplier}
              type="button"
              className={`fc-btn fc-speed-btn ${speed === multiplier ? 'fc-speed-btn-active' : ''}`}
              onClick={() => onSpeedChange(multiplier)}
              aria-pressed={speed === multiplier}
            >
              {multiplier}×
            </button>
          ))}
        </div>
      </div>

      <div className="fc-controls-group fc-controls-clock" aria-label="Simulation clock">
        <span className="fc-clock-day" title="Biological day (midnight to midnight)">
          Day {clock.biologicalDay}
        </span>
        <span className="fc-clock-time" title="Time since midnight">
          {formatSeconds(clock.timeSinceMidnight)}
        </span>
        <span className={`fc-phase-badge fc-phase-${clock.phase}`}>
          {PHASE_LABELS[clock.phase]}
        </span>
      </div>

      <div className="fc-controls-group fc-controls-populations" aria-label="Living populations">
        <span className="fc-pop-badge fc-pop-flowers">
          Flowers: <strong>{flowerPopulation}</strong>
        </span>
        <span className="fc-pop-badge fc-pop-bees">
          Bees: <strong>{beePopulation}</strong>
        </span>
      </div>

      <div className="fc-controls-group fc-controls-seed">
        <label className="fc-seed-label" htmlFor="fc-seed-input">
          Seed
        </label>
        <input
          id="fc-seed-input"
          className="fc-seed-input"
          type="text"
          value={seedInput}
          onChange={(event) => setSeedInput(event.target.value)}
          aria-label="Simulation seed"
        />
        <button
          type="button"
          className="fc-btn"
          onClick={handleRestartWithInputSeed}
          title="Restart simulation with the specified seed"
        >
          Restart (Same Seed)
        </button>
        <button
          type="button"
          className="fc-btn"
          onClick={onRestartNewSeed}
          title="Restart simulation with a new random seed"
        >
          Restart (New Seed)
        </button>
      </div>
    </header>
  );
}
