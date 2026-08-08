import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

type Direction = 'up' | 'down' | 'left' | 'right';
type Point = { x: number; y: number };
type EditorTool = 'paint' | 'wall' | 'start';
type TileCell = { source: string; tileX: number; tileY: number; wall: boolean };
type GameMap = {
  version: 1;
  tileSize: number;
  width: number;
  height: number;
  start: { x: number; y: number };
  cells: TileCell[];
};

type SheetDefinition = {
  name: string;
  label: string;
  width: number;
  height: number;
};

const TILE_SIZE = 64;
const SOURCE_TILE_SIZE = 16;
const SPRITE_SIZE = 160;
const PLAYER_RADIUS = 24;
const MAP_FILE_URL = `${import.meta.env.BASE_URL}map.json`;
const MAP_EDITOR_URL = `${import.meta.env.BASE_URL}__room-map`;

const SHEETS: SheetDefinition[] = [
  { name: 'walls_floor', label: 'Walls + floor', width: 208, height: 368 },
  { name: 'decorative_cracks_walls', label: 'Cracked walls', width: 128, height: 512 },
  { name: 'decorative_cracks_floor', label: 'Cracked floor', width: 128, height: 240 },
  { name: 'Objects', label: 'Objects', width: 384, height: 96 },
  { name: 'doors_lever_chest_animation', label: 'Doors + chests', width: 160, height: 192 },
  { name: 'Water_coasts_animation', label: 'Water coasts', width: 352, height: 448 },
  { name: 'water_detilazation_v2', label: 'Water detail', width: 688, height: 576 },
  { name: 'decorative_cracks_coasts_animation', label: 'Cracked coasts', width: 256, height: 336 },
  { name: 'fire_animation', label: 'Fire animation', width: 176, height: 288 },
  { name: 'fire_animation2', label: 'Small fire', width: 96, height: 192 },
  { name: 'trap_animation', label: 'Traps', width: 144, height: 400 },
];

const SHEET_BY_NAME = Object.fromEntries(SHEETS.map((sheet) => [sheet.name, sheet])) as Record<string, SheetDefinition>;
const DEFAULT_FLOOR: Omit<TileCell, 'wall'> = { source: 'walls_floor', tileX: 0, tileY: 22 };
const DEFAULT_WALL: Omit<TileCell, 'wall'> = { source: 'walls_floor', tileX: 0, tileY: 0 };

const ASCII_MAP = [
  '########################',
  '#......................#',
  '#.......#..............#',
  '#.......#.....###......#',
  '#.............#........#',
  '#...####......#........#',
  '#......................#',
  '#...........@..........#',
  '#......................#',
  '#......###.............#',
  '#......................#',
  '#..............####....#',
  '#......................#',
  '#...........+..........#',
  '#......................#',
  '########################',
];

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

function tileCenter(tile: { x: number; y: number }): Point {
  return { x: (tile.x + 0.5) * TILE_SIZE, y: (tile.y + 0.5) * TILE_SIZE };
}

function makeCell(tile: Omit<TileCell, 'wall'>, wall: boolean): TileCell {
  return { ...tile, wall };
}

function createDefaultMap(): GameMap {
  const height = ASCII_MAP.length;
  const width = ASCII_MAP[0].length;
  return {
    version: 1,
    tileSize: TILE_SIZE,
    width,
    height,
    start: { x: 11, y: 7 },
    cells: ASCII_MAP.flatMap((row) =>
      Array.from(row, (character) =>
        character === '#'
          ? makeCell(DEFAULT_WALL, true)
          : makeCell(DEFAULT_FLOOR, false),
      ),
    ),
  };
}

const DEFAULT_MAP = createDefaultMap();

function isValidCell(value: unknown): value is TileCell {
  if (!value || typeof value !== 'object') return false;
  const cell = value as Partial<TileCell>;
  const sheet = SHEET_BY_NAME[cell.source ?? ''];
  return Boolean(
    sheet &&
      Number.isInteger(cell.tileX) &&
      Number.isInteger(cell.tileY) &&
      (cell.tileX ?? -1) >= 0 &&
      (cell.tileY ?? -1) >= 0 &&
      (cell.tileX ?? 0) < sheet.width / SOURCE_TILE_SIZE &&
      (cell.tileY ?? 0) < sheet.height / SOURCE_TILE_SIZE &&
      typeof cell.wall === 'boolean',
  );
}

