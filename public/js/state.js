/**
 * Centralized frontend application state and UI option collectors.
 */

import { $ } from './utils/dom.js';

export const state = {
  meta: null,
  milstd: null,
  milstdFlatIndex: [],
  items: [],
  stats: null,
  uniqueTypes: [],
  activeClock: null,
  activeTab: 'map',
  quickFilter: 'all',
  selectedSides: new Set(),
  selectedForces: new Set(),
  selectedPlatClasses: new Set(),
  aggEchelonMode: 'all',
  aggAllowedEchelons: new Set(['16', '15', '14', '12', '00']),
  aggOnlyMode: false,
  prevNonAggPlatClasses: null,
  identityOverrides: {},
  friendlyObserverSides: new Set([2, 3]),
  excludedMappingKeys: new Set(),
  excludedUnitIds: new Set(),
  stagedUpload: { datspot: null, datorg: null, datevent: null },
  pickerContext: null,

  // AAR Replay state
  timeline: null,
  replayTime: 0,
  isPlaying: false,
  replaySpeed: 1,
  replayLoop: false,
  battleLogFilter: 'key',
  lastHighlightedLogId: null,
};

export function collectOptions() {
  const fowRadio = document.querySelector('input[name="fowMode"]:checked');
  return {
    sides: state.selectedSides.size > 0 ? [...state.selectedSides] : [],
    forces: state.selectedForces.size > 0 ? [...state.selectedForces] : [],
    platClasses: state.selectedPlatClasses.size > 0 ? [...state.selectedPlatClasses] : [],
    includeAggregated: $('chkIncludeAggregated').checked,
    hideEmptyAggregated: true,
    aggMinEchelon: ['16', '15', '14', '12'].includes(state.aggEchelonMode) ? Number(state.aggEchelonMode) : null,
    aggAllowedEchelons: state.aggEchelonMode === 'custom' ? [...state.aggAllowedEchelons] : null,
    synthesizeDisaggregated830: $('chkSynthAgg830') ? $('chkSynthAgg830').checked : true,
    hideMountedPassengers: $('chkHideMounted').checked,
    includeDismounts: $('chkIncludeDismounts').checked,
    includeDestroyed: $('chkIncludeDestroyed').checked,
    onlyMoving: $('chkOnlyMoving').checked,
    stripIdSuffix: $('chkStripIdSuffix').checked,
    fogOfWarMode: fowRadio ? fowRadio.value : 'ground_truth',
    friendlyObserverSides: [...state.friendlyObserverSides],
    useLastSpottedCoords: $('chkLastSpottedCoords').checked,
    identityOverrides: { ...state.identityOverrides },
    sidcContext: $('selSidcContext').value,
    simStartIso: $('simStartInput').value || '',
    friendlyReliability: $('selRelFriend').value,
    hostileReliability: $('selRelHostile').value,
    excludedMappingKeys: [...state.excludedMappingKeys],
    excludedUnitIds: [...state.excludedUnitIds],
  };
}

export function getNearestSnapshotClock(t) {
  const clocks = state.timeline?.clocks || state.meta?.availableClocks?.map((c) => c.clock) || [];
  if (!clocks.length) return state.activeClock;
  let best = clocks[0];
  let bestDiff = Math.abs(best - t);
  for (const c of clocks) {
    const d = Math.abs(c - t);
    if (d < bestDiff) {
      bestDiff = d;
      best = c;
    }
  }
  return best;
}
