import { useEffect, useState } from 'react';
import type { CameraMode } from '../../rendering/index.ts';
import {
  isValidPopulationCap,
  MAX_POPULATION_CAP,
  MIN_POPULATION_CAP,
} from '../../shared/config.ts';
import type { PopulationCaps } from '../../shared/types.ts';

export interface SidePanelControlsProps {
  readonly cameraMode: CameraMode;
  readonly flowerPopulation: number;
  readonly beePopulation: number;
  readonly populationCaps: PopulationCaps;
  readonly onCameraModeChange: (mode: 'free' | 'overhead') => void;
  readonly onPopulationCapsChange: (caps: Partial<PopulationCaps>) => boolean | void;
}

export type PopulationCapDraftResult =
  | { readonly valid: true; readonly value: number }
  | { readonly valid: false; readonly message: string };

const CAP_RANGE_ERROR = `Enter a whole number from ${MIN_POPULATION_CAP.toLocaleString('en-US')} to ${MAX_POPULATION_CAP.toLocaleString('en-US')}.`;

function formatCount(value: number): string {
  return value.toLocaleString('en-US');
}

/**
 * Validates a committed population-cap text draft.
 * Accepts only whole-number integers in [1, 2000]; rejects blank, fractional,
 * nonnumeric, negative, and out-of-range strings.
 */
export function parsePopulationCapDraft(raw: string): PopulationCapDraftResult {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return { valid: false, message: CAP_RANGE_ERROR };
  }
  const parsed = Number(trimmed);
  if (!isValidPopulationCap(parsed)) {
    return { valid: false, message: CAP_RANGE_ERROR };
  }
  return { valid: true, value: parsed };
}

