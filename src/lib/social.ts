import type { Rows } from './records';
export type DiscoveryEntry = { id: string; type: 'post' | 'profile'; score: number; reason?: string; record: Rows['posts'] & Rows['profiles']; author?: Rows['profiles']; isLiked?: boolean; isSaved?: boolean; metrics?: { likes: number; comments: number; shares: number; saves: number } };
export type DiscoveryPage = { entries: DiscoveryEntry[]; next_cursor: string | null; meta: { mode?: string; cold_start?: boolean; personalized?: boolean; hashtags?: { name: string; posts: number }[]; topics?: { name: string; posts: number }[]; suggestions?: string[] } };
