import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Home, Search, Compass, MessageCircle, Heart, PlusSquare, LogOut, Sparkles, BarChart3,
} from "lucide-react";
import logoImg from "@/assets/logo.png";
import { useAuth } from "@/contexts/AuthContext";
import { useProfile } from "@/hooks/useProfile";
import CreatePostModal from "@/components/create/CreatePostModal";
import ThemeToggle from "@/components/ThemeToggle";
import { useUnreadMessages } from "@/hooks/useUnreadMessages";
import { useUnreadNotifications } from "@/hooks/useUnreadNotifications";

const Sidebar = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [showCreate, setShowCreate] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const { user, signOut } = useAuth();
  const { profile } = useProfile();
  const { hasUnread } = useUnreadMessages();
  const { hasUnread: hasUnreadNotifs } = useUnreadNotifications();

  const avatarUrl = profile?.avatar_url || `https://ui-avatars.com/api/?name=${profile?.username || 'U'}&background=random&size=48`;

  const navItems = [
    { icon: Home, label: "Home", path: "/" },
    { icon: Search, label: "Search", path: "/search" },
    { icon: Compass, label: "Explore", path: "/explore" },
    { icon: MessageCircle, label: "Messages", path: "/messages" },
    { icon: Heart, label: "Notifications", path: "/notifications" },
    { icon: PlusSquare, label: "Create", path: "#create" },
    { icon: Sparkles, label: "Vibify AI", path: "/ai-chat" },
    { icon: BarChart3, label: "VibePulse", path: "/pulse" },
    { icon: null, label: "Profile", path: "/profile" },
  ];

  const isActive = (path: string) => location.pathname === path;

  const handleLogout = async () => {
    await signOut();
    navigate("/login");
  };

  return (
    <>
      <aside
        className="fixed left-4 top-4 bottom-4 z-40 hidden md:flex flex-col py-5 px-2 floating-card-static transition-all duration-300 ease-out overflow-hidden"
        style={{
          width: isExpanded ? '220px' : '68px',
        }}
        onMouseEnter={() => setIsExpanded(true)}
        onMouseLeave={() => setIsExpanded(false)}
      >
        {/* Logo */}
        <Link to="/" className="mb-6 px-3 flex items-center gap-3 group shrink-0">
          <img src={logoImg} alt="Logo" className="w-7 h-7 object-contain transition-transform duration-300 group-hover:scale-110 shrink-0" />
          <span className={`text-xl font-bold tracking-tight bg-gradient-to-r from-primary to-amber-300 bg-clip-text text-transparent whitespace-nowrap transition-opacity duration-200 ${isExpanded ? 'opacity-100' : 'opacity-0 w-0'}`}>
            Vibify
          </span>
        </Link>

        {/* Nav items */}
        <nav className="flex-1 flex flex-col gap-1">
          {navItems.map((item) => {
            if (item.path === "#create") {
              return (
                <button key={item.label} onClick={() => setShowCreate(true)}
                  className="flex items-center gap-3 px-3 py-2.5 rounded-2xl transition-all duration-250 hover:bg-accent/60 active:scale-[0.95] group relative">
                  <PlusSquare className="w-5 h-5 transition-all duration-250 group-hover:text-primary shrink-0" />
                  <span className={`text-sm font-medium whitespace-nowrap transition-opacity duration-200 ${isExpanded ? 'opacity-100' : 'opacity-0 w-0 overflow-hidden'}`}>{item.label}</span>
                </button>
              );
            }
            if (item.label === "Profile") {
              return (
                <Link key={item.label} to={item.path}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-2xl transition-all duration-250 active:scale-[0.95] relative ${
                    isActive(item.path) ? "glass-panel-heavy" : "hover:bg-accent/60"
                  }`}>
                  <img src={avatarUrl} alt="Profile"
                    className={`w-5 h-5 rounded-full object-cover transition-all duration-250 shrink-0 ${
                      isActive(item.path) ? "ring-2 ring-primary glow-amber-sm" : ""
                    }`} />
                  <span className={`text-sm font-medium whitespace-nowrap transition-opacity duration-200 ${isExpanded ? 'opacity-100' : 'opacity-0 w-0 overflow-hidden'}`}>{item.label}</span>
                  {isActive(item.path) && <NavGlow />}
                </Link>
              );
            }
            const Icon = item.icon!;
            return (
              <Link key={item.label} to={item.path}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-2xl transition-all duration-250 active:scale-[0.95] group relative ${
                  isActive(item.path) ? "glass-panel-heavy" : "hover:bg-accent/60"
                }`}>
                <div className="relative shrink-0">
                  <Icon className={`w-5 h-5 transition-all duration-250 ${
                    isActive(item.path) ? "text-primary stroke-[2.5]" : "group-hover:text-primary"
                  }`} fill={isActive(item.path) && item.label === "Home" ? "currentColor" : "none"} />
                  {item.label === "Messages" && hasUnread && (
                    <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-destructive border-2 border-background animate-pulse" />
                  )}
                  {item.label === "Notifications" && hasUnreadNotifs && (
                    <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-destructive border-2 border-background animate-pulse" />
                  )}
                </div>
                <span className={`text-sm font-medium whitespace-nowrap transition-opacity duration-200 ${
                  isExpanded ? 'opacity-100' : 'opacity-0 w-0 overflow-hidden'
                } ${isActive(item.path) ? "text-foreground" : "text-foreground/80"}`}>{item.label}</span>
                {isActive(item.path) && <NavGlow />}
              </Link>
            );
          })}
        </nav>

        {/* Bottom actions */}
        <div className="flex flex-col gap-1 mt-auto shrink-0">
          <ThemeToggle compact={!isExpanded} />
          <button onClick={handleLogout}
            className="flex items-center gap-3 px-3 py-2.5 rounded-2xl transition-all duration-250 hover:bg-accent/60 active:scale-[0.95] group">
            <LogOut className="w-5 h-5 group-hover:text-primary transition-colors duration-200 shrink-0" />
            <span className={`text-sm font-medium whitespace-nowrap transition-opacity duration-200 ${isExpanded ? 'opacity-100' : 'opacity-0 w-0 overflow-hidden'}`}>Log out</span>
          </button>
        </div>
      </aside>

      <CreatePostModal open={showCreate} onClose={() => setShowCreate(false)} />
    </>
  );
};

const NavGlow = () => (
  <span
    className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 rounded-full bg-primary"
    style={{ boxShadow: "0 0 10px hsl(36 100% 55% / 0.6)", animation: "sidebarGlow 2s ease-in-out infinite" }}
  />
);

export default Sidebar;

