/* REST response records; identifiers retain the original UUIDs. */
export interface Rows {
  comments: {
          created_at: string
          id: string
          post_id: string
          text: string
          user_id: string
    }
  conversations: {
          created_at: string
          id: string
          updated_at: string
          user1_id: string
          user2_id: string
    }
  follows: {
          created_at: string
          follower_id: string
          following_id: string
          id: string
    }
  likes: {
          created_at: string
          id: string
          post_id: string
          user_id: string
    }
  messages: {
          request_id?: string
          delivered_at?: string | null
          shared_post_id?: string
          audio_url: string | null
          content: string
          conversation_id: string
          created_at: string
          id: string
          image_url: string | null
          read_at: string | null
          sender_id: string
          type: string
    }
  posts: {
          category?: string
          hashtags?: string[]
          caption: string | null
          created_at: string
          id: string
          image_url: string
          location: string | null
          user_id: string
    }
  profiles: {
          interests?: string[]
          skills?: string[]
          personalization?: boolean
          avatar_url: string | null
          bio: string | null
          created_at: string
          display_name: string
          id: string
          is_private: boolean
          last_notifications_read_at: string | null
          last_seen_at: string | null
          updated_at: string
          user_id: string
          username: string
          website: string | null
    }
  stories: {
          media_type?: 'image' | 'video' | 'text'
          visibility?: 'public' | 'followers'
          viewed?: boolean
          caption: string | null
          created_at: string
          expires_at: string
          id: string
          image_url: string
          user_id: string
    }
  vibe_requests: {
          created_at: string
          from_user_id: string
          id: string
          status: string
          to_user_id: string
          updated_at: string
    }
  saved_posts: { id: string; user_id: string; post_id: string; created_at: string };
}
