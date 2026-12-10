-- CreateTable
CREATE TABLE "Job" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "company" TEXT NOT NULL,
    "location" TEXT,
    "employmentType" TEXT,
    "url" TEXT NOT NULL,
    "canonicalUrl" TEXT NOT NULL,
    "externalJobId" TEXT,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "descriptionText" TEXT NOT NULL DEFAULT '',
    "fingerprint" TEXT NOT NULL,
    "capturedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Job_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "Job_workspaceId_fingerprint_idx" ON "Job"("workspaceId", "fingerprint");

-- CreateIndex
CREATE INDEX "Job_workspaceId_canonicalUrl_idx" ON "Job"("workspaceId", "canonicalUrl");

-- CreateIndex
CREATE INDEX "Job_workspaceId_externalJobId_idx" ON "Job"("workspaceId", "externalJobId");

-- CreateIndex
CREATE INDEX "Job_workspaceId_capturedAt_idx" ON "Job"("workspaceId", "capturedAt");
