import type { ReactNode } from 'react';
import { computeBeeTraitStatistics } from '../../simulation/analytics/index.ts';
import { getPollenProduction } from '../../shared/math.ts';
import type {
  BeeBehaviorState,
  DeepReadonly,
  EntitySelection,
  ReadonlyBee,
  ReadonlyFlower,
  ReadonlyHive,
  RgbColor,
  SimulationConfig,
  SimulationSnapshot,
} from '../../shared/types.ts';

export interface EntityInspectorProps {
  readonly selection: EntitySelection | null;
  readonly snapshot: SimulationSnapshot;
  readonly onSelectEntity: (selection: EntitySelection | null) => void;
  readonly onClose?: () => void;
}

const BEHAVIOR_LABELS: Record<BeeBehaviorState, string> = {
  searching: 'Searching',
  travelling_to_flower: 'Travelling to flower',
  handling_flower: 'Handling flower',
  returning_to_hive: 'Returning to hive',
  returning_to_hive_for_night: 'Returning to hive (night)',
  depositing: 'Depositing nectar',
  resting_in_hive: 'Resting in hive',
};

function formatRgb(color: RgbColor): string {
  return `RGB(${color.r}, ${color.g}, ${color.b})`;
}

function rgbCss(color: RgbColor): string {
  return `rgb(${color.r}, ${color.g}, ${color.b})`;
}

function formatAgeDays(ageSeconds: number, dayDuration: number): string {
  const days = dayDuration > 0 ? ageSeconds / dayDuration : 0;
  return days.toFixed(2);
}

function FlowerDetails({
  flower,
  config,
}: {
  readonly flower: ReadonlyFlower;
  readonly config: DeepReadonly<SimulationConfig>;
}) {
  const fg = config.genetics.flower;
  const physicalBudgetUsed =
    flower.genome.petalSize * fg.petalSizeCost +
    flower.genome.corollaDepth * fg.corollaDepthCost +
    flower.genome.corollaWidth * fg.corollaWidthCost +
    flower.genome.nectarProduction * fg.nectarProductionCost;
  const pollenProduction = getPollenProduction(
    flower.genome.reproductiveInvestment,
    config,
  );
  const maxLifespanDays = config.lifespan.flowerLifespanDays;
  const maxNectarVisits = config.nectar.dailyNectarVisitsPerFlower;

  return (
    <div className="fc-inspector-body">
      <div className="fc-inspector-subtitle">Flower</div>
      <dl className="fc-kv-list">
        <div className="fc-kv-row">
          <dt>ID</dt>
          <dd className="fc-mono">{flower.id}</dd>
        </div>
        <div className="fc-kv-row">
          <dt>Age / Max Lifespan</dt>
          <dd>
            {formatAgeDays(flower.age, config.time.dayDuration)} / {maxLifespanDays} days
          </dd>
        </div>
        <div className="fc-kv-row">
          <dt>Colour</dt>
          <dd className="fc-color-cell">
            <span
              className="fc-color-swatch"
              style={{ backgroundColor: rgbCss(flower.genome.color) }}
              aria-label={`Flower colour swatch ${formatRgb(flower.genome.color)}`}
            />
            <span className="fc-mono">{formatRgb(flower.genome.color)}</span>
          </dd>
        </div>
        <div className="fc-kv-row">
          <dt>Petal Size</dt>
          <dd>{flower.genome.petalSize}</dd>
        </div>
        <div className="fc-kv-row">
          <dt>Corolla Depth</dt>
          <dd>{flower.genome.corollaDepth}</dd>
        </div>
        <div className="fc-kv-row">
          <dt>Corolla Width</dt>
          <dd>{flower.genome.corollaWidth}</dd>
        </div>
        <div className="fc-kv-row">
          <dt>Nectar Production</dt>
          <dd>{flower.genome.nectarProduction}</dd>
        </div>
        <div className="fc-kv-row">
          <dt>Remaining Nectar Visits</dt>
          <dd>
            {flower.remainingNectarVisits} / {maxNectarVisits}
          </dd>
        </div>
        <div className="fc-kv-row">
          <dt>Physical Resource Budget</dt>
          <dd>
            {physicalBudgetUsed} / {fg.physicalBudget}
          </dd>
        </div>
        <div className="fc-kv-row">
          <dt>Pollen Production (Derived)</dt>
          <dd>{pollenProduction.toFixed(2)}</dd>
        </div>
        <div className="fc-kv-row">
          <dt>Reproductive Investment</dt>
          <dd>{flower.genome.reproductiveInvestment.toFixed(2)}</dd>
        </div>
        <div className="fc-kv-row">
          <dt>Offspring Count</dt>
          <dd>{flower.offspringCount}</dd>
        </div>
      </dl>
    </div>
  );
}

