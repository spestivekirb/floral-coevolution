import type { CameraMode } from '../../rendering/index.ts';
import {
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

function formatCount(value: number): string {
  return value.toLocaleString('en-US');
}

export function SidePanelControls({
  cameraMode,
  flowerPopulation,
  beePopulation,
  populationCaps,
  onCameraModeChange,
  onPopulationCapsChange,
}: SidePanelControlsProps) {
  const handleFlowerCapChange = (rawValue: string) => {
    const parsed = Number(rawValue);
    if (Number.isInteger(parsed)) {
      onPopulationCapsChange({ maxFlowers: parsed });
    }
  };

  const handleBeeCapChange = (rawValue: string) => {
    const parsed = Number(rawValue);
    if (Number.isInteger(parsed)) {
      onPopulationCapsChange({ maxBees: parsed });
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
            <label className="fc-cap-slider-label" htmlFor="fc-max-flowers-slider">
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
          <input
            id="fc-max-flowers-slider"
            className="fc-range-input"
            type="range"
            min={MIN_POPULATION_CAP}
            max={MAX_POPULATION_CAP}
            step={1}
            value={populationCaps.maxFlowers}
            onChange={(event) => handleFlowerCapChange(event.target.value)}
            aria-label="Maximum flowers"
          />
        </div>

        <div className="fc-cap-slider-group">
          <div className="fc-cap-slider-header">
            <label className="fc-cap-slider-label" htmlFor="fc-max-bees-slider">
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
          <input
            id="fc-max-bees-slider"
            className="fc-range-input"
            type="range"
            min={MIN_POPULATION_CAP}
            max={MAX_POPULATION_CAP}
            step={1}
            value={populationCaps.maxBees}
            onChange={(event) => handleBeeCapChange(event.target.value)}
            aria-label="Maximum bees"
          />
        </div>
      </div>
    </section>
  );
}
