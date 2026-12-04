import { useEffect, useState, type CSSProperties } from "react";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import logo from "@/assets/splash-logo.png";
import "./startup.css";

interface BrandIntroProps {
  variant: "launch" | "welcome" | "new";
  ready: boolean;
  onReveal: () => void;
  onComplete: () => void;
}

export default function BrandIntro({ variant, ready, onReveal, onComplete }: BrandIntroProps) {
  const reducedMotion = useReducedMotion();
  const [settled, setSettled] = useState(reducedMotion);
  const [revealing, setRevealing] = useState(false);
  const exitDuration = reducedMotion ? 0 : variant === "launch" ? 560 : 440;

  useEffect(() => {
    const entranceDuration = variant === "launch" ? 1100 : 700;
    const holdDuration = variant === "launch" ? 3500 : 0;
    const timer = window.setTimeout(() => setSettled(true), reducedMotion ? 0 : entranceDuration + holdDuration);
    return () => window.clearTimeout(timer);
  }, [reducedMotion, variant]);

  useEffect(() => {
    if (!ready || !settled) return;
    setRevealing(true);
    onReveal();
    const timer = window.setTimeout(onComplete, exitDuration);
    return () => window.clearTimeout(timer);
  }, [ready, settled, exitDuration, onReveal, onComplete]);

  const title = variant === "launch" ? "Vibify" : variant === "new" ? "Welcome to Vibify" : "Welcome back";
  const subtitle = variant === "launch" ? "Turn moments into vibes" : variant === "new" ? "Your vibe journey starts here." : "Your next good moment awaits.";

  return (
    <div
      className="brand-intro"
      data-phase={revealing ? "reveal" : "enter"}
      data-variant={variant}
      style={{ "--intro-exit": `${exitDuration}ms` } as CSSProperties}
      role="status"
      aria-label={variant === "launch" ? "Opening Vibify" : title}
      aria-live="polite"
    >
      <div className="brand-intro__ambient" aria-hidden="true" />
      <div className="brand-intro__content">
        <div className="brand-intro__mark" aria-hidden="true">
          <div className="brand-intro__halo" />
          <img src={logo} alt="" width="112" height="112" loading="eager" />
        </div>
        <h1 className="brand-intro__title">{title}</h1>
        <p className="brand-intro__subtitle">{subtitle}</p>
        <div className="brand-intro__signal" aria-hidden="true"><span /></div>
      </div>
      <span className="brand-intro__signature" aria-hidden="true">A little more connection.</span>
    </div>
  );
}
