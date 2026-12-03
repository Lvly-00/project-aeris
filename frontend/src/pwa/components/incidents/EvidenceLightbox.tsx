import { useEffect, useRef, useState } from 'react';
import { ActionIcon, Box, Text } from '@mantine/core';
import { X, SearchPlus, SearchMinus } from '@boxicons/react';

interface EvidenceLightboxProps {
  opened: boolean;
  onClose: () => void;
  src: string;
  incidentId: number;
}

const MIN_SCALE = 1;
const MAX_SCALE = 5;
const DOUBLE_TAP_MS = 300;

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

/**
 * Full-screen image viewer with pinch-to-zoom, double-tap-to-zoom,
 * and drag-to-pan when zoomed in. Tap the backdrop to close.
 */
export function EvidenceLightbox({ opened, onClose, src, incidentId }: EvidenceLightboxProps) {
  const [scale, setScale] = useState(1);
  const [translate, setTranslate] = useState({ x: 0, y: 0 });

  // Pinch state
  const lastPinchDist = useRef<number | null>(null);
  const pinchOrigin = useRef({ x: 0, y: 0 });

  // Pan state
  const isDragging = useRef(false);
  const dragStart = useRef({ x: 0, y: 0 });
  const translateAtDragStart = useRef({ x: 0, y: 0 });

  // Double-tap state
  const lastTapTime = useRef(0);
  const lastTapPos = useRef({ x: 0, y: 0 });

  const imgRef = useRef<HTMLDivElement>(null);

  // Reset when closed/reopened
  useEffect(() => {
    if (!opened) {
      setScale(1);
      setTranslate({ x: 0, y: 0 });
    }
  }, [opened]);

  // Clamp translation so the image never drifts too far from centre
  function clampTranslate(tx: number, ty: number, s: number) {
    if (!imgRef.current) return { x: tx, y: ty };
    const rect = imgRef.current.getBoundingClientRect();
    const maxX = Math.max(0, (rect.width * (s - 1)) / 2);
    const maxY = Math.max(0, (rect.height * (s - 1)) / 2);
    return {
      x: clamp(tx, -maxX, maxX),
      y: clamp(ty, -maxY, maxY),
    };
  }

  function resetZoom() {
    setScale(1);
    setTranslate({ x: 0, y: 0 });
  }

  function zoomTo(newScale: number, originX: number, originY: number) {
    if (!imgRef.current) return;
    const rect = imgRef.current.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    // Translate so the zoom origin stays under the finger
    const dx = (originX - cx) * (1 - newScale / scale);
    const dy = (originY - cy) * (1 - newScale / scale);
    const clamped = clampTranslate(translate.x + dx, translate.y + dy, newScale);
    setScale(newScale);
    setTranslate(clamped);
  }

  // ── Touch handlers ────────────────────────────────────────────────────────

  function handleTouchStart(e: React.TouchEvent) {
    if (e.touches.length === 2) {
      // Pinch start
      const dx = e.touches[1].clientX - e.touches[0].clientX;
      const dy = e.touches[1].clientY - e.touches[0].clientY;
      lastPinchDist.current = Math.hypot(dx, dy);
      pinchOrigin.current = {
        x: (e.touches[0].clientX + e.touches[1].clientX) / 2,
        y: (e.touches[0].clientY + e.touches[1].clientY) / 2,
      };
      isDragging.current = false;
    } else if (e.touches.length === 1) {
      const now = Date.now();
      const t = e.touches[0];

      // Double-tap detection
      if (now - lastTapTime.current < DOUBLE_TAP_MS) {
        e.preventDefault();
        if (scale > 1) {
          resetZoom();
        } else {
          zoomTo(2.5, t.clientX, t.clientY);
        }
        lastTapTime.current = 0;
        return;
      }
      lastTapTime.current = now;
      lastTapPos.current = { x: t.clientX, y: t.clientY };

      // Pan start
      isDragging.current = true;
      dragStart.current = { x: t.clientX, y: t.clientY };
      translateAtDragStart.current = { ...translate };
    }
  }

  function handleTouchMove(e: React.TouchEvent) {
    if (e.touches.length === 2 && lastPinchDist.current !== null) {
      e.preventDefault();
      const dx = e.touches[1].clientX - e.touches[0].clientX;
      const dy = e.touches[1].clientY - e.touches[0].clientY;
      const dist = Math.hypot(dx, dy);
      const delta = dist / lastPinchDist.current;
      const newScale = clamp(scale * delta, MIN_SCALE, MAX_SCALE);
      lastPinchDist.current = dist;

      if (!imgRef.current) return;
      const clamped = clampTranslate(translate.x, translate.y, newScale);
      setScale(newScale);
      setTranslate(clamped);
    } else if (e.touches.length === 1 && isDragging.current && scale > 1) {
      e.preventDefault();
      const t = e.touches[0];
      const rawX = translateAtDragStart.current.x + (t.clientX - dragStart.current.x);
      const rawY = translateAtDragStart.current.y + (t.clientY - dragStart.current.y);
      setTranslate(clampTranslate(rawX, rawY, scale));
    }
  }

  function handleTouchEnd(e: React.TouchEvent) {
    if (e.touches.length < 2) {
      lastPinchDist.current = null;
    }
    if (e.touches.length === 0) {
      isDragging.current = false;
    }
  }

  // ── Backdrop tap to close (only when not zoomed) ──────────────────────────
  function handleBackdropClick(e: React.MouseEvent) {
    if (e.target === e.currentTarget && scale <= 1) {
      onClose();
    }
  }

  if (!opened) return null;

  const isZoomed = scale > 1.05;

  return (
    <Box
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        backgroundColor: 'rgba(0,0,0,0.95)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        touchAction: 'none',
      }}
      onClick={handleBackdropClick}
    >
      {/* Close button */}
      <ActionIcon
        variant="filled"
        color="dark"
        size="lg"
        radius="xl"
        onClick={onClose}
        style={{
          position: 'absolute',
          top: 16,
          right: 16,
          zIndex: 10000,
          backgroundColor: 'rgba(0,0,0,0.6)',
          border: '1px solid rgba(255,255,255,0.15)',
        }}
        aria-label="Close image viewer"
      >
        <X width={18} height={18} color="white" />
      </ActionIcon>

      {/* Incident label */}
      <Text
        fz="xs"
        c="rgba(255,255,255,0.5)"
        style={{ position: 'absolute', top: 20, left: 16, zIndex: 10000 }}
      >
        Incident #{incidentId}
      </Text>

      {/* Zoom buttons */}
      <Box
        style={{
          position: 'absolute',
          bottom: 24,
          right: 16,
          zIndex: 10000,
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        <ActionIcon
          variant="filled"
          size="md"
          radius="xl"
          disabled={scale >= MAX_SCALE}
          onClick={() => zoomTo(clamp(scale * 1.5, MIN_SCALE, MAX_SCALE), window.innerWidth / 2, window.innerHeight / 2)}
          style={{ backgroundColor: 'rgba(0,0,0,0.6)', border: '1px solid rgba(255,255,255,0.15)' }}
          aria-label="Zoom in"
        >
          <SearchPlus width={16} height={16} color="white" />
        </ActionIcon>
        <ActionIcon
          variant="filled"
          size="md"
          radius="xl"
          disabled={!isZoomed}
          onClick={() => {
            if (scale <= 1.5) resetZoom();
            else zoomTo(clamp(scale / 1.5, MIN_SCALE, MAX_SCALE), window.innerWidth / 2, window.innerHeight / 2);
          }}
          style={{ backgroundColor: 'rgba(0,0,0,0.6)', border: '1px solid rgba(255,255,255,0.15)' }}
          aria-label="Zoom out"
        >
          <SearchMinus width={16} height={16} color="white" />
        </ActionIcon>
      </Box>

      {/* Double-tap hint */}
      {!isZoomed && (
        <Text
          fz="xs"
          c="rgba(255,255,255,0.35)"
          style={{ position: 'absolute', bottom: 24, left: 0, right: 0, textAlign: 'center', zIndex: 10000, pointerEvents: 'none' }}
        >
          Double-tap or pinch to zoom
        </Text>
      )}

      {/* Image container */}
      <Box
        ref={imgRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{
          width: '100vw',
          height: '100dvh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: isZoomed ? 'grab' : 'default',
          userSelect: 'none',
        }}
      >
        <img
          src={src}
          alt={`Evidence captured for incident ${incidentId}`}
          draggable={false}
          style={{
            maxWidth: '100vw',
            maxHeight: '100dvh',
            objectFit: 'contain',
            transform: `scale(${scale}) translate(${translate.x / scale}px, ${translate.y / scale}px)`,
            transformOrigin: 'center center',
            transition: isDragging.current ? 'none' : 'transform 0.15s ease',
            userSelect: 'none',
            WebkitUserSelect: 'none',
            display: 'block',
          }}
        />
      </Box>
    </Box>
  );
}
