-- CreateTable
CREATE TABLE "ModuleComment" (
    "id" TEXT NOT NULL,
    "periodId" TEXT NOT NULL,
    "moduleKey" TEXT NOT NULL,
    "targetKey" TEXT NOT NULL,
    "sectionKey" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "locationId" TEXT,
    "body" TEXT NOT NULL,
    "authorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ModuleComment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ModuleComment_targetKey_moduleKey_idx" ON "ModuleComment"("targetKey", "moduleKey");

-- AddForeignKey
ALTER TABLE "ModuleComment" ADD CONSTRAINT "ModuleComment_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "ReportingPeriod"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModuleComment" ADD CONSTRAINT "ModuleComment_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModuleComment" ADD CONSTRAINT "ModuleComment_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModuleComment" ADD CONSTRAINT "ModuleComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
