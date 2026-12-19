import { supabase } from "@/integrations/supabase/client";

export interface ScoreRow { user_id: string; name: string; best: number }

export async function submitScore(room: string, game: string, score: number, name: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (supabase as any).rpc("submit_game_score", { _room: room, _game: game, _score: Math.floor(score), _name: name });
}

export async function fetchScores(room: string, game: string): Promise<ScoreRow[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc("get_game_scores", { _room: room, _game: game });
  return error ? [] : ((data ?? []) as ScoreRow[]);
}
