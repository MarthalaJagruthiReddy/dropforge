import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../../config/env.js";
import { forbidden, unauthorized } from "../../shared/errors.js";
import type { UserRole } from "./auth.types.js";

interface AccessPayload extends jwt.JwtPayload {
  email?: string;
  role?: UserRole;
}

export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  const header = req.header("authorization");
  if (!header?.startsWith("Bearer ")) throw unauthorized();

  const token = header.slice("Bearer ".length);
  try {
    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      issuer: "dropforge",
      audience: "dropforge-api",
    }) as AccessPayload;

    if (!payload.sub || !payload.email || !payload.role) throw unauthorized("Invalid access token");
    req.user = { id: payload.sub, email: payload.email, role: payload.role };
    next();
  } catch {
    throw unauthorized("Invalid or expired access token");
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) throw unauthorized();
    if (!roles.includes(req.user.role)) throw forbidden("You do not have permission for this action");
    next();
  };
}
