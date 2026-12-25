import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { PublicUser, UserRole } from "@krikbuzz/shared";
import { AuthService } from "../services/auth/auth.service.js";
import {
  toPublicUser,
  type UserRepository,
} from "../services/auth/user.repository.js";

declare global {
  namespace Express {
    interface Request {
      user?: PublicUser;
    }
  }
}

export function extractBearerToken(header: string | undefined): string | null {
  if (!header) return null;
  const parts = header.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0]?.toLowerCase() !== "bearer") {
    return null;
  }
  const token = parts[1];
  return token && token.length > 0 ? token : null;
}

export function createAuthMiddleware(
  authService: AuthService,
  users: UserRepository
): {
  requireAuth: RequestHandler;
  requireRole: (role: UserRole) => RequestHandler;
} {
  const requireAuth: RequestHandler = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      if (!token) {
        res.status(401).json({ error: "Authentication required" });
        return;
      }

      const payload = authService.verifyToken(token);
      // Always fetch user from database so role changes/revocations take effect immediately.
      const user = await users.findById(payload.sub);
      if (!user) {
        res.status(401).json({ error: "Invalid authentication token" });
        return;
      }

      req.user = toPublicUser(user);
      next();
    } catch {
      res.status(401).json({ error: "Invalid or expired authentication token" });
    }
  };

  const requireRole = (role: UserRole): RequestHandler => {
    return (req: Request, res: Response, next: NextFunction) => {
      if (!req.user) {
        res.status(401).json({ error: "Authentication required" });
        return;
      }
      if (req.user.role !== role) {
        res.status(403).json({ error: "Forbidden: insufficient permissions" });
        return;
      }
      next();
    };
  };

  return { requireAuth, requireRole };
}
