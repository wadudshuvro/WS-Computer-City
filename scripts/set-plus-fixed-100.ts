/**
 * Set every Star Tech–linked product to PLUS_FIXED ৳100.
 * Run: npx tsx scripts/set-plus-fixed-100.ts
 */
import { PrismaClient } from '@prisma/client';
import { loadEnvValue } from './load-env';
import { DEFAULT_PLUS_FIXED_TAKA } from '../src/lib/priceSync/applyPriceRule';

process.env.DATABASE_URL = loadEnvValue('DATABASE_URL');
const prisma = new PrismaClient();

async function main() {
  const result = await prisma.product.updateMany({
    where: { sourceUrl: { not: null } },
    data: {
      priceRule: 'PLUS_FIXED',
      priceRuleValue: DEFAULT_PLUS_FIXED_TAKA,
    },
  });
  console.log(
    `Updated ${result.count} product(s) with sourceUrl → PLUS_FIXED +৳${DEFAULT_PLUS_FIXED_TAKA}`
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
