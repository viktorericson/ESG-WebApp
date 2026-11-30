-- AlterTable
ALTER TABLE "Scope3Item" ADD COLUMN     "workspaceId" TEXT;

-- AlterTable
ALTER TABLE "Scope3ItemFamily" ADD COLUMN     "note" TEXT;

-- CreateTable
CREATE TABLE "Scope3Workspace" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Scope3Workspace_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Scope3Workspace_supplierId_name_key" ON "Scope3Workspace"("supplierId", "name");

-- CreateIndex
CREATE INDEX "Scope3Item_workspaceId_idx" ON "Scope3Item"("workspaceId");

-- AddForeignKey
ALTER TABLE "Scope3Item" ADD CONSTRAINT "Scope3Item_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Scope3Workspace"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scope3Workspace" ADD CONSTRAINT "Scope3Workspace_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Scope3Supplier"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Eksisterende varer samles i "Workspace 1" hos hver leverandør
INSERT INTO "Scope3Workspace" ("id", "supplierId", "name")
SELECT 'ws' || md5(random()::text || s."supplierId"), s."supplierId", 'Workspace 1'
FROM (SELECT DISTINCT "supplierId" FROM "Scope3Item") s;

UPDATE "Scope3Item" i SET "workspaceId" = w."id"
FROM "Scope3Workspace" w WHERE w."supplierId" = i."supplierId";
