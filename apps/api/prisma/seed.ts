/**
 * Idempotent bootstrap seed. Creates ONLY the reference data the system needs to run:
 *   - the permission catalogue and system roles (from @cip/shared-types)
 *   - the institute profile row (name from INSTITUTE_NAME)
 *   - the first Institute Owner account (from SEED_OWNER_EMAIL / SEED_OWNER_PASSWORD), if set
 * It never creates sample students, teachers, payments or other fabricated records.
 */
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  ROLE_LABELS,
  type SystemRole,
} from '@cip/shared-types';
import { passwordSchema } from '@cip/validation';

const prisma = new PrismaClient();

export async function seedReferenceData(client: PrismaClient = prisma): Promise<void> {
  for (const key of ALL_PERMISSIONS) {
    await client.permission.upsert({ where: { key }, create: { key }, update: {} });
  }
  const permissions = new Map((await client.permission.findMany()).map((p) => [p.key, p.id]));

  for (const [key, perms] of Object.entries(DEFAULT_ROLE_PERMISSIONS) as [SystemRole, string[]][]) {
    const role = await client.role.upsert({
      where: { key },
      create: { key, name: ROLE_LABELS[key], isSystem: true },
      update: { name: ROLE_LABELS[key], isSystem: true },
    });
    // System role permissions are owned by code: resync on every seed.
    await client.rolePermission.deleteMany({ where: { roleId: role.id } });
    await client.rolePermission.createMany({
      data: perms.map((p) => ({ roleId: role.id, permissionId: permissions.get(p)! })),
    });
  }
}

async function main(): Promise<void> {
  await seedReferenceData();

  const name = process.env.INSTITUTE_NAME;
  const existingProfile = await prisma.instituteProfile.findUnique({ where: { id: 1 } });
  if (!existingProfile) {
    if (!name) {
      console.warn(
        'INSTITUTE_NAME not set: skipping institute profile (set it in Admin > Settings later).',
      );
    } else {
      await prisma.instituteProfile.create({ data: { id: 1, name } });
    }
  }

  const email = process.env.SEED_OWNER_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_OWNER_PASSWORD;
  if (email && password) {
    const pw = passwordSchema.safeParse(password);
    if (!pw.success)
      throw new Error(
        `SEED_OWNER_PASSWORD rejected: ${pw.error.issues.map((i) => i.message).join('; ')}`,
      );
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      console.log(`Owner account ${email} already exists; leaving it unchanged.`);
    } else {
      const ownerRole = await prisma.role.findUniqueOrThrow({ where: { key: 'institute_owner' } });
      await prisma.user.create({
        data: {
          email,
          type: 'STAFF',
          status: 'ACTIVE',
          emailVerifiedAt: new Date(),
          passwordHash: await argon2.hash(password, {
            type: argon2.argon2id,
            memoryCost: 19456,
            timeCost: 2,
            parallelism: 1,
          }),
          mustChangePassword: true,
          profile: {
            create: {
              firstName: process.env.SEED_OWNER_FIRST_NAME ?? 'Institute',
              lastName: process.env.SEED_OWNER_LAST_NAME ?? 'Owner',
            },
          },
          roles: { create: [{ roleId: ownerRole.id }] },
          staff: { create: { employeeCode: 'EMP00000', jobTitle: 'Institute Owner' } },
        },
      });
      console.log(
        `Created Institute Owner account ${email}. Change the password after first sign-in.`,
      );
    }
  } else {
    console.log('SEED_OWNER_EMAIL/SEED_OWNER_PASSWORD not set: no owner account created.');
  }
  console.log('Seed complete.');
}

if (require.main === module) {
  main()
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
