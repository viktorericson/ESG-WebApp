-- CreateEnum
CREATE TYPE "PcfFlowNodeKind" AS ENUM ('STEP', 'COMPONENT');

-- AlterTable
ALTER TABLE "PcfFactorAssignment" ADD COLUMN     "flowLineId" TEXT;

-- CreateTable
CREATE TABLE "PcfFlow" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PcfFlow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PcfFlowNode" (
    "id" TEXT NOT NULL,
    "flowId" TEXT NOT NULL,
    "kind" "PcfFlowNodeKind" NOT NULL,
    "inventoryId" TEXT,
    "componentId" TEXT,
    "x" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "y" DOUBLE PRECISION NOT NULL DEFAULT 0,

    CONSTRAINT "PcfFlowNode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PcfFlowEdge" (
    "id" TEXT NOT NULL,
    "flowId" TEXT NOT NULL,
    "fromNodeId" TEXT NOT NULL,
    "toNodeId" TEXT NOT NULL,

    CONSTRAINT "PcfFlowEdge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PcfFlowLine" (
    "id" TEXT NOT NULL,
    "flowId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "include" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,

    CONSTRAINT "PcfFlowLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PcfFlow_productId_year_key" ON "PcfFlow"("productId", "year");

-- CreateIndex
CREATE INDEX "PcfFlowNode_flowId_idx" ON "PcfFlowNode"("flowId");

-- CreateIndex
CREATE INDEX "PcfFlowEdge_flowId_idx" ON "PcfFlowEdge"("flowId");

-- CreateIndex
CREATE UNIQUE INDEX "PcfFlowEdge_fromNodeId_toNodeId_key" ON "PcfFlowEdge"("fromNodeId", "toNodeId");

-- CreateIndex
CREATE UNIQUE INDEX "PcfFlowLine_flowId_key_key" ON "PcfFlowLine"("flowId", "key");

-- CreateIndex
CREATE INDEX "PcfFactorAssignment_flowLineId_idx" ON "PcfFactorAssignment"("flowLineId");

-- AddForeignKey
ALTER TABLE "PcfFactorAssignment" ADD CONSTRAINT "PcfFactorAssignment_flowLineId_fkey" FOREIGN KEY ("flowLineId") REFERENCES "PcfFlowLine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfFlow" ADD CONSTRAINT "PcfFlow_productId_fkey" FOREIGN KEY ("productId") REFERENCES "PcfProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfFlowNode" ADD CONSTRAINT "PcfFlowNode_flowId_fkey" FOREIGN KEY ("flowId") REFERENCES "PcfFlow"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfFlowNode" ADD CONSTRAINT "PcfFlowNode_inventoryId_fkey" FOREIGN KEY ("inventoryId") REFERENCES "PcfInventory"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfFlowNode" ADD CONSTRAINT "PcfFlowNode_componentId_fkey" FOREIGN KEY ("componentId") REFERENCES "PcfComponent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfFlowEdge" ADD CONSTRAINT "PcfFlowEdge_flowId_fkey" FOREIGN KEY ("flowId") REFERENCES "PcfFlow"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfFlowEdge" ADD CONSTRAINT "PcfFlowEdge_fromNodeId_fkey" FOREIGN KEY ("fromNodeId") REFERENCES "PcfFlowNode"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfFlowEdge" ADD CONSTRAINT "PcfFlowEdge_toNodeId_fkey" FOREIGN KEY ("toNodeId") REFERENCES "PcfFlowNode"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfFlowLine" ADD CONSTRAINT "PcfFlowLine_flowId_fkey" FOREIGN KEY ("flowId") REFERENCES "PcfFlow"("id") ON DELETE CASCADE ON UPDATE CASCADE;
