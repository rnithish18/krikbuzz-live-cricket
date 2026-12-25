import type { PrismaClient, UserRole as DbUserRole } from "@prisma/client";
import type { PublicUser, UserRole } from "@krikbuzz/shared";

export interface StoredUser {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: UserRole;
  createdAt: Date;
}

export interface CreateUserData {
  email: string;
  name: string;
  passwordHash: string;
  role: UserRole;
}

export interface UserRepository {
  findByEmail(email: string): Promise<StoredUser | null>;
  findById(id: string): Promise<StoredUser | null>;
  create(data: CreateUserData): Promise<StoredUser>;
}

export class DuplicateEmailError extends Error {
  constructor() {
    super("An account with this email already exists");
    this.name = "DuplicateEmailError";
  }
}

export function fromDbRole(role: DbUserRole): UserRole {
  return role === "ADMIN" ? "admin" : "fan";
}

export function toDbRole(role: UserRole): DbUserRole {
  return role === "admin" ? "ADMIN" : "FAN";
}

export function toPublicUser(user: StoredUser): PublicUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    createdAt: user.createdAt.toISOString(),
  };
}

export class PrismaUserRepository implements UserRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findByEmail(email: string): Promise<StoredUser | null> {
    const row = await this.prisma.user.findUnique({ where: { email } });
    if (!row) return null;
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      passwordHash: row.passwordHash,
      role: fromDbRole(row.role),
      createdAt: row.createdAt,
    };
  }

  async findById(id: string): Promise<StoredUser | null> {
    const row = await this.prisma.user.findUnique({ where: { id } });
    if (!row) return null;
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      passwordHash: row.passwordHash,
      role: fromDbRole(row.role),
      createdAt: row.createdAt,
    };
  }

  async create(data: CreateUserData): Promise<StoredUser> {
    try {
      const row = await this.prisma.user.create({
        data: {
          email: data.email,
          name: data.name,
          passwordHash: data.passwordHash,
          role: toDbRole(data.role),
        },
      });
      return {
        id: row.id,
        email: row.email,
        name: row.name,
        passwordHash: row.passwordHash,
        role: fromDbRole(row.role),
        createdAt: row.createdAt,
      };
    } catch (err) {
      if (
        typeof err === "object" &&
        err !== null &&
        "code" in err &&
        err.code === "P2002"
      ) {
        throw new DuplicateEmailError();
      }
      throw err;
    }
  }
}
