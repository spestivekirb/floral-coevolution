import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  BeeTraitStatistics,
  ColorBin,
  EntityId,
  FlowerTraitStatistics,
  StatisticsSnapshot,
  TraitStats,
} from '../../shared/types.ts';

export type StatisticsTab =
  | 'populations'
  | 'flowers'
  | 'bees'
  | 'colors'
  | 'events';

export interface StatisticsPanelProps {
  readonly history: readonly StatisticsSnapshot[];
  readonly latestSnapshot?: StatisticsSnapshot | null;
  readonly initialTab?: StatisticsTab;
  readonly initialHiveFilter?: 'all' | EntityId;
  readonly isOpen?: boolean;
  readonly onToggleOpen?: () => void;
}

const HIVE_COLORS = ['#f59e0b', '#38bdf8', '#c084fc', '#fb7185', '#34d399'];

const TABS: readonly { readonly id: StatisticsTab; readonly label: string }[] = [
  { id: 'populations', label: 'Populations' },
  { id: 'flowers', label: 'Flower Traits' },
  { id: 'bees', label: 'Bee Traits' },
  { id: 'colors', label: 'Colours' },
  { id: 'events', label: 'Events' },
];

function formatStat(stat: TraitStats, decimals: number = 2): string {
  return `${stat.mean.toFixed(decimals)} ± ${stat.stdDev.toFixed(decimals)}`;
}