function normalizeMap(value: unknown): GameMap {
  if (!value || typeof value !== 'object') return DEFAULT_MAP;
  const raw = value as Partial<GameMap> & {
    layout?: string[];
    floorTile?: Omit<TileCell, 'wall'>;
    wallTile?: Omit<TileCell, 'wall'>;
  };
  const width = Number(raw.width);
  const height = Number(raw.height);
  if (
    raw.version !== 1 ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 64 ||
    height > 64 ||
    !raw.start ||
    !Number.isInteger(raw.start.x) ||
    !Number.isInteger(raw.start.y)
  ) {
    return DEFAULT_MAP;
  }

  let cells: TileCell[] | undefined;
  if (Array.isArray(raw.cells) && raw.cells.length === width * height && raw.cells.every(isValidCell)) {
    cells = raw.cells;
  } else if (Array.isArray(raw.layout) && raw.layout.length === height) {
    const floorTile = raw.floorTile && SHEET_BY_NAME[raw.floorTile.source] ? raw.floorTile : DEFAULT_FLOOR;
    const wallTile = raw.wallTile && SHEET_BY_NAME[raw.wallTile.source] ? raw.wallTile : DEFAULT_WALL;
    cells = raw.layout.flatMap((row) =>
      Array.from({ length: width }, (_, column) =>
        row[column] === '#'
          ? makeCell(wallTile, true)
          : makeCell(floorTile, false),
      ),
    );
  }

  if (!cells || cells.length !== width * height) return DEFAULT_MAP;
  return {
    version: 1,
    tileSize: TILE_SIZE,
    width,
    height,
    start: {
      x: clamp(raw.start.x, 0, width - 1),
      y: clamp(raw.start.y, 0, height - 1),
    },
    cells,
  };
}

function tileAt(gameMap: GameMap, column: number, row: number) {
  if (column < 0 || row < 0 || column >= gameMap.width || row >= gameMap.height) return undefined;
  return gameMap.cells[row * gameMap.width + column];
}

function canOccupy(gameMap: GameMap, point: Point) {
  const minColumn = Math.floor((point.x - PLAYER_RADIUS) / TILE_SIZE);
  const maxColumn = Math.floor((point.x + PLAYER_RADIUS) / TILE_SIZE);
  const minRow = Math.floor((point.y - PLAYER_RADIUS) / TILE_SIZE);
  const maxRow = Math.floor((point.y + PLAYER_RADIUS) / TILE_SIZE);

  for (let row = minRow; row <= maxRow; row += 1) {
    for (let column = minColumn; column <= maxColumn; column += 1) {
      if (tileAt(gameMap, column, row)?.wall ?? true) return false;
    }
  }
  return true;
}

function spritePath(state: 'Idle' | 'Running', direction: Direction, frame: number) {
  return `${import.meta.env.BASE_URL}ourcharacter/${state}/animations/${SPRITE_DIRECTIONS[direction]}/${SPRITE_FRAMES[frame]}`;
}

function tilesetPath(source: string) {
  return `${import.meta.env.BASE_URL}tileset/${source}.png`;
}

function tileStyle(cell: Omit<TileCell, 'wall'>, renderSize = TILE_SIZE): React.CSSProperties {
  const sheet = SHEET_BY_NAME[cell.source] ?? SHEETS[0];
  return {
    backgroundImage: `url("${tilesetPath(cell.source)}")`,
    backgroundPosition: `-${cell.tileX * renderSize}px -${cell.tileY * renderSize}px`,
    backgroundSize: `${sheet.width * (renderSize / SOURCE_TILE_SIZE)}px ${sheet.height * (renderSize / SOURCE_TILE_SIZE)}px`,
  };
}

