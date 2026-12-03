import { Controller, Get, Injectable, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@cip/shared-types';
import { z } from '@cip/validation';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { Public, RequirePermissions } from '../common/auth/decorators';
import { ApiZodBody, ZBody } from '../common/zod/zod';
import { isValidTimeZone } from '../timetable/time';

export const instituteProfileSchema = z.object({
  name: z.string().trim().min(2).max(150),
  legalName: z.string().trim().max(200).optional(),
  email: z.email().optional(),
  phone: z.string().trim().max(20).optional(),
  website: z.url().optional(),
  address: z.string().trim().max(500).optional(),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'Invalid GSTIN')
    .optional(),
  timezone: z.string().refine(isValidTimeZone, 'Unknown time zone').default('Asia/Kolkata'),
});

/** Feature flags the institute can toggle. Unknown keys are rejected. */
export const settingsSchema = z
  .object({
    parentPortalEnabled: z.boolean(),
    studentSelfRegistrationEnabled: z.boolean(),
    leaderboardsEnabled: z.boolean(),
    privateMessagesEnabled: z.boolean(),
    expenseTrackingEnabled: z.boolean(),
    qrAttendanceEnabled: z.boolean(),
  })
  .partial()
  .strict();

export const DEFAULT_SETTINGS: Required<z.infer<typeof settingsSchema>> = {
  parentPortalEnabled: false,
  studentSelfRegistrationEnabled: true,
  leaderboardsEnabled: false,
  privateMessagesEnabled: false,
  expenseTrackingEnabled: false,
  qrAttendanceEnabled: false,
};

@Injectable()
export class InstituteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async profile() {
    return this.prisma.instituteProfile.findUnique({ where: { id: 1 } });
  }

  async updateProfile(input: z.infer<typeof instituteProfileSchema>) {
    const before = await this.profile();
    const p = await this.prisma.instituteProfile.upsert({
      where: { id: 1 },
      create: { id: 1, ...input },
      update: input,
    });
    await this.audit.log({
      action: 'institute.profile_updated',
      entityType: 'institute',
      entityId: '1',
      before,
      after: input,
    });
    return p;
  }

  async settings(): Promise<Required<z.infer<typeof settingsSchema>>> {
    const rows = await this.prisma.systemSetting.findMany();
    const stored = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    return {
      ...DEFAULT_SETTINGS,
      ...settingsSchema.parse(
        Object.fromEntries(Object.entries(stored).filter(([k]) => k in DEFAULT_SETTINGS)),
      ),
    };
  }

  async updateSettings(input: z.infer<typeof settingsSchema>) {
    const before = await this.settings();
    await this.prisma.$transaction(
      Object.entries(input).map(([key, value]) =>
        this.prisma.systemSetting.upsert({
          where: { key },
          create: { key, value: value as boolean },
          update: { value: value as boolean },
        }),
      ),
    );
    await this.audit.log({
      action: 'institute.settings_updated',
      entityType: 'settings',
      before,
      after: input,
    });
    return this.settings();
  }
}

@ApiTags('institute')
@Controller({ path: 'institute', version: '1' })
export class InstituteController {
  constructor(private readonly institute: InstituteService) {}

  /** Public branding info (name, contact) for login pages and receipts. */
  @Public()
  @Get('profile')
  async profile() {
    const p = await this.institute.profile();
    if (!p) return null;
    const { gstin: _gstin, legalName: _legal, ...publicFields } = p;
    return publicFields;
  }

  @ApiBearerAuth()
  @Patch('profile')
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  @ApiZodBody(instituteProfileSchema)
  update(@ZBody(instituteProfileSchema) body: z.infer<typeof instituteProfileSchema>) {
    return this.institute.updateProfile(body);
  }

  @ApiBearerAuth()
  @Get('settings')
  settings() {
    return this.institute.settings();
  }

  @ApiBearerAuth()
  @Patch('settings')
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  @ApiZodBody(settingsSchema)
  updateSettings(@ZBody(settingsSchema) body: z.infer<typeof settingsSchema>) {
    return this.institute.updateSettings(body);
  }
}
