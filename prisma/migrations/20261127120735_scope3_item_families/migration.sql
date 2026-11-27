-- AlterTable
ALTER TABLE "Scope3Item" ADD COLUMN     "familyId" TEXT;

-- AlterTable
ALTER TABLE "Scope3ItemFactor" ADD COLUMN     "familyFactorId" TEXT,
ADD COLUMN     "ownAmount" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "Scope3ItemFamily" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Scope3ItemFamily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Scope3FamilyFactor" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "amountFormula" TEXT,
    "kkFactorId" TEXT,
    "br18FactorId" TEXT,
    "bcdFactorId" TEXT,
    "customFactorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Scope3FamilyFactor_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Scope3ItemFamily_supplierId_name_key" ON "Scope3ItemFamily"("supplierId", "name");

-- CreateIndex
CREATE INDEX "Scope3FamilyFactor_familyId_idx" ON "Scope3FamilyFactor"("familyId");

-- CreateIndex
CREATE INDEX "Scope3Item_familyId_idx" ON "Scope3Item"("familyId");

-- AddForeignKey
ALTER TABLE "Scope3Item" ADD CONSTRAINT "Scope3Item_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Scope3ItemFamily"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scope3ItemFamily" ADD CONSTRAINT "Scope3ItemFamily_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Scope3Supplier"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scope3FamilyFactor" ADD CONSTRAINT "Scope3FamilyFactor_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Scope3ItemFamily"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scope3FamilyFactor" ADD CONSTRAINT "Scope3FamilyFactor_kkFactorId_fkey" FOREIGN KEY ("kkFactorId") REFERENCES "PcfFactorKK"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scope3FamilyFactor" ADD CONSTRAINT "Scope3FamilyFactor_br18FactorId_fkey" FOREIGN KEY ("br18FactorId") REFERENCES "PcfFactorBR18"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scope3FamilyFactor" ADD CONSTRAINT "Scope3FamilyFactor_bcdFactorId_fkey" FOREIGN KEY ("bcdFactorId") REFERENCES "PcfFactorBCD"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scope3FamilyFactor" ADD CONSTRAINT "Scope3FamilyFactor_customFactorId_fkey" FOREIGN KEY ("customFactorId") REFERENCES "PcfCustomFactor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scope3ItemFactor" ADD CONSTRAINT "Scope3ItemFactor_familyFactorId_fkey" FOREIGN KEY ("familyFactorId") REFERENCES "Scope3FamilyFactor"("id") ON DELETE CASCADE ON UPDATE CASCADE;
