-- CreateTable
CREATE TABLE "Document" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'RESUME',
    "baseName" TEXT NOT NULL,
    "sourcePath" TEXT NOT NULL,
    "pdfPath" TEXT,
    "docxPath" TEXT,
    "contentHash" TEXT,
    "mtime" BIGINT NOT NULL,
    "size" INTEGER NOT NULL,
    "parseStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "parseError" TEXT,
    "needsReview" BOOLEAN NOT NULL DEFAULT false,
    "pairConfidence" REAL,
    "overrideJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Document_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DocumentVersion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "documentId" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT 'base',
    "path" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "isOriginal" BOOLEAN NOT NULL DEFAULT true,
    "generatedFromVersionId" TEXT,
    "jobId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DocumentVersion_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ResumeProfile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "documentVersionId" TEXT NOT NULL,
    "parserVersion" TEXT NOT NULL,
    "json" TEXT NOT NULL,
    "parsedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ResumeProfile_documentVersionId_fkey" FOREIGN KEY ("documentVersionId") REFERENCES "DocumentVersion" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "Document_workspaceId_parseStatus_idx" ON "Document"("workspaceId", "parseStatus");

-- CreateIndex
CREATE UNIQUE INDEX "Document_workspaceId_baseName_key" ON "Document"("workspaceId", "baseName");

-- CreateIndex
CREATE INDEX "DocumentVersion_documentId_idx" ON "DocumentVersion"("documentId");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentVersion_documentId_format_key" ON "DocumentVersion"("documentId", "format");

-- CreateIndex
CREATE UNIQUE INDEX "ResumeProfile_documentVersionId_key" ON "ResumeProfile"("documentVersionId");
