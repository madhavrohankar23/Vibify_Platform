import { useEffect, useState, useCallback } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";

export const useUnreadMessages = () => {
  const { user } = useAuth();
  const [totalUnread, setTotalUnread] = useState(0);

  const fetchUnread = useCallback(async () => {
    if (!user) return;

    // Get all conversation IDs for this user
    const { data: convs } = await api
      .from("conversations")
      .select("id")
      .or(`user1_id.eq.${user.id},user2_id.eq.${user.id}`);

    if (!convs?.length) { setTotalUnread(0); return; }

    const convIds = convs.map((c) => c.id);

    const { count } = await api
      .from("messages")
      .select("id", { count: "exact", head: true })
      .in("conversation_id", convIds)
      .neq("sender_id", user.id)
      .is("read_at", null);

    setTotalUnread(count || 0);
  }, [user]);

  useEffect(() => { fetchUnread(); }, [fetchUnread]);

  // Listen for new messages and read updates
  useEffect(() => {
    if (!user) return;
    const channel = api
      .channel("unread-badge")
      .on("change", { event: "INSERT", schema: "public", table: "messages" }, () => fetchUnread())
      .on("change", { event: "UPDATE", schema: "public", table: "messages" }, () => fetchUnread())
      .subscribe();

    return () => { api.removeChannel(channel); };
  }, [user, fetchUnread]);

  return { totalUnread, hasUnread: totalUnread > 0 };
};
