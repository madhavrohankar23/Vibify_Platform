import type { Rows } from '@/lib/records';
import { useEffect, useState, useCallback } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";

export interface VibeRequest {
  id: string;
  from_user_id: string;
  to_user_id: string;
  status: string;
  created_at: string;
  updated_at: string;
}

export const useVibeRequestStatus = (targetUserId?: string) => {
  const { user } = useAuth();
  const [status, setStatus] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const check = useCallback(async () => {
    if (!user || !targetUserId || user.id === targetUserId) {
      setLoading(false);
      return;
    }
    // Check if I sent a request
    const { data: sent } = await api
      .from("vibe_requests")
      .select("status")
      .eq("from_user_id", user.id)
      .eq("to_user_id", targetUserId)
      .maybeSingle();

    if (sent) {
      setStatus(sent.status);
      setLoading(false);
      return;
    }

    // Check if they sent me a request
    const { data: received } = await api
      .from("vibe_requests")
      .select("status")
      .eq("from_user_id", targetUserId)
      .eq("to_user_id", user.id)
      .maybeSingle();

    if (received) {
      setStatus(received.status === "accepted" ? "accepted" : "received");
      setLoading(false);
      return;
    }

    setStatus(null);
    setLoading(false);
  }, [user, targetUserId]);

  useEffect(() => { check(); }, [check]);

  return { status, loading, refetch: check };
};

export const useCanViewProfile = (targetUserId?: string, isPrivate?: boolean) => {
  const { user } = useAuth();
  const [canView, setCanView] = useState(true);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!targetUserId || !user || user.id === targetUserId || !isPrivate) {
      setCanView(true);
      setLoading(false);
      return;
    }

    (async () => {
      // Check mutual acceptance
      const { data } = await api
        .from("vibe_requests")
        .select("status")
        .or(`and(from_user_id.eq.${user.id},to_user_id.eq.${targetUserId}),and(from_user_id.eq.${targetUserId},to_user_id.eq.${user.id})`)
        .eq("status", "accepted")
        .maybeSingle();

      setCanView(!!data);
      setLoading(false);
    })();
  }, [user, targetUserId, isPrivate]);

  return { canView, loading };
};

export const sendVibeRequest = async (toUserId: string) => {
  const { error } = await api
    .from("vibe_requests")
    .insert({ from_user_id: (await api.auth.getUser()).data.user!.id, to_user_id: toUserId });
  return { error: error?.message ?? null };
};

export const respondVibeRequest = async (requestId: string, accept: boolean) => {
  const { error } = await api
    .from("vibe_requests")
    .update({ status: accept ? "accepted" : "rejected", updated_at: new Date().toISOString() })
    .eq("id", requestId);
  return { error: error?.message ?? null };
};

export const usePendingVibeRequests = () => {
  const { user } = useAuth();
  const [requests, setRequests] = useState<(VibeRequest & { username: string; avatar_url: string | null; display_name: string })[]>([]);
  const [loading, setLoading] = useState(true);

  const fetch = useCallback(async () => {
    if (!user) return;
    const { data } = await api
      .from("vibe_requests")
      .select("*")
      .eq("to_user_id", user.id)
      .eq("status", "pending")
      .order("created_at", { ascending: false });

    if (!data?.length) { setRequests([]); setLoading(false); return; }

    const fromIds = data.map(r => r.from_user_id);
    const { data: profiles } = await api
      .from("profiles")
      .select("user_id, username, avatar_url, display_name")
      .in("user_id", fromIds);

    const pMap: Record<string, Rows['profiles']> = {};
    profiles?.forEach(p => { pMap[p.user_id] = p; });

    setRequests(data.map(r => ({
      ...r,
      username: pMap[r.from_user_id]?.username || "unknown",
      avatar_url: pMap[r.from_user_id]?.avatar_url,
      display_name: pMap[r.from_user_id]?.display_name || "",
    })));
    setLoading(false);
  }, [user]);

  useEffect(() => { fetch(); }, [fetch]);

  // Realtime
  useEffect(() => {
    if (!user) return;
    const channel = api
      .channel("vibe-requests-realtime")
      .on("change", { event: "*", schema: "public", table: "vibe_requests" }, () => {
        fetch();
      })
      .subscribe();
    return () => { api.removeChannel(channel); };
  }, [user, fetch]);

  return { requests, loading, refetch: fetch };
};
