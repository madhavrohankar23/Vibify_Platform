import { Link } from "react-router-dom";
import { Heart, MessageCircle } from "lucide-react";
import ThemeToggle from "@/components/ThemeToggle";
import logoImg from "@/assets/logo.png";
import { useUnreadMessages } from "@/hooks/useUnreadMessages";
import { useUnreadNotifications } from "@/hooks/useUnreadNotifications";

const MobileHeader = () => {
  const { hasUnread } = useUnreadMessages();
  const { hasUnread: hasUnreadNotifs } = useUnreadNotifications();
  return (
    <header className="fixed top-2 left-2 right-2 z-50 md:hidden floating-card-static">
      <div className="flex items-center justify-between h-11 px-4">
        <div className="flex items-center gap-2">
          <img src={logoImg} alt="Logo" className="w-6 h-6 object-contain" />
          <span className="text-lg font-bold tracking-tight bg-gradient-to-r from-primary to-amber-300 bg-clip-text text-transparent">Vibify</span>
        </div>
        <div className="flex items-center gap-3">
          <ThemeToggle compact />
          <Link to="/notifications" className="relative icon-glow transition-all duration-250">
            <Heart className="w-5 h-5" />
            {hasUnreadNotifs && (
              <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-destructive border-2 border-background animate-pulse" />
            )}
          </Link>
          <Link to="/messages" className="relative icon-glow transition-all duration-250">
            <MessageCircle className="w-5 h-5" />
            {hasUnread && (
              <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-destructive border-2 border-background animate-pulse" />
            )}
          </Link>
        </div>
      </div>
    </header>
  );
};

export default MobileHeader;
