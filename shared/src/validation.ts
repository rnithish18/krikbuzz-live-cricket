import { z } from "zod";
import { PREDICTION_BUCKETS } from "./constants.js";

export const signupSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
  name: z.string().trim().min(1, "Name is required").max(80),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1, "Password is required").max(128),
});

export const predictionSchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1),
  bucket: z.enum(PREDICTION_BUCKETS),
});

export const chatSchema = z.object({
  text: z.string().trim().min(1, "Message cannot be empty").max(400),
});

export const askSchema = z.object({
  question: z.string().trim().min(1, "Question cannot be empty").max(300),
});

export type SignupInput = z.infer<typeof signupSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type PredictionInput = z.infer<typeof predictionSchema>;
export type ChatInput = z.infer<typeof chatSchema>;
export type AskInput = z.infer<typeof askSchema>;
