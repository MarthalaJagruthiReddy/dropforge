import { Router } from "express";
import { z } from "zod";
import { authenticate } from "./auth.middleware.js";
import { getUserById, loginUser, logoutUser, registerUser, rotateRefreshToken } from "./auth.service.js";

const registerSchema = z.object({
  email: z.string().email().max(320),
  password: z.string().min(8).max(128),
  displayName: z.string().min(2).max(80),
});
const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });
const refreshSchema = z.object({ refreshToken: z.string().min(20) });

export const authRouter = Router();

authRouter.post("/register", async (req, res) => {
  const input = registerSchema.parse(req.body);
  const result = await registerUser(input);
  res.status(201).json(result);
});

authRouter.post("/login", async (req, res) => {
  const input = loginSchema.parse(req.body);
  res.json(await loginUser(input));
});

authRouter.post("/refresh", async (req, res) => {
  const { refreshToken } = refreshSchema.parse(req.body);
  res.json(await rotateRefreshToken(refreshToken));
});

authRouter.post("/logout", async (req, res) => {
  const { refreshToken } = refreshSchema.parse(req.body);
  await logoutUser(refreshToken);
  res.status(204).send();
});

authRouter.get("/me", authenticate, async (req, res) => {
  const user = await getUserById(req.user!.id);
  res.json({ user });
});