function App() {
  const [gameMap, setGameMap] = useState<GameMap>(DEFAULT_MAP);
  const [mapReady, setMapReady] = useState(false);
  const [player, setPlayer] = useState<Point>(() => tileCenter(DEFAULT_MAP.start));
  const [viewport, setViewport] = useState({ width: 1280, height: 720 });
  const [activeDirections, setActiveDirections] = useState<Direction[]>([]);
  const [isMoving, setIsMoving] = useState(false);
  const [facing, setFacing] = useState<Direction>('down');
  const [animationFrame, setAnimationFrame] = useState(0);
  const [editorOpen, setEditorOpen] = useState(false);
  const [selectedSheet, setSelectedSheet] = useState('walls_floor');
  const [selectedTile, setSelectedTile] = useState<Omit<TileCell, 'wall'>>(DEFAULT_FLOOR);
  const [editorTool, setEditorTool] = useState<EditorTool>('paint');
  const [paintWalls, setPaintWalls] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const playerRef = useRef<Point>(tileCenter(DEFAULT_MAP.start));
  const mapRef = useRef<GameMap>(DEFAULT_MAP);
  const keysRef = useRef<Set<Direction>>(new Set());
  const facingRef = useRef<Direction>('down');
  const frameRef = useRef<number | undefined>(undefined);
  const lastFrameRef = useRef<number | undefined>(undefined);
  const animationClockRef = useRef(0);
  const editorOpenRef = useRef(false);
  const playfieldRef = useRef<HTMLDivElement>(null);

  const world = useMemo(
    () => ({ width: gameMap.width * TILE_SIZE, height: gameMap.height * TILE_SIZE }),
    [gameMap.width, gameMap.height],
  );

  useEffect(() => {
    mapRef.current = gameMap;
  }, [gameMap]);

  useEffect(() => {
    editorOpenRef.current = editorOpen;
    if (editorOpen) {
      keysRef.current.clear();
      setActiveDirections([]);
    }
  }, [editorOpen]);

  useEffect(() => {
    let cancelled = false;
    fetch(`${MAP_FILE_URL}?v=${Date.now()}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((value) => {
        if (cancelled || !value) return;
        const loadedMap = normalizeMap(value);
        mapRef.current = loadedMap;
        playerRef.current = tileCenter(loadedMap.start);
        setPlayer(playerRef.current);
        setGameMap(loadedMap);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setMapReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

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

      if (!editorOpenRef.current) {
        const held = Array.from(keysRef.current);
        let dx = 0;
        let dy = 0;
        held.forEach((direction) => {
          dx += directionVector[direction].x;
          dy += directionVector[direction].y;
        });
        const length = Math.hypot(dx, dy);

        if (length > 0) {
          const currentMap = mapRef.current;
          const distance = 0.35 * elapsed;
          const next = {
            x: clamp(playerRef.current.x + (dx / length) * distance, PLAYER_RADIUS, currentMap.width * TILE_SIZE - PLAYER_RADIUS),
            y: clamp(playerRef.current.y + (dy / length) * distance, PLAYER_RADIUS, currentMap.height * TILE_SIZE - PLAYER_RADIUS),
          };
          if (canOccupy(currentMap, next)) {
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
      }
      frameRef.current = requestAnimationFrame(tick);
    };
    frameRef.current = requestAnimationFrame(tick);
    return () => {
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
    };
  }, []);

  const camera = useMemo(() => ({
    x: clamp(viewport.width / 2 - player.x, viewport.width - world.width, 0),
    y: clamp(viewport.height / 2 - player.y, viewport.height - world.height, 0),
  }), [player, viewport, world]);

  const selectedSheetDefinition = SHEET_BY_NAME[selectedSheet] ?? SHEETS[0];
  const paletteTiles = useMemo(
    () =>
      Array.from(
        {
          length: (selectedSheetDefinition.width / SOURCE_TILE_SIZE) * (selectedSheetDefinition.height / SOURCE_TILE_SIZE),
        },
        (_, index) => ({
          source: selectedSheetDefinition.name,
          tileX: index % (selectedSheetDefinition.width / SOURCE_TILE_SIZE),
          tileY: Math.floor(index / (selectedSheetDefinition.width / SOURCE_TILE_SIZE)),
        })),
    [selectedSheetDefinition],
  );
  const currentSpritePath = spritePath(isMoving ? 'Running' : 'Idle', facing, animationFrame);

  const updateCell = (index: number) => {
    if (!editorOpen) return;
    setGameMap((current) => {
      const cells = [...current.cells];
      if (editorTool === 'start') {
        const x = index % current.width;
        const y = Math.floor(index / current.width);
        cells[index] = { ...cells[index], wall: false };
        const next = { ...current, start: { x, y }, cells };
        return next;
      }
      if (editorTool === 'wall') {
        cells[index] = { ...cells[index], wall: true };
      } else {
        cells[index] = { ...selectedTile, wall: paintWalls };
      }
      return { ...current, cells };
    });
  };

  const saveMap = async () => {
    setSaveState('saving');
    try {
      const response = await fetch(MAP_EDITOR_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(gameMap),
      });
      if (!response.ok) throw new Error('Map save failed');
      setSaveState('saved');
      setEditorOpen(false);
    } catch {
      setSaveState('error');
    }
  };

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

  if (!mapReady) {
    return <main className="game-app loading-screen">Loading room…</main>;
  }

  return (
    <main className={`game-app${editorOpen ? ' is-editing' : ''}`} data-testid="game-app">
      <section className="playfield" ref={playfieldRef} aria-label="Tile-based dungeon room">
        <div className="world-viewport">
          <div
            className="world"
            style={{
              width: world.width,
              height: world.height,
              transform: `translate3d(${camera.x}px, ${camera.y}px, 0)`,
            }}
          >
            <div
              className="tile-map"
              style={{ width: world.width, height: world.height }}
              aria-label={editorOpen ? 'Editable tile map' : 'Dungeon tile map'}
            >
              {gameMap.cells.map((cell, index) => {
                const x = index % gameMap.width;
                const y = Math.floor(index / gameMap.width);
                const isStart = gameMap.start.x === x && gameMap.start.y === y;
                return (
                  <button
                    className={`map-tile${cell.wall ? ' is-wall' : ''}${isStart ? ' is-start' : ''}`}
                    key={`${x}-${y}`}
                    style={{ left: x * TILE_SIZE, top: y * TILE_SIZE, ...tileStyle(cell) }}
                    type="button"
                    aria-label={editorOpen ? `Edit tile ${x + 1}, ${y + 1}` : undefined}
                    onPointerDown={() => updateCell(index)}
                  >
                    {editorOpen && isStart ? <span className="start-marker">@</span> : null}
                  </button>
                );
              })}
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

        {import.meta.env.DEV ? (
          <div className="editor-shell">
            {!editorOpen ? (
              <button className="dev-editor-toggle" type="button" onClick={() => setEditorOpen(true)}>
                Edit map
              </button>
            ) : (
              <aside className="editor-panel" aria-label="Development map editor">
                <div className="editor-heading">
                  <div>
                    <span className="editor-eyebrow">DEV ONLY</span>
                    <h1>Map editor</h1>
                  </div>
                  <button className="editor-close" type="button" onClick={saveMap} aria-label="Save and close">×</button>
                </div>
                <p className="editor-help">Choose a tile, then click cells in the room to paint them.</p>
                <label className="sheet-label" htmlFor="tileset-sheet">Tileset sheet</label>
                <select id="tileset-sheet" value={selectedSheet} onChange={(event) => setSelectedSheet(event.target.value)}>
                  {SHEETS.map((sheet) => <option value={sheet.name} key={sheet.name}>{sheet.label}</option>)}
                </select>
                <div className="palette" aria-label={`${selectedSheetDefinition.label} palette`}>
                  {paletteTiles.map((tile) => (
                    <button
                      className={`palette-tile${selectedTile.source === tile.source && selectedTile.tileX === tile.tileX && selectedTile.tileY === tile.tileY ? ' is-selected' : ''}`}
                      type="button"
                      key={`${tile.source}-${tile.tileX}-${tile.tileY}`}
                      style={tileStyle(tile, 32)}
                      aria-label={`Tile ${tile.tileX + 1}, ${tile.tileY + 1}`}
                      onClick={() => setSelectedTile(tile)}
                    />
                  ))}
                </div>
                <div className="editor-tools" role="group" aria-label="Map editor tools">
                  <button className={editorTool === 'paint' ? 'is-active' : ''} type="button" onClick={() => setEditorTool('paint')}>Paint tiles</button>
                  <button className={editorTool === 'wall' ? 'is-active' : ''} type="button" onClick={() => setEditorTool('wall')}>Mark walls</button>
                  <button className={editorTool === 'start' ? 'is-active' : ''} type="button" onClick={() => setEditorTool('start')}>Set start</button>
                </div>
                {editorTool === 'paint' ? (
                  <label className="wall-setting">
                    <input type="checkbox" checked={paintWalls} onChange={(event) => setPaintWalls(event.target.checked)} />
                    <span>Mark painted/clicked tiles as walls</span>
                  </label>
                ) : null}
                <div className="editor-actions">
                  <button className="save-map" type="button" onClick={saveMap} disabled={saveState === 'saving'}>
                    {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'Saved' : 'Save & exit'}
                  </button>
                  <button className="discard-map" type="button" onClick={saveMap}>Save &amp; exit</button>
                </div>
                {saveState === 'error' ? <p className="save-error">Could not save. Keep the dev server running and try again.</p> : null}
              </aside>
            )}
          </div>
        ) : null}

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