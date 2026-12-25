import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { AuthError } from "../services/auth/auth.service.js";

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: "Validation failed",
      details: err.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      })),
    });
    return;
  }

  if (err instanceof AuthError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }

  if (
    typeof err === "object" &&
    err !== null &&
    "type" in err &&
    err.type === "entity.parse.failed"
  ) {
    res.status(400).json({ error: "Invalid JSON payload" });
    return;
  }

  if (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    err.code === "P2002"
  ) {
    res.status(409).json({ error: "Resource already exists" });
    return;
  }

  console.error("[server] Unhandled error:", err);
  res.status(500).json({ error: "Internal server error" });
};
