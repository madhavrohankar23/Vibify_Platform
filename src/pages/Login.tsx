import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { signInWithGoogle } from "@/lib/oauth";
import { toast } from "sonner";
import logoImg from "@/assets/logo.png";
import { Eye, EyeOff, ArrowRight, Sparkles } from "lucide-react";
import { useTheme } from "next-themes";
import ShaderBackground from "@/components/ui/shader-background";

const Login = () => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [focusedField, setFocusedField] = useState<string | null>(null);
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const { setTheme } = useTheme();

  useEffect(() => { setTheme("dark"); }, [setTheme]);

  const isValid = email.trim().length > 0 && password.length >= 6;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid) return;
    setIsLoading(true);
    const { error } = await signIn(email, password);
    setIsLoading(false);
    if (error) {
      toast.error(error);
    } else {
      navigate("/", { replace: true, state: { welcome: "returning" } });
    }
  };

  const handleGoogleLogin = async () => {
    const { error } = await signInWithGoogle();
    if (error) toast.error(error.message || "Google sign-in failed");
  };

  const getInputStyle = (field: string) => ({
    background: "hsl(var(--glass-bg-heavy))",
    backdropFilter: "blur(12px)",
    WebkitBackdropFilter: "blur(12px)",
    border: `1px solid ${focusedField === field ? "hsl(36 100% 55% / 0.5)" : "hsl(var(--glass-border))"}`,
    boxShadow: focusedField === field ? "0 0 20px hsl(36 100% 55% / 0.1), inset 0 1px 0 hsl(var(--glass-border))" : "inset 0 1px 0 hsl(var(--glass-border))",
    transition: "border-color 0.3s ease, box-shadow 0.3s ease",
  });

  return (
    <div className="min-h-svh flex items-center justify-center px-4 py-8 relative overflow-hidden">
      <ShaderBackground opacity={0.7} />

      <div className="fixed inset-0 z-[1]" style={{
        background: "radial-gradient(ellipse at center, transparent 0%, rgba(0,0,0,0.4) 100%)"
      }} />

      <div className="auth-card-enter w-full max-w-[420px] relative z-10">
        <div>
          <div className="relative rounded-3xl overflow-hidden"
            style={{
              background: "hsl(var(--glass-bg))",
              backdropFilter: "blur(40px)",
              WebkitBackdropFilter: "blur(40px)",
              border: "1px solid hsl(var(--glass-border))",
              boxShadow: "var(--glass-shadow), 0 0 80px hsl(36 100% 55% / 0.06), inset 0 1px 0 hsl(var(--glass-border))",
            }}>
            <div className="h-1 w-full" style={{ background: "linear-gradient(90deg, transparent, hsl(36 100% 55% / 0.6), hsl(36 100% 65% / 0.4), transparent)" }} />

            <div className="px-10 pt-12 pb-10">
              <div className="flex flex-col items-center mb-10">
                <div className="relative mb-4">
                  <div className="absolute inset-0 rounded-full blur-xl opacity-40" style={{ background: "hsl(36 100% 55% / 0.4)" }} />
                  <img src={logoImg} alt="Vibify" className="relative w-20 h-20 object-contain drop-shadow-lg" />
                </div>
                <h1 className="text-5xl font-bold bg-gradient-to-br from-primary via-amber-300 to-primary bg-clip-text text-transparent tracking-tight">
                  Vibify
                </h1>
                <p className="text-sm text-muted-foreground mt-2 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-primary" />
                  Connect through vibes
                </p>
              </div>

              <form onSubmit={handleLogin} className="flex flex-col gap-4">
                <div className="relative group">
                  <input placeholder="Email address" type="email" value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onFocus={() => setFocusedField("email")}
                    onBlur={() => setFocusedField(null)}
                    className="w-full rounded-2xl px-5 py-3.5 text-sm text-foreground outline-none transition-all duration-300 placeholder:text-muted-foreground/60"
                    style={getInputStyle("email")}
                  />
                </div>

                <div className="relative group">
                  <input type={showPassword ? "text" : "password"} placeholder="Password" value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onFocus={() => setFocusedField("password")}
                    onBlur={() => setFocusedField(null)}
                    className="w-full rounded-2xl px-5 py-3.5 text-sm text-foreground outline-none transition-all duration-300 placeholder:text-muted-foreground/60 pr-12"
                    style={getInputStyle("password")}
                  />
                  {password.length > 0 && (
                    <button type="button" onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-primary transition-colors duration-200">
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  )}
                </div>

                <button type="submit" disabled={!isValid || isLoading}
                  className="relative w-full py-3.5 rounded-2xl text-sm font-semibold mt-2 disabled:opacity-30 transition-all duration-300 overflow-hidden group text-primary-foreground active:scale-[0.98]"
                  style={{
                    background: isValid ? "linear-gradient(135deg, hsl(36 100% 50%), hsl(36 100% 60%))" : "linear-gradient(135deg, hsl(36 100% 50% / 0.5), hsl(36 100% 60% / 0.5))",
                    boxShadow: isValid ? "0 4px 24px hsl(36 100% 55% / 0.3)" : "none",
                  }}>
                  <span className="relative z-10 flex items-center justify-center gap-2">
                    {isLoading ? (
                      <div className="w-5 h-5 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin" />
                    ) : (
                      <>Log in <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform duration-200" /></>
                    )}
                  </span>
                </button>
              </form>
            </div>
          </div>

          <div className="mt-4 rounded-2xl px-6 py-5 text-center" style={{
            background: "hsl(var(--glass-bg))",
            backdropFilter: "blur(24px)",
            WebkitBackdropFilter: "blur(24px)",
            border: "1px solid hsl(var(--glass-border))",
            boxShadow: "var(--glass-shadow)",
          }}>
            <p className="text-sm text-muted-foreground">
              Don't have an account?{" "}
              <Link to="/reset-password" className="text-primary text-xs mr-3">Forgot password?</Link><Link to="/signup" className="text-primary font-semibold hover:brightness-110 transition-all duration-200">Sign up</Link>
            </p>
          </div>

          <p className="text-center text-[10px] text-muted-foreground/30 mt-6">© 2026 Vibify. All rights reserved.</p>
        </div>
      </div>
    </div>
  );
};

export default Login;
