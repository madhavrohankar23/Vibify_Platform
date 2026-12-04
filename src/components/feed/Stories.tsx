import { useState, useEffect, useRef } from "react";
import { useSearchParams } from 'react-router-dom';
import { request } from '@/lib/api';
import type { StoryGroup, Story } from '@/hooks/useStories';
import { toast } from 'sonner';
import { Plus } from "lucide-react";
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import { useAuth } from "@/contexts/AuthContext";
import { useProfile } from "@/hooks/useProfile";
import { useStories } from "@/hooks/useStories";
import StoryViewer from "@/components/stories/StoryViewer";
import AddStoryModal from "@/components/stories/AddStoryModal";

const Stories = () => {
  const { user } = useAuth();
  const { profile } = useProfile(user?.id);
  const { storyGroups, ownStories } = useStories();
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerIndex, setViewerIndex] = useState(0);
  const [viewerGroups, setViewerGroups] = useState<StoryGroup[]>([]);
  const [params, setParams] = useSearchParams();
  const opened = useRef('');
  const targetStory = params.get('story');
  useEffect(() => {
    if (!targetStory || opened.current === targetStory) return; opened.current = targetStory;
    void request<{ story: Story; author: Omit<StoryGroup, 'stories' | 'hasUnviewed'> }>(`/api/v2/stories/${encodeURIComponent(targetStory)}`).then(data => { setViewerGroups([{ ...data.author, stories: [data.story], hasUnviewed: true }]); setViewerIndex(0); setViewerOpen(true); }).catch(e => toast.error(e.message)).finally(() => setParams({}, { replace: true }));
  }, [targetStory, setParams]);
  const [addStoryOpen, setAddStoryOpen] = useState(false);

  const ownAvatarUrl = profile?.avatar_url || `https://ui-avatars.com/api/?name=${profile?.username || 'U'}&background=random&size=56`;

  const handleOpenViewer = (index: number) => {
    setViewerGroups(storyGroups);
    setViewerIndex(index);
    setViewerOpen(true);
  };

  const hasOwnStory = ownStories.length > 0;

  return (
    <>
      <div className="floating-card-static mb-6">
        <ScrollArea className="w-full">
          <div className="flex gap-4 py-4 px-4">
            <button
              className="flex flex-col items-center gap-1 min-w-[66px] active:scale-95 transition-transform duration-150"
              onClick={() => {
                if (hasOwnStory) {
                  const ownIndex = storyGroups.findIndex(g => g.user_id === user?.id);
                  if (ownIndex >= 0) handleOpenViewer(ownIndex);
                } else { setAddStoryOpen(true); }
              }}
            >
              <div className="relative">
                <div className={`p-[2.5px] rounded-full ${hasOwnStory ? "story-ring-animated" : ""}`}>
                  <div className={`p-[2px] rounded-full ${hasOwnStory ? "bg-background" : ""}`}>
                    <img src={ownAvatarUrl} alt="Your story" className="w-14 h-14 rounded-full object-cover ring-2 ring-border/20" />
                  </div>
                </div>
                {!hasOwnStory && (
                  <div className="absolute bottom-0 right-0 w-5 h-5 bg-primary rounded-full border-2 border-background flex items-center justify-center glow-amber-sm">
                    <Plus className="w-3 h-3 text-primary-foreground" />
                  </div>
                )}
              </div>
              <span className="text-xs truncate w-16 text-center text-muted-foreground">{hasOwnStory ? "Your story" : "Add story"}</span>
            </button>

            {storyGroups.filter(g => g.user_id !== user?.id).map((group) => {
              const realIndex = storyGroups.findIndex(g => g.user_id === group.user_id);
              const avatarUrl = group.avatar_url || `https://ui-avatars.com/api/?name=${group.username}&background=random&size=56`;
              return (
                <button key={group.user_id} aria-label={`View ${group.username}'s story`} className="flex flex-col items-center gap-1 min-w-[66px] active:scale-95 transition-transform duration-150" onClick={() => handleOpenViewer(realIndex)}>
                  <div className={`${group.hasUnviewed ? 'story-ring-animated' : 'bg-muted'} p-[2.5px] rounded-full`}>
                    <div className="p-[2px] rounded-full bg-background">
                      <img src={avatarUrl} alt={group.username} className="w-14 h-14 rounded-full object-cover" />
                    </div>
                  </div>
                  <span className="text-xs truncate w-16 text-center text-foreground/80">{group.username}</span>
                </button>
              );
            })}

            {hasOwnStory && (
              <button className="flex flex-col items-center gap-1 min-w-[66px] active:scale-95 transition-transform duration-150" onClick={() => setAddStoryOpen(true)}>
                <div className="w-14 h-14 rounded-full border-2 border-dashed border-primary/40 flex items-center justify-center hover:border-primary/70 transition-colors duration-250">
                  <Plus className="w-6 h-6 text-primary/60" />
                </div>
                <span className="text-xs text-muted-foreground">Add</span>
              </button>
            )}
          </div>
          <ScrollBar orientation="horizontal" />
        </ScrollArea>
      </div>

      <StoryViewer open={viewerOpen} onClose={() => setViewerOpen(false)} storyGroups={viewerGroups} initialGroupIndex={viewerIndex} />
      <AddStoryModal open={addStoryOpen} onClose={() => setAddStoryOpen(false)} />
    </>
  );
};

export default Stories;
