-- AlterTable
ALTER TABLE "cards" ADD COLUMN "done_at" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "idx_cards_done_at" ON "cards"("done_at");
