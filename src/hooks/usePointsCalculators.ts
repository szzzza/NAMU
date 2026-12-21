import { useEffect, useState } from 'react';
import { PointsCalculatorV2 } from '../types';
import { subscribePointsCalculators } from '../services/pointsCalculatorService';

interface PointsCalculatorsStoreState {
  calculators: PointsCalculatorV2[];
  loading: boolean;
  error: string | null;
}

type Listener = (state: PointsCalculatorsStoreState) => void;

let sharedState: PointsCalculatorsStoreState = {
  calculators: [],
  loading: true,
  error: null,
};

const listeners = new Set<Listener>();
let firestoreUnsub: (() => void) | null = null;

function notifyAll() {
  for (const listener of listeners) {
    listener(sharedState);
  }
}

function ensureSubscribed() {
  if (firestoreUnsub) return;
  sharedState = { ...sharedState, loading: sharedState.calculators.length === 0, error: null };
  firestoreUnsub = subscribePointsCalculators(
    (list) => {
      sharedState = {
        calculators: list,
        loading: false,
        error: null,
      };
      notifyAll();
    },
    (err: any) => {
      sharedState = {
        ...sharedState,
        loading: false,
        error: err?.message || '점수제 계산기 목록을 불러오지 못했습니다.',
      };
      notifyAll();
    }
  );
}

function maybeUnsubscribe() {
  if (listeners.size === 0 && firestoreUnsub) {
    firestoreUnsub();
    firestoreUnsub = null;
  }
}

/**
 * Shared singleton subscription hook for `admin_settings/pointsCalculators/calculators`.
 * Multiple screens mounting simultaneously share a single Firestore onSnapshot listener.
 */
export function usePointsCalculators() {
  const [state, setState] = useState<PointsCalculatorsStoreState>(sharedState);

  useEffect(() => {
    listeners.add(setState);
    ensureSubscribed();
    setState(sharedState);

    return () => {
      listeners.delete(setState);
      maybeUnsubscribe();
    };
  }, []);

  return state;
}
