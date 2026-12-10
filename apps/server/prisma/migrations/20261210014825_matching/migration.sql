-- CreateTable
CREATE TABLE "JobRequirements" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "json" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'rules',
    "model" TEXT NOT NULL DEFAULT 'rules',
    "fallbackReason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "JobRequirements_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "JobRequirements_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "JobMatchRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "resultsJson" TEXT NOT NULL,
    "requirementsSource" TEXT NOT NULL DEFAULT 'rules',
    "selectedDocumentId" TEXT,
    "selectionSource" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "JobMatchRun_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "JobMatchRun_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "JobRequirements_jobId_key" ON "JobRequirements"("jobId");

-- CreateIndex
CREATE INDEX "JobRequirements_workspaceId_idx" ON "JobRequirements"("workspaceId");

-- CreateIndex
CREATE INDEX "JobMatchRun_workspaceId_jobId_createdAt_idx" ON "JobMatchRun"("workspaceId", "jobId", "createdAt");
