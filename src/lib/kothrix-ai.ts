import { supabase } from "@/integrations/supabase/client";
import { AI_IMAGE_MARK, AI_PIC_MARK, parseAiImage, parseAiPic } from "@/lib/ai-shared";
import { removeImages } from "@/lib/ai-image";

// ai_chats / ai_messages are not in the generated types yet
const db = supabase as any;

export interface AiChat { id: string; title: string; updated_at: string }
export interface AiMsg { id: string; role: "user" | "assistant"; content: string; created_at: string }

export async function listAiChats(): Promise<AiChat[]> {
  const { data, error } = await db.from("ai_chats").select("id,title,updated_at").order("updated_at", { ascending: false }).limit(100);
  if (error) throw new Error(error.message);
  return (data ?? []) as AiChat[];
}

export async function createAiChat(userId: string, title: string): Promise<AiChat> {
  const { data, error } = await db.from("ai_chats").insert({ user_id: userId, title: title.slice(0, 60) || "New chat" }).select("id,title,updated_at").single();
  if (error) throw new Error(error.message);
  return data as AiChat;
}

export async function deleteAiChat(id: string): Promise<void> {
  // pictures live in storage, so remove those files too
  const paths: string[] = [];
  for (const mark of [AI_IMAGE_MARK, AI_PIC_MARK]) {
    const { data: rows } = await db.from("ai_messages").select("content").eq("chat_id", id).like("content", `${mark}%`);
    for (const m of (rows ?? []) as { content: string }[]) {
      const p = parseAiImage(m.content)?.path ?? parseAiPic(m.content)?.path;
      if (p) paths.push(p);
    }
  }
  try { await removeImages(paths); } catch { /* the chat is deleted anyway */ }
  const { error } = await db.from("ai_chats").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

export async function fetchAiMessages(chatId: string): Promise<AiMsg[]> {
  const { data, error } = await db.from("ai_messages").select("id,role,content,created_at").eq("chat_id", chatId).order("created_at", { ascending: true }).limit(300);
  if (error) throw new Error(error.message);
  return (data ?? []) as AiMsg[];
}

export async function addAiMessage(chatId: string, userId: string, role: "user" | "assistant", content: string): Promise<AiMsg> {
  const { data, error } = await db.from("ai_messages").insert({ chat_id: chatId, user_id: userId, role, content }).select("id,role,content,created_at").single();
  if (error) throw new Error(error.message);
  await db.from("ai_chats").update({ updated_at: new Date().toISOString() }).eq("id", chatId);
  return data as AiMsg;
}
