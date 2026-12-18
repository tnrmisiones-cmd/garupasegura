import { useMap } from '@vis.gl/react-google-maps';
import { useEffect, useMemo } from 'react';
import { GoogleMapsOverlay } from '@deck.gl/google-maps';
import type { LayersList } from '@deck.gl/core';

export interface DeckGlOverlayProps {
  layers: LayersList;
  onWebglUnavailable?: () => void;
}

function hasWebGL2Support(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

export const DeckGlOverlay: React.FC<DeckGlOverlayProps> = ({ layers, onWebglUnavailable }) => {
  const map = useMap();
  const webglReady = useMemo(() => hasWebGL2Support(), []);

  const deck = useMemo(() => {
    if (!webglReady) return null;
    try {
      return new GoogleMapsOverlay({ interleaved: true });
    } catch {
      return null;
    }
  }, [webglReady]);

  useEffect(() => {
    if (!webglReady || !deck) {
      onWebglUnavailable?.();
    }
  }, [webglReady, deck, onWebglUnavailable]);

  useEffect(() => {
    if (!map || !deck) return;
    try {
      deck.setMap(map);
    } catch {
      onWebglUnavailable?.();
    }
    return () => {
      try {
        deck.setMap(null);
      } catch {
        // Ignore cleanup errors on unmount
      }
    };
  }, [deck, map, onWebglUnavailable]);

  useEffect(() => {
    if (!deck) return;
    try {
      deck.setProps({ layers });
    } catch {
      onWebglUnavailable?.();
    }
  }, [deck, layers, onWebglUnavailable]);

  return null;
};
