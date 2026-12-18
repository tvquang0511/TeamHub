-- AlterTable
ALTER TABLE "cards" ADD COLUMN "is_canceled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "canceled_at" TIMESTAMP(3);
