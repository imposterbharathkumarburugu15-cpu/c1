import { useCallback, useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, SkipForward } from 'lucide-react';
import type { SimulateNightEvent, UILanguage } from '../../shared/schemas.js';
import { UI_STRINGS } from '../../shared/i18n.js';
import {
  resetSimulateNight,
  stepSimulateNight,
  type SimulateResetResponse,
  type SimulateStepResponse,
} from '../api/client.js';

interface SimulateNightBarProps {
  uiLang: UILanguage;
  index: number;
  total: number;
  completed: boolean;
  lastEvent: SimulateNightEvent | null;
  onStepComplete: (response: SimulateStepResponse) => void;
  onResetComplete: (response: SimulateResetResponse) => void;
}

type SimStrings = (typeof UI_STRINGS)['en']['simulateNight'];

interface InFlightLock {
  inFlightRef: React.MutableRefObject<boolean>;
  isBusy: boolean;
  setIsBusy: (value: boolean) => void;
  errorMsg: string | null;
  setErrorMsg: (value: string | null) => void;
}

/** Shared in-flight lock plus busy/error presentation state. */
function useInFlightLock(): InFlightLock {
  const inFlightRef = useRef(false);
  const [isBusy, setIsBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  return { inFlightRef, isBusy, setIsBusy, errorMsg, setErrorMsg };
}

/** Single-step runner guarded by the shared in-flight lock. */
function useSimulationStepRunner(
  lock: InFlightLock,
  completed: boolean,
  onStepComplete: (response: SimulateStepResponse) => void,
  stopPlayback: () => void,
): () => Promise<void> {
  const { inFlightRef, setIsBusy, setErrorMsg } = lock;
  return useCallback(async () => {
    if (inFlightRef.current || completed) return;
    inFlightRef.current = true;
    setIsBusy(true);
    setErrorMsg(null);

    try {
      const res = await stepSimulateNight();
      if (res.completed || res.done) {
        stopPlayback();
      }
      onStepComplete(res);
    } catch (err) {
      stopPlayback();
      setErrorMsg(
        err instanceof Error ? err.message : 'Simulation step failed.',
      );
    } finally {
      inFlightRef.current = false;
      setIsBusy(false);
    }
  }, [
    completed,
    inFlightRef,
    onStepComplete,
    setIsBusy,
    setErrorMsg,
    stopPlayback,
  ]);
}

/** Reset handler guarded by the same shared in-flight lock. */
function useSimulationReset(
  lock: InFlightLock,
  onResetComplete: (response: SimulateResetResponse) => void,
): () => Promise<void> {
  const { inFlightRef, setIsBusy, setErrorMsg } = lock;
  return useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setIsBusy(true);
    setErrorMsg(null);

    try {
      const res = await resetSimulateNight();
      onResetComplete(res);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Simulation reset failed.',
      );
    } finally {
      inFlightRef.current = false;
      setIsBusy(false);
    }
  }, [inFlightRef, onResetComplete, setIsBusy, setErrorMsg]);
}

/** Interval-driven playback loop; ticks are no-ops while a step is in flight. */
function usePlaybackInterval(
  isPlaying: boolean,
  speed: 1 | 2,
  completed: boolean,
  runSingleStep: () => Promise<void>,
): void {
  useEffect(() => {
    if (!isPlaying || completed) return;

    const intervalMs = speed === 2 ? 950 : 1900;
    const timer = setInterval(() => {
      void runSingleStep();
    }, intervalMs);

    return () => {
      clearInterval(timer);
    };
  }, [isPlaying, speed, completed, runSingleStep]);
}

