import { Global, Injectable, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  /** Next value of a named Postgres sequence (see migration `code_sequences`). */
  async nextSequence(
    tx: Prisma.TransactionClient | PrismaClient,
    name:
      | 'student_code_seq'
      | 'employee_code_seq'
      | 'admission_no_seq'
      | 'invoice_no_seq'
      | 'receipt_no_seq',
  ): Promise<number> {
    const rows = await tx.$queryRawUnsafe<{ v: bigint }[]>(`SELECT nextval('${name}') AS v`);
    return Number(rows[0].v);
  }
}

@Global()
@Module({ providers: [PrismaService], exports: [PrismaService] })
export class PrismaModule {}
