// Reference: blueprint:javascript_auth_all_persistance
import passport from "passport";
import { Strategy as LocalStrategy } from "passport-local";
import { Express } from "express";
import session from "express-session";
import { scrypt, randomBytes, timingSafeEqual } from "crypto";
import { promisify } from "util";
import { storage } from "./storage";
import { isAdminEmail, adminEmails, ADMIN_TIER } from "./admins";
import { withEntitlements } from "./entitlements";
import { signupHappened } from "../features/channels/hooks";
import { User as SelectUser } from "@shared/schema";
import { validatePassword } from "../middleware/validation";
import { authRateLimiter } from "../middleware/rateLimiter";
import { sendPasswordResetEmail } from "../features/email/passwordReset";
import { normalizeEmail, pickRegistration, hashResetToken, passwordFingerprint, LOGIN_FAILED } from "./authUtils";

declare global {
  namespace Express {
    interface User extends SelectUser {
      /** Holds a Founder Pro lifetime purchase (set per request, see core/entitlements.ts). */
      lifetimePro?: boolean;
      /** Redeemed a beta invite. */
      beta?: boolean;
    }
  }
}

const scryptAsync = promisify(scrypt);

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const buf = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${buf.toString("hex")}.${salt}`;
}

export async function comparePasswords(supplied: string, stored: string) {
  const [hashed, salt] = String(stored ?? "").split(".");
  if (!hashed || !salt || typeof supplied !== "string") return false;
  const hashedBuf = Buffer.from(hashed, "hex");
  const suppliedBuf = (await scryptAsync(supplied, salt, 64)) as Buffer;
  return hashedBuf.length === suppliedBuf.length && timingSafeEqual(hashedBuf, suppliedBuf);
}

/** What the session holds: the user id and a fingerprint of the password it was made with. */
type SessionRef = number | { id: number; pv: string };

/**
 * Admin rights come from ADMIN_EMAILS, and sign-up doesn't verify email
 * ownership, so an admin address with no account could be claimed by whoever
 * registers it first. Register every ADMIN_EMAILS address before deploying;
 * this warns at start for any that are still free.
 */
export async function unregisteredAdminEmails(): Promise<string[]> {
  const missing: string[] = [];
  for (const e of adminEmails()) if (!(await storage.getUserByEmail(e))) missing.push(e);
  return missing;
}

export function setupAuth(app: Express) {
  const sessionSecret = process.env.SESSION_SECRET;
  if (!sessionSecret) {
    throw new Error("SESSION_SECRET environment variable is required");
  }

  const sessionSettings: session.SessionOptions = {
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    store: storage.sessionStore,
    cookie: {
      maxAge: 1000 * 60 * 60 * 24 * 7, // 1 week
      httpOnly: true,
      // "auto": the cookie is Secure exactly when the request arrived over
      // HTTPS. With "trust proxy" set below, Express reads that from the
      // X-Forwarded-Proto header the host's load balancer adds (Render, Fly,
      // Heroku-style hosts terminate TLS there), so production behind HTTPS
      // gets Secure cookies, while `npm start` on http://localhost keeps the
      // login (a Secure cookie over plain HTTP is silently dropped by the
      // browser: login returns 200, then every request is 401).
      // In development it is never Secure.
      secure: process.env.NODE_ENV === "production" ? "auto" : false,
      sameSite: "lax",
    },
  };

  // Trust the first proxy hop (the host's load balancer) for the protocol and
  // client IP. Behind a second proxy (e.g. Cloudflare in front of Render) set
  // TRUST_PROXY=2. This must be set before the session middleware.
  app.set("trust proxy", Number(process.env.TRUST_PROXY || 1));
  if (process.env.NODE_ENV !== "test") {
    void unregisteredAdminEmails().then((missing) => {
      if (missing.length) console.warn(`[auth] SECURITY: ${missing.length} ADMIN_EMAILS address(es) have no account yet (${missing.join(", ")}). Anyone who registers one becomes an admin: register them now.`);
    }).catch(() => {});
  }
  app.use(session(sessionSettings));
  app.use(passport.initialize());
  app.use(passport.session());

  passport.use(
    new LocalStrategy(
      { usernameField: 'email' },
      async (email, password, done) => {
        try {
          const normalized = normalizeEmail(email);
          const user = normalized ? await storage.getUserByEmail(normalized) : undefined;
          // Same answer for an unknown email and a wrong password: login must not reveal who has an account.
          if (!user || !(await comparePasswords(password, user.password))) {
            return done(null, false, { message: LOGIN_FAILED });
          }
          return done(null, await withEntitlements(user));
        } catch (e) {
          return done(e);
        }
      }
    ),
  );

  // The session keeps a fingerprint of the password hash: a password reset or
  // change signs out every other session made with the old password.
  passport.serializeUser((user, done) => done(null, { id: user.id, pv: passwordFingerprint(user.password) }));
  passport.deserializeUser(async (ref: SessionRef, done) => {
    try {
      const id = typeof ref === "number" ? ref : ref?.id;
      const user = typeof id === "number" ? await storage.getUser(id) : undefined;
      if (!user) return done(null, false);
      // Sessions from before fingerprints existed (a bare id) are accepted until they expire.
      if (typeof ref === "object" && ref.pv !== passwordFingerprint(user.password)) return done(null, false);
      done(null, await withEntitlements(user));
    } catch (e) {
      done(e);
    }
  });

  // Sanitize user object by removing password
  const sanitizeUser = (user: Express.User): Omit<Express.User, "password"> & { isAdmin: boolean } => {
    const { password, ...sanitized } = user;
    // isAdmin only decides whether the client shows the admin link; every admin
    // route checks ADMIN_EMAILS on the server again.
    return { ...sanitized, isAdmin: isAdminEmail(user.email) };
  };

  app.post("/api/register", authRateLimiter, async (req, res, next) => {
    // Only email, password and an optional username come from the client; the
    // body is never spread into the users row (it could set Stripe ids or the tier).
    const picked = pickRegistration(req.body);
    if (!picked.ok) return res.status(400).json({ error: picked.error });
    const { email, password, username } = picked.value;

    const existingUser = await storage.getUserByEmail(email);
    if (existingUser) {
      return res.status(400).json({ error: "Email already exists. Please use a different email or sign in." });
    }

    // Validate password complexity
    const passwordValidation = validatePassword(password);
    if (!passwordValidation.valid) {
      return res.status(400).json({ 
        error: "Password does not meet requirements",
        details: passwordValidation.errors 
      });
    }

    // Tier is an entitlement, not a sign-up preference. New accounts always
    // start on Free; only the operator allowlist (ADMIN_EMAILS) starts on Pro.
    // The client used to be able to post tier: "pro" and receive every paid
    // feature without a checkout, so any requested tier is ignored here.
    const tier = isAdminEmail(email) ? ADMIN_TIER : "free";

    const user = await storage.createUser({
      email,
      ...(username ? { username } : {}),
      tier,
      password: await hashPassword(password),
    });
    const effectiveUser = await withEntitlements(user);
    // First-touch/last-touch channel of this browser (anonId from the first-party analytics), referrals, welcome emails.
    await signupHappened(user, req.body?.anonId).catch(() => {});

    req.login(effectiveUser, (err) => {
      if (err) return next(err);
      res.status(201).json(sanitizeUser(effectiveUser));
    });
  });

  app.post("/api/login", authRateLimiter, (req, res, next) => {
    passport.authenticate("local", (err: any, user: any, info: any) => {
      if (err) return next(err);
      if (!user) {
        return res.status(401).json({ error: LOGIN_FAILED });
      }
      req.login(user, (err) => {
        if (err) return next(err);
        res.status(200).json(sanitizeUser(user));
      });
    })(req, res, next);
  });

  app.post("/api/logout", (req, res, next) => {
    req.logout((err) => {
      if (err) return next(err);
      res.sendStatus(200);
    });
  });

  app.get("/api/user", (req, res) => {
    if (!req.isAuthenticated() || !req.user) return res.sendStatus(401);
    res.json(sanitizeUser(req.user));
  });

  // Forgot password - request reset token
  app.post("/api/auth/forgot-password", authRateLimiter, async (req, res) => {
    try {
      const email = normalizeEmail(req.body?.email);

      if (!email) {
        return res.status(400).json({ error: "Email is required" });
      }

      // Find user by email
      const user = await storage.getUserByEmail(email);
      
      // Always return success to prevent email enumeration
      // But only send email if user exists
      if (user) {
        // Generate secure random token
        const resetToken = randomBytes(32).toString('hex');
        const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour from now

        // Store only its hash; the email carries the token itself
        await storage.createPasswordResetToken({
          userId: user.id,
          token: hashResetToken(resetToken),
          expiresAt,
          used: false,
        });

        // Send reset email
        const emailResult = await sendPasswordResetEmail({
          to: user.email,
          resetToken,
          userName: user.username || user.email.split('@')[0],
        });

        if (!emailResult.success) {
          console.error('Failed to send password reset email:', emailResult.error);
        }
      }

      // Always return success message
      res.status(200).json({ 
        message: "If an account exists with that email, we've sent password reset instructions." 
      });
    } catch (error) {
      console.error('Forgot password error:', error);
      res.status(500).json({ error: "An error occurred. Please try again later." });
    }
  });

  // Reset password - complete reset with token
  app.post("/api/auth/reset-password", authRateLimiter, async (req, res) => {
    try {
      const { token, newPassword } = req.body;

      if (typeof token !== "string" || typeof newPassword !== "string" || !token || !newPassword) {
        return res.status(400).json({ error: "Token and new password are required" });
      }

      // Validate new password
      const passwordValidation = validatePassword(newPassword);
      if (!passwordValidation.valid) {
        return res.status(400).json({ 
          error: "Password does not meet requirements",
          details: passwordValidation.errors 
        });
      }

      // Find and validate reset token
      const resetToken = await storage.getPasswordResetToken(hashResetToken(token));

      if (!resetToken) {
        return res.status(400).json({ error: "Invalid or expired reset token" });
      }

      if (resetToken.used) {
        return res.status(400).json({ error: "This reset link has already been used" });
      }

      if (new Date() > resetToken.expiresAt) {
        return res.status(400).json({ error: "This reset link has expired. Please request a new one." });
      }

      // Hash new password
      const hashedPassword = await hashPassword(newPassword);

      // Update user's password. Every session made with the old password no
      // longer matches its fingerprint and is signed out on its next request.
      await storage.updateUserPassword(resetToken.userId, hashedPassword);

      // Mark token as used
      await storage.markResetTokenUsed(resetToken.id);

      res.status(200).json({ message: "Password successfully reset. You can now login with your new password." });
    } catch (error) {
      console.error('Reset password error:', error);
      res.status(500).json({ error: "An error occurred. Please try again later." });
    }
  });
}