function BeeDetails({
  bee,
  snapshot,
  onSelectEntity,
}: {
  readonly bee: ReadonlyBee;
  readonly snapshot: SimulationSnapshot;
  readonly onSelectEntity: (selection: EntitySelection | null) => void;
}) {
  const { config } = snapshot;
  const bg = config.genetics.bee;
  const physicalBudgetUsed =
    bee.genome.proboscisLength * bg.proboscisLengthCost +
    bee.genome.bodyWidth * bg.bodyWidthCost +
    bee.genome.flightSpeed * bg.flightSpeedCost +
    bee.genome.detectionRadius * bg.detectionRadiusCost;
  const maxLifespanDays = config.lifespan.beeMaxLifespanDays;

  const renderTarget = () => {
    if (bee.targetFlowerId !== null) {
      const targetExists = snapshot.flowers.has(bee.targetFlowerId);
      return (
        <button
          type="button"
          className="fc-link-btn fc-mono"
          onClick={() =>
            onSelectEntity({ kind: 'flower', id: bee.targetFlowerId ?? '' })
          }
          disabled={!targetExists}
        >
          {bee.targetFlowerId}
          {!targetExists ? ' (removed)' : ''}
        </button>
      );
    }

    if (
      bee.state === 'returning_to_hive' ||
      bee.state === 'returning_to_hive_for_night' ||
      bee.state === 'depositing' ||
      bee.state === 'resting_in_hive'
    ) {
      return (
        <button
          type="button"
          className="fc-link-btn fc-mono"
          onClick={() => onSelectEntity({ kind: 'hive', id: bee.hiveId })}
        >
          {bee.hiveId}
        </button>
      );
    }

    if (bee.exploreTarget !== null) {
      return (
        <span className="fc-mono">
          Explore ({bee.exploreTarget.x.toFixed(1)}, {bee.exploreTarget.z.toFixed(1)})
        </span>
      );
    }

    return <span>None</span>;
  };

  return (
    <div className="fc-inspector-body">
      <div className="fc-inspector-subtitle">Bee</div>
      {bee.state === 'resting_in_hive' && (
        <div className="fc-resting-notice" role="status">
          Alive and resting inside{' '}
          <button
            type="button"
            className="fc-link-btn fc-mono"
            onClick={() => onSelectEntity({ kind: 'hive', id: bee.hiveId })}
          >
            {bee.hiveId}
          </button>{' '}
          until sunrise (hidden from 3D field while inside hive).
        </div>
      )}
      <dl className="fc-kv-list">
        <div className="fc-kv-row">
          <dt>ID</dt>
          <dd className="fc-mono">{bee.id}</dd>
        </div>
        <div className="fc-kv-row">
          <dt>Assigned Hive</dt>
          <dd>
            <button
              type="button"
              className="fc-link-btn fc-mono"
              onClick={() => onSelectEntity({ kind: 'hive', id: bee.hiveId })}
            >
              {bee.hiveId}
            </button>
          </dd>
        </div>
        <div className="fc-kv-row">
          <dt>Age / Max Lifespan</dt>
          <dd>
            {formatAgeDays(bee.age, config.time.dayDuration)} / {maxLifespanDays} days
          </dd>
        </div>
        <div className="fc-kv-row">
          <dt>Preferred Colour</dt>
          <dd className="fc-color-cell">
            <span
              className="fc-color-swatch"
              style={{ backgroundColor: rgbCss(bee.genome.preferredColor) }}
              aria-label={`Bee preferred colour swatch ${formatRgb(bee.genome.preferredColor)}`}
            />
            <span className="fc-mono">{formatRgb(bee.genome.preferredColor)}</span>
          </dd>
        </div>
        <div className="fc-kv-row">
          <dt>Colour Selectivity</dt>
          <dd>{bee.genome.colorSelectivity.toFixed(2)}</dd>
        </div>
        <div className="fc-kv-row">
          <dt>Proboscis Length</dt>
          <dd>{bee.genome.proboscisLength}</dd>
        </div>
        <div className="fc-kv-row">
          <dt>Body Width</dt>
          <dd>{bee.genome.bodyWidth}</dd>
        </div>
        <div className="fc-kv-row">
          <dt>Flight Speed</dt>
          <dd>{bee.genome.flightSpeed}</dd>
        </div>
        <div className="fc-kv-row">
          <dt>Detection Radius</dt>
          <dd>{bee.genome.detectionRadius}</dd>
        </div>
        <div className="fc-kv-row">
          <dt>Physical Resource Budget</dt>
          <dd>
            {physicalBudgetUsed} / {bg.physicalBudget}
          </dd>
        </div>
        <div className="fc-kv-row">
          <dt>Carried Nectar</dt>
          <dd>{bee.carriedNectar}</dd>
        </div>
        <div className="fc-kv-row">
          <dt>Daily Nectar Collected</dt>
          <dd>{bee.dailyNectarCollected}</dd>
        </div>
        <div className="fc-kv-row">
          <dt>Behavioural State</dt>
          <dd>{BEHAVIOR_LABELS[bee.state]}</dd>
        </div>
        <div className="fc-kv-row">
          <dt>Current Target</dt>
          <dd>{renderTarget()}</dd>
        </div>
        <div className="fc-kv-row">
          <dt>Offspring Count</dt>
          <dd>{bee.offspringCount}</dd>
        </div>
      </dl>
    </div>
  );
}

