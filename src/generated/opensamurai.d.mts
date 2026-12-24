// The Emscripten module native/build.sh makes (npm run wasm): the reconstructed game and native/host.c.

export interface OpenSamuraiFS {
  mkdir(path: string): void;
  mount(type: unknown, opts: object, mountpoint: string): void;
  syncfs(populate: boolean, callback: (err: unknown) => void): void;
  readdir(path: string): string[];
  writeFile(path: string, data: Uint8Array): void;
  readFile(path: string): Uint8Array;
  unlink(path: string): void;
  stat(path: string): { mode: number; size: number };
  isFile(mode: number): boolean;
}

export interface OpenSamuraiModule {
  FS: OpenSamuraiFS;
  IDBFS: unknown;
  callMain(args: string[]): number;
  _skirmish_icons(): number;
  _campaign_map(province: number, firstPortrait: number): number;
  _campaign_windows(rank: number): number;
  _skirmish_start(seed: number): void;
  _skirmish_deploy(red: number, redMirror: number, blue: number, blueMirror: number): void;
  _skirmish_step(): number;
  _encounter_start(seed: number, blueAttacks: number, castle: number, rank: number, red: number, blue: number,
    redGeneralship: number, blueGeneralship: number, irregulars: number, ai: number): void;
  _skirmish_withdraw(blue: number): void;
  _skirmish_men(blue: number): number;
  /** More men, 1 to 128 as in _encounter_start, march onto the field of a battle under way: how many came. */
  _skirmish_reinforce(blue: number, size: number): number;
}

export interface MeleeActor {
  x: number;
  y: number;
  wounds: number;
  visible: boolean;
  /** The program's ninja flag, independent of which side the actor fights for. */
  ninja?: boolean;
  /** A ninja who fights for role 0, for role 1 (the play server's melees). */
  hired?: [boolean, boolean];
}

export interface MeleeFrame {
  floor: number;
  scroll: number;
  paused: boolean;
  /** Slot 0 is the player. Empty enemy slots stay null until reused. */
  actors: (MeleeActor | null)[];
}

export interface OpenSamuraiOptions {
  /** A frame: 320x200 RGBA (a view of the module's memory: copy it before returning). */
  onPresent(rgba: Uint8Array, melee: MeleeFrame | null): void;
  /** The next key event (keyboard.ts's packKey), -1 for none. */
  nextEvent(): number;
  /** Decoded ICONS.PIC before deployment. Copy the 320×200 RGBA view synchronously. */
  onBattleIcons(rgba: Uint8ClampedArray<ArrayBuffer>): void;
  /** A window's picture on page 1 (0xff where it does not reach), and the palette it was loaded with. */
  onWindowArt?(window: number, name: string, page: Uint8Array, palette: Uint8Array): void;
  onTravel?(tiles: Uint8Array, castles: Uint8Array, stamps: Uint8Array, picture: Uint8Array, full: Uint8Array, walkers: Uint8Array, portraits: Uint8Array, palette: Uint8Array): void;
  /** One rendered placement or battle step. Only orders may be written, synchronously. */
  onBattle(live: number, info: Int16Array, units: Int16Array, terrain: Int8Array,
    visible: Uint8Array, orders: Int16Array, figures: Int16Array, blueFigures: Int16Array): void;
  onBattleEnd(): void;
  /** The player fell in a duel or melee (1), or lost (2) or retreated from (3) a battle: true to go on as if won. */
  onFell?(kind: number): Promise<boolean>;
  /** The sound of a frame: mono, 44100 Hz (a view of the module's memory). */
  onAudio(samples: Int16Array): void;
  /** The game has ended (game_run's code: below 0 when the game's files are not all there). */
  onQuit(code: number): void;
  /** The program stopped (abort(): a routine the reconstruction does not have, a failed check). */
  onAbort?(what: unknown): void;
  print?(text: string): void;
  printErr?(text: string): void;
  locateFile?(path: string, prefix: string): string;
  noInitialRun?: boolean;
}

export default function createOpenSamurai(options: OpenSamuraiOptions |
  Pick<OpenSamuraiOptions, "noInitialRun"> & Partial<Pick<OpenSamuraiOptions, "onBattle" | "onBattleIcons" | "onTravel" | "onWindowArt">> & {
    instantiateWasm(imports: WebAssembly.Imports, done: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void): void;
  }): Promise<OpenSamuraiModule>;
