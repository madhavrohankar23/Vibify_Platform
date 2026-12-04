import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { signInWithGoogle } from "@/lib/oauth";
import { toast } from "sonner";
import { Eye, EyeOff, ArrowRight, Sparkles, User, Mail, Lock, AtSign } from "lucide-react";
import { useTheme } from "next-themes";
import ShaderBackground from "@/components/ui/shader-background";

const Signup = () => {
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [focusedField, setFocusedField] = useState<string | null>(null);
  const { signUp } = useAuth();
  const navigate = useNavigate();
  const { setTheme } = useTheme();

  useEffect(() => { setTheme("dark"); }, [setTheme]);

  const isValid = email.trim().length > 0 && fullName.trim().length > 0 && username.trim().length >= 3 && password.length >= 10;

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid) return;
    if (!/^[a-zA-Z0-9._]+$/.test(username)) {
      toast.error("Username can only contain letters, numbers, periods and underscores");
      return;
    }
    setIsLoading(true);
    try {
      const { error } = await signUp(email, password, username.toLowerCase(), fullName);
      if (error) { toast.error(error); setIsLoading(false); return; }
      toast.success("Welcome to Vibify! 🎉");
      navigate("/", { replace: true, state: { welcome: "new" } });
    } catch (err) {
      console.error("Signup error:", err);
      toast.error("An unexpected error occurred. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  const getInputStyle = (field: string) => ({
    background: "hsl(var(--glass-bg-heavy))",
    backdropFilter: "blur(12px)",
    WebkitBackdropFilter: "blur(12px)",
    border: `1px solid ${focusedField === field ? "hsl(36 100% 55% / 0.5)" : "hsl(var(--glass-border))"}`,
    boxShadow: focusedField === field
      ? "0 0 20px hsl(36 100% 55% / 0.1), inset 0 1px 0 hsl(var(--glass-border))"
      : "inset 0 1px 0 hsl(var(--glass-border))",
  });

  const passwordStrength = password.length === 0 ? 0 : password.length < 6 ? 1 : password.length < 10 ? 2 : 3;
  const strengthColors = ["", "hsl(0 80% 55%)", "hsl(36 100% 55%)", "hsl(120 60% 45%)"];
  const strengthLabels = ["", "Weak", "Good", "Strong"];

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

            <div className="px-10 pt-10 pb-8">
              <div className="flex flex-col items-center mb-8">
                <h1 className="text-4xl font-bold bg-gradient-to-br from-primary via-amber-300 to-primary bg-clip-text text-transparent tracking-tight">
                  Vibify
                </h1>
                <p className="text-sm text-muted-foreground mt-2 text-center leading-relaxed flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
                  Sign up to share your vibes
                </p>
              </div>

              <form onSubmit={handleSignup} className="flex flex-col gap-3.5">
                <div className="relative">
                  <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/40 pointer-events-none" />
                  <input placeholder="Email" type="email" value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onFocus={() => setFocusedField("email")}
                    onBlur={() => setFocusedField(null)}
                    className="w-full rounded-2xl pl-11 pr-5 py-3.5 text-sm outline-none transition-all duration-300 placeholder:text-muted-foreground/60"
                    style={getInputStyle("email")}
                  />
                </div>

                <div className="relative">
                  <User className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/40 pointer-events-none" />
                  <input placeholder="Full Name" value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    onFocus={() => setFocusedField("fullName")}
                    onBlur={() => setFocusedField(null)}
                    className="w-full rounded-2xl pl-11 pr-5 py-3.5 text-sm outline-none transition-all duration-300 placeholder:text-muted-foreground/60"
                    style={getInputStyle("fullName")}
                  />
                </div>

                <div className="relative">
                  <AtSign className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/40 pointer-events-none" />
                  <input placeholder="Username" value={username}
                    onChange={(e) => setUsername(e.target.value.toLowerCase())}
                    onFocus={() => setFocusedField("username")}
                    onBlur={() => setFocusedField(null)}
                    className="w-full rounded-2xl pl-11 pr-5 py-3.5 text-sm outline-none transition-all duration-300 placeholder:text-muted-foreground/60"
                    style={getInputStyle("username")}
                  />
                </div>

                <div className="relative">
                  <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/40 pointer-events-none" />
                  <input type={showPassword ? "text" : "password"} placeholder="Password" value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onFocus={() => setFocusedField("password")}
                    onBlur={() => setFocusedField(null)}
                    className="w-full rounded-2xl pl-11 pr-12 py-3.5 text-sm outline-none transition-all duration-300 placeholder:text-muted-foreground/60"
                    style={getInputStyle("password")}
                  />
                  {password.length > 0 && (
                    <button type="button" onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-primary transition-colors duration-200">
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  )}
                </div>

                {password.length > 0 && (
                  <div className="flex items-center gap-2 px-1">
                    <div className="flex-1 flex gap-1">
                      {[1, 2, 3].map((level) => (
                        <div key={level} className="h-1 flex-1 rounded-full transition-all duration-300"
                          style={{ background: passwordStrength >= level ? strengthColors[passwordStrength] : "hsl(var(--glass-border))" }}
                        />
                      ))}
                    </div>
                    <span className="text-[10px] font-medium" style={{ color: strengthColors[passwordStrength] }}>
                      {strengthLabels[passwordStrength]}
                    </span>
                  </div>
                )}

                <p className="text-[10px] text-muted-foreground/50 leading-relaxed px-1">
                  By signing up, you agree to our{" "}
                  <a href="#" className="text-primary/70 hover:text-primary transition-colors">Terms</a>,{" "}
                  <a href="#" className="text-primary/70 hover:text-primary transition-colors">Privacy Policy</a> and{" "}
                  <a href="#" className="text-primary/70 hover:text-primary transition-colors">Cookies Policy</a>.
                </p>

                <button type="submit" disabled={!isValid || isLoading}
                  className="relative w-full py-3.5 rounded-2xl text-sm font-semibold mt-1 disabled:opacity-30 transition-all duration-300 overflow-hidden group text-primary-foreground"
                  style={{
                    background: isValid ? "linear-gradient(135deg, hsl(36 100% 50%), hsl(36 100% 60%))" : "linear-gradient(135deg, hsl(36 100% 50% / 0.5), hsl(36 100% 60% / 0.5))",
                    boxShadow: isValid ? "0 4px 24px hsl(36 100% 55% / 0.3)" : "none",
                  }}>
                  <span className="relative z-10 flex items-center justify-center gap-2">
                    {isLoading ? (
                      <div className="w-5 h-5 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin" />
                    ) : (
                      <>Create Account <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" /></>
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
              Have an account?{" "}
              <Link to="/login" className="text-primary font-semibold hover:brightness-110 transition-all duration-200">Log in</Link>
            </p>
          </div>

          <p className="text-center text-[10px] text-muted-foreground/30 mt-6">© 2026 Vibify. All rights reserved.</p>
        </div>
      </div>
    </div>
  );
};

export default Signup;
