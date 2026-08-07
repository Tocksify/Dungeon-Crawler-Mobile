import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

type Direction = 'up' | 'down' | 'left' | 'right';
type Point = { x: number; y: number };
type TileKind = 'stone' | 'cracked' | 'moss' | 'inlaid';

const WORLD = { width: 2400, height: 1600 };
const PLAYER_RADIUS = 28;
const ROOM_PADDING = 112;
const START: Point = { x: 1200, y: 800 };
const TILE_SIZE = 80;
const TILE_COLUMNS = WORLD.width / TILE_SIZE;
const TILE_ROWS = WORLD.height / TILE_SIZE;
const TILE_MAP: { x: number; y: number; kind: TileKind }[] = Array.from(
  { length: TILE_COLUMNS * TILE_ROWS },
  (_, index) => {
    const x = index % TILE_COLUMNS;
    const y = Math.floor(index / TILE_COLUMNS);
    const edge = x === 0 || y === 0 || x === TILE_COLUMNS - 1 || y === TILE_ROWS - 1;
    const pattern = (x * 13 + y * 7) % 19;
    return {
      x,
      y,
      kind: edge ? 'inlaid' : pattern === 0 ? 'moss' : pattern % 7 === 0 ? 'cracked' : 'stone',
    };
  },
);

const directionVector: Record<Direction, Point> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

