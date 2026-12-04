import { useEffect, useState, useCallback } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";

export interface Profile {
  id: string;
  user_id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  bio: string;
  website: string;
  is_private: boolean;
  created_at: string;
}

export const useProfile = (userId?: string) => {
  const { user } = useAuth();
  const targetId = userId || user?.id;
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchProfile = useCallback(async () => {
    if (!targetId) { setLoading(false); return; }
    const { data } = await api
      .from("profiles")
      .select("*")
      .eq("user_id", targetId)
      .single();
    setProfile(data as Profile | null);
    setLoading(false);
  }, [targetId]);

  useEffect(() => { fetchProfile(); }, [fetchProfile]);

  return { profile, loading, refetch: fetchProfile };
};

export const useProfileByUsername = (username?: string) => {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!username) { setLoading(false); return; }
    api
      .from("profiles")
      .select("*")
      .eq("username", username)
      .single()
      .then(({ data }) => {
        setProfile(data as Profile | null);
        setLoading(false);
      });
  }, [username]);

  return { profile, loading };
};

export const useProfileStats = (userId?: string) => {
  const [stats, setStats] = useState({ posts: 0, followers: 0, following: 0 });

  useEffect(() => {
    if (!userId) return;
    Promise.all([
      api.from("posts").select("id", { count: "exact", head: true }).eq("user_id", userId),
      api.from("follows").select("id", { count: "exact", head: true }).eq("following_id", userId),
      api.from("follows").select("id", { count: "exact", head: true }).eq("follower_id", userId),
    ]).then(([postsRes, followersRes, followingRes]) => {
      setStats({
        posts: postsRes.count || 0,
        followers: followersRes.count || 0,
        following: followingRes.count || 0,
      });
    });
  }, [userId]);

  return stats;
};

export const updateProfile = async (userId: string, updates: Partial<Pick<Profile, "username" | "display_name" | "bio" | "website" | "is_private">>) => {
  const { error } = await api.from("profiles").update(updates).eq("user_id", userId);
  return { error: error?.message ?? null };
};

export const uploadAvatar = async (userId: string, file: File) => {
  const ext = file.name.split(".").pop();
  const path = `${userId}/avatar.${ext}`;

  const { error: uploadError } = await api.storage.from("avatars").upload(path, file, { upsert: true });
  if (uploadError) return { error: uploadError.message, url: null };

  const { data } = api.storage.from("avatars").getPublicUrl(path);
  const url = `${data.publicUrl}?t=${Date.now()}`;

  await api.from("profiles").update({ avatar_url: url }).eq("user_id", userId);
  return { error: null, url };
};
