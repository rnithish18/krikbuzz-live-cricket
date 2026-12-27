import "dotenv/config";
import bcrypt from "bcrypt";
import { PrismaClient, UserRole, MatchStatus } from "@prisma/client";
import { DEMO_MATCH_ID, OVERS_PER_INNINGS } from "@krikbuzz/shared";

const prisma = new PrismaClient();

async function seedAdmin() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  const name = process.env.ADMIN_NAME?.trim() || "Match Admin";

  if (!email || !password) {
    console.warn(
      "[seed] Skipping admin seed: set ADMIN_EMAIL and ADMIN_PASSWORD in .env to seed an admin user."
    );
    return;
  }

  if (password.length < 8) {
    throw new Error("ADMIN_PASSWORD must be at least 8 characters long.");
  }

  const passwordHash = await bcrypt.hash(password, 12);

  await prisma.user.upsert({
    where: { email },
    update: { name, role: UserRole.ADMIN, passwordHash },
    create: { email, name, passwordHash, role: UserRole.ADMIN },
  });

  console.log(`[seed] Admin user ready: ${email}`);
}

async function seedDemoMatch() {
  await prisma.match.upsert({
    where: { id: DEMO_MATCH_ID },
    update: {},
    create: {
      id: DEMO_MATCH_ID,
      name: "Apex Strikers vs Metro Titans (Simulated)",
      tournament: "Krikbuzz T20 Simulated Series",
      teamA: "Apex Strikers",
      teamB: "Metro Titans",
      teamAShort: "APX",
      teamBShort: "MTT",
      oversPerInnings: OVERS_PER_INNINGS,
      isSimulated: true,
      status: MatchStatus.LIVE,
      currentCycle: 1,
      currentInnings: 1,
      battingTeam: "Apex Strikers",
      bowlingTeam: "Metro Titans",
      simulatorEnabled: true,
    },
  });

  console.log(`[seed] Demo match ready: ${DEMO_MATCH_ID} (simulated)`);
}

async function seedDemoPolls() {
  const existing = await prisma.fanPoll.count({ where: { matchId: DEMO_MATCH_ID } });
  if (existing > 0) return;

  await prisma.fanPoll.createMany({
    data: [
      {
        matchId: DEMO_MATCH_ID,
        question: "Who will control the next 3 overs?",
        options: ["Apex Strikers", "Metro Titans", "Even battle"],
        isActive: true,
      },
      {
        matchId: DEMO_MATCH_ID,
        question: "Next big moment in this match?",
        options: ["Six off pace", "Wicket breakthrough", "Tight maiden over"],
        isActive: true,
      },
    ],
  });
  console.log("[seed] Default fan polls ready.");
}

async function main() {
  await seedAdmin();
  await seedDemoMatch();
  await seedDemoPolls();
}

main()
  .catch((err) => {
    console.error("[seed] Failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
