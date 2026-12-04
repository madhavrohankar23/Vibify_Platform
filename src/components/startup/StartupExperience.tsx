import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import BrandIntro from "./BrandIntro";

export default function StartupExperience({ children }: { children: ReactNode }) {
  const { loading } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [booting, setBooting] = useState(true);
  const [revealing, setRevealing] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const welcome = location.state?.welcome === "new" || location.state?.welcome === "returning";
  const active = booting || welcome;

  // Mount the destination and fetch its data behind the intro. Hidden controls
  // cannot receive keyboard focus or accidental clicks during the transition.
  useLayoutEffect(() => {
    if (contentRef.current) contentRef.current.inert = active;
  }, [active]);

  const reveal = useCallback(() => setRevealing(true), []);
  const complete = useCallback(() => {
    setBooting(false);
    setRevealing(false);
    if (welcome) {
      const { welcome: _welcome, ...state } = location.state;
      navigate(location.pathname + location.search + location.hash, { replace: true, state });
    }
  }, [welcome, location.state, location.pathname, location.search, location.hash, navigate]);

  return (
    <>
      <div ref={contentRef} className="startup-content" data-revealed={!active || revealing} data-intro-active={active} aria-hidden={active || undefined}>
        {children}
      </div>
      {active && (
        <BrandIntro
          key={booting ? "launch" : location.key}
          variant={booting ? "launch" : location.state.welcome === "new" ? "new" : "welcome"}
          ready={!loading}
          onReveal={reveal}
          onComplete={complete}
        />
      )}
    </>
  );
}
