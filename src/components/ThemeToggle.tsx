import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

const ThemeToggle = ({ compact = false }: { compact?: boolean }) => {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);
  if (!mounted) return null;

  const isDark = theme === "dark";

  return (
    <button
      onClick={() => setTheme(isDark ? "light" : "dark")}
      className={`flex items-center gap-3 px-3 py-3 rounded-xl glass-hover icon-glow group transition-all duration-300 ${compact ? "" : "w-full"}`}
      aria-label="Toggle theme"
    >
      <div className="relative w-6 h-6">
        <Sun className={`w-6 h-6 absolute inset-0 transition-all duration-500 ${isDark ? "opacity-0 rotate-90 scale-0" : "opacity-100 rotate-0 scale-100"}`} />
        <Moon className={`w-6 h-6 absolute inset-0 transition-all duration-500 ${isDark ? "opacity-100 rotate-0 scale-100" : "opacity-0 -rotate-90 scale-0"}`} />
      </div>
      {!compact && <span className="hidden xl:block text-sm">{isDark ? "Light mode" : "Dark mode"}</span>}
    </button>
  );
};

export default ThemeToggle;
