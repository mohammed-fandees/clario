import type { CgraphEdge } from '@clario/schema';
import { useEffect, useRef } from 'react';
import { packetDuration, packetFrame } from './packet.ts';
import { type EdgeTone, edgeLook } from './path-state.ts';
import { arrowHead, type Point, roundedPath } from './route.ts';

export interface DrawnEdge {
  edge: CgraphEdge;
  points: Point[];
  tone: EdgeTone;
  toNoise: boolean;
}

const COLOR = {
  filament: 'var(--filament)',
  muted: 'var(--muted)',
  danger: 'var(--danger)',
} as const;

export interface Flight {
  /** Changes for every new trip, so a fresh packet starts even along the same edge. */
  key: number;
  edgeId: string;
}

interface EdgeLayerProps {
  width: number;
  height: number;
  edges: DrawnEdge[];
  flight: Flight | null;
  speed: number;
  onLanded: (key: number) => void;
}

export function EdgeLayer({ width, height, edges, flight, speed, onLanded }: EdgeLayerProps) {
  const paths = useRef(new Map<string, SVGPathElement>());

  return (
    <svg
      width={width}
      height={height}
      className="pointer-events-none absolute left-0 top-0 overflow-visible"
      aria-hidden="true"
    >
      {edges.map(({ edge, points, tone, toNoise }) => {
        const look = edgeLook({ edge, tone, toNoise });
        const color = COLOR[look.color];
        return (
          <g key={edge.id} className="edge" style={{ opacity: look.opacity }}>
            <path
              ref={(el) => {
                if (el) paths.current.set(edge.id, el);
                else paths.current.delete(edge.id);
              }}
              data-edge-id={edge.id}
              data-edge-from={edge.from}
              data-edge-to={edge.to}
              data-tone={tone}
              d={roundedPath(points)}
              fill="none"
              stroke={color}
              strokeWidth={look.width}
              strokeDasharray={look.dash || 'none'}
              strokeLinecap="round"
              style={{ stroke: color }}
            />
            <path d={arrowHead(points)} fill={color} style={{ fill: color }} />
          </g>
        );
      })}
      {flight && (
        <Packet
          key={flight.key}
          path={paths.current.get(flight.edgeId)}
          speed={speed}
          onLanded={() => onLanded(flight.key)}
        />
      )}
    </svg>
  );
}

/** One teal dot that travels its whole edge, caller to callee, then removes itself. */
function Packet({
  path,
  speed,
  onLanded,
}: {
  path: SVGPathElement | undefined;
  speed: number;
  onLanded: () => void;
}) {
  const dot = useRef<SVGCircleElement>(null);
  const live = useRef({ speed, onLanded });
  live.current = { speed, onLanded };

  useEffect(() => {
    const el = dot.current;
    if (!path || !el) {
      live.current.onLanded();
      return;
    }
    const length = path.getTotalLength();
    const duration = packetDuration(length, live.current.speed);
    const start = performance.now();
    let frame = 0;

    const draw = (now: number) => {
      const k = Math.min(1, (now - start) / duration);
      const { along, opacity } = packetFrame(k);
      const at = path.getPointAtLength(along * length);
      el.setAttribute('cx', String(at.x));
      el.setAttribute('cy', String(at.y));
      el.style.opacity = String(opacity);
      if (k < 1) frame = requestAnimationFrame(draw);
      else live.current.onLanded();
    };
    draw(start);
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [path]);

  const origin = path?.getPointAtLength(0);
  return (
    <circle
      ref={dot}
      data-packet
      r="5"
      cx={origin?.x ?? 0}
      cy={origin?.y ?? 0}
      fill="var(--current)"
      style={{ opacity: 0 }}
    />
  );
}
