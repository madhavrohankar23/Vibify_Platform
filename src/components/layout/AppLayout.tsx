import { ReactNode } from "react";
import { useLocation } from "react-router-dom";
import Sidebar from "./Sidebar";
import MobileNav from "./MobileNav";
import MobileHeader from "./MobileHeader";
import { usePresence } from "@/hooks/usePresence";

interface AppLayoutProps {
  children: ReactNode;
  hideHeader?: boolean;
}

const AppLayout = ({ children, hideHeader }: AppLayoutProps) => {
  usePresence();
  const location = useLocation();
  
  return (
    <div className="min-h-screen relative">
      {/* Layer 1: Ambient background */}
      <div className="ambient-bg" />
      {/* Layer 1.5: Canvas dot grid */}
      <div className="canvas-layer" />
      
      {/* Navigation */}
      <Sidebar />
      {!hideHeader && <MobileHeader />}
      
      {/* Layer 2: Canvas Container */}
      <main
        key={location.pathname}
        className="md:ml-[88px] xl:ml-[88px] pt-14 md:pt-0 pb-20 md:pb-0 relative z-10"
      >
        <div className="max-w-[1400px] mx-auto px-4 md:px-6 lg:px-10 py-6 md:py-8 animate-fade-in">
          {children}
        </div>
      </main>
      
      <MobileNav />
    </div>
  );
};

export default AppLayout;
