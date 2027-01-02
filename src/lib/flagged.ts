import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

/** True when 3 or more different people have reported this account (SQL 42). */
export function useFlaggedAccount(peerId: string): boolean {
  const [flag, setFlag] = useState({ id: "", value: false });
  useEffect(() => {
    let alive = true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    void (supabase as any).rpc("is_flagged_account", { other_uid: peerId })
      .then(({ data }: { data: boolean | null }) => { if (alive) setFlag({ id: peerId, value: data === true }); });
    return () => { alive = false; };
  }, [peerId]);
  return flag.id === peerId && flag.value;
}
