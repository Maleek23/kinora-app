import { useState, useEffect } from "react";
import { useAuth } from "@/hooks/use-auth";
import { Redirect, Link, useSearch } from "wouter";
import { Footer } from "@/components/layout/Footer";
import { authReason, safeNext } from "@/lib/app-routes";

type Mode = "register" | "login";

export default function AuthPage() {
  const { user, loginMutation, registerMutation } = useAuth();
  const search = useSearch();
  const params = new URLSearchParams(search);
  // Where to go after sign-in/sign-up: a same-origin path only, else Home.
  const next = safeNext(params.get("next"));
  const reason = authReason(next);
  const [mode, setMode] = useState<Mode>(params.get("mode") === "login" ? "login" : "register");
  const [loginData, setLoginData] = useState({ email: "", password: "" });
  const [registerData, setRegisterData] = useState({
    email: "",
    password: "",
    occupation: "",
    company: "",
    yearsExperience: "",
  });

  useEffect(() => {
    document.title = "Kinora — create an account";
    return () => {
      document.title = "Kinora";
    };
  }, []);

  if (user) {
    return <Redirect to={next ?? "/"} replace />;
  }

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    loginMutation.mutate(loginData);
  };

  const handleRegister = (e: React.FormEvent) => {
    e.preventDefault();
    registerMutation.mutate(registerData);
  };

  return (
    <main id="main">
      <div className="auth-page">
        <div className="auth-wrap">
          <section className="auth-form">
            <Link href="/">
              <span className="studio-mark">Kinora</span>
            </Link>
            <p className="k-eyebrow" style={{ marginTop: 22 }}>
              Account
            </p>
            <h1>{mode === "register" ? "Create an account" : "Log in"}</h1>
            {reason && (
              <p className="auth-reason" role="status" data-testid="auth-reason">
                {reason}
              </p>
            )}
            <p className="auth-lede">
              Save your looks, export LUTs for your editor and pick up on any device. Develop works without an account.
            </p>

            <div className="auth-tabs" role="tablist" aria-label="Account">
              <button
                type="button"
                role="tab"
                aria-pressed={mode === "register"}
                onClick={() => setMode("register")}
                data-testid="tab-register"
              >
                Register
              </button>
              <button
                type="button"
                role="tab"
                aria-pressed={mode === "login"}
                onClick={() => setMode("login")}
                data-testid="tab-login"
              >
                Log in
              </button>
            </div>

            {mode === "register" ? (
              <form onSubmit={handleRegister} className="auth-form-fields">
                <div className="auth-field">
                  <label htmlFor="register-email">Email</label>
                  <input
                    id="register-email"
                    className="auth-input"
                    type="email"
                    value={registerData.email}
                    onChange={(e) => setRegisterData({ ...registerData, email: e.target.value })}
                    required
                    data-testid="input-email"
                    placeholder="you@example.com"
                  />
                </div>

                <div className="auth-field">
                  <label htmlFor="register-password">Password</label>
                  <input
                    id="register-password"
                    className="auth-input"
                    type="password"
                    value={registerData.password}
                    onChange={(e) => setRegisterData({ ...registerData, password: e.target.value })}
                    required
                    data-testid="input-password"
                    placeholder="At least 8 characters"
                  />
                </div>

                <div className="auth-field">
                  <span className="auth-label">Plan</span>
                  <div className="auth-plan-note" data-testid="tier-readout">
                    <span>Free</span>
                    <span>3 LUTs a month</span>
                  </div>
                  <span className="auth-hint" data-web-purchase>
                    Accounts start on Free. Paid plans are activated from{" "}
                    <Link href="/upgrade">Plans</Link>.
                  </span>
                </div>

                <details className="auth-details">
                  <summary>Role and studio — optional</summary>
                  <div className="auth-details-body">
                    <div className="auth-field">
                      <label htmlFor="register-occupation">What you do</label>
                      <select
                        id="register-occupation"
                        className="auth-input"
                        value={registerData.occupation}
                        onChange={(e) =>
                          setRegisterData({ ...registerData, occupation: e.target.value })
                        }
                        data-testid="select-occupation"
                      >
                        <option value="">Not specified</option>
                        <option value="cinematographer">Cinematographer</option>
                        <option value="colorist">Colorist</option>
                        <option value="editor">Editor</option>
                        <option value="director">Director</option>
                        <option value="photographer">Photographer</option>
                        <option value="student">Student</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                    <div className="auth-field">
                      <label htmlFor="register-company">Studio</label>
                      <input
                        id="register-company"
                        className="auth-input"
                        type="text"
                        value={registerData.company}
                        onChange={(e) =>
                          setRegisterData({ ...registerData, company: e.target.value })
                        }
                        data-testid="input-company"
                        placeholder="Freelance"
                      />
                    </div>
                    <div className="auth-field">
                      <label htmlFor="register-experience">Experience</label>
                      <select
                        id="register-experience"
                        className="auth-input"
                        value={registerData.yearsExperience}
                        onChange={(e) =>
                          setRegisterData({ ...registerData, yearsExperience: e.target.value })
                        }
                        data-testid="select-experience"
                      >
                        <option value="">Not specified</option>
                        <option value="beginner">Just starting</option>
                        <option value="1-2">1–2 years</option>
                        <option value="3-5">3–5 years</option>
                        <option value="6-10">6–10 years</option>
                        <option value="10+">10+ years</option>
                      </select>
                    </div>
                  </div>
                </details>

                <button
                  type="submit"
                  className="studio-btn auth-submit"
                  disabled={registerMutation.isPending}
                  data-testid="button-signup"
                >
                  {registerMutation.isPending ? "Creating account…" : "Create account"}
                </button>

                <p className="auth-hint">
                  By continuing you agree to the{" "}
                  <Link href="/terms" className="auth-inline-link">
                    terms
                  </Link>{" "}
                  and{" "}
                  <Link href="/privacy" className="auth-inline-link">
                    privacy policy
                  </Link>
                  .
                </p>
              </form>
            ) : (
              <form onSubmit={handleLogin} className="auth-form-fields">
                <div className="auth-field">
                  <label htmlFor="login-email">Email</label>
                  <input
                    id="login-email"
                    className="auth-input"
                    type="email"
                    value={loginData.email}
                    onChange={(e) => setLoginData({ ...loginData, email: e.target.value })}
                    required
                    data-testid="input-email"
                    placeholder="you@example.com"
                  />
                </div>

                <div className="auth-field">
                  <label htmlFor="login-password">Password</label>
                  <input
                    id="login-password"
                    className="auth-input"
                    type="password"
                    value={loginData.password}
                    onChange={(e) => setLoginData({ ...loginData, password: e.target.value })}
                    required
                    data-testid="input-password"
                    placeholder="••••••••"
                  />
                </div>

                <button
                  type="submit"
                  className="studio-btn auth-submit"
                  disabled={loginMutation.isPending}
                  data-testid="button-login"
                >
                  {loginMutation.isPending ? "Logging in…" : "Log in"}
                </button>

                <p className="auth-hint">
                  <Link href="/forgot-password" className="auth-inline-link" data-testid="link-forgot-password">
                    Forgot your password?
                  </Link>
                </p>
              </form>
            )}
          </section>

          <aside className="auth-aside">
            <h2 className="studio-kicker">Included</h2>
            <ul className="auth-lines">
              <li>Every look and tool to edit with</li>
              <li>Photo export up to 2K</li>
              <li>3 LUTs a month (33³ .cube)</li>
              <li>Photos stay on your device</li>
            </ul>
            <p className="studio-note" style={{ marginTop: 18 }}>
              No card at sign-up. Pay only when you export more: full size, unlimited LUTs, log and 65³.
            </p>
          </aside>
        </div>
      </div>
      <Footer />
    </main>
  );
}