function HiveDetails({
  hive,
  snapshot,
  onSelectEntity,
}: {
  readonly hive: ReadonlyHive;
  readonly snapshot: SimulationSnapshot;
  readonly onSelectEntity: (selection: EntitySelection | null) => void;
}) {
  const members: ReadonlyBee[] = [];
  for (const bee of snapshot.bees.values()) {
    if (bee.hiveId === hive.id) {
      members.push(bee);
    }
  }

  const traitStats = computeBeeTraitStatistics(members);
  const restingCount = members.filter(
    (bee) => bee.state === 'resting_in_hive',
  ).length;
  const { maxBeesPerHive, maxDailyBirthsPerHive } = snapshot.config.population;

  return (
    <div className="fc-inspector-body">
      <div className="fc-inspector-subtitle">Hive</div>
      <dl className="fc-kv-list">
        <div className="fc-kv-row">
          <dt>Hive ID</dt>
          <dd className="fc-mono">{hive.id}</dd>
        </div>
        <div className="fc-kv-row">
          <dt>Population</dt>
          <dd>
            {members.length} / {maxBeesPerHive}
          </dd>
        </div>
        <div className="fc-kv-row">
          <dt>Daily Births</dt>
          <dd>
            {hive.dailyBirths} / {maxDailyBirthsPerHive}
          </dd>
        </div>
        <div className="fc-kv-row">
          <dt>Daily Deaths</dt>
          <dd>{hive.dailyDeaths}</dd>
        </div>
        <div className="fc-kv-row">
          <dt>Total Deposited Nectar</dt>
          <dd>{hive.totalDepositedNectar}</dd>
        </div>
      </dl>

      <div className="fc-inspector-section">
        <h4>Average Genetic Traits</h4>
        {traitStats === null ? (
          <p className="fc-empty-notice">
            Colony extinct — no living bees in this hive.
          </p>
        ) : (
          <dl className="fc-kv-list fc-kv-compact">
            <div className="fc-kv-row">
              <dt>Preferred RGB (Mean)</dt>
              <dd className="fc-mono">
                RGB({Math.round(traitStats.preferredRed.mean)},{' '}
                {Math.round(traitStats.preferredGreen.mean)},{' '}
                {Math.round(traitStats.preferredBlue.mean)})
              </dd>
            </div>
            <div className="fc-kv-row">
              <dt>Colour Selectivity</dt>
              <dd>
                {traitStats.colorSelectivity.mean.toFixed(2)} ±{' '}
                {traitStats.colorSelectivity.stdDev.toFixed(2)}
              </dd>
            </div>
            <div className="fc-kv-row">
              <dt>Proboscis Length</dt>
              <dd>
                {traitStats.proboscisLength.mean.toFixed(2)} ±{' '}
                {traitStats.proboscisLength.stdDev.toFixed(2)}
              </dd>
            </div>
            <div className="fc-kv-row">
              <dt>Body Width</dt>
              <dd>
                {traitStats.bodyWidth.mean.toFixed(2)} ±{' '}
                {traitStats.bodyWidth.stdDev.toFixed(2)}
              </dd>
            </div>
            <div className="fc-kv-row">
              <dt>Flight Speed</dt>
              <dd>
                {traitStats.flightSpeed.mean.toFixed(2)} ±{' '}
                {traitStats.flightSpeed.stdDev.toFixed(2)}
              </dd>
            </div>
            <div className="fc-kv-row">
              <dt>Detection Radius</dt>
              <dd>
                {traitStats.detectionRadius.mean.toFixed(2)} ±{' '}
                {traitStats.detectionRadius.stdDev.toFixed(2)}
              </dd>
            </div>
          </dl>
        )}
      </div>

      <div className="fc-inspector-section">
        <h4>
          Living Member Bees ({members.length}
          {restingCount > 0 ? ` · ${restingCount} resting` : ''})
        </h4>
        {members.length === 0 ? (
          <p className="fc-empty-notice">No living members.</p>
        ) : (
          <ul className="fc-member-list" aria-label="Hive member bees">
            {members.map((bee) => (
              <li key={bee.id}>
                <button
                  type="button"
                  className="fc-member-btn"
                  onClick={() => onSelectEntity({ kind: 'bee', id: bee.id })}
                >
                  <span className="fc-mono">{bee.id}</span>
                  <span className="fc-member-meta">
                    {BEHAVIOR_LABELS[bee.state]} · Nectar: {bee.carriedNectar}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function EntityInspector({
  selection,
  snapshot,
  onSelectEntity,
  onClose,
}: EntityInspectorProps) {
  const handleDismiss = () => {
    onSelectEntity(null);
    onClose?.();
  };

  if (selection === null) {
    return (
      <aside className="fc-panel fc-inspector" aria-label="Entity inspector">
        <div className="fc-panel-header">
          <h3>Entity Inspector</h3>
        </div>
        <p className="fc-empty-notice">
          Click a flower, bee, or hive in the field to inspect its traits and live state.
        </p>
      </aside>
    );
  }

  let content: ReactNode = null;
  let found = false;

  if (selection.kind === 'flower') {
    const flower = snapshot.flowers.get(selection.id);
    if (flower !== undefined) {
      found = true;
      content = <FlowerDetails flower={flower} config={snapshot.config} />;
    }
  } else if (selection.kind === 'bee') {
    const bee = snapshot.bees.get(selection.id);
    if (bee !== undefined) {
      found = true;
      content = (
        <BeeDetails
          bee={bee}
          snapshot={snapshot}
          onSelectEntity={onSelectEntity}
        />
      );
    }
  } else if (selection.kind === 'hive') {
    const hive = snapshot.hives.get(selection.id);
    if (hive !== undefined) {
      found = true;
      content = (
        <HiveDetails
          hive={hive}
          snapshot={snapshot}
          onSelectEntity={onSelectEntity}
        />
      );
    }
  }

  return (
    <aside className="fc-panel fc-inspector" aria-label="Entity inspector">
      <div className="fc-panel-header">
        <h3>Entity Inspector</h3>
        <button
          type="button"
          className="fc-btn fc-btn-sm"
          onClick={handleDismiss}
          aria-label="Clear selection"
        >
          Close
        </button>
      </div>

      {found ? (
        content
      ) : (
        <div className="fc-inspector-body fc-dead-entity">
          <p className="fc-empty-notice">
            Selected {selection.kind}{' '}
            <span className="fc-mono">{selection.id}</span> is no longer living.
          </p>
          <button
            type="button"
            className="fc-btn fc-btn-sm"
            onClick={() => onSelectEntity(null)}
          >
            Clear Selection
          </button>
        </div>
      )}
    </aside>
  );
}
