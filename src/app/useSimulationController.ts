import { type RefObject, useEffect, useRef, useSyncExternalStore } from 'react';
import {
  createSimulationRenderer,
  type CameraMode,
} from '../rendering/index.ts';
import type {
  EntitySelection,
  PopulationCaps,
  SimulationSeed,
  SimulationSpeed,
} from '../shared/types.ts';
import {
  SimulationController,
  type SimulationControllerUiState,
} from './simulationController.ts';

export interface UseSimulationControllerResult {
  readonly state: SimulationControllerUiState;
  readonly viewportRef: RefObject<HTMLDivElement | null>;
  readonly togglePlay: () => void;
  readonly setSpeed: (speed: SimulationSpeed) => void;
  readonly restartWithSeed: (seed: SimulationSeed) => void;
  readonly restartNewSeed: () => void;
  readonly selectEntity: (selection: EntitySelection | null) => void;
  readonly setCameraMode: (mode: CameraMode) => void;
  readonly setPopulationCaps: (caps: Partial<PopulationCaps>) => boolean;
}

/**
 * React hook bridging a single authoritative SimulationController to the
 * 3D WebGL viewport and React HUD components, with StrictMode-safe lifecycle cleanup.
 */
export function useSimulationController(
  initialSeed?: SimulationSeed,
): UseSimulationControllerResult {
  const controllerRef = useRef<SimulationController | null>(null);
  if (controllerRef.current === null) {
    controllerRef.current = new SimulationController({
      initialSeed,
      initialRunning: true,
      initialSpeed: 1,
    });
  }
  const controller = controllerRef.current;

  const viewportRef = useRef<HTMLDivElement | null>(null);

  const state = useSyncExternalStore(
    (onStoreChange) => controller.subscribe(onStoreChange),
    () => controller.getUiState(),
    () => controller.getUiState(),
  );

  useEffect(() => {
    controller.startLoop();
    return () => {
      controller.stopLoop();
    };
  }, [controller]);

  useEffect(() => {
    const container = viewportRef.current;
    if (container === null) {
      return;
    }

    const renderer = createSimulationRenderer(container, {
      config: controller.engine.getConfig(),
      onSelectEntity: (selection) => {
        controller.selectEntity(selection);
      },
      onCameraModeChange: (mode) => {
        controller.handleCameraModeChange(mode);
      },
    });

    controller.attachRenderer(renderer);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const { width, height } = entry.contentRect;
          if (width > 0 && height > 0) {
            renderer.resize(width, height);
            renderer.render();
          }
        }
      });
      resizeObserver.observe(container);
    }

    const handleWindowResize = () => {
      if (container.clientWidth > 0 && container.clientHeight > 0) {
        renderer.resize(container.clientWidth, container.clientHeight);
        renderer.render();
      }
    };
    window.addEventListener('resize', handleWindowResize);

    return () => {
      window.removeEventListener('resize', handleWindowResize);
      resizeObserver?.disconnect();
      controller.attachRenderer(null);
      renderer.dispose();
    };
  }, [controller]);

  return {
    state,
    viewportRef,
    togglePlay: () => controller.togglePlay(),
    setSpeed: (speed) => controller.setSpeed(speed),
    restartWithSeed: (seed) => controller.restartWithSeed(seed),
    restartNewSeed: () => controller.restartNewSeed(),
    selectEntity: (selection) => controller.selectEntity(selection),
    setCameraMode: (mode) => controller.setCameraMode(mode),
    setPopulationCaps: (caps) => controller.setPopulationCaps(caps),
  };
}