export function SidePanelControls({
  cameraMode,
  flowerPopulation,
  beePopulation,
  populationCaps,
  onCameraModeChange,
  onPopulationCapsChange,
}: SidePanelControlsProps) {
  const [flowerDraft, setFlowerDraft] = useState<string>(
    String(populationCaps.maxFlowers),
  );
  const [beeDraft, setBeeDraft] = useState<string>(String(populationCaps.maxBees));
  const [flowerError, setFlowerError] = useState<string | null>(null);
  const [beeError, setBeeError] = useState<string | null>(null);

  useEffect(() => {
    setFlowerDraft(String(populationCaps.maxFlowers));
    setFlowerError(null);
  }, [populationCaps.maxFlowers]);

  useEffect(() => {
    setBeeDraft(String(populationCaps.maxBees));
    setBeeError(null);
  }, [populationCaps.maxBees]);

  const handleFlowerSliderChange = (rawValue: string) => {
    const parsed = Number(rawValue);
    if (isValidPopulationCap(parsed)) {
      setFlowerDraft(String(parsed));
      setFlowerError(null);
      onPopulationCapsChange({ maxFlowers: parsed });
    }
  };

  const handleBeeSliderChange = (rawValue: string) => {
    const parsed = Number(rawValue);
    if (isValidPopulationCap(parsed)) {
      setBeeDraft(String(parsed));
      setBeeError(null);
      onPopulationCapsChange({ maxBees: parsed });
    }
  };

  const commitFlowerDraft = () => {
    const result = parsePopulationCapDraft(flowerDraft);
    if (!result.valid) {
      setFlowerDraft(String(populationCaps.maxFlowers));
      setFlowerError(result.message);
      return;
    }
    setFlowerDraft(String(result.value));
    if (result.value !== populationCaps.maxFlowers) {
      setFlowerError(null);
      onPopulationCapsChange({ maxFlowers: result.value });
    }
  };

  const commitBeeDraft = () => {
    const result = parsePopulationCapDraft(beeDraft);
    if (!result.valid) {
      setBeeDraft(String(populationCaps.maxBees));
      setBeeError(result.message);
      return;
    }
    setBeeDraft(String(result.value));
    if (result.value !== populationCaps.maxBees) {
      setBeeError(null);
      onPopulationCapsChange({ maxBees: result.value });
    }
  };

  return (
    <section className="fc-side-controls" aria-label="Camera and population cap controls">
      <div className="fc-side-controls-row fc-camera-row">
        <span className="fc-side-controls-title">Camera</span>
        <div className="fc-camera-mode-group" role="group" aria-label="Camera mode">
          <button
            type="button"
            className={`fc-btn fc-btn-sm ${cameraMode === 'free' ? 'fc-speed-btn-active' : ''}`}
            onClick={() => onCameraModeChange('free')}
            aria-pressed={cameraMode === 'free'}
          >
            Free
          </button>
          <button
            type="button"
            className={`fc-btn fc-btn-sm ${cameraMode === 'overhead' ? 'fc-speed-btn-active' : ''}`}
            onClick={() => onCameraModeChange('overhead')}
            aria-pressed={cameraMode === 'overhead'}
          >
            Overhead
          </button>
          {cameraMode === 'follow' && (
            <span
              className="fc-camera-follow-badge"
              title="Following selected entity — press F or choose Free / Overhead to exit"
            >
              Following
            </span>
          )}
        </div>
      </div>

      <div className="fc-cap-sliders" aria-label="Population caps">
        <div className="fc-cap-slider-group">
          <div className="fc-cap-slider-header">
            <label className="fc-cap-slider-label" htmlFor="fc-max-flowers-input">
              Maximum flowers
            </label>
            <span className="fc-cap-slider-values">
              <span className="fc-cap-applied" data-testid="flower-cap-value">
                Cap: <strong>{formatCount(populationCaps.maxFlowers)}</strong>
              </span>
              <span className="fc-cap-live" data-testid="flower-live-value">
                Live: {formatCount(flowerPopulation)}
              </span>
            </span>
          </div>
          <div className="fc-cap-control-row">
            <input
              id="fc-max-flowers-slider"
              className="fc-range-input"
              type="range"
              min={MIN_POPULATION_CAP}
              max={MAX_POPULATION_CAP}
              step={1}
              value={populationCaps.maxFlowers}
              onChange={(event) => handleFlowerSliderChange(event.target.value)}
              aria-label="Maximum flowers slider"
            />
            <input
              id="fc-max-flowers-input"
              data-testid="flower-cap-input"
              className={`fc-cap-number-input ${flowerError ? 'fc-cap-number-input-invalid' : ''}`}
              type="text"
              inputMode="numeric"
              value={flowerDraft}
              onChange={(event) => {
                setFlowerDraft(event.target.value);
                if (flowerError !== null) {
                  setFlowerError(null);
                }
              }}
              onBlur={commitFlowerDraft}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  commitFlowerDraft();
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  setFlowerDraft(String(populationCaps.maxFlowers));
                  setFlowerError(null);
                }
              }}
              aria-label="Maximum flowers"
              aria-invalid={flowerError !== null}
              aria-describedby={flowerError ? 'fc-max-flowers-error' : undefined}
            />
          </div>
          {flowerError && (
            <p
              id="fc-max-flowers-error"
              className="fc-cap-error"
              role="alert"
              data-testid="flower-cap-error"
            >
              {flowerError}
            </p>
          )}
        </div>

        <div className="fc-cap-slider-group">
          <div className="fc-cap-slider-header">
            <label className="fc-cap-slider-label" htmlFor="fc-max-bees-input">
              Maximum bees
            </label>
            <span className="fc-cap-slider-values">
              <span className="fc-cap-applied" data-testid="bee-cap-value">
                Cap: <strong>{formatCount(populationCaps.maxBees)}</strong>
              </span>
              <span className="fc-cap-live" data-testid="bee-live-value">
                Live: {formatCount(beePopulation)}
              </span>
            </span>
          </div>
          <div className="fc-cap-control-row">
            <input
              id="fc-max-bees-slider"
              className="fc-range-input"
              type="range"
              min={MIN_POPULATION_CAP}
              max={MAX_POPULATION_CAP}
              step={1}
              value={populationCaps.maxBees}
              onChange={(event) => handleBeeSliderChange(event.target.value)}
              aria-label="Maximum bees slider"
            />
            <input
              id="fc-max-bees-input"
              data-testid="bee-cap-input"
              className={`fc-cap-number-input ${beeError ? 'fc-cap-number-input-invalid' : ''}`}
              type="text"
              inputMode="numeric"
              value={beeDraft}
              onChange={(event) => {
                setBeeDraft(event.target.value);
                if (beeError !== null) {
                  setBeeError(null);
                }
              }}
              onBlur={commitBeeDraft}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  commitBeeDraft();
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  setBeeDraft(String(populationCaps.maxBees));
                  setBeeError(null);
                }
              }}
              aria-label="Maximum bees"
              aria-invalid={beeError !== null}
              aria-describedby={beeError ? 'fc-max-bees-error' : undefined}
            />
          </div>
          {beeError && (
            <p
              id="fc-max-bees-error"
              className="fc-cap-error"
              role="alert"
              data-testid="bee-cap-error"
            >
              {beeError}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
