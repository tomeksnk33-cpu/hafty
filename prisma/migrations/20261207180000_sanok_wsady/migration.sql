-- Pralnia Sanok: wiele wsadów pralki dziennie, z czasem wpisu i programem chemicznym.
CREATE TABLE "SanokProgram" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SanokProgram_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SanokProgram_name_key" ON "SanokProgram"("name");

CREATE TABLE "SanokMachineLoad" (
    "id" TEXT NOT NULL,
    "machineId" TEXT NOT NULL,
    "programId" TEXT,
    "date" DATE NOT NULL,
    "kg" DOUBLE PRECISION NOT NULL,
    "workerName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SanokMachineLoad_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SanokMachineLoad_date_idx" ON "SanokMachineLoad"("date");
ALTER TABLE "SanokMachineLoad" ADD CONSTRAINT "SanokMachineLoad_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "SanokMachine"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SanokMachineLoad" ADD CONSTRAINT "SanokMachineLoad_programId_fkey" FOREIGN KEY ("programId") REFERENCES "SanokProgram"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- dotychczasowe dzienne sumy pralek przechodzą jako jeden wsad (bez programu)
INSERT INTO "SanokMachineLoad" ("id", "machineId", "date", "kg", "workerName", "createdAt")
SELECT "id", "machineId", "date", "kg", "workerName", "updatedAt" FROM "SanokMachineDay";

DROP TABLE "SanokMachineDay";
