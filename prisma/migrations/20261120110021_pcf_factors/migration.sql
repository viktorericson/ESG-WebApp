-- CreateEnum
CREATE TYPE "PcfLibrary" AS ENUM ('KLIMAKOMPASSET', 'BR18', 'BCD');

-- CreateTable
CREATE TABLE "PcfLibraryVersion" (
    "id" TEXT NOT NULL,
    "library" "PcfLibrary" NOT NULL,
    "version" TEXT NOT NULL,
    "fileName" TEXT,
    "attribution" TEXT,
    "sourceUrl" TEXT,
    "isCurrent" BOOLEAN NOT NULL DEFAULT false,
    "rowCount" INTEGER NOT NULL DEFAULT 0,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PcfLibraryVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PcfFactorKK" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "mainCategory" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "parameter1" TEXT,
    "parameter2" TEXT,
    "unit" TEXT NOT NULL,
    "scope1" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "scope2" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "scope3" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "outsideScopes" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "source" TEXT,

    CONSTRAINT "PcfFactorKK_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PcfFactorBR18" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "dataType" TEXT NOT NULL,
    "nameDk" TEXT NOT NULL,
    "nameOrig" TEXT,
    "a1a3" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "c3" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "c4" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "d" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "declaredFactor" DOUBLE PRECISION,
    "declaredUnit" TEXT,
    "massFactor" DOUBLE PRECISION,
    "massUnit" TEXT,
    "url" TEXT,
    "comment" TEXT,

    CONSTRAINT "PcfFactorBR18_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PcfFactorBCD" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "nameDk" TEXT NOT NULL,
    "nameEn" TEXT,
    "category" TEXT,
    "categoryDk" TEXT,
    "total" DOUBLE PRECISION NOT NULL,
    "agriculture" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "iluc" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "processing" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "packaging" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "transport" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "retail" DOUBLE PRECISION NOT NULL DEFAULT 0,

    CONSTRAINT "PcfFactorBCD_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PcfCustomFactor" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT,
    "country" TEXT,
    "unit" TEXT NOT NULL,
    "scope1" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "scope2" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "scope3" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "source" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PcfCustomFactor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PcfFactorAssignment" (
    "id" TEXT NOT NULL,
    "sourceAssignmentId" TEXT,
    "componentId" TEXT,
    "componentSource" "PcfSource",
    "library" "PcfLibrary",
    "kkFactorId" TEXT,
    "br18FactorId" TEXT,
    "bcdFactorId" TEXT,
    "customFactorId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PcfFactorAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PcfLibraryVersion_library_version_key" ON "PcfLibraryVersion"("library", "version");

-- CreateIndex
CREATE INDEX "PcfFactorKK_versionId_year_country_idx" ON "PcfFactorKK"("versionId", "year", "country");

-- CreateIndex
CREATE UNIQUE INDEX "PcfFactorKK_versionId_year_key_key" ON "PcfFactorKK"("versionId", "year", "key");

-- CreateIndex
CREATE UNIQUE INDEX "PcfFactorBR18_versionId_code_key" ON "PcfFactorBR18"("versionId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "PcfFactorBCD_versionId_country_code_key" ON "PcfFactorBCD"("versionId", "country", "code");

-- CreateIndex
CREATE INDEX "PcfCustomFactor_organizationId_idx" ON "PcfCustomFactor"("organizationId");

-- CreateIndex
CREATE INDEX "PcfFactorAssignment_sourceAssignmentId_idx" ON "PcfFactorAssignment"("sourceAssignmentId");

-- CreateIndex
CREATE INDEX "PcfFactorAssignment_componentId_idx" ON "PcfFactorAssignment"("componentId");

-- AddForeignKey
ALTER TABLE "PcfFactorKK" ADD CONSTRAINT "PcfFactorKK_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "PcfLibraryVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfFactorBR18" ADD CONSTRAINT "PcfFactorBR18_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "PcfLibraryVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfFactorBCD" ADD CONSTRAINT "PcfFactorBCD_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "PcfLibraryVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfCustomFactor" ADD CONSTRAINT "PcfCustomFactor_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfFactorAssignment" ADD CONSTRAINT "PcfFactorAssignment_sourceAssignmentId_fkey" FOREIGN KEY ("sourceAssignmentId") REFERENCES "PcfSourceAssignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfFactorAssignment" ADD CONSTRAINT "PcfFactorAssignment_componentId_fkey" FOREIGN KEY ("componentId") REFERENCES "PcfComponent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfFactorAssignment" ADD CONSTRAINT "PcfFactorAssignment_kkFactorId_fkey" FOREIGN KEY ("kkFactorId") REFERENCES "PcfFactorKK"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfFactorAssignment" ADD CONSTRAINT "PcfFactorAssignment_br18FactorId_fkey" FOREIGN KEY ("br18FactorId") REFERENCES "PcfFactorBR18"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfFactorAssignment" ADD CONSTRAINT "PcfFactorAssignment_bcdFactorId_fkey" FOREIGN KEY ("bcdFactorId") REFERENCES "PcfFactorBCD"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PcfFactorAssignment" ADD CONSTRAINT "PcfFactorAssignment_customFactorId_fkey" FOREIGN KEY ("customFactorId") REFERENCES "PcfCustomFactor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
