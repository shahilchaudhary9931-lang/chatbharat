export interface GamePlayer { id: string; name: string }

export type GameKind = "ludo" | "carrom" | "car" | "temple";

export interface GameMeta {
  kind: GameKind;
  emoji: string;
  title: string;
  titleHi: string;
  desc: string;
  min: number;
  max: number;
  race: boolean;
}

export const GAMES: GameMeta[] = [
  { kind: "ludo", emoji: "🎲", title: "Ludo", titleHi: "लूडो", desc: "2–4 players · turn by turn", min: 2, max: 4, race: false },
  { kind: "carrom", emoji: "🎯", title: "Carrom", titleHi: "कैरम", desc: "2 players · flick & pocket", min: 2, max: 2, race: false },
  { kind: "car", emoji: "🏎️", title: "Car Race", titleHi: "कार रेस", desc: "Same road, who goes farthest", min: 1, max: 6, race: true },
  { kind: "temple", emoji: "🏃", title: "Temple Run", titleHi: "टेम्पल रन", desc: "Run, jump, slide & collect", min: 1, max: 6, race: true },
];

export interface LiveGame {
  game: GameKind;
  players: GamePlayer[];
  seed: number;
  startAt: number;
  data: unknown;
  v: number;
}

export interface RaceProg { dist: number; done: boolean; score: number }