const keyDirections: Record<string, Direction> = {
  w: 'up',
  W: 'up',
  ArrowUp: 'up',
  s: 'down',
  S: 'down',
  ArrowDown: 'down',
  a: 'left',
  A: 'left',
  ArrowLeft: 'left',
  d: 'right',
  D: 'right',
  ArrowRight: 'right',
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function App() {
  const [player, setPlayer] = useState<Point>(START);
  const [viewport, setViewport] = useState({ width: 1280, height: 720 });
  const [activeDirections, setActiveDirections] = useState<Direction[]>([]);
  const [isMoving, setIsMoving] = useState(false);
  const [bumped, setBumped] = useState(false);
  const [facing, setFacing] = useState<Direction>('down');
  const [attacking, setAttacking] = useState(false);
  const [attackDirection, setAttackDirection] = useState<Direction>('down');
  const [notice, setNotice] = useState('');
  const playerRef = useRef<Point>(START);
  const keysRef = useRef<Set<Direction>>(new Set());
  const facingRef = useRef<Direction>('down');
  const frameRef = useRef<number | undefined>(undefined);
  const lastFrameRef = useRef<number | undefined>(undefined);
  const bumpTimeoutRef = useRef<number | undefined>(undefined);
  const noticeTimeoutRef = useRef<number | undefined>(undefined);
  const attackTimeoutRef = useRef<number | undefined>(undefined);
  const playfieldRef = useRef<HTMLDivElement>(null);

  const announce = useCallback((message: string) => {
    setNotice(message);
    window.clearTimeout(noticeTimeoutRef.current);
    noticeTimeoutRef.current = window.setTimeout(() => setNotice(''), 1300);
  }, []);

  const reset = useCallback(() => {
    playerRef.current = START;
    setPlayer(START);
    keysRef.current.clear();
    setActiveDirections([]);
    facingRef.current = 'down';
    setFacing('down');
    setAttacking(false);
    window.clearTimeout(attackTimeoutRef.current);
    announce('Run reset');
  }, [announce]);

  const setDirection = useCallback((direction: Direction, active: boolean) => {
    if (active) {
      keysRef.current.add(direction);
      facingRef.current = direction;
      setFacing(direction);
    } else {
      keysRef.current.delete(direction);
    }
    setActiveDirections(Array.from(keysRef.current));
  }, []);

  const attack = useCallback(() => {
    if (attacking) return;
    const direction = facingRef.current;
    setAttackDirection(direction);
    setAttacking(true);
    announce(`${direction.toUpperCase()} strike / cone active`);
    window.clearTimeout(attackTimeoutRef.current);
    attackTimeoutRef.current = window.setTimeout(() => setAttacking(false), 280);
  }, [announce, attacking]);

  useEffect(() => {
    const updateViewport = () => {
      if (!playfieldRef.current) return;
      const rect = playfieldRef.current.getBoundingClientRect();
      setViewport({ width: rect.width, height: rect.height });
    };
    updateViewport();
    const observer = new ResizeObserver(updateViewport);
    if (playfieldRef.current) observer.observe(playfieldRef.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const direction = keyDirections[event.key];
      if (direction) {
        event.preventDefault();
        setDirection(direction, true);
        return;
      }
      if (event.code === 'Space') {
        event.preventDefault();
        if (!event.repeat) attack();
      }
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      const direction = keyDirections[event.key];
      if (direction) {
        event.preventDefault();
        setDirection(direction, false);
      }
      if (event.code === 'Space') event.preventDefault();
    };
    const clearKeys = () => {
      keysRef.current.clear();
      setActiveDirections([]);
    };
    window.addEventListener('keydown', handleKeyDown, { passive: false });
    window.addEventListener('keyup', handleKeyUp, { passive: false });
    window.addEventListener('blur', clearKeys);
    document.addEventListener('visibilitychange', clearKeys);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', clearKeys);
      document.removeEventListener('visibilitychange', clearKeys);
      window.clearTimeout(attackTimeoutRef.current);
    };
  }, [attack, setDirection]);

  useEffect(() => {
    const tick = (timestamp: number) => {
      const previous = lastFrameRef.current ?? timestamp;
      const elapsed = Math.min(40, timestamp - previous);
      lastFrameRef.current = timestamp;
      const held = Array.from(keysRef.current);
      let dx = 0;
      let dy = 0;
      held.forEach((direction) => {
        dx += directionVector[direction].x;
        dy += directionVector[direction].y;
      });
      const length = Math.hypot(dx, dy);
      let next = playerRef.current;
      if (length > 0) {
        const leadingDirection = held[held.length - 1];
        if (leadingDirection && leadingDirection !== facingRef.current) {
          facingRef.current = leadingDirection;
          setFacing(leadingDirection);
        }
        const distance = 0.35 * elapsed;
        next = {
          x: clamp(playerRef.current.x + (dx / length) * distance, ROOM_PADDING, WORLD.width - ROOM_PADDING),
          y: clamp(playerRef.current.y + (dy / length) * distance, ROOM_PADDING, WORLD.height - ROOM_PADDING),
        };
        if (next.x !== playerRef.current.x || next.y !== playerRef.current.y) {
          playerRef.current = next;
          setPlayer(next);
          setIsMoving(true);
        } else {
          setIsMoving(false);
          if (!bumped) {
            setBumped(true);
            window.clearTimeout(bumpTimeoutRef.current);
            bumpTimeoutRef.current = window.setTimeout(() => setBumped(false), 180);
          }
        }
      } else {
        setIsMoving(false);
      }
      frameRef.current = requestAnimationFrame(tick);
    };
    frameRef.current = requestAnimationFrame(tick);
    return () => {
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
      window.clearTimeout(bumpTimeoutRef.current);
      window.clearTimeout(noticeTimeoutRef.current);
    };
  }, [bumped]);

  const camera = useMemo(() => ({
    x: clamp(viewport.width / 2 - player.x, viewport.width - WORLD.width, 0),
    y: clamp(viewport.height / 2 - player.y, viewport.height - WORLD.height, 0),
  }), [player, viewport]);

  const displayX = Math.round(player.x / 10);
  const displayY = Math.round(player.y / 10);

  const dpadButton = (direction: Direction, label: string) => (
    <button
      className={`dpad-button dpad-${direction}${activeDirections.includes(direction) ? ' is-active' : ''}`}
      type="button"
      aria-label={`Move ${label}`}
      data-testid={`button-move-${direction}`}
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        setDirection(direction, true);
      }}
      onPointerUp={() => setDirection(direction, false)}
      onPointerCancel={() => setDirection(direction, false)}
      onPointerLeave={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) return;
        setDirection(direction, false);
      }}
    >
      <span aria-hidden="true">{label === 'up' ? '↑' : label === 'down' ? '↓' : label === 'left' ? '←' : '→'}</span>
    </button>
  );

  return (
    <main className={`game-app${attacking ? ' is-attacking' : ''}`} data-testid="game-app">
      <header className="topbar">
        <div className="brand-lockup" data-testid="text-game-brand">
          <span className="brand-mark" aria-hidden="true" />
          <span className="brand-copy">
            <span className="brand-name">VESTIGE</span>
            <span className="brand-subtitle">a room between rooms</span>
          </span>
        </div>
        <div className="run-state" data-testid="status-run-state">
          <span className="run-dot" aria-hidden="true" />
          <span>{attacking ? 'RUN 01 / STRIKING' : 'RUN 01 / ACTIVE'}</span>
        </div>
      </header>

      <section className="playfield" ref={playfieldRef} aria-label="The Gloam dungeon room">
        <div className="world-viewport">
          <div className="world" style={{ transform: `translate3d(${camera.x}px, ${camera.y}px, 0)` }}>
            <div className="room-floor" aria-hidden="true" />
              <div className="tile-map" aria-label="Stone tile map">
                {TILE_MAP.map((tile) => (
                  <span
                    className={`map-tile tile-${tile.kind}`}
                    key={`${tile.x}-${tile.y}`}
                    style={{ left: tile.x * TILE_SIZE, top: tile.y * TILE_SIZE }}
                    aria-hidden="true"
                  />
                ))}
              </div>
            <div className="wall wall-north" aria-hidden="true" />
            <div className="wall wall-south" aria-hidden="true" />
            <div className="wall wall-west" aria-hidden="true" />
            <div className="wall wall-east" aria-hidden="true" />
            <div className="pillar pillar-a" aria-hidden="true" />
            <div className="pillar pillar-b" aria-hidden="true" />
            <div className="pillar pillar-c" aria-hidden="true" />
            <div className="pillar pillar-d" aria-hidden="true" />
            <div className="altar" aria-hidden="true" />
            <div className="rune rune-a" aria-hidden="true" />
            <div className="rune rune-b" aria-hidden="true" />
            <div className="rune rune-c" aria-hidden="true" />
            <div className="brazier brazier-a" aria-hidden="true" />
            <div className="brazier brazier-b" aria-hidden="true" />
            <div className="brazier brazier-c" aria-hidden="true" />
            <div className="brazier brazier-d" aria-hidden="true" />
              {attacking && (
                <div
                  className={`attack-cone attack-cone-${attackDirection}`}
                  style={{ left: player.x, top: player.y }}
                  data-testid="attack-cone-hitbox"
                  aria-label={`${attackDirection} cone hitbox`}
                />
              )}
            <div
                className={`player player-facing-${facing}${isMoving ? ' is-moving' : ''}${bumped ? ' is-bumping' : ''}`}
              style={{ left: player.x, top: player.y }}
              data-testid="player-character"
              aria-label="Player character"
            >
              <span className="player-aura" aria-hidden="true" />
              <span className="player-shadow" aria-hidden="true" />
              <span className="player-cloak" aria-hidden="true" />
            </div>
          </div>
        </div>

        <div className="hud">
          <div className="hud-panel room-card" data-testid="panel-room-status">
            <p className="eyebrow">Current chamber</p>
            <h1 className="room-title">THE GLOAM</h1>
            <div className="room-coordinates">
              <span>POS <strong data-testid="text-player-position">{displayX}:{displayY}</strong></span>
              <span>DEPTH <strong>03</strong></span>
            </div>
            <div className={`combat-readout${attacking ? ' is-live' : ''}`} data-testid="status-combat">
              <span>STANCE</span>
              <strong>{attacking ? `STRIKE / ${attackDirection.toUpperCase()}` : `READY / ${facing.toUpperCase()}`}</strong>
            </div>
            <button className="restart-button" type="button" onClick={reset} data-testid="button-reset-run">
              <span aria-hidden="true">↺</span>
              Reset run
            </button>
          </div>
          <div className="hud-panel vitals-card" data-testid="panel-vitals">
            <div className="vital-row">
              <span>Vitality</span>
              <span className="health-pips" aria-label="Two of three vitality">
                <span className="health-pip" /><span className="health-pip" /><span className="health-pip" />
              </span>
            </div>
            <div className="vital-row">
              <span>Resonance</span>
              <span className="progress-track"><span className="progress-value" /></span>
            </div>
          </div>
        </div>

        <div className="controls-note" data-testid="text-controls-note">
          <span className="key">W</span>
          <span className="key">A</span>
          <span className="key">S</span>
          <span className="key">D</span>
          <span>move · space to strike</span>
        </div>
        <span className="boundary-hint">stay within the veil</span>
        {notice && <div className="toast-message" data-testid="status-game-notice">{notice}</div>}

        <div className="dpad" aria-label="Touch movement controls" data-testid="dpad-controls">
          {dpadButton('up', 'up')}
          {dpadButton('left', 'left')}
          <span className="dpad-button dpad-center" aria-hidden="true" />
          {dpadButton('right', 'right')}
          {dpadButton('down', 'down')}
        </div>
        <button
          className={`attack-button${attacking ? ' is-active' : ''}`}
          type="button"
          onPointerDown={(event) => {
            event.preventDefault();
            attack();
          }}
          aria-label="Attack with cone hitbox"
          data-testid="button-attack"
        >
          <span className="attack-button-glyph" aria-hidden="true">+</span>
          <span>Strike</span>
        </button>
      </section>
    </main>
  );
}

export default App;