import bcrypt from "bcrypt";
import jwt, { type SignOptions } from "jsonwebtoken";
import type { AuthResponse, LoginInput, SignupInput } from "@krikbuzz/shared";
import {
  DuplicateEmailError,
  toPublicUser,
  type UserRepository,
} from "./user.repository.js";

const BCRYPT_ROUNDS = 12;

export class AuthError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number
  ) {
    super(message);
    this.name = "AuthError";
  }
}

export interface TokenPayload {
  sub: string;
}

export interface AuthServiceOptions {
  jwtSecret: string;
  jwtExpiresIn: string;
  bcryptRounds?: number;
}

export class AuthService {
  private readonly rounds: number;

  constructor(
    private readonly users: UserRepository,
    private readonly options: AuthServiceOptions
  ) {
    this.rounds = options.bcryptRounds ?? BCRYPT_ROUNDS;
  }

  private signToken(userId: string): string {
    const payload: TokenPayload = { sub: userId };
    const expiresIn = this.options.jwtExpiresIn as SignOptions["expiresIn"];
    return jwt.sign(payload, this.options.jwtSecret, { expiresIn });
  }

  verifyToken(token: string): TokenPayload {
    try {
      const decoded = jwt.verify(token, this.options.jwtSecret);
      if (
        typeof decoded !== "object" ||
        decoded === null ||
        typeof decoded.sub !== "string" ||
        decoded.sub.length === 0
      ) {
        throw new AuthError("Invalid authentication token", 401);
      }
      return { sub: decoded.sub };
    } catch {
      throw new AuthError("Invalid or expired authentication token", 401);
    }
  }

  async signup(input: SignupInput): Promise<AuthResponse> {
    const existing = await this.users.findByEmail(input.email);
    if (existing) {
      throw new AuthError("An account with this email already exists", 409);
    }

    const passwordHash = await bcrypt.hash(input.password, this.rounds);
    try {
      // Public signup always creates a "fan" regardless of any client-supplied role.
      const user = await this.users.create({
        email: input.email,
        name: input.name,
        passwordHash,
        role: "fan",
      });
      return {
        token: this.signToken(user.id),
        user: toPublicUser(user),
      };
    } catch (err) {
      if (err instanceof DuplicateEmailError) {
        throw new AuthError(err.message, 409);
      }
      throw err;
    }
  }

  async login(input: LoginInput): Promise<AuthResponse> {
    const user = await this.users.findByEmail(input.email);
    if (!user) {
      throw new AuthError("Invalid email or password", 401);
    }

    const matches = await bcrypt.compare(input.password, user.passwordHash);
    if (!matches) {
      throw new AuthError("Invalid email or password", 401);
    }

    return {
      token: this.signToken(user.id),
      user: toPublicUser(user),
    };
  }
}
