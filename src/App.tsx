import { useEffect, useState } from 'react';
import { useSimulationController } from './app/useSimulationController.ts';
import {
  EntityInspector,
  SidePanelControls,
  SimulationControls,
  StatisticsPanel,
} from './ui/index.ts';
import './ui/ui.css';

type SidebarView = 'inspector' | 'statistics';

export function App() {
  const {
    state,
    viewportRef,
    togglePlay,
    setSpeed,
    restartWithSeed,
    restartNewSeed,
    selectEntity,
    setCameraMode,
    setPopulationCaps,
  } = useSimulationController();

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarView, setSidebarView] = useState<SidebarView>('statistics');

  useEffect(() => {
    if (state.selectedEntity !== null) {
      setSidebarOpen(true);
      setSidebarView('inspector');
    }
  }, [state.selectedEntity]);

  const {
    snapshot,
    history,
    latestStatistics,
    isRunning,
    speed,
    selectedEntity,
    cameraMode,
    populationCaps,
  } = state;

  return (
    <div className="fc-app">
      <SimulationControls
        isRunning={isRunning}
        speed={speed}
        supportedSpeeds={snapshot.config.time.supportedSpeeds}
        seed={snapshot.seed}
        clock={snapshot.clock}
        dayDuration={snapshot.config.time.dayDuration}
        flowerPopulation={snapshot.flowers.size}
        beePopulation={snapshot.bees.size}
        onTogglePlay={togglePlay}
        onSpeedChange={setSpeed}
        onRestartSameSeed={restartWithSeed}
        onRestartNewSeed={restartNewSeed}
      />

      <div className="fc-workspace">
        <div className="fc-viewport-shell">
          <div
            ref={viewportRef}
            className="fc-viewport"
            aria-label="3D simulation viewport"
          />

          <div className="fc-viewport-hint" aria-hidden="true">
            WASD move · Q/E orbit · Z/C zoom · F follow · O overhead · Drag/Scroll camera · Click entity to inspect
          </div>

          {!sidebarOpen && (
            <button
              type="button"
              className="fc-btn fc-sidebar-reopen"
              onClick={() => setSidebarOpen(true)}
            >
              Show Panel
            </button>
          )}
        </div>

        {sidebarOpen && (
          <aside className="fc-sidebar" aria-label="Simulation panels">
            <div className="fc-sidebar-bar">
              <div className="fc-sidebar-switcher" role="tablist" aria-label="Panel view">
                <button
                  type="button"
                  role="tab"
                  aria-selected={sidebarView === 'inspector'}
                  className={`fc-tab-btn ${sidebarView === 'inspector' ? 'fc-tab-btn-active' : ''}`}
                  onClick={() => setSidebarView('inspector')}
                >
                  Inspector{selectedEntity !== null ? ' •' : ''}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={sidebarView === 'statistics'}
                  className={`fc-tab-btn ${sidebarView === 'statistics' ? 'fc-tab-btn-active' : ''}`}
                  onClick={() => setSidebarView('statistics')}
                >
                  Statistics ({history.length})
                </button>
              </div>
              <button
                type="button"
                className="fc-btn fc-btn-sm"
                onClick={() => setSidebarOpen(false)}
                aria-label="Collapse side panel"
              >
                Hide
              </button>
            </div>

            <SidePanelControls
              cameraMode={cameraMode}
              flowerPopulation={snapshot.flowers.size}
              beePopulation={snapshot.bees.size}
              populationCaps={populationCaps}
              onCameraModeChange={setCameraMode}
              onPopulationCapsChange={setPopulationCaps}
            />

            <div className="fc-sidebar-body">
              {sidebarView === 'inspector' ? (
                <EntityInspector
                  selection={selectedEntity}
                  snapshot={snapshot}
                  onSelectEntity={selectEntity}
                />
              ) : (
                <StatisticsPanel
                  history={history}
                  latestSnapshot={latestStatistics}
                />
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
