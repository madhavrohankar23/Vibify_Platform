import { Link, useLocation, useNavigate } from "react-router-dom";
import { Home, Search, PlusSquare, Compass, LogOut } from "lucide-react";
import { useState } from "react";
import { useProfile } from "@/hooks/useProfile";
import { useAuth } from "@/contexts/AuthContext";
import CreatePostModal from "@/components/create/CreatePostModal";

const MobileNav = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [showCreate, setShowCreate] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const { profile } = useProfile();
  const { signOut } = useAuth();
  const isActive = (path: string) => location.pathname === path;

  const avatarUrl = profile?.avatar_url || `https://ui-avatars.com/api/?name=${profile?.username || 'U'}&background=random&size=48`;

  const handleLogout = async () => {
    await signOut();
    navigate("/login");
  };

  return (
    <>
      <nav className="fixed bottom-3 left-3 right-3 z-50 md:hidden floating-card-static" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div className="flex items-center justify-around h-14">
          {[
            { to: "/", icon: Home, label: "Home" },
            { to: "/search", icon: Search, label: "Search" },
            { action: () => setShowCreate(true), icon: PlusSquare, label: "Create" },
            { to: "/explore", icon: Compass, label: "Explore" },
          ].map((item, i) => {
            const Icon = item.icon;
            const active = item.to ? isActive(item.to) : false;
            const content = (
              <div className="flex flex-col items-center gap-0.5 relative">
                <Icon
                  className={`w-5 h-5 transition-all duration-250 ${active ? "text-primary scale-110" : ""}`}
                  fill={active && item.label === "Home" ? "currentColor" : "none"}
                  strokeWidth={active ? 2.5 : 1.5}
                />
                {active && (
                  <span className="w-1 h-1 rounded-full bg-primary absolute -bottom-1.5"
                    style={{ boxShadow: "0 0 8px hsl(36 100% 55% / 0.6)" }} />
                )}
              </div>
            );
            if (item.action) {
              return (
                <button key={i} onClick={item.action} className="p-2 transition-all duration-250 active:scale-90">
                  {content}
                </button>
              );
            }
            return (
              <Link key={i} to={item.to!} className="p-2 transition-all duration-250 active:scale-90">
                {content}
              </Link>
            );
          })}
          <button onClick={() => setShowMenu(!showMenu)} className="p-2 transition-all duration-250 active:scale-90 relative">
            <div className="flex flex-col items-center gap-0.5 relative">
              <img src={avatarUrl} alt="Profile"
                className={`w-5 h-5 rounded-full object-cover transition-all duration-250 ${
                  isActive("/profile") ? "ring-2 ring-primary scale-110" : ""
                }`} />
              {isActive("/profile") && (
                <span className="w-1 h-1 rounded-full bg-primary absolute -bottom-1.5"
                  style={{ boxShadow: "0 0 8px hsl(36 100% 55% / 0.6)" }} />
              )}
            </div>
          </button>
        </div>

        {/* Quick menu */}
        {showMenu && (
          <div className="absolute bottom-16 right-2 floating-card-static p-1 animate-scale-in z-50" style={{ minWidth: "140px" }}>
            <Link to="/profile" onClick={() => setShowMenu(false)}
              className="flex items-center gap-2 px-3 py-2.5 text-sm rounded-xl hover:bg-accent/60 transition-colors">
              Profile
            </Link>
            <Link to="/ai-chat" onClick={() => setShowMenu(false)}
              className="flex items-center gap-2 px-3 py-2.5 text-sm rounded-xl hover:bg-accent/60 transition-colors">
              ✨ Vibify AI
            </Link>
            <button onClick={handleLogout}
              className="w-full flex items-center gap-2 px-3 py-2.5 text-sm rounded-xl hover:bg-accent/60 transition-colors text-destructive">
              <LogOut className="w-4 h-4" /> Log out
            </button>
          </div>
        )}
      </nav>

      {showMenu && <div className="fixed inset-0 z-40 md:hidden" onClick={() => setShowMenu(false)} />}
      <CreatePostModal open={showCreate} onClose={() => setShowCreate(false)} />
    </>
  );
};

export default MobileNav;
