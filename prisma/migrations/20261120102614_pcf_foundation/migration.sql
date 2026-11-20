-- CreateEnum
CREATE TYPE "PcfSource" AS ENUM ('ELECTRICITY', 'HEATING', 'MATERIAL', 'PROCESS_EMISSION', 'SOLD_PRODUCTS', 'TRANSPORT_EXTERNAL', 'TRANSPORT_INTERNAL', 'WASTE', 'WASTE_WATER', 'WATER');

-- CreateEnum
CREATE TYPE "PcfComponentKind" AS ENUM ('COMPONENT', 'PACKAGING');

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "esgEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "pcfEnabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "PcfSite" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "locationId" TEXT,
    "name" TEXT NOT NULL,
    "address" TEXT,
    "note" TEXT,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validTo" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PcfSite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PcfInventoryType" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PcfInventoryType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PcfInventory" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "typeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "note" TEXT,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validTo" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PcfInventory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PcfSourceAssignment" (
    "id" TEXT NOT NULL,
    "siteId" TEXT,
    "inventoryId" TEXT,
    "source" "PcfSource" NOT NULL,
    "note" TEXT,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validTo" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PcfSourceAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PcfSupplier" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT,
    "country" TEXT,
    "department" TEXT,
    "email" TEXT,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validTo" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PcfSupplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PcfComponent" (
    "id" TEXT NOT NULL,
    "kind" "PcfComponentKind" NOT NULL DEFAULT 'COMPONENT',
    "supplierId" TEXT NOT NULL,
    "inventoryId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sources" "PcfSource"[] DEFAULT ARRAY[]::"PcfSource"[],
    "note" TEXT,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validTo" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PcfComponent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PcfProduct" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "PcfProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PcfCustomer" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT,
    "department" TEXT,
    "email" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PcfCustomer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PcfSite_companyId_idx" ON "PcfSite"("companyId");

-- CreateIndex
CREATE INDEX "PcfSite_locationId_idx" ON "PcfSite"("locationId");

-- CreateIndex
CREATE UNIQUE INDEX "PcfInventoryType_organizationId_name_key" ON "PcfInventoryType"("organizationId", "name");

-- CreateIndex
CREATE INDEX "PcfInventory_siteId_idx" ON "PcfInventory"("siteId");

-- CreateIndex
CREATE INDEX "PcfSourceAssignment_siteId_idx" ON "PcfSourceAssignment"("siteId");

-- CreateIndex
CREATE INDEX "PcfSourceAssignment_inventoryId_idx" ON "PcfSourceAssignment"("inventoryId");

-- CreateIndex
CREATE INDEX "PcfSupplier_companyId_idx" ON "PcfSupplier"("companyId");

-- CreateIndex
CREATE INDEX "PcfComponent_supplierId_idx" ON "PcfComponent"("supplierId");

-- CreateIndex
CREATE INDEX "PcfComponent_inventoryId_idx" ON "PcfComponent"("inventoryId");

-- CreateIndex
CREATE INDEX "PcfProduct_companyId_idx" ON "PcfProduct"("companyId");

-- CreateIndex
CREATE INDEX "PcfCustomer_companyId_idx" ON "PcfCustomer"("companyId");

-- AddForeignKey
ALTER TABLE "PcfSite" ADD CONSTRAINT "PcfSite_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfSite" ADD CONSTRAINT "PcfSite_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfInventoryType" ADD CONSTRAINT "PcfInventoryType_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfInventory" ADD CONSTRAINT "PcfInventory_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "PcfSite"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfInventory" ADD CONSTRAINT "PcfInventory_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "PcfInventoryType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfSourceAssignment" ADD CONSTRAINT "PcfSourceAssignment_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "PcfSite"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfSourceAssignment" ADD CONSTRAINT "PcfSourceAssignment_inventoryId_fkey" FOREIGN KEY ("inventoryId") REFERENCES "PcfInventory"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfSupplier" ADD CONSTRAINT "PcfSupplier_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfComponent" ADD CONSTRAINT "PcfComponent_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "PcfSupplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfComponent" ADD CONSTRAINT "PcfComponent_inventoryId_fkey" FOREIGN KEY ("inventoryId") REFERENCES "PcfInventory"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfProduct" ADD CONSTRAINT "PcfProduct_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfCustomer" ADD CONSTRAINT "PcfCustomer_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
