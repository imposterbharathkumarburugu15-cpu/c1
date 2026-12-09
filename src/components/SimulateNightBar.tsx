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
  const [isBusy, setIsBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Strict in-flight lock so Play never overlaps API requests
  const inFlightRef = useRef(false);

  useEffect(() => {
    if (completed) {
      setIsPlaying(false);
    }
  }, [completed]);

  const runSingleStep = useCallback(async () => {
    if (inFlightRef.current || completed) return;
    inFlightRef.current = true;
    setIsBusy(true);
    setErrorMsg(null);

    try {
      const res = await stepSimulateNight();
      if (res.completed || res.done) {
        setIsPlaying(false);
      }
      onStepComplete(res);
    } catch (err) {
      setIsPlaying(false);
      setErrorMsg(
        err instanceof Error ? err.message : 'Simulation step failed.',
      );
    } finally {
      inFlightRef.current = false;
      setIsBusy(false);
    }
  }, [completed, onStepComplete]);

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

  const handleTogglePlay = () => {
    if (completed) return;
    setErrorMsg(null);
    setIsPlaying((prev) => !prev);
  };

  const handleReset = async () => {
    if (inFlightRef.current) return;
    setIsPlaying(false);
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
  };

  const progressText = completed
    ? `${strings.completed} (${index} / ${total})`
    : `${strings.progressPrefix}: ${index} / ${total}`;

  return (
    <section className="simulate-bar" aria-label={strings.title}>
      <div className="simulate-meta">
        <div className="simulate-title-row">
          <h2 className="simulate-title">{strings.title}</h2>
          <span className="simulate-progress-text tabular-nums">
            {progressText}
          </span>
        </div>

        <progress
          className="simulate-progress"
          value={index}
          max={total > 0 ? total : 1}
          aria-label={progressText}
        />

        {lastEvent && (
          <div className="simulate-event-hint">
            <span className="mono-data">[{lastEvent.timeLabel}]</span>{' '}
            <strong>{lastEvent.channel}</strong> ({lastEvent.languageTag}):{' '}
            {lastEvent.operatorHint}
          </div>
        )}

        {errorMsg && (
          <div className="status-message status-message--error" role="alert">
            {errorMsg}
          </div>
        )}
      </div>

      <div className="simulate-controls">
        <button
          type="button"
          className={`btn ${isPlaying ? 'btn-active-toggle' : 'btn-slate'}`}
          onClick={handleTogglePlay}
          disabled={completed}
        >
          {isPlaying ? (
            <>
              <Pause size={16} aria-hidden="true" />
              {strings.pause}
            </>
          ) : (
            <>
              <Play size={16} aria-hidden="true" />
              {strings.play}
            </>
          )}
        </button>

        <button
          type="button"
          className="btn"
          onClick={() => void runSingleStep()}
          disabled={isBusy || completed || isPlaying}
        >
          <SkipForward size={16} aria-hidden="true" />
          {strings.step}
        </button>

        <button
          type="button"
          className="btn tabular-nums"
          onClick={() => setSpeed((prev) => (prev === 1 ? 2 : 1))}
          aria-pressed={speed === 2}
        >
          {strings.speedLabel}: {speed}x
        </button>

        <button
          type="button"
          className="btn"
          onClick={() => void handleReset()}
          disabled={isBusy}
        >
          <RotateCcw size={16} aria-hidden="true" />
          {strings.reset}
        </button>
      </div>
    </section>
  );
}
