-- CreateEnum
CREATE TYPE "PcfAllocationMethod" AS ENUM ('DIRECT', 'PERCENT', 'KEY');

-- AlterTable
ALTER TABLE "PcfFlow" ADD COLUMN     "kgPerUnit" DOUBLE PRECISION,
ADD COLUMN     "outputNote" TEXT,
ADD COLUMN     "outputQuantity" DOUBLE PRECISION,
ADD COLUMN     "outputUnit" TEXT;

-- CreateTable
CREATE TABLE "PcfAllocationKey" (
    "id" TEXT NOT NULL,
    "flowId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "productValue" DOUBLE PRECISION NOT NULL,
    "totalValue" DOUBLE PRECISION NOT NULL,
    "unit" TEXT,
    "note" TEXT,

    CONSTRAINT "PcfAllocationKey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PcfLineValue" (
    "id" TEXT NOT NULL,
    "flowId" TEXT NOT NULL,
    "lineKey" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "method" "PcfAllocationMethod" NOT NULL DEFAULT 'DIRECT',
    "quantity" DOUBLE PRECISION,
    "total" DOUBLE PRECISION,
    "totalFromEsg" BOOLEAN NOT NULL DEFAULT false,
    "percent" DOUBLE PRECISION,
    "keyId" TEXT,
    "note" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PcfLineValue_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PcfLineValue_flowId_lineKey_assignmentId_key" ON "PcfLineValue"("flowId", "lineKey", "assignmentId");

-- AddForeignKey
ALTER TABLE "PcfAllocationKey" ADD CONSTRAINT "PcfAllocationKey_flowId_fkey" FOREIGN KEY ("flowId") REFERENCES "PcfFlow"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfLineValue" ADD CONSTRAINT "PcfLineValue_flowId_fkey" FOREIGN KEY ("flowId") REFERENCES "PcfFlow"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfLineValue" ADD CONSTRAINT "PcfLineValue_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "PcfFactorAssignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfLineValue" ADD CONSTRAINT "PcfLineValue_keyId_fkey" FOREIGN KEY ("keyId") REFERENCES "PcfAllocationKey"("id") ON DELETE SET NULL ON UPDATE CASCADE;
