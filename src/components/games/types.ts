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
  poster?: string;
}

export const GAMES: GameMeta[] = [
  { kind: "ludo", emoji: "🎲", title: "Ludo", titleHi: "लूडो", desc: "2–4 players · turn by turn", min: 2, max: 4, race: false, poster: "/games/ludo.jpg" },
  { kind: "carrom", emoji: "🎯", title: "Carrom", titleHi: "कैरम", desc: "2 players · flick & pocket", min: 2, max: 2, race: false, poster: "/games/carrom.jpg" },
  { kind: "car", emoji: "🏎️", title: "Highway Rush", titleHi: "हाईवे रश", desc: "Same traffic, who scores most", min: 1, max: 6, race: true, poster: "/games/car.jpg" },
  { kind: "temple", emoji: "👻", title: "Haunted Escape", titleHi: "हॉन्टेड एस्केप", desc: "Outrun the ghost, grab coins", min: 1, max: 6, race: true, poster: "/games/haunted.jpg" },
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
