import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

type Direction = 'up' | 'down' | 'left' | 'right';
type Point = { x: number; y: number };

/*
 * Replace this with your own room layout.
 * # = wall, . = floor, + = marker, @ = player start.
 */
const ASCII_MAP = [
  '####################################',
  '#..................................#',
  '#..............#...................#',
  '#..............#...................#',
  '#..............#......###..........#',
  '#....................#.............#',
  '#....................#.............#',
  '#...........####..................#',
  '#..................................#',
  '#......###.........................#',
  '#..................................#',
  '#.......................####.......#',
  '#..................................#',
  '#.................@................#',
  '#..................................#',
  '#......####.......................#',
  '#..................................#',
  '#.....................#............#',
  '#.....................#............#',
  '#..........###....................#',
  '#..................................#',
  '#....................+.............#',
  '#..................................#',
  '####################################',
];

const TILE_SIZE = 64;
const MAP_WIDTH = Math.max(...ASCII_MAP.map((row) => row.length));
const MAP_HEIGHT = ASCII_MAP.length;
const WORLD = { width: MAP_WIDTH * TILE_SIZE, height: MAP_HEIGHT * TILE_SIZE };
const PLAYER_RADIUS = 20;
const START_TILE = ASCII_MAP.reduce(
  (found, row, y) => found ?? (row.indexOf('@') >= 0 ? { x: row.indexOf('@'), y } : undefined),
  undefined as { x: number; y: number } | undefined,
) ?? { x: Math.floor(MAP_WIDTH / 2), y: Math.floor(MAP_HEIGHT / 2) };
const START: Point = {
  x: (START_TILE.x + 0.5) * TILE_SIZE,
  y: (START_TILE.y + 0.5) * TILE_SIZE,
};
const SPRITE_DIRECTIONS: Record<Direction, string> = {
  up: 'north',
  down: 'south',
  left: 'west',
  right: 'east',
};
const SPRITE_FRAMES = Array.from({ length: 8 }, (_, frame) => `frame_${String(frame).padStart(3, '0')}.png`);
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

function tileAt(column: number, row: number) {
  return ASCII_MAP[row]?.[column] ?? '#';
}

function spritePath(state: 'Idle' | 'Running', direction: Direction, frame: number) {
  return `${import.meta.env.BASE_URL}ourcharacter/${state}/animations/${SPRITE_DIRECTIONS[direction]}/${SPRITE_FRAMES[frame]}`;
}

function canOccupy(point: Point) {
  const minColumn = Math.floor((point.x - PLAYER_RADIUS) / TILE_SIZE);
  const maxColumn = Math.floor((point.x + PLAYER_RADIUS) / TILE_SIZE);
  const minRow = Math.floor((point.y - PLAYER_RADIUS) / TILE_SIZE);
  const maxRow = Math.floor((point.y + PLAYER_RADIUS) / TILE_SIZE);

  for (let row = minRow; row <= maxRow; row += 1) {
    for (let column = minColumn; column <= maxColumn; column += 1) {
      if (tileAt(column, row) === '#') return false;
    }
  }
  return true;
}

function App() {
  const [player, setPlayer] = useState<Point>(START);
  const [viewport, setViewport] = useState({ width: 1280, height: 720 });
  const [activeDirections, setActiveDirections] = useState<Direction[]>([]);
  const [isMoving, setIsMoving] = useState(false);
  const [facing, setFacing] = useState<Direction>('down');
  const [animationFrame, setAnimationFrame] = useState(0);
  const playerRef = useRef<Point>(START);
  const keysRef = useRef<Set<Direction>>(new Set());
  const facingRef = useRef<Direction>('down');
  const frameRef = useRef<number | undefined>(undefined);
  const lastFrameRef = useRef<number | undefined>(undefined);
  const animationClockRef = useRef(0);
  const playfieldRef = useRef<HTMLDivElement>(null);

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
      if (!direction) return;
      event.preventDefault();
      setDirection(direction, true);
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      const direction = keyDirections[event.key];
      if (!direction) return;
      event.preventDefault();
      setDirection(direction, false);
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
    };
  }, [setDirection]);

  useEffect(() => {
    const preload = SPRITE_FRAMES.flatMap((frame) =>
      (['Idle', 'Running'] as const).flatMap((state) =>
        (Object.keys(SPRITE_DIRECTIONS) as Direction[]).map((direction) => {
          const image = new Image();
          image.src = spritePath(state, direction, Number(frame.slice(6, 9)));
          return image;
        }),
      ),
    );
    return () => {
      preload.forEach((image) => {
        image.src = '';
      });
    };
  }, []);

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

      if (length > 0) {
        const distance = 0.35 * elapsed;
        const next = {
          x: clamp(playerRef.current.x + (dx / length) * distance, PLAYER_RADIUS, WORLD.width - PLAYER_RADIUS),
          y: clamp(playerRef.current.y + (dy / length) * distance, PLAYER_RADIUS, WORLD.height - PLAYER_RADIUS),
        };
        if (canOccupy(next)) {
          playerRef.current = next;
          setPlayer(next);
        }
        setIsMoving(true);
        animationClockRef.current += elapsed;
        if (animationClockRef.current >= 90) {
          animationClockRef.current = 0;
          setAnimationFrame((frame) => (frame + 1) % 8);
        }
      } else {
        setIsMoving(false);
        animationClockRef.current += elapsed;
        if (animationClockRef.current >= 180) {
          animationClockRef.current = 0;
          setAnimationFrame((frame) => (frame + 1) % 8);
        }
      }
      frameRef.current = requestAnimationFrame(tick);
    };
    frameRef.current = requestAnimationFrame(tick);
    return () => {
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
    };
  }, []);

  const camera = useMemo(() => ({
    x: clamp(viewport.width / 2 - player.x, viewport.width - WORLD.width, 0),
    y: clamp(viewport.height / 2 - player.y, viewport.height - WORLD.height, 0),
  }), [player, viewport]);

  const currentSpritePath = spritePath(isMoving ? 'Running' : 'Idle', facing, animationFrame);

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
    <main className="game-app" data-testid="game-app">
      <section className="playfield" ref={playfieldRef} aria-label="ASCII dungeon room">
        <div className="world-viewport">
          <div className="world" style={{ transform: `translate3d(${camera.x}px, ${camera.y}px, 0)` }}>
            <div className="tile-map" aria-label="Editable ASCII tile map">
              {ASCII_MAP.flatMap((row, y) =>
                Array.from(row).map((character, x) => (
                  <span
                    className={`map-tile tile-${character === '#' ? 'wall' : character === '+' ? 'marker' : character === '@' ? 'start' : 'floor'}`}
                    key={`${x}-${y}`}
                    style={{ left: x * TILE_SIZE, top: y * TILE_SIZE }}
                    aria-hidden="true"
                  >
                    {character}
                  </span>
                )),
              )}
            </div>
            <div
              className={`player${isMoving ? ' is-moving' : ''}`}
              style={{ left: player.x, top: player.y }}
              data-testid="player-character"
              aria-label="Our character"
            >
              <img className="player-sprite" src={currentSpritePath} alt="" draggable={false} />
            </div>
          </div>
        </div>

        <div className="dpad" aria-label="Touch movement controls" data-testid="dpad-controls">
          {dpadButton('up', 'up')}
          {dpadButton('left', 'left')}
          <span className="dpad-button dpad-center" aria-hidden="true" />
          {dpadButton('right', 'right')}
          {dpadButton('down', 'down')}
        </div>
      </section>
    </main>
  );
}

export default App;