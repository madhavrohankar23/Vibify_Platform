import { useEffect, useState, useCallback } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";

export const usePresence = () => {
  const { user } = useAuth();

  useEffect(() => {
    if (!user) return;

    // Update last_seen_at periodically
    const updateLastSeen = () => {
      api.from("profiles").update({ last_seen_at: new Date().toISOString() }).eq("user_id", user.id).then(() => {});
    };
    updateLastSeen();
    const interval = setInterval(updateLastSeen, 60000); // every minute

    const channel = api.channel("online-users", {
      config: { presence: { key: user.id } },
    });

    channel
      .on("presence", { event: "sync" }, () => {})
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          await channel.track({ user_id: user.id, online_at: new Date().toISOString() });
        }
      });

    return () => {
      clearInterval(interval);
      api.removeChannel(channel);
    };
  }, [user]);
};

export const useOnlineUsers = () => {
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    const channel = api.channel("online-users", {
      config: { presence: { key: "global" } },
    });

    channel
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState();
        const ids = new Set<string>();
        Object.values(state).forEach((presences) => {
          presences.forEach((p) => {
            if (p.user_id) ids.add(p.user_id);
          });
        });
        setOnlineUserIds(ids);
      })
      .subscribe();

    return () => {
      api.removeChannel(channel);
    };
  }, []);

  const isOnline = useCallback(
    (userId: string) => onlineUserIds.has(userId),
    [onlineUserIds]
  );

  return { onlineUserIds, isOnline };
};

export const useLastSeen = (userId?: string) => {
  const [lastSeen, setLastSeen] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    api
      .from("profiles")
      .select("last_seen_at")
      .eq("user_id", userId)
      .single()
      .then(({ data }) => {
        setLastSeen((data)?.last_seen_at || null);
      });
  }, [userId]);

  return lastSeen;
};
