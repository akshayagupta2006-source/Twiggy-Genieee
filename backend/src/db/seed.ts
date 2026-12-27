import '../env.js';
import { prisma } from './prisma.js';
import { seedDatabase, validateSeededDatabase } from './seed-lib.js';

async function main(): Promise<void> {
  const stats = await seedDatabase(prisma);
  const report = await validateSeededDatabase(prisma);

  console.log('[seed] Completed idempotent seed & validation:', {
    restaurants: report.restaurantCount,
    dishes: report.dishCount,
    duplicateDishNamePairs: report.duplicateDishNamePairs,
    spiceLevelZeroCount: report.spiceLevelZeroCount,
    dietProfilesPresent: report.dietProfilesPresent,
    sourceStats: stats,
  });
}

main()
  .catch((err) => {
    console.error('[seed] Failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
