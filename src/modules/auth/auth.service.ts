import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { env } from "../../config/env.js";
import { pool, withTransaction } from "../../infrastructure/db.js";
import { conflict, unauthorized } from "../../shared/errors.js";
import { randomToken, sha256 } from "../../shared/hash.js";
import type { AuthTokens, AuthUser, UserRole } from "./auth.types.js";

interface UserRow {
  id: string;
  email: string;
  display_name: string;
  role: UserRole;
  password_hash: string;
}

interface RefreshUserRow {
  id: string;
  email: string;
  display_name: string;
  role: UserRole;
}

function toAuthUser(row: Pick<UserRow, "id" | "email" | "display_name" | "role">): AuthUser {
  return { id: row.id, email: row.email, displayName: row.display_name, role: row.role };
}

export function signAccessToken(user: Pick<AuthUser, "id" | "email" | "role">): string {
  return jwt.sign(
    { email: user.email, role: user.role },
    env.JWT_ACCESS_SECRET,
    {
      subject: user.id,
      expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
      issuer: "dropforge",
      audience: "dropforge-api",
    },
  );
}

async function issueRefreshToken(userId: string): Promise<string> {
  const token = randomToken();
  const hash = sha256(token);
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86_400_000);
  await pool.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
    [userId, hash, expiresAt],
  );
  return token;
}

async function issueTokens(user: AuthUser): Promise<AuthTokens> {
  return {
    accessToken: signAccessToken(user),
    refreshToken: await issueRefreshToken(user.id),
    expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
  };
}

export async function registerUser(input: {
  email: string;
  password: string;
  displayName: string;
}): Promise<{ user: AuthUser; tokens: AuthTokens }> {
  const passwordHash = await bcrypt.hash(input.password, 12);
  try {
    const result = await pool.query<UserRow>(
      `INSERT INTO users (email, password_hash, display_name, role)
       VALUES (LOWER($1), $2, $3, 'BUYER')
       RETURNING id, email, display_name, role, password_hash`,
      [input.email, passwordHash, input.displayName],
    );
    const row = result.rows[0]!;
    const user = toAuthUser(row);
    return { user, tokens: await issueTokens(user) };
  } catch (error) {
    if ((error as { code?: string }).code === "23505") {
      throw conflict("EMAIL_ALREADY_EXISTS", "An account with this email already exists");
    }
    throw error;
  }
}

export async function loginUser(input: {
  email: string;
  password: string;
}): Promise<{ user: AuthUser; tokens: AuthTokens }> {
  const result = await pool.query<UserRow>(
    `SELECT id, email, display_name, role, password_hash FROM users WHERE email = LOWER($1)`,
    [input.email],
  );
  const row = result.rows[0];
  if (!row || !(await bcrypt.compare(input.password, row.password_hash))) {
    throw unauthorized("Invalid email or password");
  }
  const user = toAuthUser(row);
  return { user, tokens: await issueTokens(user) };
}

export async function rotateRefreshToken(refreshToken: string): Promise<{ user: AuthUser; tokens: AuthTokens }> {
  const hash = sha256(refreshToken);
  const rotated = await withTransaction(async (client) => {
    const result = await client.query<RefreshUserRow>(
      `UPDATE refresh_tokens rt
       SET revoked_at = NOW()
       FROM users u
       WHERE rt.token_hash = $1
         AND rt.revoked_at IS NULL
         AND rt.expires_at > NOW()
         AND u.id = rt.user_id
       RETURNING u.id, u.email, u.display_name, u.role`,
      [hash],
    );
    const row = result.rows[0];
    if (!row) throw unauthorized("Refresh token is invalid or expired");

    const nextToken = randomToken();
    const nextHash = sha256(nextToken);
    const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86_400_000);
    await client.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
      [row.id, nextHash, expiresAt],
    );

    return { user: toAuthUser(row), nextToken };
  });

  return {
    user: rotated.user,
    tokens: {
      accessToken: signAccessToken(rotated.user),
      refreshToken: rotated.nextToken,
      expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
    },
  };
}

export async function logoutUser(refreshToken: string): Promise<void> {
  await pool.query(
    `UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL`,
    [sha256(refreshToken)],
  );
}

export async function getUserById(id: string): Promise<AuthUser | null> {
  const result = await pool.query<UserRow>(
    `SELECT id, email, display_name, role, password_hash FROM users WHERE id = $1`,
    [id],
  );
  return result.rows[0] ? toAuthUser(result.rows[0]) : null;
}
