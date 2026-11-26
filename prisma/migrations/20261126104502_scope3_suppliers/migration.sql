-- CreateEnum
CREATE TYPE "Scope3ContactStatus" AS ENUM ('NOT_CONTACTED', 'CONTACTED', 'DATA_RECEIVED', 'NO_RESPONSE');

-- CreateTable
CREATE TABLE "Scope3Supplier" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "cvr" TEXT,
    "country" TEXT,
    "contactPerson" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "Scope3Supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Scope3SupplierContact" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "periodId" TEXT NOT NULL,
    "status" "Scope3ContactStatus" NOT NULL DEFAULT 'NOT_CONTACTED',
    "contactedAt" TIMESTAMP(3),
    "note" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Scope3SupplierContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Scope3Document" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "periodId" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "storageKey" TEXT NOT NULL,
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Scope3Document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Scope3Group" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" INTEGER NOT NULL DEFAULT 1,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Scope3Group_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Scope3Item" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "groupId" TEXT,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "Scope3Item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Scope3ItemFactor" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "kkFactorId" TEXT,
    "br18FactorId" TEXT,
    "bcdFactorId" TEXT,
    "customFactorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Scope3ItemFactor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Scope3ItemQuantity" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "periodId" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "Scope3ItemQuantity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Scope3Supplier_companyId_idx" ON "Scope3Supplier"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "Scope3SupplierContact_supplierId_periodId_key" ON "Scope3SupplierContact"("supplierId", "periodId");

-- CreateIndex
CREATE UNIQUE INDEX "Scope3Document_storageKey_key" ON "Scope3Document"("storageKey");

-- CreateIndex
CREATE INDEX "Scope3Document_supplierId_periodId_idx" ON "Scope3Document"("supplierId", "periodId");

-- CreateIndex
CREATE UNIQUE INDEX "Scope3Group_organizationId_name_key" ON "Scope3Group"("organizationId", "name");

-- CreateIndex
CREATE INDEX "Scope3Item_supplierId_idx" ON "Scope3Item"("supplierId");

-- CreateIndex
CREATE INDEX "Scope3Item_groupId_idx" ON "Scope3Item"("groupId");

-- CreateIndex
CREATE INDEX "Scope3ItemFactor_itemId_idx" ON "Scope3ItemFactor"("itemId");

-- CreateIndex
CREATE UNIQUE INDEX "Scope3ItemQuantity_itemId_periodId_key" ON "Scope3ItemQuantity"("itemId", "periodId");

-- AddForeignKey
ALTER TABLE "Scope3Supplier" ADD CONSTRAINT "Scope3Supplier_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scope3SupplierContact" ADD CONSTRAINT "Scope3SupplierContact_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Scope3Supplier"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scope3SupplierContact" ADD CONSTRAINT "Scope3SupplierContact_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "ReportingPeriod"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scope3Document" ADD CONSTRAINT "Scope3Document_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Scope3Supplier"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scope3Document" ADD CONSTRAINT "Scope3Document_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "ReportingPeriod"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scope3Document" ADD CONSTRAINT "Scope3Document_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scope3Group" ADD CONSTRAINT "Scope3Group_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scope3Item" ADD CONSTRAINT "Scope3Item_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Scope3Supplier"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scope3Item" ADD CONSTRAINT "Scope3Item_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Scope3Group"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scope3ItemFactor" ADD CONSTRAINT "Scope3ItemFactor_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Scope3Item"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scope3ItemFactor" ADD CONSTRAINT "Scope3ItemFactor_kkFactorId_fkey" FOREIGN KEY ("kkFactorId") REFERENCES "PcfFactorKK"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scope3ItemFactor" ADD CONSTRAINT "Scope3ItemFactor_br18FactorId_fkey" FOREIGN KEY ("br18FactorId") REFERENCES "PcfFactorBR18"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scope3ItemFactor" ADD CONSTRAINT "Scope3ItemFactor_bcdFactorId_fkey" FOREIGN KEY ("bcdFactorId") REFERENCES "PcfFactorBCD"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scope3ItemFactor" ADD CONSTRAINT "Scope3ItemFactor_customFactorId_fkey" FOREIGN KEY ("customFactorId") REFERENCES "PcfCustomFactor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scope3ItemQuantity" ADD CONSTRAINT "Scope3ItemQuantity_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Scope3Item"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scope3ItemQuantity" ADD CONSTRAINT "Scope3ItemQuantity_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "ReportingPeriod"("id") ON DELETE CASCADE ON UPDATE CASCADE;