/** Title row, progress bar, last-event hint, and error alert. */
function SimulateMeta(props: {
  strings: SimStrings;
  progressText: string;
  index: number;
  total: number;
  lastEvent: SimulateNightEvent | null;
  errorMsg: string | null;
}) {
  return (
    <div className="simulate-meta">
      <div className="simulate-title-row">
        <h2 className="simulate-title">{props.strings.title}</h2>
        <span className="simulate-progress-text tabular-nums">
          {props.progressText}
        </span>
      </div>

      <progress
        className="simulate-progress"
        value={props.index}
        max={props.total > 0 ? props.total : 1}
        aria-label={props.progressText}
      />

      {props.lastEvent && (
        <div className="simulate-event-hint">
          <span className="mono-data">[{props.lastEvent.timeLabel}]</span>{' '}
          <strong>{props.lastEvent.channel}</strong> (
          {props.lastEvent.languageTag}): {props.lastEvent.operatorHint}
        </div>
      )}

      {props.errorMsg && (
        <div className="status-message status-message--error" role="alert">
          {props.errorMsg}
        </div>
      )}
    </div>
  );
}

/** Play/pause, step, speed toggle, and reset controls. */
function SimulateControls(props: {
  strings: SimStrings;
  isPlaying: boolean;
  completed: boolean;
  isBusy: boolean;
  speed: 1 | 2;
  onTogglePlay: () => void;
  onStep: () => void;
  onSpeedToggle: () => void;
  onReset: () => void;
}) {
  return (
    <div className="simulate-controls">
      <button
        type="button"
        className={`btn ${props.isPlaying ? 'btn-active-toggle' : 'btn-slate'}`}
        onClick={props.onTogglePlay}
        disabled={props.completed}
      >
        {props.isPlaying ? (
          <>
            <Pause size={16} aria-hidden="true" />
            {props.strings.pause}
          </>
        ) : (
          <>
            <Play size={16} aria-hidden="true" />
            {props.strings.play}
          </>
        )}
      </button>

      <button
        type="button"
        className="btn"
        onClick={props.onStep}
        disabled={props.isBusy || props.completed || props.isPlaying}
      >
        <SkipForward size={16} aria-hidden="true" />
        {props.strings.step}
      </button>

      <button
        type="button"
        className="btn tabular-nums"
        onClick={props.onSpeedToggle}
        aria-pressed={props.speed === 2}
      >
        {props.strings.speedLabel}: {props.speed}x
      </button>

      <button
        type="button"
        className="btn"
        onClick={props.onReset}
        disabled={props.isBusy}
      >
        <RotateCcw size={16} aria-hidden="true" />
        {props.strings.reset}
      </button>
    </div>
  );
}

export function SimulateNightBar({
  uiLang,
  index,
  total,
  completed,
  lastEvent,
  onStepComplete,
  onResetComplete,
}: SimulateNightBarProps) {
  const strings = UI_STRINGS[uiLang].simulateNight;
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 2>(1);
  const lock = useInFlightLock();

  const runSingleStep = useSimulationStepRunner(
    lock,
    completed,
    onStepComplete,
    () => setIsPlaying(false),
  );
  const handleReset = useSimulationReset(lock, onResetComplete);
  usePlaybackInterval(isPlaying, speed, completed, runSingleStep);

  const handleTogglePlay = () => {
    if (completed) return;
    lock.setErrorMsg(null);
    setIsPlaying((prev) => !prev);
  };

  const progressText = completed
    ? `${strings.completed} (${index} / ${total})`
    : `${strings.progressPrefix}: ${index} / ${total}`;

  return (
    <section className="simulate-bar" aria-label={strings.title}>
      <SimulateMeta
        strings={strings}
        progressText={progressText}
        index={index}
        total={total}
        lastEvent={lastEvent}
        errorMsg={lock.errorMsg}
      />
      <SimulateControls
        strings={strings}
        isPlaying={isPlaying}
        completed={completed}
        isBusy={lock.isBusy}
        speed={speed}
        onTogglePlay={handleTogglePlay}
        onStep={() => void runSingleStep()}
        onSpeedToggle={() => setSpeed((prev) => (prev === 1 ? 2 : 1))}
        onReset={() => void handleReset()}
      />
    </section>
  );
}