function ColorDistributionView({
  title,
  bins,
}: {
  readonly title: string;
  readonly bins: readonly ColorBin[];
}) {
  const total = bins.reduce((sum, bin) => sum + bin.count, 0);

  return (
    <div className="fc-color-dist">
      <div className="fc-color-dist-header">
        <h4>{title}</h4>
        <span className="fc-muted">
          {total} {total === 1 ? 'organism' : 'organisms'} · {bins.length}{' '}
          {bins.length === 1 ? 'cluster' : 'clusters'}
        </span>
      </div>

      {total === 0 ? (
        <p className="fc-empty-notice">No living organisms (extinct).</p>
      ) : (
        <>
          <div
            className="fc-color-bar"
            role="img"
            aria-label={`${title} colour distribution bar`}
          >
            {bins.map((bin, idx) => {
              const pct = (bin.count / total) * 100;
              const bg = `rgb(${bin.r}, ${bin.g}, ${bin.b})`;
              return (
                <div
                  key={`${bin.r}-${bin.g}-${bin.b}-${idx}`}
                  className="fc-color-bar-segment"
                  style={{ width: `${pct}%`, backgroundColor: bg }}
                  title={`RGB(${bin.r}, ${bin.g}, ${bin.b}): ${bin.count} (${pct.toFixed(1)}%)`}
                />
              );
            })}
          </div>
          <ul className="fc-color-bin-list">
            {bins.slice(0, 12).map((bin, idx) => {
              const pct = (bin.count / total) * 100;
              const bg = `rgb(${bin.r}, ${bin.g}, ${bin.b})`;
              return (
                <li
                  key={`${bin.r}-${bin.g}-${bin.b}-${idx}`}
                  className="fc-color-bin-item"
                >
                  <span
                    className="fc-color-swatch"
                    style={{ backgroundColor: bg }}
                  />
                  <span className="fc-mono">
                    RGB({bin.r}, {bin.g}, {bin.b})
                  </span>
                  <span className="fc-color-bin-count">
                    {bin.count} ({pct.toFixed(1)}%)
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

function FlowerTraitsTable({
  traits,
}: {
  readonly traits: FlowerTraitStatistics | null;
}) {
  if (traits === null) {
    return (
      <p className="fc-empty-notice">
        Flower population extinct — no living flowers.
      </p>
    );
  }

  return (
    <table className="fc-stats-table">
      <thead>
        <tr>
          <th>Flower Trait</th>
          <th>Mean ± SD</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>Petal Size</td>
          <td>{formatStat(traits.petalSize)}</td>
        </tr>
        <tr>
          <td>Corolla Depth</td>
          <td>{formatStat(traits.corollaDepth)}</td>
        </tr>
        <tr>
          <td>Corolla Width</td>
          <td>{formatStat(traits.corollaWidth)}</td>
        </tr>
        <tr>
          <td>Nectar Production</td>
          <td>{formatStat(traits.nectarProduction)}</td>
        </tr>
        <tr>
          <td>Reproductive Investment</td>
          <td>{formatStat(traits.reproductiveInvestment)}</td>
        </tr>
        <tr>
          <td>Pollen Production (Derived)</td>
          <td>{formatStat(traits.pollenProduction)}</td>
        </tr>
        <tr>
          <td>Red Channel</td>
          <td>{formatStat(traits.red, 1)}</td>
        </tr>
        <tr>
          <td>Green Channel</td>
          <td>{formatStat(traits.green, 1)}</td>
        </tr>
        <tr>
          <td>Blue Channel</td>
          <td>{formatStat(traits.blue, 1)}</td>
        </tr>
      </tbody>
    </table>
  );
}

function BeeTraitsTable({
  traits,
  scopeLabel,
}: {
  readonly traits: BeeTraitStatistics | null;
  readonly scopeLabel: string;
}) {
  if (traits === null) {
    return (
      <p className="fc-empty-notice">
        {scopeLabel} extinct — no living bees.
      </p>
    );
  }

  return (
    <table className="fc-stats-table">
      <thead>
        <tr>
          <th>Bee Trait ({scopeLabel})</th>
          <th>Mean ± SD</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>Proboscis Length</td>
          <td>{formatStat(traits.proboscisLength)}</td>
        </tr>
        <tr>
          <td>Body Width</td>
          <td>{formatStat(traits.bodyWidth)}</td>
        </tr>
        <tr>
          <td>Flight Speed</td>
          <td>{formatStat(traits.flightSpeed)}</td>
        </tr>
        <tr>
          <td>Detection Radius</td>
          <td>{formatStat(traits.detectionRadius)}</td>
        </tr>
        <tr>
          <td>Colour Selectivity</td>
          <td>{formatStat(traits.colorSelectivity)}</td>
        </tr>
        <tr>
          <td>Preferred Red</td>
          <td>{formatStat(traits.preferredRed, 1)}</td>
        </tr>
        <tr>
          <td>Preferred Green</td>
          <td>{formatStat(traits.preferredGreen, 1)}</td>
        </tr>
        <tr>
          <td>Preferred Blue</td>
          <td>{formatStat(traits.preferredBlue, 1)}</td>
        </tr>
      </tbody>
    </table>
  );
}

export function StatisticsPanel({
  history,
  latestSnapshot,
  initialTab = 'populations',
  initialHiveFilter = 'all',
  isOpen = true,
  onToggleOpen,
}: StatisticsPanelProps) {
  const [activeTab, setActiveTab] = useState<StatisticsTab>(initialTab);
  const [hiveFilter, setHiveFilter] = useState<'all' | EntityId>(
    initialHiveFilter,
  );

  const latest = latestSnapshot ?? history.at(-1) ?? null;

  const hiveIds = useMemo(() => {
    const ids = new Set<EntityId>();
    for (const snap of history) {
      for (const hive of snap.hives) {
        ids.add(hive.hiveId);
      }
    }
    if (latest !== null) {
      for (const hive of latest.hives) {
        ids.add(hive.hiveId);
      }
    }
    return Array.from(ids);
  }, [history, latest]);

  const effectiveHiveFilter =
    hiveFilter === 'all' || hiveIds.includes(hiveFilter) ? hiveFilter : 'all';

  const populationData = useMemo(
    () =>
      history.map((snap) => {
        const row: Record<string, number> = {
          day: snap.day,
          flowers: snap.flowerPopulation,
          bees: snap.beePopulation,
        };
        for (const hive of snap.hives) {
          row[hive.hiveId] = hive.population;
        }
        return row;
      }),
    [history],
  );

  const flowerTraitData = useMemo(
    () =>
      history.map((snap) => ({
        day: snap.day,
        petalSize: snap.flowerTraits?.petalSize.mean ?? null,
        corollaDepth: snap.flowerTraits?.corollaDepth.mean ?? null,
        corollaWidth: snap.flowerTraits?.corollaWidth.mean ?? null,
        nectarProduction: snap.flowerTraits?.nectarProduction.mean ?? null,
        reproductiveInvestment:
          snap.flowerTraits?.reproductiveInvestment.mean ?? null,
        pollenProduction: snap.flowerTraits?.pollenProduction.mean ?? null,
      })),
    [history],
  );

  const beeTraitData = useMemo(
    () =>
      history.map((snap) => {
        const traits =
          effectiveHiveFilter === 'all'
            ? snap.beeTraits
            : (snap.hives.find((h) => h.hiveId === effectiveHiveFilter)
                ?.traits ?? null);
        return {
          day: snap.day,
          proboscisLength: traits?.proboscisLength.mean ?? null,
          bodyWidth: traits?.bodyWidth.mean ?? null,
          flightSpeed: traits?.flightSpeed.mean ?? null,
          detectionRadius: traits?.detectionRadius.mean ?? null,
          colorSelectivity: traits?.colorSelectivity.mean ?? null,
        };
      }),
    [history, effectiveHiveFilter],
  );

  const eventData = useMemo(
    () =>
      history.map((snap) => ({
        day: snap.day,
        flowerBirths: snap.events.flowerBirths,
        flowerDeaths: snap.events.flowerDeaths,
        beeBirths: snap.events.beeBirths,
        beeDeaths: snap.events.beeDeaths,
        beeStarvationDeaths: snap.events.beeStarvationDeaths,
        totalNectarCollected: snap.events.totalNectarCollected,
        successfulNectarExtractions: snap.events.successfulNectarExtractions,
        failedNectarExtractions: snap.events.failedNectarExtractions,
        successfulPollinations: snap.events.successfulPollinations,
        flowerReproductionSpaceFailures:
          snap.events.flowerReproductionSpaceFailures,
        beeReproductionLimitFailures: snap.events.beeReproductionLimitFailures,
      })),
    [history],
  );

  const latestBeeTraits: BeeTraitStatistics | null =
    latest === null
      ? null
      : effectiveHiveFilter === 'all'
        ? latest.beeTraits
        : (latest.hives.find((h) => h.hiveId === effectiveHiveFilter)?.traits ??
          null);

  if (!isOpen) {
    return (
      <section className="fc-panel fc-stats-collapsed" aria-label="Statistics panel">
        <button type="button" className="fc-btn" onClick={onToggleOpen}>
          Show Statistics ({history.length} {history.length === 1 ? 'day' : 'days'})
        </button>
      </section>
    );
  }

  return (
    <section className="fc-panel fc-stats-panel" aria-label="Statistics panel">
      <div className="fc-panel-header">
        <h3>Evolutionary Statistics</h3>
        {onToggleOpen !== undefined && (
          <button type="button" className="fc-btn fc-btn-sm" onClick={onToggleOpen}>
            Hide
          </button>
        )}
      </div>

      <nav className="fc-tabs" role="tablist" aria-label="Statistics views">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            className={`fc-tab-btn ${activeTab === tab.id ? 'fc-tab-btn-active' : ''}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {history.length === 0 && latest === null ? (
        <p className="fc-empty-notice">
          No historical statistics recorded yet. Run the simulation to collect daily snapshots.
        </p>
      ) : (
        <div className="fc-stats-content">
          {activeTab === 'populations' && (
            <div className="fc-stats-section">
              {latest !== null && (
                <div className="fc-summary-grid">
                  <div className="fc-summary-card">
                    <span className="fc-summary-label">Day</span>
                    <strong className="fc-summary-value">{latest.day}</strong>
                  </div>
                  <div className="fc-summary-card">
                    <span className="fc-summary-label">Flowers</span>
                    <strong className="fc-summary-value">
                      {latest.flowerPopulation}
                    </strong>
                  </div>
                  <div className="fc-summary-card">
                    <span className="fc-summary-label">Total Bees</span>
                    <strong className="fc-summary-value">
                      {latest.beePopulation}
                    </strong>
                  </div>
                  {latest.hives.map((hive) => (
                    <div key={hive.hiveId} className="fc-summary-card">
                      <span className="fc-summary-label">{hive.hiveId}</span>
                      <strong className="fc-summary-value">
                        {hive.population}
                      </strong>
                    </div>
                  ))}
                </div>
              )}

              <div className="fc-chart-box">
                <h4>Population History (Simulated Days)</h4>
                <ResponsiveContainer width="100%" height={220}>
                  <LineChart data={populationData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.12)" />
                    <XAxis dataKey="day" stroke="#cbd5e1" />
                    <YAxis allowDecimals={false} stroke="#cbd5e1" />
                    <Tooltip />
                    <Legend />
                    <Line
                      type="monotone"
                      dataKey="flowers"
                      name="Flowers"
                      stroke="#4ade80"
                      strokeWidth={2}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="bees"
                      name="Total Bees"
                      stroke="#facc15"
                      strokeWidth={2}
                      dot={false}
                    />
                    {hiveIds.map((hiveId, index) => (
                      <Line
                        key={hiveId}
                        type="monotone"
                        dataKey={hiveId}
                        name={hiveId}
                        stroke={HIVE_COLORS[index % HIVE_COLORS.length]}
                        strokeWidth={1.5}
                        strokeDasharray="4 2"
                        dot={false}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {activeTab === 'flowers' && (
            <div className="fc-stats-section">
              <div className="fc-chart-box">
                <h4>Flower Physical Traits (Mean over Days)</h4>
                <ResponsiveContainer width="100%" height={200}>
                  <LineChart data={flowerTraitData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.12)" />
                    <XAxis dataKey="day" stroke="#cbd5e1" />
                    <YAxis domain={[0, 10]} stroke="#cbd5e1" />
                    <Tooltip />
                    <Legend />
                    <Line
                      type="monotone"
                      dataKey="petalSize"
                      name="Petal Size"
                      stroke="#f472b6"
                      dot={false}
                      connectNulls={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="corollaDepth"
                      name="Corolla Depth"
                      stroke="#60a5fa"
                      dot={false}
                      connectNulls={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="corollaWidth"
                      name="Corolla Width"
                      stroke="#a78bfa"
                      dot={false}
                      connectNulls={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="nectarProduction"
                      name="Nectar Production"
                      stroke="#fbbf24"
                      dot={false}
                      connectNulls={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>

              <div className="fc-chart-box">
                <h4>Flower Reproductive Allocation (Mean over Days)</h4>
                <ResponsiveContainer width="100%" height={180}>
                  <LineChart data={flowerTraitData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.12)" />
                    <XAxis dataKey="day" stroke="#cbd5e1" />
                    <YAxis domain={[0, 1]} stroke="#cbd5e1" />
                    <Tooltip />
                    <Legend />
                    <Line
                      type="monotone"
                      dataKey="reproductiveInvestment"
                      name="Reproductive Investment"
                      stroke="#34d399"
                      dot={false}
                      connectNulls={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="pollenProduction"
                      name="Pollen Production"
                      stroke="#facc15"
                      dot={false}
                      connectNulls={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>

              <FlowerTraitsTable traits={latest?.flowerTraits ?? null} />
            </div>
          )}

          {activeTab === 'bees' && (
            <div className="fc-stats-section">
              <div className="fc-filter-row">
                <label htmlFor="fc-hive-filter">Hive Scope</label>
                <select
                  id="fc-hive-filter"
                  className="fc-select"
                  value={effectiveHiveFilter}
                  onChange={(event) => setHiveFilter(event.target.value)}
                >
                  <option value="all">All Bees</option>
                  {hiveIds.map((hiveId) => (
                    <option key={hiveId} value={hiveId}>
                      {hiveId}
                    </option>
                  ))}
                </select>
              </div>

              <div className="fc-chart-box">
                <h4>
                  Bee Genetic Traits —{' '}
                  {effectiveHiveFilter === 'all' ? 'All Bees' : effectiveHiveFilter}
                </h4>
                <ResponsiveContainer width="100%" height={210}>
                  <LineChart data={beeTraitData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.12)" />
                    <XAxis dataKey="day" stroke="#cbd5e1" />
                    <YAxis domain={[0, 10]} stroke="#cbd5e1" />
                    <Tooltip />
                    <Legend />
                    <Line
                      type="monotone"
                      dataKey="proboscisLength"
                      name="Proboscis Length"
                      stroke="#38bdf8"
                      dot={false}
                      connectNulls={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="bodyWidth"
                      name="Body Width"
                      stroke="#fb923c"
                      dot={false}
                      connectNulls={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="flightSpeed"
                      name="Flight Speed"
                      stroke="#4ade80"
                      dot={false}
                      connectNulls={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="detectionRadius"
                      name="Detection Radius"
                      stroke="#c084fc"
                      dot={false}
                      connectNulls={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>

              <div className="fc-chart-box">
                <h4>
                  Bee Colour Selectivity —{' '}
                  {effectiveHiveFilter === 'all' ? 'All Bees' : effectiveHiveFilter}
                </h4>
                <ResponsiveContainer width="100%" height={160}>
                  <LineChart data={beeTraitData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.12)" />
                    <XAxis dataKey="day" stroke="#cbd5e1" />
                    <YAxis domain={[0, 1]} stroke="#cbd5e1" />
                    <Tooltip />
                    <Legend />
                    <Line
                      type="monotone"
                      dataKey="colorSelectivity"
                      name="Colour Selectivity"
                      stroke="#f472b6"
                      dot={false}
                      connectNulls={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>

              <BeeTraitsTable
                traits={latestBeeTraits}
                scopeLabel={
                  effectiveHiveFilter === 'all' ? 'All Bees' : effectiveHiveFilter
                }
              />
            </div>
          )}

          {activeTab === 'colors' && latest !== null && (
            <div className="fc-stats-section">
              <ColorDistributionView
                title="Flower Colour Distribution"
                bins={latest.flowerColorDistribution}
              />
              <ColorDistributionView
                title="All Bees Preferred Colour Distribution"
                bins={latest.beePreferredColorDistribution}
              />
              {latest.hives.map((hive) => (
                <ColorDistributionView
                  key={hive.hiveId}
                  title={`${hive.hiveId} Preferred Colour Distribution`}
                  bins={hive.preferredColorDistribution}
                />
              ))}
            </div>
          )}

          {activeTab === 'events' && (
            <div className="fc-stats-section">
              <div className="fc-chart-box">
                <h4>Daily Births &amp; Deaths</h4>
                <ResponsiveContainer width="100%" height={190}>
                  <BarChart data={eventData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.12)" />
                    <XAxis dataKey="day" stroke="#cbd5e1" />
                    <YAxis allowDecimals={false} stroke="#cbd5e1" />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="flowerBirths" name="Flower Births" fill="#4ade80" />
                    <Bar dataKey="flowerDeaths" name="Flower Deaths" fill="#166534" />
                    <Bar dataKey="beeBirths" name="Bee Births" fill="#facc15" />
                    <Bar dataKey="beeDeaths" name="Bee Deaths" fill="#ef4444" />
                    <Bar
                      dataKey="beeStarvationDeaths"
                      name="Starvation Deaths"
                      fill="#991b1b"
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {latest !== null && (
                <table className="fc-stats-table">
                  <thead>
                    <tr>
                      <th>Ecological Event (Day {latest.day})</th>
                      <th>Count</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>Flower Births</td>
                      <td>{latest.events.flowerBirths}</td>
                    </tr>
                    <tr>
                      <td>Flower Deaths</td>
                      <td>{latest.events.flowerDeaths}</td>
                    </tr>
                    <tr>
                      <td>Bee Births</td>
                      <td>{latest.events.beeBirths}</td>
                    </tr>
                    <tr>
                      <td>Bee Deaths</td>
                      <td>{latest.events.beeDeaths}</td>
                    </tr>
                    <tr>
                      <td>Bee Starvation Deaths</td>
                      <td>{latest.events.beeStarvationDeaths}</td>
                    </tr>
                    <tr>
                      <td>Total Nectar Collected</td>
                      <td>{latest.events.totalNectarCollected}</td>
                    </tr>
                    <tr>
                      <td>Successful Nectar Extractions</td>
                      <td>{latest.events.successfulNectarExtractions}</td>
                    </tr>
                    <tr>
                      <td>Failed Nectar Extractions</td>
                      <td>{latest.events.failedNectarExtractions}</td>
                    </tr>
                    <tr>
                      <td>Successful Pollinations</td>
                      <td>{latest.events.successfulPollinations}</td>
                    </tr>
                    <tr>
                      <td>Flower Reproduction Space Failures</td>
                      <td>{latest.events.flowerReproductionSpaceFailures}</td>
                    </tr>
                    <tr>
                      <td>Bee Reproduction Limit Failures</td>
                      <td>{latest.events.beeReproductionLimitFailures}</td>
                    </tr>
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
